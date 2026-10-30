import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentRequestId } from '../observability/request-context';
import { FileStore, objectKey, tenantOf } from '../storage/storage.service';
import type {
  AssignmentHandedFile,
  AssignmentRound,
  CourseAssignmentForAuthor,
  CourseAssignmentForLearner,
  SetCourseAssignment,
} from './learning.dto';
import { LibraryService } from './library.service';
import { playbackSecret, playbackTtlSeconds, signPlaybackGrant } from './playback-grant';
import { imageRefs, sanitiseLessonBody } from './text-lesson';

/** What a learner may hand in (0200): documents and pictures, nothing that runs. */
export const HANDED_IN_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;
export const MAX_HANDED_IN_BYTES = 20 * 1024 * 1024;
export const MAX_HANDED_IN_FILES = 5;
export const MAX_BODY_CHARS = 20_000;

export interface AssignmentDefinition {
  brief: string;
  acceptsText: boolean;
  acceptsFiles: boolean;
  suggestedDays: number | null;
  version: number;
}

/** Where a submission is kept and whose it is: a school's own learner, or a network buyer in the open tenant. */
export interface SubmissionPlace {
  tenantId: string;
  learnerId: string;
  assignmentId: string;
  purchase: { id: string; sellerTenantId: string; buyerRef: string } | null;
  actorLabel?: string;
}

export interface HandIn {
  body: string | null;
  files: { buffer: Buffer; mimetype: string; originalname: string; size: number }[];
  idempotencyKey: string;
}

export interface SubmissionRow {
  id: string;
  tenant_id: string;
  learner_user_id: string;
  assignment_content_id: string;
  purchase_id: string | null;
  seller_tenant_id: string | null;
  buyer_ref: string | null;
  round: number;
  body: string | null;
  state: AssignmentRound['state'];
  feedback: string | null;
  score_pct: number | null;
  reviewed_by_label: string | null;
  reviewed_at: Date | null;
  submitted_at: Date;
}

export const SUBMISSION_COLUMNS = `id, tenant_id, learner_user_id, assignment_content_id, purchase_id, seller_tenant_id, buyer_ref,
       round, body, state, feedback, score_pct, reviewed_by_label, reviewed_at, submitted_at`;

/**
 * Course assignments (S4-API-33): a brief written by the course's author; a
 * learner hands in words and files; the teacher reviews it - passed, or
 * needs work - with feedback. Until it is reviewed the learner may hand in
 * again, which replaces the round; after "needs work" the next hand-in is a
 * new round; after "passed" the assignment is done.
 *
 * Submissions are kept where the learner's progress is: the school's tenant,
 * or the open tenant for a network buyer, who appears to the seller by their
 * order's buyer reference alone (C6). The teacher's inbox and review for a
 * network buyer live in the network module, which can record the lesson done.
 */
