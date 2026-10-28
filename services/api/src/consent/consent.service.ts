import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { ScopeService } from '../authz/scope.service';
import { AnswerSheetRetention } from '../exams/answer-sheet-retention';
import {
  CONSENT_PURPOSES,
  type ConsentDecision,
  type ConsentGapPage,
  type ConsentGapQuery,
  type ConsentPurpose,
  type ConsentPurposeState,
  type ConsentRecorded,
  type ConsentRecordView,
  type ConsentState,
  type PupilConsent,
  type RecordConsentGrant,
  type RecordConsentWithdrawal,
} from './consent.dto';

interface RecordRow {
  id: string;
  student_id: string;
  branch_id: string;
  purpose: ConsentPurpose;
  decision: ConsentDecision;
  guardian_user_id: string | null;
  given_by_name: string;
  given_by_relationship: string;
  method: RecordConsentGrant['method'];
  evidence_ref: string | null;
  notice_version: string | null;
  decided_at: Date;
  note: string | null;
  recorded_by_label: string;
  recorded_at: Date;
}

const COLUMNS = `id, student_id, branch_id, purpose, decision, guardian_user_id, given_by_name,
                 given_by_relationship, method, evidence_ref, notice_version, decided_at, note,
                 recorded_by_label, recorded_at`;

/** Latest first: the order 0133's view and its AI guard read the state in. */
const NEWEST = 'decided_at DESC, recorded_at DESC, id DESC';

const PURPOSE_WORDS: Record<ConsentPurpose, string> = {
  school_administration: 'the school’s processing of their record',
  ai_answer_sheet_reading: 'AI reading of their answer sheets',
  classroom_recording: 'classroom recordings that show them',
  photo_publication: 'publishing their photograph outside the school',
};

/** Allowed clock skew between the school’s device and ours, as 0133's CHECK allows it. */
const SKEW_MS = 5 * 60_000;

/** A refusal because the school has no consent in force for this processing. */
export class ConsentRequiredException extends UnprocessableEntityException {
  constructor(
    readonly purpose: ConsentPurpose,
    readonly state: Exclude<ConsentState, 'granted'>,
  ) {
    super(
      state === 'withdrawn'
        ? `Parental consent to ${PURPOSE_WORDS[purpose]} has been withdrawn for this pupil. Nothing was processed.`
        : `No parental consent to ${PURPOSE_WORDS[purpose]} is on record for this pupil. Nothing was processed.`,
    );
  }
}

/**
 * Consent evidence (S4-API-06, ADR-0018).
 *
 * The school is the data fiduciary for its pupils and collects verifiable
 * parental consent itself, through its admission process. The platform is the
 * processor: it records the evidence the school supplies - who consented, for
 * which pupil and purpose, how the school verified it, when, which notice
 * they were given and where the school's own record is - and it never decides
 * whether that consent is valid. A pupil with nothing on record is a gap the
 * school sees on the gap list, not a case quietly resolved here.
 *
 * The record is a history (0133): a grant and a withdrawal are both rows, the
 * latest is the state, and nothing is changed or removed. A withdrawal takes
 * effect the moment it is written. Every write is audited in its own
 * transaction and is replay-safe on its idempotency key.
 *
 * Processing that needs consent asks `require` before it runs - the answer
 * sheet read confirmed into a mark today, and the pipeline that sends sheets
 * to a model (S4-AI-05) before it sends one. The database asks the same
 * question of every answer-sheet read the AI service files.
 */
