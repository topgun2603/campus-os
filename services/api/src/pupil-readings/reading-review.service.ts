import { ForbiddenException, Injectable } from '@nestjs/common';
import { AiProposalsService } from '../ai/ai-proposals.service';
import { ScopeService } from '../authz/scope.service';
import { DatabaseService } from '../database/database.service';
import type {
  ApproveEditedReading,
  ApproveReading,
  ClassReadingsApproved,
  DropReading,
  PupilReadingView,
  ReadingFigureChange,
  ReadingFigureView,
  ReadingReviewItem,
  ReadingReviewQueue,
  ReadingReviewSection,
} from './pupil-readings.dto';
import { DECIDE_READINGS, PupilReadingsService, toView } from './pupil-readings.service';
import type { ReadingRow } from './pupil-readings.service';
import type { ReadingRevision } from './reading-approval.applier';

/** The most drafts the queue shows at once: a large school's morning, one screen. */
const QUEUE_LIMIT = 200;

const NOT_YOURS =
  'This class is not one you may approve readings for: approving needs write on its pupils’ marks ' +
  '(exams_grading W) with the class in that grant’s reach.';

interface QueueRow extends ReadingRow {
  full_name: string;
  admission_no: string;
  section_id: string | null;
  section_name: string | null;
  class_name: string | null;
}

/** Thrown inside the class's transaction when nothing sent is still approvable; caught outside it. */
class NothingToApprove extends Error {}

/**
 * Teachers approve AI readings before a family sees them (S4-WEB-96).
 *
 * Every decision goes through S4-AI-02's confirm and reject - AiProposalsService,
 * the one path that commits AI output - with ReadingApprovalApplier committing
 * the approved text. So each approval is: the proposal locked, the person's
 * permission and reach asked, the proposal marked accepted naming them, the
 * text written to pupil_reading_approval, and both audited, in one
 * transaction. Approving a class is the same for each pupil, all in one.
 *
 * Who: exams_grading W, reached as staff (DECIDE_READINGS, mayDecide). The
 * queue lists only the drafts that person could decide.
 */
