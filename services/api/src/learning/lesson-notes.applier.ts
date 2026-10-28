import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { ProposalAppliers } from '../ai/proposal-applier';
import type { Applied, DecisionContext, ProposalApplier } from '../ai/proposal-applier';
import { LibraryService } from './library.service';

const NOT_HERE = 'No such proposal.';

/**
 * A 'notes' proposal: notes a model wrote from a lesson's content.
 * S4-AI-07; filed by the AI gateway's POST /v1/lessons/notes-quiz.
 *
 *   entity_type  'content_item', entity_id the lesson
 *   payload      { lessonId, source, documentName?, language, chapters[],
 *                  title, summary, sections: [{ chapter, heading, points[] }],
 *                  keyTerms: [{ term, meaning }] }
 *
 * Confirming it is LibraryService.fileModelNotes: a new library item of kind
 * 'notes', origin 'ai', its text in `body`, naming the lesson and the
 * proposal, pending the school's review (0178 refuses anything else) - so a
 * family sees it only after somebody approves it through the library's own
 * review route.
 *
 * Decided by smart_lms W, the permission that adds to the library. Stale when
 * the lesson is gone, or - for notes made from its transcript - when the
 * transcript was replaced after the model read it.
 */
@Injectable()
export class LessonNotesApplier implements ProposalApplier, OnModuleInit {
  readonly kind = 'notes';
  readonly module = 'smart_lms';

  constructor(
    private readonly appliers: ProposalAppliers,
    private readonly library: LibraryService,
  ) {}

  onModuleInit(): void {
    this.appliers.register(this);
  }

  async reach(client: PoolClient, context: DecisionContext): Promise<void> {
    const { proposal } = context;
    if (proposal.entityType !== 'content_item') {
      throw new UnprocessableEntityException('Notes are about a lesson. Reject them instead.');
    }
    // Row level security keeps this to the caller's school: another school's
    // lesson and no lesson read the same.
    const { rows } = await client.query('SELECT 1 FROM content_item WHERE id = $1', [proposal.entityId]);
    if (!rows[0]) throw new NotFoundException(NOT_HERE);
  }

  async stale(client: PoolClient, context: DecisionContext): Promise<string | null> {
    const { proposal } = context;
    const { rows } = await client.query<{ changed: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM content_video v
                       WHERE v.content_item_id = ci.id AND v.transcript_stored_at > $2)
              OR EXISTS (SELECT 1 FROM content_transcript_cue c
                          WHERE c.content_item_id = ci.id AND c.updated_at > $2) AS changed
         FROM content_item ci WHERE ci.id = $1`,
      [proposal.entityId, proposal.createdAt],
    );
    const lesson = rows[0];
    if (!lesson) return 'The lesson is no longer there.';
    if (proposal.payload['source'] === 'transcript' && lesson.changed) {
      return 'The lesson’s transcript changed after the model read it.';
    }
    return null;
  }

  async apply(client: PoolClient, audit: AuditRecorder, context: DecisionContext): Promise<Applied> {
    const { proposal, userId } = context;
    const notes = readNotes(proposal.payload, proposal.entityId);
    const filed = await this.library.fileModelNotes(client, audit, userId, {
      lessonId: proposal.entityId,
      proposalId: proposal.id,
      title: notes.title,
      body: notes.body,
    });
    return {
      entityType: 'content_item',
      entityId: filed.id,
      summary: `notes "${filed.title}" added to the library, pending the school’s review`,
      detail: { lessonId: proposal.entityId, contentItemId: filed.id, schoolReviewState: 'pending' },
    };
  }
}

/** The payload as a page of notes in Markdown, or a 422 the person can act on: reject it. */
export function readNotes(payload: Record<string, unknown>, lessonId: string): { title: string; body: string } {
  const bad = (why: string): never => {
    throw new UnprocessableEntityException(`${why} Reject them instead.`);
  };
  if (payload['lessonId'] !== lessonId) bad('These notes are for another lesson.');
  const str = (v: unknown, max: number): string | null =>
    typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null;

  const title = str(payload['title'], 200) ?? bad('These notes have no title.');
  const summary = str(payload['summary'], 3000) ?? bad('These notes have no summary.');
  const sections = payload['sections'];
  if (!Array.isArray(sections) || sections.length === 0 || sections.length > 40) bad('These notes have no sections.');

  const lines = [`# ${title}`, '', summary];
  for (const raw of sections as unknown[]) {
    const s = (raw ?? {}) as Record<string, unknown>;
    const chapter = str(s['chapter'], 200) ?? bad('A section of these notes has no chapter.');
    const heading = str(s['heading'], 200) ?? bad('A section of these notes has no heading.');
    const points = s['points'];
    if (!Array.isArray(points) || points.length === 0 || points.some((p) => typeof p !== 'string')) {
      bad('A section of these notes has no points.');
    }
    lines.push('', `## ${heading}`, `_${chapter}_`, '', ...(points as string[]).map((p) => `- ${p.trim()}`));
  }
  const terms = Array.isArray(payload['keyTerms']) ? (payload['keyTerms'] as unknown[]) : [];
  const named = terms
    .map((t) => (t ?? {}) as Record<string, unknown>)
    .filter((t) => str(t['term'], 200) && str(t['meaning'], 1000));
  if (named.length) {
    lines.push('', '## Key terms', '', ...named.map((t) => `- **${String(t['term']).trim()}**: ${String(t['meaning']).trim()}`));
  }
  return { title: `Notes: ${title}`, body: lines.join('\n') };
}
