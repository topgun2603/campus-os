import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { ScopeService } from '../authz/scope.service';
import {
  COMPETENCIES,
  type AcknowledgeBody,
  type AppraisalListQuery,
  type AppraisalOptions,
  type AppraisalOptionsQuery,
  type Competency,
  type CycleDetail,
  type CycleList,
  type CycleStatus,
  type CycleSummary,
  type EvidenceItem,
  type EvidenceView,
  type FinaliseBody,
  type OpenCycle,
  type ScoreBody,
  type ScoreView,
  type SelfReview,
} from './appraisal.dto';

const NOT_FOUND = 'No such appraisal.';
const LOCKED = 'This appraisal is finalised and locked.';
const MARKS_DUE_DAYS = 7;

/** Where a figure comes from, said on the screen beside the figure. */
const SOURCES = {
  attendance_on_time:
    'attendance_mark: register sessions this teacher marked, synced by the end of the day after the register date',
  homework_set: 'homework: pieces of homework this teacher set in the period',
  homework_checked:
    'homework_submission: hand-ins to this teacher’s homework that have been marked or returned with feedback',
  marks_on_time: `exam_mark_sheet: mark sheets this teacher submitted within ${MARKS_DUE_DAYS} days of the exam ending, matched by the submitter’s account id; sheets with no recorded submitter are left out and counted as unattributed`,
} as const;

interface Reach {
  readonly everyone: boolean;
  readonly branchIds: readonly string[];
}

interface CycleRow {
  id: string;
  branch_id: string;
  staff_id: string;
  teacher_name: string;
  employee_no: string;
  teacher_user_id: string | null;
  appraiser_user_id: string;
  appraiser_name: string;
  title: string;
  period_start: string;
  period_end: string;
  status: CycleStatus;
  self_review: string | null;
  self_reviewed_at: Date | null;
  summary: string | null;
  overall_score: string | null;
  evidence: EvidenceView | null;
  finalised_at: Date | null;
  finalised_by_label: string | null;
  acknowledged_at: Date | null;
  acknowledgement: string | null;
  scored: string;
}

const CYCLE_SELECT = `
  SELECT c.id, c.branch_id, c.staff_id, s.full_name AS teacher_name, s.employee_no, s.user_id AS teacher_user_id,
         c.appraiser_user_id, ap.full_name AS appraiser_name, c.title,
         to_char(c.period_start, 'YYYY-MM-DD') AS period_start, to_char(c.period_end, 'YYYY-MM-DD') AS period_end,
         c.status, c.self_review, c.self_reviewed_at, c.summary, c.overall_score, c.evidence, c.finalised_at,
         c.finalised_by_label, c.acknowledged_at, c.acknowledgement,
         (SELECT count(*) FROM appraisal_score sc WHERE sc.tenant_id = c.tenant_id AND sc.cycle_id = c.id) AS scored
    FROM appraisal_cycle c
    JOIN staff s ON s.tenant_id = c.tenant_id AND s.id = c.staff_id
    JOIN app_user ap ON ap.tenant_id = c.tenant_id AND ap.id = c.appraiser_user_id`;

/** Who may see a cycle: $1 the caller, $2/$3 A reach (everyone, campuses), $4/$5 W reach. */
const VISIBLE = `(
  s.user_id = $1
  OR (c.appraiser_user_id = $1 AND ($4::boolean OR c.branch_id = ANY($5::uuid[])))
  OR ($2::boolean OR c.branch_id = ANY($3::uuid[]))
)`;

/**
 * Teacher appraisal (S4-API-08): a cycle per teacher, evidence computed from
 * the ERP, five competencies scored by the appraiser, the teacher's
 * self-review and acknowledgement, locked once finalised.
 *
 * **Sensitive HR data.** A cycle is visible to the teacher it is about, to the
 * appraiser it names while their appraisal W reaches the campus, and to a
 * whole-campus appraisal A grant. Everyone else gets 404, as for a cycle that
 * does not exist: a refusal would confirm there is one. Which of those a
 * person is comes from role_permission rows and role_grant reach, never a role
 * name.
 *
 * **A teacher cannot score themself,** nor finalise their own appraisal; the
 * database says so too (0137). **Evidence is computed** by this service from
 * attendance, homework and mark sheets, read-only, and frozen into the cycle
 * at finalise; no request body carries a figure. **No model scores anything.**
 * Every write is audited in its own transaction.
 */