@Injectable()
export class PupilConsentService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly sheets: AnswerSheetRetention,
  ) {}

  // ------------------------------------------------------------- the guard

  /** The state of one pupil's consent to one purpose, on the caller's transaction. */
  async stateOf(client: PoolClient, studentId: string, purpose: ConsentPurpose): Promise<ConsentState> {
    const { rows } = await client.query<{ decision: ConsentDecision }>(
      `SELECT decision FROM pupil_consent WHERE student_id = $1 AND purpose = $2 ORDER BY ${NEWEST} LIMIT 1`,
      [studentId, purpose],
    );
    return rows[0]?.decision ?? 'none';
  }

  /** Throws ConsentRequiredException (422) unless consent is in force now. */
  async require(client: PoolClient, studentId: string, purpose: ConsentPurpose): Promise<void> {
    const state = await this.stateOf(client, studentId, purpose);
    if (state !== 'granted') throw new ConsentRequiredException(purpose, state);
  }

  // ----------------------------------------------------------------- reads

  async pupil(tenantId: string, studentId: string): Promise<PupilConsent> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows: pupils } = await client.query<{ id: string; full_name: string; admission_no: string }>(
        'SELECT id, full_name, admission_no FROM student WHERE id = $1',
        [studentId],
      );
      const pupil = pupils[0];
      if (!pupil) throw new NotFoundException('No such pupil at this school.');
      const { rows } = await client.query<RecordRow>(
        `SELECT ${COLUMNS} FROM pupil_consent WHERE student_id = $1 ORDER BY ${NEWEST}`,
        [studentId],
      );
      const history = rows.map(view);
      return {
        studentId: pupil.id,
        studentName: pupil.full_name,
        admissionNo: pupil.admission_no,
        purposes: CONSENT_PURPOSES.map((purpose) => stateFrom(purpose, history.find((r) => r.purpose === purpose))),
        history,
      };
    });
  }

  /**
   * Enrolled pupils in the caller's reach with no consent in force for a
   * purpose: nothing on record, or withdrawn. What the school has to close.
   */
  async gaps(tenantId: string, userId: string, query: ConsentGapQuery): Promise<ConsentGapPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;
    const reach = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(reach, userId, 's');
    const params: unknown[] = [...filter.params];
    const where: string[] = [filter.sql, "s.status = 'enrolled'"];
    params.push(query.purpose);
    const purposeAt = params.length;
    if (query.branchId) {
      params.push(query.branchId);
      where.push(`s.branch_id = $${params.length}`);
    }
    if (query.sectionId) {
      params.push(query.sectionId);
      where.push(`s.section_id = $${params.length}`);
    }
    params.push(pageSize, (page - 1) * pageSize);

    const rows = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<{
        id: string;
        admission_no: string;
        full_name: string;
        class_name: string | null;
        section_name: string | null;
        decision: ConsentDecision | null;
        decided_at: Date | null;
        total: string;
      }>(
        `SELECT s.id, s.admission_no, s.full_name, c.name AS class_name, sec.name AS section_name,
                cur.decision, cur.decided_at, count(*) OVER () AS total
           FROM student s
           LEFT JOIN section sec ON sec.id = s.section_id
           LEFT JOIN class c ON c.id = sec.class_id
           LEFT JOIN LATERAL (
             SELECT pc.decision, pc.decided_at FROM pupil_consent pc
              WHERE pc.student_id = s.id AND pc.purpose = $${purposeAt}
              ORDER BY pc.decided_at DESC, pc.recorded_at DESC, pc.id DESC
              LIMIT 1
           ) cur ON true
          WHERE ${where.join(' AND ')}
            AND (cur.decision IS NULL OR cur.decision <> 'granted')
          ORDER BY c.ordinal NULLS LAST, c.name NULLS LAST, sec.name NULLS LAST, s.full_name, s.id
          LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return result.rows;
    });

    return {
      purpose: query.purpose,
      items: rows.map((r) => ({
        studentId: r.id,
        admissionNo: r.admission_no,
        fullName: r.full_name,
        className: r.class_name,
        sectionName: r.section_name,
        state: r.decision === 'withdrawn' ? 'withdrawn' : 'none',
        since: r.decision === 'withdrawn' && r.decided_at ? r.decided_at.toISOString() : null,
      })),
      page,
      pageSize,
      total: Number(rows[0]?.total ?? 0),
    };
  }

  // ---------------------------------------------------------------- writes

  grant(tenantId: string, userId: string, studentId: string, body: RecordConsentGrant): Promise<ConsentRecorded> {
    return this.record(tenantId, userId, studentId, 'granted', body, body.decidedAt);
  }

  async withdraw(
    tenantId: string,
    userId: string,
    studentId: string,
    body: RecordConsentWithdrawal,
  ): Promise<ConsentRecorded> {
    const recorded = await this.record(tenantId, userId, studentId, 'withdrawn', body, body.decidedAt);
    // The pupil's scanned answer sheets and the model's reads of them go now, not at the
    // end of their retention (S4-API-20). After the withdrawal commits, and never failing
    // it: a purge that does not finish here is finished by the hourly sweep.
    if (body.purpose === 'ai_answer_sheet_reading' && recorded.current.state === 'withdrawn') {
      await this.sheets.purgePupil(tenantId, studentId).catch(() => undefined);
    }
    return recorded;
  }

  private async record(
    tenantId: string,
    userId: string,
    studentId: string,
    decision: ConsentDecision,
    body: RecordConsentGrant | RecordConsentWithdrawal,
    decidedAtIn: string | undefined,
  ): Promise<ConsentRecorded> {
    const context = currentContext();
    if (context?.impersonatedBy) {
      throw new ForbiddenException(
        'A support session cannot record consent. Consent evidence is the school’s, recorded by a named person of it.',
      );
    }
    const label = context?.actorLabel ?? userId;

    const prior = await this.replay(tenantId, userId, studentId, decision, body);
    if (prior) return prior;

    const decidedAt = decidedAtIn ? new Date(decidedAtIn) : new Date();
    if (decidedAt.getTime() > Date.now() + SKEW_MS) {
      throw new UnprocessableEntityException(
        decision === 'granted'
          ? 'Consent cannot be recorded as given in the future.'
          : 'A withdrawal takes effect when it is recorded; it cannot be dated in the future.',
      );
    }

    try {
      const recorded = await this.db.mutate(async (client, audit) => {
        const { rows: pupils } = await client.query<{ id: string; branch_id: string; full_name: string }>(
          'SELECT id, branch_id, full_name FROM student WHERE id = $1 FOR SHARE',
          [studentId],
        );
        const pupil = pupils[0];
        if (!pupil) throw new NotFoundException('No such pupil at this school.');

        const who = await this.guardian(client, studentId, body);
        const evidenceRef = clean(body.evidenceRef);
        const noticeVersion = decision === 'granted' ? clean((body as RecordConsentGrant).noticeVersion) : null;
        const before = await this.stateOf(client, studentId, body.purpose);

        const { rows } = await client.query<RecordRow>(
          `INSERT INTO pupil_consent
             (tenant_id, branch_id, student_id, purpose, decision, guardian_user_id, given_by_name,
              given_by_relationship, method, evidence_ref, notice_version, decided_at, note,
              recorded_by_user_id, recorded_by_label, idempotency_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
           ON CONFLICT (tenant_id, recorded_by_user_id, idempotency_key) DO NOTHING
           RETURNING ${COLUMNS}`,
          [
            tenantId,
            pupil.branch_id,
            studentId,
            body.purpose,
            decision,
            who.userId,
            who.name,
            who.relationship,
            body.method,
            evidenceRef,
            noticeVersion,
            decidedAt,
            clean(body.note),
            userId,
            label,
            body.idempotencyKey,
          ],
        );
        const row = rows[0];
        // The same key, written by a twin request between our replay check and here:
        // nothing to write or audit, so leave the transaction and answer with the twin's.
        if (!row) throw new KeyTaken();
        const record = view(row);
        audit({
          action: decision === 'granted' ? 'consent.granted' : 'consent.withdrawn',
          entityType: 'pupil_consent',
          entityId: record.id,
          branchId: record.branchId,
          summary:
            decision === 'granted'
              ? `${record.givenByName} (${record.relationship}) consented to ${PURPOSE_WORDS[record.purpose]} for ${pupil.full_name}`
              : `${record.givenByName} (${record.relationship}) withdrew consent to ${PURPOSE_WORDS[record.purpose]} for ${pupil.full_name}`,
          reason: record.note ?? undefined,
          before: { state: before },
          after: {
            studentId,
            purpose: record.purpose,
            state: decision,
            method: record.method,
            evidenceRef: record.evidenceRef,
            noticeVersion: record.noticeVersion,
            decidedAt: record.decidedAt,
          },
        });
        return { replayed: false, record, current: stateFrom(record.purpose, record) };
      });
      return recorded;
    } catch (error) {
      if (!(error instanceof KeyTaken)) {
        const e = error as { code?: string; message?: string; constraint?: string };
        // 0133's ordering trigger: a record dated before the latest on file.
        if (e.code === '23514' && !e.constraint && e.message?.includes('cannot be dated before')) {
          throw new ConflictException(
            'A later consent record is already on file for this pupil and purpose. Record what is true now, dated today.',
          );
        }
        if (!(e.code === '23505' && e.constraint === 'pupil_consent_idempotency_unique')) throw error;
      }
    }
    const raced = await this.replay(tenantId, userId, studentId, decision, body);
    if (raced) return raced;
    throw new ConflictException('That idempotency key is in use. Try again.');
  }

  /** The record this key already wrote, or null. A key reused for something else is a 409. */
  private async replay(
    tenantId: string,
    userId: string,
    studentId: string,
    decision: ConsentDecision,
    body: { purpose: ConsentPurpose; idempotencyKey: string },
  ): Promise<ConsentRecorded | null> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<RecordRow>(
        `SELECT ${COLUMNS} FROM pupil_consent WHERE recorded_by_user_id = $1 AND idempotency_key = $2`,
        [userId, body.idempotencyKey],
      );
      const row = rows[0];
      if (!row) return null;
      if (row.student_id !== studentId || row.purpose !== body.purpose || row.decision !== decision) {
        throw new ConflictException('That idempotency key already recorded something else. A key is one record.');
      }
      const latest = await client.query<RecordRow>(
        `SELECT ${COLUMNS} FROM pupil_consent WHERE student_id = $1 AND purpose = $2 ORDER BY ${NEWEST} LIMIT 1`,
        [studentId, body.purpose],
      );
      const current = latest.rows[0] ? view(latest.rows[0]) : undefined;
      return { replayed: true, record: view(row), current: stateFrom(body.purpose, current) };
    });
  }

  /**
   * Who gave or withdrew it. A named user must be this pupil's guardian; their
   * name and relationship come from the school's records unless the school
   * says otherwise. Anyone else is named in the request.
   */
  private async guardian(
    client: PoolClient,
    studentId: string,
    body: { guardianUserId?: string; givenByName?: string; relationship?: string },
  ): Promise<{ userId: string | null; name: string; relationship: string }> {
    let name = clean(body.givenByName);
    let relationship = clean(body.relationship);
    if (body.guardianUserId) {
      const { rows } = await client.query<{ full_name: string; relationship: string }>(
        `SELECT u.full_name, sg.relationship
           FROM student_guardian sg JOIN app_user u ON u.id = sg.user_id
          WHERE sg.student_id = $1 AND sg.user_id = $2`,
        [studentId, body.guardianUserId],
      );
      const linked = rows[0];
      if (!linked) {
        throw new UnprocessableEntityException('That person is not recorded as a guardian of this pupil.');
      }
      name ??= linked.full_name;
      relationship ??= linked.relationship;
    }
    if (!name || !relationship) {
      throw new UnprocessableEntityException(
        'Say who gave or withdrew consent: a guardianUserId, or givenByName and relationship.',
      );
    }
    return { userId: body.guardianUserId ?? null, name, relationship };
  }
}

/** Thrown inside the transaction when a twin request took the idempotency key first. */
class KeyTaken extends Error {
  constructor() {
    super('idempotency key taken');
  }
}

function clean(value: string | undefined | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function view(row: RecordRow): ConsentRecordView {
  return {
    id: row.id,
    studentId: row.student_id,
    branchId: row.branch_id,
    purpose: row.purpose,
    decision: row.decision,
    guardianUserId: row.guardian_user_id,
    givenByName: row.given_by_name,
    relationship: row.given_by_relationship,
    method: row.method,
    evidenceRef: row.evidence_ref,
    noticeVersion: row.notice_version,
    decidedAt: row.decided_at.toISOString(),
    note: row.note,
    recordedBy: row.recorded_by_label,
    recordedAt: row.recorded_at.toISOString(),
  };
}

function stateFrom(purpose: ConsentPurpose, latest: ConsentRecordView | undefined): ConsentPurposeState {
  return { purpose, state: latest?.decision ?? 'none', latest: latest ?? null };
}
