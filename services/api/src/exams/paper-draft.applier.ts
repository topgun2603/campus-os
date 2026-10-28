import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { ProposalAppliers } from '../ai/proposal-applier';
import type { Applied, DecisionContext, ProposalApplier } from '../ai/proposal-applier';
import { paperReach, reachesPaper } from './exam-reach';
import { ExamsService } from './exams.service';
import type { DraftQuestion } from './exams.service';
import { loadPaper } from './paper-context';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_HERE = 'No such proposal.';
const MAX_QUESTIONS = 200;

/**
 * A 'paper' proposal: a model's draft of one paper's unlocked questions.
 * S4-AI-04; filed by the AI gateway's POST /v1/papers/generate.
 *
 *   entity_type  'exam_paper', entity_id the paper
 *   payload      { paperId, basis: { itemIds, lockedItemIds }, items: [
 *                    { source: 'bank', bankItemId, marks, ... } |
 *                    { source: 'generated', prompt, options?, answerKey, marks, ... } ],
 *                  blueprintMatch, fromBank, generated, retiredSkipped }
 *
 * Confirming it is ExamsService.placeDraft: the unlocked questions replaced,
 * the locked ones kept, every placed question naming the proposal and the
 * confirmer, audited by the exams module in the same transaction.
 *
 * Decided by exams_grading W - the permission that edits a paper's questions -
 * and reached as the paper is: whoever sets it (a teacher of the subject in
 * the class) or signs it off (the HOD of its department, or a grant with no
 * narrowing). Whether the person who asked for the draft may confirm it is
 * the confirm route's rule, not this file's.
 *
 * Stale when the paper moved after the model looked: its questions are not
 * the ones the draft was made against, a question or the blueprint was edited
 * since, or it is no longer a draft. A draft is never laid over somebody's
 * later work.
 */
@Injectable()
export class PaperDraftApplier implements ProposalApplier, OnModuleInit {
  readonly kind = 'paper';
  readonly module = 'exams_grading';

  constructor(
    private readonly appliers: ProposalAppliers,
    private readonly exams: ExamsService,
  ) {}

  onModuleInit(): void {
    this.appliers.register(this);
  }

  async reach(client: PoolClient, context: DecisionContext): Promise<void> {
    const { proposal, userId } = context;
    if (proposal.entityType !== 'exam_paper') {
      throw new UnprocessableEntityException('A drafted paper is about an exam paper. Reject it instead.');
    }
    const { rows } = await client.query('SELECT 1 FROM exam_paper WHERE id = $1', [proposal.entityId]);
    if (!rows[0]) throw new NotFoundException(NOT_HERE);
    const paper = await loadPaper(client, proposal.entityId);
    const reach = await paperReach(client, userId, paper);
    if (!reachesPaper(reach) && !reach.department) throw new NotFoundException(NOT_HERE);
  }

  async stale(client: PoolClient, context: DecisionContext): Promise<string | null> {
    const { proposal } = context;
    const { rows } = await client.query<{ status: string; touched: boolean; item_ids: string[] }>(
      `SELECT p.status,
              p.updated_at > $2 OR EXISTS (
                SELECT 1 FROM exam_paper_item i WHERE i.paper_id = p.id AND i.updated_at > $2
              ) AS touched,
              coalesce((SELECT array_agg(i.id::text ORDER BY i.id::text)
                          FROM exam_paper_item i WHERE i.paper_id = p.id), '{}') AS item_ids
         FROM exam_paper p WHERE p.id = $1`,
      [proposal.entityId, proposal.createdAt],
    );
    const paper = rows[0];
    if (!paper) return 'The paper is no longer there.';
    if (paper.status !== 'draft') return `The paper is ${paper.status} now, not a draft.`;
    const basis = proposal.payload['basis'] as { itemIds?: unknown } | undefined;
    const then = Array.isArray(basis?.itemIds) ? [...(basis.itemIds as string[])].sort() : null;
    if (then === null) return null; // readDraft refuses a payload with no basis.
    if (paper.touched || then.join(',') !== [...paper.item_ids].sort().join(',')) {
      return 'The paper’s questions or blueprint changed after the model drafted it.';
    }
    return null;
  }

  async apply(client: PoolClient, audit: AuditRecorder, context: DecisionContext): Promise<Applied> {
    const { proposal } = context;
    const draft = readDraft(proposal.payload, proposal.entityId);
    const placed = await this.exams.placeDraft(client, audit, proposal.entityId, proposal.id, draft);
    return {
      entityType: 'exam_paper',
      entityId: placed.paper.id,
      summary:
        `${placed.paper.subjectName} set ${placed.paper.setLabel} (${placed.paper.examName}): ` +
        `${draft.length} question(s) placed from a confirmed draft`,
      detail: {
        paperId: placed.paper.id,
        itemIds: placed.itemIds,
        fromBank: placed.fromBank,
        generated: placed.generated,
        totalMarks: placed.paper.totalMarks,
      },
    };
  }
}

/**
 * The payload as questions, or a 422 the person can act on: reject it.
 *
 * The AI service validated this before filing it; this is the owning module
 * validating it again against its own rules, because the row is the model's
 * and a proposal filed by anything else would arrive here the same way.
 */
function readDraft(payload: Record<string, unknown>, paperId: string): DraftQuestion[] {
  const bad = (why: string): never => {
    throw new UnprocessableEntityException(`${why} Reject it instead.`);
  };
  if (payload['paperId'] !== paperId) bad('This draft is for another paper.');
  const basis = payload['basis'] as { itemIds?: unknown } | undefined;
  if (!basis || !Array.isArray(basis.itemIds)) bad('This draft does not say what paper it was made against.');
  const items = payload['items'];
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_QUESTIONS) {
    bad('This draft has no questions.');
  }
  return (items as unknown[]).map((raw) => {
    const q = (raw ?? {}) as Record<string, unknown>;
    const marks = q['marks'];
    if (typeof marks !== 'number' || !Number.isInteger(marks) || marks < 1 || marks > 100) {
      bad('A question in this draft has no whole number of marks.');
    }
    if (q['source'] === 'bank') {
      const id = q['bankItemId'];
      if (typeof id !== 'string' || !UUID.test(id)) bad('A bank question in this draft names no bank item.');
      return { bankItemId: id as string, prompt: null, options: null, answerKey: null, marks: marks as number };
    }
    if (q['source'] !== 'generated') bad('A question in this draft is neither from the bank nor written.');
    const prompt = q['prompt'];
    const answerKey = q['answerKey'];
    const options = q['options'];
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 8000) {
      bad('A written question in this draft has no text.');
    }
    if (typeof answerKey !== 'string' || !answerKey.trim() || answerKey.length > 8000) {
      bad('A written question in this draft has no answer key.');
    }
    if (
      options !== null &&
      options !== undefined &&
      (!Array.isArray(options) || options.length < 2 || options.some((o) => typeof o !== 'string'))
    ) {
      bad('A multiple-choice question in this draft has too few options.');
    }
    return {
      bankItemId: null,
      prompt: prompt as string,
      options: (options as string[] | null | undefined) ?? null,
      answerKey: answerKey as string,
      marks: marks as number,
    };
  });
}