@Injectable()
export class AssignmentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly library: LibraryService,
    private readonly files: FileStore,
  ) {}

  // ---------------------------------------------------------------- author

  async forAuthor(tenantId: string, userId: string, id: string): Promise<CourseAssignmentForAuthor> {
    await this.library.mayOpen(tenantId, userId, id, 'assignment');
    const def = await this.definitionOrNull(tenantId, id);
    return {
      contentItemId: id,
      version: def?.version ?? 0,
      brief: def?.brief ?? '',
      acceptsText: def?.acceptsText ?? true,
      acceptsFiles: def?.acceptsFiles ?? true,
      suggestedDays: def?.suggestedDays ?? null,
      images: await this.briefImages(tenantId, id, def?.brief ?? '', userId),
    };
  }

  /** Writes the brief, sanitised as a text lesson is, as a new version; a reviewed assignment goes back to review. */
  async save(tenantId: string, userId: string, id: string, body: SetCourseAssignment): Promise<CourseAssignmentForAuthor> {
    const acceptsText = body.acceptsText ?? true;
    const acceptsFiles = body.acceptsFiles ?? true;
    if (!acceptsText && !acceptsFiles) throw new UnprocessableEntityException('A learner must be able to hand in words, files, or both.');
    const suggestedDays = body.suggestedDays ?? null;
    const own = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string }>('SELECT id FROM content_text_image WHERE content_item_id = $1', [id]);
      return new Set(rows.map((r) => r.id));
    });
    const clean = sanitiseLessonBody(body.brief, own);
    if (!clean.body) throw new UnprocessableEntityException('An assignment needs a brief: say what to do.');

    const before = await this.definitionOrNull(tenantId, id);
    const same =
      before && before.brief === clean.body && before.acceptsText === acceptsText && before.acceptsFiles === acceptsFiles && before.suggestedDays === suggestedDays;
    if (!same) {
      await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<{ kind: string; title: string; branch_id: string | null; school_review_state: string }>(
          'SELECT kind, title, branch_id, school_review_state FROM content_item WHERE id = $1 FOR UPDATE',
          [id],
        );
        const item = rows[0];
        if (!item) throw new NotFoundException('No such library item.');
        if (item.kind !== 'assignment') throw new UnprocessableEntityException('Only an assignment lesson has a brief.');
        const { rows: saved } = await client.query<{ version: number }>(
          `INSERT INTO assignment_definition (tenant_id, content_item_id, brief, accepts_text, accepts_files, suggested_days, updated_by_user_id)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
           ON CONFLICT (tenant_id, content_item_id) DO UPDATE
              SET brief = excluded.brief, accepts_text = excluded.accepts_text, accepts_files = excluded.accepts_files,
                  suggested_days = excluded.suggested_days, updated_by_user_id = excluded.updated_by_user_id,
                  version = assignment_definition.version + 1
           RETURNING version`,
          [id, clean.body, acceptsText, acceptsFiles, suggestedDays, userId],
        );
        const backToReview = item.school_review_state !== 'pending';
        if (backToReview) {
          await client.query(
            `UPDATE content_item
                SET school_review_state = 'pending', school_reviewed_by = NULL, school_reviewed_at = NULL,
                    school_review_note = NULL, network_review_state = 'not_submitted',
                    visibility = CASE WHEN visibility = 'network' THEN 'school' ELSE visibility END
              WHERE id = $1`,
            [id],
          );
        }
        audit({
          action: before ? 'content.assignment_edited' : 'content.assignment_written',
          entityType: 'content_item',
          entityId: id,
          branchId: item.branch_id ?? undefined,
          summary: `"${item.title}", version ${saved[0]?.version ?? 1}`,
          after: { version: saved[0]?.version, acceptsText, acceptsFiles, suggestedDays, removed: clean.removed, backToReview },
        });
      });
    }
    return this.forAuthor(tenantId, userId, id);
  }

  // --------------------------------------------------------------- learner

  async forLearner(tenantId: string, userId: string, id: string): Promise<CourseAssignmentForLearner> {
    await this.library.mayOpen(tenantId, userId, id, 'assignment');
    const def = await this.definition(tenantId, id);
    return this.viewAt({ tenantId, learnerId: userId, assignmentId: id, purchase: null }, def, tenantId);
  }

  async handIn(tenantId: string, userId: string, label: string, id: string, input: HandIn): Promise<CourseAssignmentForLearner> {
    await this.library.mayOpen(tenantId, userId, id, 'assignment');
    const def = await this.definition(tenantId, id);
    const place: SubmissionPlace = { tenantId, learnerId: userId, assignmentId: id, purchase: null, actorLabel: label };
    await this.handInAt(place, def, input);
    return this.viewAt(place, def, tenantId);
  }

  // ----------------------------------------------------------------- shared

  async definition(tenantId: string, id: string): Promise<AssignmentDefinition> {
    const def = await this.definitionOrNull(tenantId, id);
    if (!def) throw new NotFoundException('That assignment has no brief yet.');
    return def;
  }

  /** The brief, and this learner's rounds; `briefTenantId` is whose assignment it is. */
  async viewAt(place: SubmissionPlace, def: AssignmentDefinition, briefTenantId: string): Promise<CourseAssignmentForLearner> {
    const rows = await this.db.withTenant(place.tenantId, async (client) => {
      const { rows } = await client.query<SubmissionRow>(
        `SELECT ${SUBMISSION_COLUMNS} FROM assignment_submission
          WHERE learner_user_id = $1 AND assignment_content_id = $2 AND purchase_id IS NOT DISTINCT FROM $3
          ORDER BY round DESC`,
        [place.learnerId, place.assignmentId, place.purchase?.id ?? null],
      );
      return rows;
    });
    const files = await this.filesOf(place.tenantId, rows.map((r) => r.id), place.purchase?.buyerRef ?? place.learnerId);
    return {
      contentItemId: place.assignmentId,
      brief: def.brief,
      images: await this.briefImages(briefTenantId, place.assignmentId, def.brief, place.purchase?.buyerRef ?? place.learnerId),
      acceptsText: def.acceptsText,
      acceptsFiles: def.acceptsFiles,
      suggestedDays: def.suggestedDays,
      state: rows[0]?.state ?? 'not_started',
      rounds: rows.map((r) => toRound(r, files.get(r.id) ?? [])),
    };
  }

  /**
   * Hands work in. Before review it replaces the current round; after "needs
   * work" it starts the next; after "passed" there is nothing to hand in. A
   * replay of the same key changes nothing.
   */
  async handInAt(place: SubmissionPlace, def: AssignmentDefinition, input: HandIn): Promise<void> {
    const key = input.idempotencyKey.trim();
    if (!key || key.length > 200) throw new UnprocessableEntityException('A hand-in needs its idempotency key.');
    const body = input.body?.trim() ? input.body.trim() : null;
    if (body && !def.acceptsText) throw new UnprocessableEntityException('This assignment takes files, not words.');
    if (input.files.length && !def.acceptsFiles) throw new UnprocessableEntityException('This assignment takes words, not files.');
    if (body && body.length > MAX_BODY_CHARS) throw new UnprocessableEntityException('At most 20,000 characters.');
    if (input.files.length > MAX_HANDED_IN_FILES) throw new UnprocessableEntityException(`At most ${MAX_HANDED_IN_FILES} files.`);
    for (const f of input.files) {
      if (!(HANDED_IN_TYPES as readonly string[]).includes(f.mimetype)) {
        throw new UnprocessableEntityException('A file is a PDF, Word, PowerPoint or a picture.');
      }
      if (f.size > MAX_HANDED_IN_BYTES) throw new UnprocessableEntityException('A file is at most 20 MB.');
    }
    if (!body && input.files.length === 0) throw new UnprocessableEntityException('Hand in some words or a file.');

    const replay = await this.db.withTenant(place.tenantId, async (client) => {
      const { rows } = await client.query('SELECT 1 FROM assignment_submission WHERE learner_user_id = $1 AND idempotency_key = $2', [place.learnerId, key]);
      return rows.length > 0;
    });
    if (replay) return;

    // The bytes first, under keys nobody else can name; a failed write below leaves only orphans.
    const stored = await Promise.all(
      input.files.map(async (f) => {
        const mediaKey = objectKey(place.tenantId, 'assignment', place.assignmentId);
        await this.files.put(mediaKey, f.buffer, f.mimetype);
        return { mediaKey, type: f.mimetype, name: f.originalname.slice(0, 200) || 'file', size: f.size };
      }),
    );

    await this.db.mutateAsTenant({ tenantId: place.tenantId, actorLabel: place.actorLabel, requestId: currentRequestId() }, async (client, audit) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`assignment:${place.learnerId}:${place.assignmentId}`]);
      const latest = await latestRound(client, place);
      if (latest?.state === 'passed') throw new ConflictException('This assignment is already passed.');
      let id: string;
      let round: number;
      if (latest && latest.state === 'submitted') {
        // Not reviewed yet: this replaces it.
        id = latest.id;
        round = latest.round;
        await client.query('UPDATE assignment_submission SET body = $2, idempotency_key = $3, submitted_at = now() WHERE id = $1', [id, body, key]);
        await client.query('DELETE FROM assignment_file WHERE submission_id = $1', [id]);
      } else {
        round = (latest?.round ?? 0) + 1;
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO assignment_submission
             (tenant_id, learner_user_id, assignment_content_id, purchase_id, seller_tenant_id, buyer_ref, round, body, idempotency_key)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id`,
          [place.learnerId, place.assignmentId, place.purchase?.id ?? null, place.purchase?.sellerTenantId ?? null, place.purchase?.buyerRef ?? null, round, body, key],
        );
        id = rows[0]?.id as string;
      }
      for (const f of stored) {
        await client.query(
          `INSERT INTO assignment_file (tenant_id, submission_id, media_key, content_type, file_name, byte_size)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)`,
          [id, f.mediaKey, f.type, f.name, f.size],
        );
      }
      audit({
        action: latest?.state === 'submitted' ? 'assignment_submission.replaced' : 'assignment_submission.handed_in',
        entityType: 'assignment_submission',
        entityId: id,
        summary: `Round ${round} handed in: ${body ? `${body.length} characters` : 'no words'}, ${stored.length} file${stored.length === 1 ? '' : 's'}`,
        after: { assignmentContentId: place.assignmentId, purchaseId: place.purchase?.id ?? null, round, files: stored.length },
      });
    });
  }

  /**
   * Records a review where the submission is kept. Only a submission still
   * waiting may be reviewed; "needs work" needs words saying what.
   */
  async reviewAt(
    storeTenantId: string,
    submissionId: string,
    reviewer: string,
    decision: 'passed' | 'needs_work',
    feedback: string | null,
    scorePct: number | null,
  ): Promise<SubmissionRow> {
    if (decision === 'needs_work' && !feedback) throw new UnprocessableEntityException('Say what needs work.');
    return this.db.mutateAsTenant({ tenantId: storeTenantId, actorLabel: reviewer, requestId: currentRequestId() }, async (client, audit) => {
      const { rows } = await client.query<SubmissionRow>(`SELECT ${SUBMISSION_COLUMNS} FROM assignment_submission WHERE id = $1 FOR UPDATE`, [submissionId]);
      const row = rows[0];
      if (!row) throw new NotFoundException('No such submission.');
      if (row.state !== 'submitted') throw new ConflictException(`This submission is already ${row.state === 'passed' ? 'passed' : 'reviewed'}.`);
      const { rows: after } = await client.query<SubmissionRow>(
        `UPDATE assignment_submission
            SET state = $2, feedback = $3, score_pct = $4, reviewed_by_label = $5, reviewed_at = now()
          WHERE id = $1
          RETURNING ${SUBMISSION_COLUMNS}`,
        [submissionId, decision, feedback, scorePct, reviewer],
      );
      audit({
        action: 'assignment_submission.reviewed',
        entityType: 'assignment_submission',
        entityId: submissionId,
        summary: `Round ${row.round}: ${decision === 'passed' ? 'passed' : 'needs work'}`,
        reason: feedback ?? undefined,
        after: { decision, scorePct, assignmentContentId: row.assignment_content_id, purchaseId: row.purchase_id },
      });
      return after[0] as SubmissionRow;
    });
  }

  /** Each submission's files, with a short-lived link named for whoever reads them. */
  async filesOf(storeTenantId: string, submissionIds: string[], issuedTo: string): Promise<Map<string, AssignmentHandedFile[]>> {
    const out = new Map<string, AssignmentHandedFile[]>();
    if (submissionIds.length === 0) return out;
    const rows = await this.db.withTenant(storeTenantId, async (client) => {
      const { rows } = await client.query<{ id: string; submission_id: string; media_key: string; content_type: string; file_name: string; byte_size: number }>(
        'SELECT id, submission_id, media_key, content_type, file_name, byte_size FROM assignment_file WHERE submission_id = ANY($1::uuid[]) ORDER BY created_at, id',
        [submissionIds],
      );
      return rows;
    });
    for (const f of rows) {
      if (tenantOf(f.media_key) !== storeTenantId) continue;
      const list = out.get(f.submission_id) ?? [];
      list.push({ id: f.id, name: f.file_name, contentType: f.content_type, size: f.byte_size, url: signed(storeTenantId, f.submission_id, f.media_key, issuedTo) });
      out.set(f.submission_id, list);
    }
    return out;
  }

  private async briefImages(tenantId: string, id: string, brief: string, issuedTo: string) {
    const named = new Set(imageRefs(brief));
    if (named.size === 0) return [];
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string; media_key: string }>('SELECT id, media_key FROM content_text_image WHERE content_item_id = $1', [id]);
      return rows;
    });
    return rows.filter((r) => named.has(r.id) && tenantOf(r.media_key) === tenantId).map((r) => ({ id: r.id, url: signed(tenantId, id, r.media_key, issuedTo) }));
  }

  private async definitionOrNull(tenantId: string, id: string): Promise<AssignmentDefinition | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ brief: string; accepts_text: boolean; accepts_files: boolean; suggested_days: number | null; version: number }>(
        'SELECT brief, accepts_text, accepts_files, suggested_days, version FROM assignment_definition WHERE content_item_id = $1',
        [id],
      );
      const r = rows[0];
      return r ? { brief: r.brief, acceptsText: r.accepts_text, acceptsFiles: r.accepts_files, suggestedDays: r.suggested_days, version: r.version } : null;
    });
  }
}

async function latestRound(client: PoolClient, place: SubmissionPlace): Promise<{ id: string; round: number; state: string } | undefined> {
  const { rows } = await client.query<{ id: string; round: number; state: string }>(
    `SELECT id, round, state FROM assignment_submission
      WHERE learner_user_id = $1 AND assignment_content_id = $2 AND purchase_id IS NOT DISTINCT FROM $3
      ORDER BY round DESC LIMIT 1 FOR UPDATE`,
    [place.learnerId, place.assignmentId, place.purchase?.id ?? null],
  );
  return rows[0];
}

function signed(tenantId: string, contentItemId: string, mediaKey: string, issuedTo: string): string {
  const expiresAt = Math.floor(Date.now() / 1000) + playbackTtlSeconds();
  return `/v1/learning/media/${signPlaybackGrant({ tenantId, contentItemId, mediaKey, issuedTo, expiresAt }, playbackSecret())}`;
}

export function toRound(r: SubmissionRow, files: AssignmentHandedFile[]): AssignmentRound {
  return {
    id: r.id,
    round: r.round,
    state: r.state,
    body: r.body,
    files,
    submittedAt: r.submitted_at.toISOString(),
    feedback: r.feedback,
    scorePct: r.score_pct,
    reviewedAt: r.reviewed_at?.toISOString() ?? null,
  };
}