@Injectable()
export class AppraisalService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  // ----------------------------------------------------------- reach

  /** Campuses where a grant carrying appraisal at `level` reaches the whole campus. */
  private async wholeCampus(tenantId: string, userId: string, level: 'W' | 'A'): Promise<Reach> {
    return this.scope.staffScope(tenantId, userId, { module: 'appraisal', level });
  }

  /** Campuses where the caller works under a grant carrying appraisal at `level`, narrowed or not. */
  private async anyCampus(tenantId: string, userId: string, level: 'W' | 'A'): Promise<Reach> {
    return this.scope.branchReach(tenantId, userId, { module: 'appraisal', level });
  }

  private async reaches(tenantId: string, userId: string) {
    const [a, w] = await Promise.all([
      this.wholeCampus(tenantId, userId, 'A'),
      this.anyCampus(tenantId, userId, 'W'),
    ]);
    return { a, w };
  }

  // ----------------------------------------------------------- reading

  async list(tenantId: string, userId: string, query: AppraisalListQuery): Promise<CycleList> {
    const { a, w } = await this.reaches(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<CycleRow>(
        `${CYCLE_SELECT}
          WHERE ${VISIBLE}
            AND ($6::uuid IS NULL OR c.branch_id = $6::uuid)
            AND ($7::text = 'all' OR c.status = $7::text)
          ORDER BY (c.status = 'finalised'), c.period_start DESC, lower(s.full_name), c.id`,
        [userId, a.everyone, a.branchIds, w.everyone, w.branchIds, query.branchId ?? null, query.status ?? 'all'],
      );
      return { items: rows.map((r) => summaryOf(r, userId)) };
    });
  }

  async options(tenantId: string, userId: string, query: AppraisalOptionsQuery): Promise<AppraisalOptions> {
    const a = await this.wholeCampus(tenantId, userId, 'A');
    return this.db.withTenant(tenantId, async (client) => {
      const { rows: teachers } = await client.query<{
        id: string;
        branch_id: string;
        full_name: string;
        employee_no: string;
        user_id: string | null;
      }>(
        `SELECT id, branch_id, full_name, employee_no, user_id
           FROM staff
          WHERE status = 'active' AND ($1::boolean OR branch_id = ANY($2::uuid[]))
            AND ($3::uuid IS NULL OR branch_id = $3::uuid)
            AND (category IS NULL OR lower(category) = 'teaching')
          ORDER BY lower(full_name), id LIMIT 500`,
        [a.everyone, a.branchIds, query.branchId ?? null],
      );
      // Logins that hold appraisal W or A through a live grant.
      const { rows: appraisers } = await client.query<{ user_id: string; full_name: string; branch_id: string | null }>(
        `SELECT DISTINCT u.id AS user_id, u.full_name, g.branch_id
           FROM role_grant g
           JOIN app_user u ON u.tenant_id = g.tenant_id AND u.id = g.user_id AND u.status = 'active'
           JOIN role_permission p ON p.role_id = g.role_id AND p.tenant_id = g.tenant_id
          WHERE p.module = 'appraisal' AND p.level IN ('W', 'A')
            AND g.valid_from <= now() AND (g.valid_until IS NULL OR g.valid_until > now())
            AND ($1::boolean OR g.branch_id IS NULL OR g.branch_id = ANY($2::uuid[]))
            AND ($3::uuid IS NULL OR g.branch_id IS NULL OR g.branch_id = $3::uuid)
          ORDER BY u.full_name, u.id LIMIT 200`,
        [a.everyone, a.branchIds, query.branchId ?? null],
      );
      return {
        teachers: teachers.map((t) => ({
          id: t.id,
          branchId: t.branch_id,
          name: t.full_name,
          employeeNo: t.employee_no,
          hasLogin: t.user_id !== null,
        })),
        appraisers: appraisers.map((p) => ({ userId: p.user_id, name: p.full_name, branchId: p.branch_id })),
      };
    });
  }

  async detail(tenantId: string, userId: string, cycleId: string): Promise<CycleDetail> {
    const { a, w } = await this.reaches(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const row = await this.visible(client, cycleId, userId, a, w);
      return this.detailOf(client, row, userId, a, w);
    });
  }

  // ----------------------------------------------------------- writing

  async open(tenantId: string, userId: string, body: OpenCycle): Promise<CycleDetail> {
    const title = body.title.trim();
    if (!title) throw new BadRequestException('A cycle needs a title.');
    if (body.periodEnd < body.periodStart) throw new BadRequestException('The period must end on or after it starts.');
    const label = actorLabel();
    const { a, w } = await this.reaches(tenantId, userId);

    return this.db.mutate(async (client, audit) => {
      const { rows: staff } = await client.query<{ id: string; branch_id: string; user_id: string | null; full_name: string }>(
        'SELECT id, branch_id, user_id, full_name FROM staff WHERE id = $1',
        [body.staffId],
      );
      const teacher = staff[0];
      // Another school's staff row, or a campus the caller does not reach, reads as not found.
      if (!teacher || !(a.everyone || a.branchIds.includes(teacher.branch_id))) {
        throw new NotFoundException('No such teacher at a campus you reach.');
      }
      if (teacher.user_id && teacher.user_id === body.appraiserUserId) {
        throw new ForbiddenException('A teacher cannot be their own appraiser.');
      }
      const { rows: able } = await client.query(
        `SELECT 1 FROM role_grant g
           JOIN role_permission p ON p.role_id = g.role_id AND p.tenant_id = g.tenant_id
          WHERE g.user_id = $1 AND p.module = 'appraisal' AND p.level IN ('W', 'A')
            AND g.valid_from <= now() AND (g.valid_until IS NULL OR g.valid_until > now())
            AND (g.branch_id IS NULL OR g.branch_id = $2)
          LIMIT 1`,
        [body.appraiserUserId, teacher.branch_id],
      );
      if (!able.length) throw new BadRequestException('The appraiser must hold appraisal W or A at the teacher’s campus.');

      let id: string;
      try {
        await client.query('SAVEPOINT open_cycle');
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO appraisal_cycle
             (tenant_id, branch_id, staff_id, appraiser_user_id, title, period_start, period_end, opened_by_label)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [tenantId, teacher.branch_id, teacher.id, body.appraiserUserId, title, body.periodStart, body.periodEnd, label],
        );
        id = (rows[0] as { id: string }).id;
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT open_cycle');
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException('This teacher already has an appraisal for that period.');
        }
        throw error;
      }
      audit({
        action: 'appraisal.opened',
        entityType: 'appraisal_cycle',
        entityId: id,
        branchId: teacher.branch_id,
        summary: `An appraisal cycle was opened for ${teacher.full_name}: ${title}`,
        after: { staffId: teacher.id, appraiserUserId: body.appraiserUserId, periodStart: body.periodStart, periodEnd: body.periodEnd },
      });
      const row = await this.visible(client, id, userId, a, w);
      return this.detailOf(client, row, userId, a, w);
    });
  }

  async selfReview(tenantId: string, userId: string, cycleId: string, body: SelfReview): Promise<CycleDetail> {
    const text = body.text.trim();
    if (!text) throw new BadRequestException('A self-review needs some text.');
    const { a, w } = await this.reaches(tenantId, userId);
    return this.db.mutate(async (client, audit) => {
      const row = await this.visible(client, cycleId, userId, a, w, true);
      if (row.teacher_user_id !== userId) throw new ForbiddenException('Only the teacher writes their own self-review.');
      if (row.status === 'finalised') throw new ConflictException(LOCKED);
      await client.query('UPDATE appraisal_cycle SET self_review = $2, self_reviewed_at = now() WHERE id = $1', [
        cycleId,
        text,
      ]);
      audit({
        action: 'appraisal.self_reviewed',
        entityType: 'appraisal_cycle',
        entityId: cycleId,
        branchId: row.branch_id,
        summary: `${row.teacher_name} wrote their self-review for ${row.title}`,
        before: { written: row.self_reviewed_at !== null },
        after: { written: true, characters: text.length },
      });
      return this.detailOf(client, await this.visible(client, cycleId, userId, a, w), userId, a, w);
    });
  }

  async score(
    tenantId: string,
    userId: string,
    cycleId: string,
    competency: Competency,
    body: ScoreBody,
  ): Promise<CycleDetail> {
    const label = actorLabel();
    const { a, w } = await this.reaches(tenantId, userId);
    return this.db.mutate(async (client, audit) => {
      const row = await this.visible(client, cycleId, userId, a, w, true);
      // The teacher is refused before anything else: nobody scores themself, finalised or not.
      if (row.teacher_user_id === userId) throw new ForbiddenException('A teacher cannot score themself.');
      if (row.appraiser_user_id !== userId || !(w.everyone || w.branchIds.includes(row.branch_id))) {
        throw new ForbiddenException('Only the named appraiser scores this appraisal.');
      }
      if (row.status === 'finalised') throw new ConflictException(LOCKED);
      const comment = body.comment?.trim() || null;
      const { rows: before } = await client.query<{ score: number }>(
        'SELECT score FROM appraisal_score WHERE cycle_id = $1 AND competency = $2',
        [cycleId, competency],
      );
      await client.query(
        `INSERT INTO appraisal_score (tenant_id, branch_id, cycle_id, competency, score, comment, scored_by_user_id, scored_by_label)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (tenant_id, cycle_id, competency)
         DO UPDATE SET score = EXCLUDED.score, comment = EXCLUDED.comment,
                       scored_by_user_id = EXCLUDED.scored_by_user_id, scored_by_label = EXCLUDED.scored_by_label`,
        [tenantId, row.branch_id, cycleId, competency, body.score, comment, userId, label],
      );
      // The comment is HR text and stays out of the audit trail; the number does not.
      audit({
        action: 'appraisal.scored',
        entityType: 'appraisal_cycle',
        entityId: cycleId,
        branchId: row.branch_id,
        summary: `${competency} was scored ${body.score} for ${row.teacher_name}`,
        before: before[0] ? { competency, score: before[0].score } : { competency, score: null },
        after: { competency, score: body.score },
      });
      return this.detailOf(client, await this.visible(client, cycleId, userId, a, w), userId, a, w);
    });
  }

  async finalise(tenantId: string, userId: string, cycleId: string, body: FinaliseBody): Promise<CycleDetail> {
    const summary = body.summary.trim();
    if (!summary) throw new BadRequestException('Finalising needs a summary.');
    const label = actorLabel();
    const { a, w } = await this.reaches(tenantId, userId);
    return this.db.mutate(async (client, audit) => {
      // The row is locked, so two finalises cannot both pass the status check.
      const row = await this.visible(client, cycleId, userId, a, w, true);
      if (row.teacher_user_id === userId) throw new ForbiddenException('A teacher cannot finalise their own appraisal.');
      const isAppraiser = row.appraiser_user_id === userId && (w.everyone || w.branchIds.includes(row.branch_id));
      const isChain = a.everyone || a.branchIds.includes(row.branch_id);
      if (!isAppraiser && !isChain) throw new ForbiddenException('Only the appraiser chain finalises an appraisal.');
      if (row.status === 'finalised') throw new ConflictException('This appraisal was already finalised.');

      const { rows: scores } = await client.query<{ score: number }>(
        'SELECT score FROM appraisal_score WHERE cycle_id = $1',
        [cycleId],
      );
      if (scores.length < COMPETENCIES.length) {
        throw new ConflictException('All five competencies must be scored before an appraisal is finalised.');
      }
      const overall = Math.round((scores.reduce((sum, s) => sum + s.score, 0) / scores.length) * 100) / 100;
      const evidence = await this.computeEvidence(client, row);
      await client.query(
        `UPDATE appraisal_cycle
            SET status = 'finalised', summary = $2, overall_score = $3, evidence = $4::jsonb,
                finalised_at = now(), finalised_by_label = $5
          WHERE id = $1`,
        [cycleId, summary, overall, JSON.stringify({ ...evidence, frozen: true }), label],
      );
      audit({
        action: 'appraisal.finalised',
        entityType: 'appraisal_cycle',
        entityId: cycleId,
        branchId: row.branch_id,
        summary: `The appraisal of ${row.teacher_name} was finalised: ${row.title}`,
        before: { status: 'open' },
        after: { status: 'finalised', overallScore: overall },
      });
      return this.detailOf(client, await this.visible(client, cycleId, userId, a, w), userId, a, w);
    });
  }

  async acknowledge(tenantId: string, userId: string, cycleId: string, body: AcknowledgeBody): Promise<CycleDetail> {
    const note = body.note?.trim() || null;
    const { a, w } = await this.reaches(tenantId, userId);
    return this.db.mutate(async (client, audit) => {
      const row = await this.visible(client, cycleId, userId, a, w, true);
      if (row.teacher_user_id !== userId) throw new ForbiddenException('Only the teacher acknowledges their own appraisal.');
      if (row.status !== 'finalised') throw new ConflictException('There is nothing to acknowledge until it is finalised.');
      if (row.acknowledged_at) throw new ConflictException('You have already acknowledged this appraisal.');
      await client.query('UPDATE appraisal_cycle SET acknowledged_at = now(), acknowledgement = $2 WHERE id = $1', [
        cycleId,
        note,
      ]);
      audit({
        action: 'appraisal.acknowledged',
        entityType: 'appraisal_cycle',
        entityId: cycleId,
        branchId: row.branch_id,
        summary: `${row.teacher_name} acknowledged their appraisal: ${row.title}`,
        before: { acknowledged: false },
        after: { acknowledged: true },
      });
      return this.detailOf(client, await this.visible(client, cycleId, userId, a, w), userId, a, w);
    });
  }

  // ---------------------------------------------------------- internals

  /** The cycle if the caller may see it; otherwise 404, as for one that does not exist. */
  private async visible(
    client: PoolClient,
    cycleId: string,
    userId: string,
    a: Reach,
    w: Reach,
    lock = false,
  ): Promise<CycleRow> {
    const { rows } = await client.query<CycleRow>(
      `${CYCLE_SELECT} WHERE c.id = $6 AND ${VISIBLE} ${lock ? 'FOR UPDATE OF c' : ''}`,
      [userId, a.everyone, a.branchIds, w.everyone, w.branchIds, cycleId],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException(NOT_FOUND);
    return row;
  }

  private async detailOf(client: PoolClient, row: CycleRow, userId: string, a: Reach, w: Reach): Promise<CycleDetail> {
    const { rows: scoreRows } = await client.query<{
      competency: Competency;
      score: number;
      comment: string | null;
      scored_by_label: string;
      updated_at: Date;
    }>('SELECT competency, score, comment, scored_by_label, updated_at FROM appraisal_score WHERE cycle_id = $1', [row.id]);
    const order = (c: Competency) => COMPETENCIES.indexOf(c);
    const scores: ScoreView[] = scoreRows
      .sort((x, y) => order(x.competency) - order(y.competency))
      .map((s) => ({
        competency: s.competency,
        score: s.score,
        comment: s.comment,
        scoredBy: s.scored_by_label,
        scoredAt: s.updated_at.toISOString(),
      }));

    const frozen = row.status === 'finalised' && row.evidence;
    const evidence = frozen ? ({ ...row.evidence, frozen: true } as EvidenceView) : await this.computeEvidence(client, row);

    const isTeacher = row.teacher_user_id === userId;
    const isAppraiser = row.appraiser_user_id === userId && (w.everyone || w.branchIds.includes(row.branch_id));
    const isChain = a.everyone || a.branchIds.includes(row.branch_id);
    const open = row.status === 'open';
    return {
      ...summaryOf(row, userId),
      selfReview: row.self_review,
      selfReviewedAt: row.self_reviewed_at?.toISOString() ?? null,
      summary: row.summary,
      finalisedAt: row.finalised_at?.toISOString() ?? null,
      finalisedBy: row.finalised_by_label,
      acknowledgedAt: row.acknowledged_at?.toISOString() ?? null,
      acknowledgement: row.acknowledgement,
      scores,
      evidence,
      canSelfReview: isTeacher && open,
      canScore: !isTeacher && isAppraiser && open,
      canFinalise: !isTeacher && (isAppraiser || isChain) && open && scores.length === COMPETENCIES.length,
      canAcknowledge: isTeacher && !open && !row.acknowledged_at,
    };
  }

  /**
   * The evidence, computed from the ERP and read-only. A teacher with no login
   * cannot be attributed anything, and says so rather than showing zeros as if
   * they were findings.
   */
  private async computeEvidence(client: PoolClient, row: CycleRow): Promise<EvidenceView> {
    const computedAt = new Date().toISOString();
    const empty = (key: EvidenceItem['key']): EvidenceItem => ({ key, count: 0, of: 0, source: SOURCES[key] });
    if (!row.teacher_user_id) {
      return {
        items: (['attendance_on_time', 'homework_set', 'homework_checked', 'marks_on_time'] as const).map(empty),
        linked: false,
        computedAt,
        frozen: false,
      };
    }
    const user = row.teacher_user_id;
    const { period_start: from, period_end: to } = row;

    const { rows: att } = await client.query<{ total: string; on_time: string }>(
      `SELECT count(*) AS total,
              count(*) FILTER (
                WHERE first_sync <= ((attendance_date + 2)::timestamp AT TIME ZONE 'Asia/Kolkata')
              ) AS on_time
         FROM (SELECT attendance_date, period_id, min(synced_at) AS first_sync
                 FROM attendance_mark
                WHERE marked_by_user_id = $1 AND source = 'teacher' AND attendance_date BETWEEN $2 AND $3
                GROUP BY attendance_date, period_id) sessions`,
      [user, from, to],
    );
    const { rows: set } = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM homework
        WHERE set_by_user_id = $1 AND (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3`,
      [user, from, to],
    );
    const { rows: checked } = await client.query<{ total: string; done: string }>(
      `SELECT count(*) AS total, count(*) FILTER (WHERE sub.state <> 'submitted') AS done
         FROM homework h
         JOIN homework_submission sub ON sub.tenant_id = h.tenant_id AND sub.homework_id = h.id
        WHERE h.set_by_user_id = $1 AND (h.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3`,
      [user, from, to],
    );
    const { rows: marks } = await client.query<{ total: string; on_time: string }>(
      `SELECT count(*) AS total,
              count(*) FILTER (
                WHERE ms.submitted_at <= ((e.ends_on + ${MARKS_DUE_DAYS + 1})::timestamp AT TIME ZONE 'Asia/Kolkata')
              ) AS on_time
         FROM exam_mark_sheet ms
         JOIN exam_paper p ON p.tenant_id = ms.tenant_id AND p.id = ms.paper_id
         JOIN exam e ON e.tenant_id = p.tenant_id AND e.id = p.exam_id
        WHERE ms.submitted_at IS NOT NULL AND ms.submitted_by_user_id = $1
          AND e.ends_on BETWEEN $2 AND $3`,
      [user, from, to],
    );

    // Sheets that carry this teacher's name but no recorded submitter: possibly
    // theirs, left out rather than guessed at, and shown so the gap is visible.
    const { rows: unattributed } = await client.query<{ n: string }>(
      `SELECT count(*) AS n
         FROM exam_mark_sheet ms
         JOIN exam_paper p ON p.tenant_id = ms.tenant_id AND p.id = ms.paper_id
         JOIN exam e ON e.tenant_id = p.tenant_id AND e.id = p.exam_id
         JOIN app_user u ON u.tenant_id = ms.tenant_id AND u.id = $1
        WHERE ms.submitted_at IS NOT NULL AND ms.submitted_by_user_id IS NULL
          AND ms.submitted_by_label = u.full_name
          AND e.ends_on BETWEEN $2 AND $3`,
      [user, from, to],
    );

    const n = (v: string | undefined) => Number(v ?? 0);
    return {
      items: [
        { key: 'attendance_on_time', count: n(att[0]?.on_time), of: n(att[0]?.total), source: SOURCES.attendance_on_time },
        { key: 'homework_set', count: n(set[0]?.n), of: n(set[0]?.n), source: SOURCES.homework_set },
        { key: 'homework_checked', count: n(checked[0]?.done), of: n(checked[0]?.total), source: SOURCES.homework_checked },
        {
          key: 'marks_on_time',
          count: n(marks[0]?.on_time),
          of: n(marks[0]?.total),
          source: SOURCES.marks_on_time,
          unattributed: n(unattributed[0]?.n),
        },
      ],
      linked: true,
      computedAt,
      frozen: false,
    };
  }
}

function summaryOf(r: CycleRow, userId: string): CycleSummary {
  return {
    id: r.id,
    branchId: r.branch_id,
    staffId: r.staff_id,
    teacherName: r.teacher_name,
    employeeNo: r.employee_no,
    title: r.title,
    periodStart: r.period_start,
    periodEnd: r.period_end,
    status: r.status,
    appraiserName: r.appraiser_name,
    scored: Number(r.scored),
    overallScore: r.overall_score === null ? null : Number(r.overall_score),
    selfReviewed: r.self_reviewed_at !== null,
    acknowledged: r.acknowledged_at !== null,
    isMine: r.teacher_user_id === userId,
  };
}

function actorLabel(): string {
  const context = currentContext();
  const label = context?.actorLabel ?? context?.userId;
  if (!label) throw new ForbiddenException('Not permitted.');
  return label;
}