@Injectable()
export class ReadingReviewService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly proposals: AiProposalsService,
    private readonly readings: PupilReadingsService,
  ) {}

  /**
   * Drafts for the pupils in my reach, newest first, each with what changed
   * since the pupil's previous decided reading - and the classes they are in.
   */
  async queue(tenantId: string, userId: string, sectionId?: string): Promise<ReadingReviewQueue> {
    const filter = await this.staffFilter(tenantId, userId);
    const params: unknown[] = [...filter.params];
    const where = [
      filter.sql,
      "p.kind = 'reading'",
      "p.entity_type = 'student'",
      "p.status = 'proposed'",
      'now() < p.created_at + ai_proposal_ttl(p.kind)',
    ];
    if (sectionId) {
      params.push(sectionId);
      where.push(`s.section_id = $${params.length}`);
    }
    params.push(QUEUE_LIMIT);
    const limitAt = params.length;

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<QueueRow>(
        `SELECT p.id, p.entity_id, p.status, p.payload, p.model, p.created_at, p.confirmed_by_label,
                p.confirmed_at, p.rejected_by_label, p.rejected_at, p.decision_reason,
                s.full_name, s.admission_no, s.section_id, sec.name AS section_name, c.name AS class_name
           FROM ai_proposal p
           JOIN student s ON s.id = p.entity_id
           LEFT JOIN section sec ON sec.id = s.section_id
           LEFT JOIN class c ON c.id = sec.class_id
          WHERE ${where.join(' AND ')}
          ORDER BY p.created_at DESC, p.id DESC
          LIMIT $${limitAt}`,
        params,
      );

      // Each pupil's previous decided reading: what the teacher last saw through.
      const pupils = [...new Set(rows.map((r) => r.entity_id))];
      const { rows: before } = pupils.length
        ? await client.query<{ entity_id: string; payload: { asOf?: string; facts?: { figures?: ReadingFigureView[] } }; created_at: Date }>(
            `SELECT DISTINCT ON (entity_id) entity_id, payload, created_at
               FROM ai_proposal
              WHERE kind = 'reading' AND entity_type = 'student' AND entity_id = ANY($1::uuid[])
                AND status IN ('accepted', 'rejected')
              ORDER BY entity_id, created_at DESC`,
            [pupils],
          )
        : { rows: [] };
      const previous = new Map(before.map((b) => [b.entity_id, b]));

      const sections = new Map<string, ReadingReviewSection>();
      const items: ReadingReviewItem[] = rows.map((row) => {
        const reading = toView(row);
        const was = previous.get(row.entity_id);
        if (row.section_id && row.class_name && row.section_name) {
          const known = sections.get(row.section_id);
          if (known) known.drafts += 1;
          else
            sections.set(row.section_id, {
              sectionId: row.section_id,
              className: row.class_name,
              sectionName: row.section_name,
              drafts: 1,
            });
        }
        return {
          reading,
          studentName: row.full_name,
          admissionNo: row.admission_no,
          sectionId: row.section_id,
          className: row.class_name,
          sectionName: row.section_name,
          previousAsOf: was ? new Date(was.payload.asOf ?? was.created_at).toISOString() : null,
          changes: was ? figuresChanged(was.payload.facts?.figures ?? [], reading.figures) : [],
        };
      });
      const classes = [...sections.values()].sort(
        (a, b) => a.className.localeCompare(b.className) || a.sectionName.localeCompare(b.sectionName),
      );
      return { items, sections: classes };
    });
  }

  /** Approve as written: the model's words become what the family reads. */
  async approve(tenantId: string, userId: string, readingId: string, body: ApproveReading): Promise<PupilReadingView> {
    await this.proposals.confirm(tenantId, userId, readingId, note(body), { kind: 'reading' });
    return this.readings.one(tenantId, readingId);
  }

  /** Edit then approve: the teacher's words become what the family reads; the model's stay on the trail. */
  async approveEdited(
    tenantId: string,
    userId: string,
    readingId: string,
    body: ApproveEditedReading,
  ): Promise<PupilReadingView> {
    const revision: ReadingRevision = {
      summary: body.summary,
      strengths: body.strengths.map((p) => ({ point: p.point, figureKeys: p.figureKeys ?? [] })),
      concerns: body.concerns.map((p) => ({ point: p.point, figureKeys: p.figureKeys ?? [] })),
      nextSteps: body.nextSteps.map((s) => ({ step: s.step })),
    };
    await this.proposals.confirm(tenantId, userId, readingId, note(body), {
      kind: 'reading',
      revision: revision as unknown as Record<string, unknown>,
    });
    return this.readings.one(tenantId, readingId);
  }

  /** Drop, saying why: no family ever sees it. */
  async drop(tenantId: string, userId: string, readingId: string, body: DropReading): Promise<PupilReadingView> {
    await this.proposals.reject(tenantId, userId, readingId, { reason: body.reason }, { kind: 'reading' });
    return this.readings.one(tenantId, readingId);
  }

  /**
   * Approve a class after reading it: the drafts the teacher was shown, still
   * drafts, in this class and in their reach - each through the confirm path
   * and audited, all in one transaction. A draft that arrived since the page
   * was drawn is not in the list sent, so it waits for its own reading.
   */
  async approveClass(
    tenantId: string,
    userId: string,
    sectionId: string,
    readingIds: readonly string[],
  ): Promise<ClassReadingsApproved> {
    const reach = await this.scope.studentScope(tenantId, userId, DECIDE_READINGS);
    const section = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string; label: string }>(
        `SELECT sec.branch_id, c.name || ' ' || sec.name AS label
           FROM section sec JOIN class c ON c.id = sec.class_id
          WHERE sec.id = $1`,
        [sectionId],
      );
      return rows[0] ?? null;
    });
    const reached =
      section !== null &&
      (reach.everyone || reach.branchIds.includes(section.branch_id) || reach.sectionIds.includes(sectionId));
    if (!section || !reached) throw new ForbiddenException(NOT_YOURS);

    const filter = this.scope.studentFilter({ ...reach, guardianOf: false, ownRecord: false }, userId, 's');
    const unique = [...new Set(readingIds)];
    try {
      return await this.db.mutate(async (client, audit) => {
        const params: unknown[] = [...filter.params, unique, sectionId];
        const { rows } = await client.query<{ id: string }>(
          `SELECT p.id
             FROM ai_proposal p
             JOIN student s ON s.id = p.entity_id
            WHERE ${filter.sql}
              AND p.id = ANY($${params.length - 1}::uuid[])
              AND s.section_id = $${params.length}
              AND p.kind = 'reading' AND p.entity_type = 'student' AND p.status = 'proposed'
              AND now() < p.created_at + ai_proposal_ttl(p.kind)
            ORDER BY p.created_at, p.id
            FOR UPDATE OF p`,
          params,
        );
        if (!rows.length) throw new NothingToApprove();
        for (const row of rows) {
          await this.proposals.confirmWithin(client, audit, tenantId, userId, row.id, {}, { kind: 'reading' });
        }
        audit({
          action: 'pupil_reading.class_approved',
          entityType: 'section',
          entityId: sectionId,
          branchId: section.branch_id,
          summary: `${rows.length} AI reading${rows.length === 1 ? '' : 's'} approved for ${section.label} at once`,
          after: { approved: rows.map((r) => r.id), skipped: unique.length - rows.length },
        });
        return {
          sectionId,
          approved: rows.length,
          skipped: unique.length - rows.length,
          approvedIds: rows.map((r) => r.id),
        };
      });
    } catch (error) {
      if (error instanceof NothingToApprove) {
        return { sectionId, approved: 0, skipped: unique.length, approvedIds: [] };
      }
      throw error;
    }
  }

  /** The pupils this person reaches through the grants that decide readings - as staff only. */
  private async staffFilter(tenantId: string, userId: string): Promise<{ sql: string; params: unknown[] }> {
    const reach = await this.scope.studentScope(tenantId, userId, DECIDE_READINGS);
    return this.scope.studentFilter({ ...reach, guardianOf: false, ownRecord: false }, userId, 's');
  }
}

function note(body: ApproveReading): { note?: string } {
  return body.note?.trim() ? { note: body.note.trim() } : {};
}

/** What moved between two readings' figures, by key: changed, new, or gone. */
export function figuresChanged(
  was: readonly ReadingFigureView[],
  now: readonly ReadingFigureView[],
): ReadingFigureChange[] {
  const then = new Map(was.map((f) => [f.key, f]));
  const changes: ReadingFigureChange[] = [];
  for (const f of now) {
    const old = then.get(f.key);
    if (!old) changes.push({ key: f.key, area: f.area, label: f.label, change: 'new', was: null, now: f.value });
    else if (old.value !== f.value)
      changes.push({ key: f.key, area: f.area, label: f.label, change: 'changed', was: old.value, now: f.value });
    then.delete(f.key);
  }
  for (const old of then.values()) {
    changes.push({ key: old.key, area: old.area, label: old.label, change: 'gone', was: old.value, now: null });
  }
  return changes;
}
