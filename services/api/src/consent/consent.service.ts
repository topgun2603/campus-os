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
  type ConsentBulkRecorded,
  type ConsentBulkSkipped,
  type ConsentDecision,
  type ConsentGapPage,
  type ConsentGapQuery,
  type ConsentPurpose,
  type ConsentPurposeState,
  type ConsentRecorded,
  type ConsentRecordView,
  type ConsentRegisterPage,
  type ConsentRegisterQuery,
  type ConsentState,
  type PupilConsent,
  type RecordConsentBulkGrant,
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
  ai_performance_analysis: 'an AI reading of their progress',
};

/**
 * The guardian a bulk grant names, as a LATERAL over pupil alias `p`: the
 * primary one, or the only one. Several and none primary is nobody - the
 * school says which of them signed, one pupil at a time.
 */
const GUARDIAN_ON_FILE = `
  SELECT sg.user_id, u.full_name, sg.relationship
    FROM student_guardian sg JOIN app_user u ON u.id = sg.user_id
   WHERE sg.student_id = p.id
     AND (sg.is_primary OR (SELECT count(*) FROM student_guardian x WHERE x.student_id = p.id) = 1)
   ORDER BY sg.is_primary DESC
   LIMIT 1`;

/** The latest record of each pupil `alias` for the purpose at `$n`, as a LATERAL. */
const latestFor = (alias: string, purposeAt: number) => `
  SELECT pc.decision, pc.decided_at FROM pupil_consent pc
   WHERE pc.student_id = ${alias}.id AND pc.purpose = $${purposeAt}
   ORDER BY pc.decided_at DESC, pc.recorded_at DESC, pc.id DESC
   LIMIT 1`;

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

  /**
   * Every enrolled pupil in the caller's reach and where they stand on one
   * purpose: the register a school of a thousand pupils works through. Search,
   * section and state narrow the page; the state counts ignore the state
   * filter, and the section list ignores search and section, so both stay a
   * map of the whole school while the page is a slice of it.
   */
  async register(tenantId: string, userId: string, query: ConsentRegisterQuery): Promise<ConsentRegisterPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;
    const reach = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(reach, userId, 's');
    const params: unknown[] = [...filter.params, query.purpose];
    const base: string[] = [filter.sql, "s.status = 'enrolled'"];
    if (query.branchId) {
      params.push(query.branchId);
      base.push(`s.branch_id = $${params.length}`);
    }
    const pupils = `
      WITH p AS (
        SELECT s.id, s.admission_no, s.full_name, s.section_id, c.name AS class_name, sec.name AS section_name,
               c.ordinal, cur.decision, cur.decided_at
          FROM student s
          LEFT JOIN section sec ON sec.id = s.section_id
          LEFT JOIN class c ON c.id = sec.class_id
          LEFT JOIN LATERAL (${latestFor('s', filter.params.length + 1)}) cur ON true
         WHERE ${base.join(' AND ')}
      )`;

    // Search and section: the counts and the page.
    const narrowParams = [...params];
    const narrow: string[] = [];
    const q = query.q?.trim();
    if (q) {
      narrowParams.push(`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      narrow.push(`(p.full_name ILIKE $${narrowParams.length} OR p.admission_no ILIKE $${narrowParams.length})`);
    }
    if (query.sectionId) {
      narrowParams.push(query.sectionId);
      narrow.push(`p.section_id = $${narrowParams.length}`);
    }
    // And the state: the page alone.
    const pageParams = [...narrowParams];
    const paged = [...narrow];
    if (query.state === 'granted' || query.state === 'withdrawn') {
      pageParams.push(query.state);
      paged.push(`p.decision = $${pageParams.length}`);
    } else if (query.state === 'none') {
      paged.push('p.decision IS NULL');
    } else if (query.state === 'missing') {
      paged.push("p.decision IS DISTINCT FROM 'granted'");
    }
    pageParams.push(pageSize, (page - 1) * pageSize);
    const where = (clauses: string[]) => (clauses.length ? `WHERE ${clauses.join(' AND ')}` : '');

    return this.db.withTenant(tenantId, async (client) => {
      const sections = await client.query<{
        section_id: string | null;
        class_name: string | null;
        section_name: string | null;
        pupils: string;
        missing: string;
      }>(
        `${pupils}
         SELECT section_id, class_name, section_name, count(*) AS pupils,
                count(*) FILTER (WHERE decision IS DISTINCT FROM 'granted') AS missing
           FROM p
          GROUP BY section_id, class_name, section_name, ordinal
          ORDER BY ordinal NULLS LAST, class_name NULLS LAST, section_name NULLS LAST`,
        params,
      );
      const counts = await client.query<{ granted: string; withdrawn: string; none: string }>(
        `${pupils}
         SELECT count(*) FILTER (WHERE decision = 'granted') AS granted,
                count(*) FILTER (WHERE decision = 'withdrawn') AS withdrawn,
                count(*) FILTER (WHERE decision IS NULL) AS none
           FROM p ${where(narrow)}`,
        narrowParams,
      );
      const { rows } = await client.query<{
        id: string;
        admission_no: string;
        full_name: string;
        section_id: string | null;
        class_name: string | null;
        section_name: string | null;
        decision: ConsentDecision | null;
        decided_at: Date | null;
        guardian_name: string | null;
        guardian_relationship: string | null;
        total: string;
      }>(
        `${pupils}
         SELECT p.id, p.admission_no, p.full_name, p.section_id, p.class_name, p.section_name, p.decision,
                p.decided_at, g.full_name AS guardian_name, g.relationship AS guardian_relationship,
                count(*) OVER () AS total
           FROM p
           LEFT JOIN LATERAL (${GUARDIAN_ON_FILE}) g ON true
           ${where(paged)}
          ORDER BY p.ordinal NULLS LAST, p.class_name NULLS LAST, p.section_name NULLS LAST, p.full_name, p.id
          LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`,
        pageParams,
      );
      const tally = counts.rows[0];
      return {
        purpose: query.purpose,
        items: rows.map((r) => ({
          studentId: r.id,
          admissionNo: r.admission_no,
          fullName: r.full_name,
          sectionId: r.section_id,
          className: r.class_name,
          sectionName: r.section_name,
          state: r.decision ?? 'none',
          since: r.decided_at ? r.decided_at.toISOString() : null,
          guardianName: r.guardian_name,
          guardianRelationship: r.guardian_relationship,
        })),
        page,
        pageSize,
        total: Number(rows[0]?.total ?? 0),
        counts: {
          granted: Number(tally?.granted ?? 0),
          withdrawn: Number(tally?.withdrawn ?? 0),
          none: Number(tally?.none ?? 0),
        },
        sections: sections.rows.map((r) => ({
          sectionId: r.section_id,
          label: [r.class_name, r.section_name].filter(Boolean).join(' ') || 'No section',
          pupils: Number(r.pupils),
          missing: Number(r.missing),
        })),
      };
    });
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

  /**
   * One set of evidence recorded for many pupils: the signed forms of a class,
   * collected together (owner, 2026-11-13). Each pupil gets a record of their
   * own naming their guardian on file, and an audit event of their own, in one
   * transaction. A pupil it cannot honestly record is skipped and named: not
   * in reach, consent already in force, no single guardian on file, or a later
   * record on file. Replay-safe: each record is keyed by the submit's key and
   * the pupil.
   */
  async bulkGrant(tenantId: string, userId: string, body: RecordConsentBulkGrant): Promise<ConsentBulkRecorded> {
    const context = currentContext();
    if (context?.impersonatedBy) {
      throw new ForbiddenException(
        'A support session cannot record consent. Consent evidence is the school’s, recorded by a named person of it.',
      );
    }
    const label = context?.actorLabel ?? userId;
    const decidedAt = new Date(body.decidedAt);
    if (decidedAt.getTime() > Date.now() + SKEW_MS) {
      throw new UnprocessableEntityException('Consent cannot be recorded as given in the future.');
    }
    const keyOf = (studentId: string) => `${body.idempotencyKey}:${studentId}`;
    const reach = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(reach, userId, 'p');

    const outcome: ConsentBulkRecorded = { recorded: 0, replayed: 0, skipped: [] };
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows: earlier } = await client.query<{
          student_id: string;
          purpose: ConsentPurpose;
          decision: ConsentDecision;
        }>(
          'SELECT student_id, purpose, decision FROM pupil_consent WHERE recorded_by_user_id = $1 AND idempotency_key = ANY($2)',
          [userId, body.studentIds.map(keyOf)],
        );
        if (earlier.some((r) => r.purpose !== body.purpose || r.decision !== 'granted')) {
          throw new ConflictException('That idempotency key already recorded something else. A key is one submit.');
        }
        const done = new Set(earlier.map((r) => r.student_id));

        const params: unknown[] = [...filter.params, body.purpose, body.studentIds];
        const { rows: pupils } = await client.query<{
          id: string;
          branch_id: string;
          full_name: string;
          decision: ConsentDecision | null;
          decided_at: Date | null;
          guardian_id: string | null;
          guardian_name: string | null;
          relationship: string | null;
        }>(
          `SELECT p.id, p.branch_id, p.full_name, cur.decision, cur.decided_at,
                  g.user_id AS guardian_id, g.full_name AS guardian_name, g.relationship
             FROM student p
             LEFT JOIN LATERAL (${latestFor('p', params.length - 1)}) cur ON true
             LEFT JOIN LATERAL (${GUARDIAN_ON_FILE}) g ON true
            WHERE p.id = ANY($${params.length}::uuid[]) AND p.status = 'enrolled' AND ${filter.sql}
              FOR SHARE OF p`,
          params,
        );
        const found = new Map(pupils.map((p) => [p.id, p]));

        for (const studentId of body.studentIds) {
          if (done.has(studentId)) {
            outcome.replayed += 1;
            continue;
          }
          const pupil = found.get(studentId);
          const skip = (reason: ConsentBulkSkipped['reason']) =>
            outcome.skipped.push({ studentId, fullName: pupil?.full_name ?? null, reason });
          if (!pupil) {
            skip('not_found');
            continue;
          }
          if (pupil.decision === 'granted') {
            skip('already_granted');
            continue;
          }
          if (!pupil.guardian_name || !pupil.relationship) {
            skip('no_guardian');
            continue;
          }
          if (pupil.decided_at && pupil.decided_at > decidedAt) {
            skip('later_record');
            continue;
          }
          const { rows } = await client.query<RecordRow>(
            `INSERT INTO pupil_consent
               (tenant_id, branch_id, student_id, purpose, decision, guardian_user_id, given_by_name,
                given_by_relationship, method, evidence_ref, notice_version, decided_at, note,
                recorded_by_user_id, recorded_by_label, idempotency_key)
             VALUES ($1, $2, $3, $4, 'granted', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
             ON CONFLICT (tenant_id, recorded_by_user_id, idempotency_key) DO NOTHING
             RETURNING ${COLUMNS}`,
            [
              tenantId,
              pupil.branch_id,
              studentId,
              body.purpose,
              pupil.guardian_id,
              pupil.guardian_name,
              pupil.relationship,
              body.method,
              clean(body.evidenceRef),
              clean(body.noticeVersion),
              decidedAt,
              clean(body.note),
              userId,
              label,
              keyOf(studentId),
            ],
          );
          const row = rows[0];
          // A twin submit recorded this pupil first.
          if (!row) {
            outcome.replayed += 1;
            continue;
          }
          const record = view(row);
          outcome.recorded += 1;
          audit({
            action: 'consent.granted',
            entityType: 'pupil_consent',
            entityId: record.id,
            branchId: record.branchId,
            summary: `${record.givenByName} (${record.relationship}) consented to ${PURPOSE_WORDS[record.purpose]} for ${pupil.full_name}, recorded with others`,
            reason: record.note ?? undefined,
            before: { state: pupil.decision ?? 'none' },
            after: {
              studentId,
              purpose: record.purpose,
              state: 'granted',
              method: record.method,
              evidenceRef: record.evidenceRef,
              noticeVersion: record.noticeVersion,
              decidedAt: record.decidedAt,
              bulk: body.idempotencyKey,
            },
          });
        }
        if (outcome.recorded === 0) throw new NothingRecorded();
        return outcome;
      });
    } catch (error) {
      if (error instanceof NothingRecorded) return outcome;
      const e = error as { code?: string; message?: string; constraint?: string };
      // 0133's ordering trigger, when a record dated later lands between our read and our write.
      if (e.code === '23514' && !e.constraint && e.message?.includes('cannot be dated before')) {
        throw new ConflictException(
          'A later consent record arrived for one of these pupils while this was being recorded. Nothing was recorded; try again.',
        );
      }
      throw error;
    }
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

/** Thrown inside a bulk grant that wrote nothing, so the transaction leaves without an audit event. */
class NothingRecorded extends Error {
  constructor() {
    super('nothing recorded');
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
