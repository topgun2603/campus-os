import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import { actorLabel, NOT_PERMITTED_EXAM, translated } from './paper-context';
import { EXAM_SELECT, PAPER_SELECT, toExam, toPaper } from './exams.service';
import type { ExamDbRow, PaperDbRow } from './exams.service';
import type {
  ChangeDateSheet,
  CreateExamPlan,
  DateSheet,
  DateSheetChange,
  DateSheetRow,
  ExamPlanClass,
  ExamPlanQuery,
  ExamPlanView,
} from './exam-plans.dto';
import type { PaperSummary } from './exams.dto';

interface PlanRow {
  id: string;
  name: string;
  kind: string;
  academic_year: string;
  branch_id: string;
  term_id: string | null;
  term_name: string | null;
  starts_on: string;
  ends_on: string;
  created_by_label: string;
}

const PLAN_SELECT = `
  SELECT p.id, p.name, p.kind, p.academic_year, p.branch_id, p.term_id, t.name AS term_name,
         p.starts_on::text, p.ends_on::text, p.created_by_label
    FROM exam_plan p LEFT JOIN academic_term t ON t.id = p.term_id`;

/**
 * The exam planner (S4-API-105, ADR-0034): one exam across many classes, and
 * each class's date sheet.
 *
 * It writes the tables the Studio writes - exam, exam_paper - so everything
 * downstream (mark sheets, sign-off, results, the parent app) reads a planned
 * exam exactly as it reads one made in the Studio. What it adds is the plan
 * that groups them and the marks-only paper: a paper set outside the system,
 * whose maximum and day are what is signed off.
 *
 * Planning is exams_grading A through a grant that reaches a campus whole (the
 * controller's `unscoped`): an exam coordinator's job, not a subject HOD's.
 * The campus of every class named is checked against the caller's reach here,
 * because the guard reads one row id and a plan names many.
 */
@Injectable()
export class ExamPlansService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  // ---------------------------------------------------------------- plans

  async list(tenantId: string, userId: string, query: ExamPlanQuery): Promise<ExamPlanView[]> {
    const reach = await this.scope.branchReach(tenantId, userId);
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (!reach.everyone) {
      params.push(reach.branchIds);
      clauses.push(`p.branch_id = ANY($${params.length}::uuid[])`);
    }
    for (const [column, value] of [
      ['p.academic_year', query.academicYear],
      ['p.term_id', query.termId],
      ['p.branch_id', query.branchId],
    ] as const) {
      if (!value) continue;
      params.push(value);
      clauses.push(`${column} = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<PlanRow>(
        `${PLAN_SELECT} ${where} ORDER BY p.starts_on DESC, p.name`,
        params,
      );
      return this.views(client, rows);
    });
  }

  async create(tenantId: string, userId: string, body: CreateExamPlan): Promise<ExamPlanView> {
    const reach = await this.scope.branchReach(tenantId, userId);

    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const branchId = body.branchId ?? (await firstBranch(client));
        if (!branchId) throw new NotFoundException('This school has no campus to plan an exam at.');
        if (!reach.everyone && !reach.branchIds.includes(branchId)) {
          throw new ForbiddenException('Not permitted to plan exams at this campus.');
        }

        if (body.endsOn < body.startsOn) {
          throw new UnprocessableEntityException('An exam ends on or after the day it starts.');
        }
        const first = Number(body.academicYear.slice(0, 4));
        if (body.startsOn < `${first}-04-01` || body.endsOn > `${first + 1}-03-31`) {
          throw new UnprocessableEntityException(
            `An exam of ${body.academicYear} falls between ${first}-04-01 and ${first + 1}-03-31.`,
          );
        }
        const totalMarks = body.totalMarks ?? 100;
        const durationMinutes = body.durationMinutes ?? 180;
        if (body.passMarks !== undefined && body.passMarks > totalMarks) {
          throw new UnprocessableEntityException(
            `A pass mark of ${body.passMarks} is more than the paper’s ${totalMarks}.`,
          );
        }

        let termName: string | null = null;
        if (body.termId) {
          const { rows } = await client.query<{ name: string; branch_id: string; academic_year: string }>(
            'SELECT name, branch_id, academic_year FROM academic_term WHERE id = $1',
            [body.termId],
          );
          const term = rows[0];
          if (!term || term.branch_id !== branchId || term.academic_year !== body.academicYear) {
            throw new UnprocessableEntityException(
              `No such term at this campus in ${body.academicYear}.`,
            );
          }
          termName = term.name;
        }

        const classIds = [...new Set(body.classIds)];
        const { rows: classes } = await client.query<{
          id: string;
          name: string;
          branch_id: string;
          academic_year: string;
          active: boolean;
        }>(
          `SELECT id, name, branch_id, academic_year, active FROM class
            WHERE id = ANY($1::uuid[]) ORDER BY ordinal, name`,
          [classIds],
        );
        const usable = classes.filter(
          (c) => c.branch_id === branchId && c.academic_year === body.academicYear && c.active,
        );
        if (usable.length !== classIds.length) {
          throw new UnprocessableEntityException(
            `Every class has to be a current class of this campus in ${body.academicYear}.`,
          );
        }

        const { rows: subjects } = await client.query<{ class_id: string; subject_id: string }>(
          `SELECT cs.class_id, cs.subject_id
             FROM class_subject cs JOIN subject s ON s.id = cs.subject_id
            WHERE cs.class_id = ANY($1::uuid[]) AND s.active
            ORDER BY s.ordinal, s.name`,
          [classIds],
        );
        const bare = usable.filter((c) => !subjects.some((s) => s.class_id === c.id));
        if (bare.length) {
          throw new UnprocessableEntityException(
            `${names(bare)} ${bare.length === 1 ? 'takes' : 'take'} no subjects yet. ` +
              'Tick their subjects in Academic settings first.',
          );
        }

        const { rows: taken } = await client.query<{ name: string }>(
          `SELECT c.name FROM exam e JOIN class c ON c.id = e.class_id
            WHERE e.class_id = ANY($1::uuid[]) AND e.academic_year = $2
              AND lower(btrim(e.name)) = lower($3)
            ORDER BY c.ordinal`,
          [classIds, body.academicYear, body.name],
        );
        if (taken.length) {
          throw new ConflictException(
            `${names(taken)} already ${taken.length === 1 ? 'has' : 'have'} an exam called ` +
              `${body.name} in ${body.academicYear}.`,
          );
        }

        const label = actorLabel();
        const { rows: planned } = await client.query<{ id: string }>(
          `INSERT INTO exam_plan
             (tenant_id, branch_id, academic_year, term_id, name, kind, starts_on, ends_on, created_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT ON CONSTRAINT exam_plan_unique_per_year DO NOTHING
           RETURNING id`,
          [branchId, body.academicYear, body.termId ?? null, body.name, body.kind, body.startsOn, body.endsOn, label],
        );
        const planId = planned[0]?.id;
        if (!planId) {
          throw new ConflictException(
            `This campus already has an exam plan called ${body.name} in ${body.academicYear}.`,
          );
        }

        for (const cls of usable) {
          const { rows: exams } = await client.query<{ id: string }>(
            `INSERT INTO exam
               (tenant_id, class_id, academic_year, term_label, name, starts_on, ends_on, plan_id, kind, term_id)
             VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING id`,
            [cls.id, body.academicYear, termName, body.name, body.startsOn, body.endsOn, planId, body.kind, body.termId ?? null],
          );
          const examId = exams[0]!.id;
          const mine = subjects.filter((s) => s.class_id === cls.id).map((s) => s.subject_id);
          await client.query(
            `INSERT INTO exam_paper
               (tenant_id, exam_id, subject_id, total_marks, duration_minutes, pass_marks, source, drafted_by_label)
             SELECT app_current_tenant_id(), $1, s, $2, $3, $4, 'marks_only', $5
               FROM unnest($6::uuid[]) AS s`,
            [examId, totalMarks, durationMinutes, body.passMarks ?? null, label, mine],
          );
          audit({
            action: 'exam.created',
            entityType: 'exam',
            entityId: examId,
            branchId,
            summary: `${body.name} for ${cls.name}, ${body.startsOn} to ${body.endsOn}: ${mine.length} papers`,
            after: { planId, classId: cls.id, kind: body.kind, termId: body.termId ?? null, papers: mine.length },
          });
        }

        const plan = await this.planRow(client, planId);
        audit({
          action: 'exam_plan.created',
          entityType: 'exam_plan',
          entityId: planId,
          branchId,
          summary: `${body.name} (${body.kind}) for ${names(usable)}, ${body.startsOn} to ${body.endsOn}`,
          after: {
            name: body.name,
            kind: body.kind,
            academicYear: body.academicYear,
            termId: body.termId ?? null,
            startsOn: body.startsOn,
            endsOn: body.endsOn,
            classIds: usable.map((c) => c.id),
            totalMarks,
            durationMinutes,
            passMarks: body.passMarks ?? null,
          },
        });
        const [view] = await this.views(client, [plan]);
        return view!;
      }),
    );
  }

  // ----------------------------------------------------------- date sheet

  async dateSheet(tenantId: string, examId: string): Promise<DateSheet> {
    return this.db.withTenant(tenantId, (client) => this.sheet(client, examId));
  }

  /**
   * Changes rows of one class's date sheet, all or nothing.
   *
   * A paper's maximum and duration change only while it is a draft: once
   * signed off they are sealed (0033), and a different maximum is a new
   * version. Its day, time and pass mark change until a mark sheet on it is
   * submitted - an exam moved by a holiday is the same paper on another day,
   * but a sitting cannot move under marks a teacher has handed in.
   */
  async changeDateSheet(examId: string, body: ChangeDateSheet): Promise<DateSheet> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const exam = await this.examRow(client, examId);
        const ids = body.rows.map((r) => r.paperId);
        if (new Set(ids).size !== ids.length) {
          throw new UnprocessableEntityException('The change names the same paper twice.');
        }

        const { rows: papers } = await client.query<PaperDbRow>(
          `${PAPER_SELECT} WHERE p.id = ANY($1::uuid[]) AND p.exam_id = $2 FOR UPDATE OF p`,
          [ids, examId],
        );
        const byId = new Map(papers.map((p) => [p.id, toPaper(p)]));

        for (const change of body.rows) {
          const paper = byId.get(change.paperId);
          if (!paper || paper.status === 'withdrawn') {
            throw new UnprocessableEntityException('A paper in the change is not on this date sheet.');
          }

          if (change.drop) {
            await this.drop(client, paper, exam.branchId, audit);
            continue;
          }

          const next = nextRow(paper, change, exam);
          await client.query(
            `UPDATE exam_paper
                SET sits_on = $2::date, starts_at = $3::time, pass_marks = $4,
                    total_marks = $5, duration_minutes = $6
              WHERE id = $1`,
            [paper.id, next.sitsOn, next.startsAt, next.passMarks, next.totalMarks, next.durationMinutes],
          );
          audit({
            action: 'exam_paper.date_sheet_changed',
            entityType: 'exam_paper',
            entityId: paper.id,
            branchId: exam.branchId,
            summary: `${paper.subjectName} for ${exam.name}, ${exam.className}`,
            before: {
              sitsOn: paper.sitsOn,
              startsAt: paper.startsAt,
              passMarks: paper.passMarks,
              totalMarks: paper.totalMarks,
              durationMinutes: paper.durationMinutes,
            },
            after: next,
          });
        }

        return this.sheet(client, examId);
      }),
    );
  }

  /**
   * Publishes the date sheet: every draft marks-only paper of the exam is
   * signed off by the caller, on its maximum and its day, and sealed until the
   * exam ends. Signed off, a paper takes marks (0038).
   *
   * The caller holds exams_grading A across the campus, which is the
   * approval: there are no questions for an HOD to read, and what is approved
   * - the maximum, the day - is the coordinator's. Studio papers are left to
   * their own review. Every draft has to have a day first, so a published
   * date sheet has no gaps.
   */
  async publishDateSheet(examId: string): Promise<DateSheet> {
    return translated(() =>
      this.db.mutate(async (client, audit) => {
        const exam = await this.examRow(client, examId);
        const { rows } = await client.query<PaperDbRow>(
          `${PAPER_SELECT}
            WHERE p.exam_id = $1 AND p.source = 'marks_only' AND p.status = 'draft'
            ORDER BY sub.ordinal, sub.name
            FOR UPDATE OF p`,
          [examId],
        );
        const waiting = rows.map(toPaper);
        // An optional subject's paper with no day is not held (S4-API-120): it
        // stays a draft, owes no marks, and is published if it is given a day.
        const optional = await optionalSubjects(client, waiting.map((p) => p.subjectId));
        const notHeld = waiting.filter((p) => !p.sitsOn && optional.has(p.subjectId));
        const drafts = waiting.filter((p) => !notHeld.includes(p));
        if (!drafts.length) {
          throw new ConflictException(
            notHeld.length
              ? `Only ${notHeld.map((p) => p.subjectName).join(', ')} ${notHeld.length === 1 ? 'is' : 'are'} left, ` +
                  'optional and without a day, so not held. Give a paper a day to hold it.'
              : 'Nothing on this date sheet is waiting to be published.',
          );
        }
        const undated = drafts.filter((p) => !p.sitsOn);
        if (undated.length) {
          throw new UnprocessableEntityException(
            `${undated.map((p) => p.subjectName).join(', ')} ${undated.length === 1 ? 'has' : 'have'} ` +
              'no day yet. Give every paper a day before publishing the date sheet.',
          );
        }

        const label = actorLabel();
        // Sealed until the exam ends, or today for an exam already sat - a
        // school entering last month's marks must not be refused by 0033's
        // rule that a seal outlasts its sign-off.
        const sealedUntil = exam.endsOn > today() ? exam.endsOn : today();
        for (const paper of drafts) {
          // Through review, as the lifecycle requires: the two moves are one
          // decision, taken in one transaction.
          await client.query("UPDATE exam_paper SET status = 'in_review' WHERE id = $1", [paper.id]);
          await client.query(
            `UPDATE exam_paper
                SET status = 'signed_off', signed_off_by_label = $2,
                    signed_off_at = now(), sealed_until = $3::date
              WHERE id = $1`,
            [paper.id, label, sealedUntil],
          );
          audit({
            action: 'exam_paper.signed_off',
            entityType: 'exam_paper',
            entityId: paper.id,
            branchId: exam.branchId,
            summary:
              `${paper.subjectName} for ${exam.name}, ${exam.className}: published on the date sheet, ` +
              `${paper.totalMarks} marks on ${paper.sitsOn}`,
            before: { status: paper.status },
            after: { status: 'signed_off', signedOffBy: label, sealedUntil },
          });
        }

        return this.sheet(client, examId);
      }),
    );
  }

  // -------------------------------------------------------------- helpers

  private async drop(
    client: PoolClient,
    paper: PaperSummary,
    branchId: string,
    audit: AuditRecorder,
  ): Promise<void> {
    if (paper.source !== 'marks_only' || paper.status !== 'draft' || paper.marksStatus) {
      throw new ConflictException(
        `${paper.subjectName} is ${paper.status === 'draft' ? 'a Studio paper' : 'published'}; ` +
          'only a draft marks-only paper comes off the date sheet. Withdraw it instead.',
      );
    }
    await client.query('DELETE FROM exam_paper WHERE id = $1', [paper.id]);
    audit({
      action: 'exam_paper.dropped',
      entityType: 'exam_paper',
      entityId: paper.id,
      branchId,
      summary: `${paper.subjectName} taken off the date sheet`,
      before: { subjectId: paper.subjectId, totalMarks: paper.totalMarks, sitsOn: paper.sitsOn },
    });
  }

  private async sheet(client: PoolClient, examId: string): Promise<DateSheet> {
    const exam = await this.examRow(client, examId);
    const { rows } = await client.query<PaperDbRow>(
      `${PAPER_SELECT}
        WHERE p.exam_id = $1 AND p.status <> 'withdrawn'
        ORDER BY sub.ordinal, sub.name, p.set_label, p.version`,
      [examId],
    );
    const papers = rows.map(toPaper);
    const optional = await optionalSubjects(client, papers.map((p) => p.subjectId));
    const sheetRows: DateSheetRow[] = papers.map((p) => ({
      paperId: p.id,
      subjectId: p.subjectId,
      subjectName: p.subjectName,
      setLabel: p.setLabel,
      version: p.version,
      source: p.source,
      status: p.status,
      sitsOn: p.sitsOn,
      startsAt: p.startsAt,
      durationMinutes: p.durationMinutes,
      totalMarks: p.totalMarks,
      passMarks: p.passMarks,
      marksStatus: p.marksStatus,
      marksEditable: p.status === 'draft',
      scheduleEditable: scheduleOpen(p),
      optional: optional.has(p.subjectId),
    }));

    // A day is a clash when two different subjects sit on it; sets A and B
    // of one subject are one sitting.
    const subjectsByDay = new Map<string, Set<string>>();
    for (const row of sheetRows) {
      if (!row.sitsOn) continue;
      const set = subjectsByDay.get(row.sitsOn) ?? new Set<string>();
      set.add(row.subjectId);
      subjectsByDay.set(row.sitsOn, set);
    }
    const clashes = [...subjectsByDay].filter(([, s]) => s.size > 1).map(([day]) => day).sort();

    return {
      examId: exam.id,
      examName: exam.name,
      classId: exam.classId,
      className: exam.className,
      startsOn: exam.startsOn,
      endsOn: exam.endsOn,
      rows: sheetRows,
      clashes,
    };
  }

  private async examRow(client: PoolClient, examId: string) {
    const { rows } = await client.query<ExamDbRow>(`${EXAM_SELECT} WHERE e.id = $1`, [examId]);
    if (!rows[0]) throw new ForbiddenException(NOT_PERMITTED_EXAM);
    return toExam(rows[0]);
  }

  private async planRow(client: PoolClient, planId: string): Promise<PlanRow> {
    const { rows } = await client.query<PlanRow>(`${PLAN_SELECT} WHERE p.id = $1`, [planId]);
    return rows[0]!;
  }

  private async views(client: PoolClient, plans: PlanRow[]): Promise<ExamPlanView[]> {
    if (!plans.length) return [];
    const { rows } = await client.query<{
      plan_id: string;
      exam_id: string;
      class_id: string;
      class_name: string;
      papers: string;
      dated: string;
      published: string;
      entering: string;
      submitted: string;
      signed_off: string;
      marks_published: string;
    }>(
      `SELECT e.plan_id, e.id AS exam_id, e.class_id, c.name AS class_name,
              count(p.id) FILTER (WHERE p.status <> 'withdrawn' AND NOT ${NOT_HELD}) AS papers,
              count(p.id) FILTER (WHERE p.status <> 'withdrawn' AND p.sits_on IS NOT NULL) AS dated,
              count(p.id) FILTER (WHERE p.status = 'signed_off') AS published,
              count(ms.id) FILTER (WHERE ms.status = 'entering') AS entering,
              count(ms.id) FILTER (WHERE ms.status = 'submitted') AS submitted,
              count(ms.id) FILTER (WHERE ms.status = 'signed_off') AS signed_off,
              count(ms.id) FILTER (WHERE ms.status = 'published') AS marks_published
         FROM exam e
         JOIN class c ON c.id = e.class_id
         LEFT JOIN exam_paper p ON p.exam_id = e.id
         LEFT JOIN subject sub ON sub.id = p.subject_id
         LEFT JOIN exam_mark_sheet ms ON ms.paper_id = p.id
        WHERE e.plan_id = ANY($1::uuid[])
        GROUP BY e.plan_id, e.id, e.class_id, c.name, c.ordinal
        ORDER BY c.ordinal, c.name`,
      [plans.map((p) => p.id)],
    );

    return plans.map((plan) => ({
      id: plan.id,
      name: plan.name,
      kind: plan.kind,
      academicYear: plan.academic_year,
      branchId: plan.branch_id,
      termId: plan.term_id,
      termName: plan.term_name,
      startsOn: plan.starts_on,
      endsOn: plan.ends_on,
      createdBy: plan.created_by_label,
      classes: rows
        .filter((r) => r.plan_id === plan.id)
        .map(
          (r): ExamPlanClass => ({
            examId: r.exam_id,
            classId: r.class_id,
            className: r.class_name,
            papers: Number(r.papers),
            dated: Number(r.dated),
            published: Number(r.published),
            marksEntering: Number(r.entering),
            marksSubmitted: Number(r.submitted),
            marksSignedOff: Number(r.signed_off),
            marksPublished: Number(r.marks_published),
          }),
        ),
    }));
  }
}

/** A sitting may move until a mark sheet on the paper is handed in. */
function scheduleOpen(paper: PaperSummary): boolean {
  return paper.marksStatus === null || paper.marksStatus === 'entering';
}

/** One row's change applied to the paper, checked against what may move. */
function nextRow(
  paper: PaperSummary,
  change: DateSheetChange,
  exam: { startsOn: string; endsOn: string },
): {
  sitsOn: string | null;
  startsAt: string | null;
  passMarks: number | null;
  totalMarks: number;
  durationMinutes: number;
} {
  const sealedChange =
    (change.totalMarks !== undefined && change.totalMarks !== paper.totalMarks) ||
    (change.durationMinutes !== undefined && change.durationMinutes !== paper.durationMinutes);
  if (sealedChange && paper.status !== 'draft') {
    throw new ConflictException(
      `${paper.subjectName} is ${paper.status === 'signed_off' ? 'published' : 'in review'}; its maximum ` +
        'and duration are fixed. A different maximum is a new version of the paper.',
    );
  }

  const scheduleChange =
    (change.sitsOn !== undefined && change.sitsOn !== paper.sitsOn) ||
    (change.startsAt !== undefined && change.startsAt !== paper.startsAt) ||
    (change.passMarks !== undefined && change.passMarks !== paper.passMarks);
  if (scheduleChange && !scheduleOpen(paper)) {
    throw new ConflictException(
      `${paper.subjectName}'s marks have been handed in; its day, time and pass mark stay as they were.`,
    );
  }

  const sitsOn = change.sitsOn === undefined ? paper.sitsOn : change.sitsOn;
  // Clearing the day clears the time: a time with no day is nobody's sitting.
  const startsAt =
    sitsOn === null ? null : change.startsAt === undefined ? paper.startsAt : change.startsAt;
  const totalMarks = change.totalMarks ?? paper.totalMarks;
  const passMarks = change.passMarks === undefined ? paper.passMarks : change.passMarks;

  if (sitsOn !== null && (sitsOn < exam.startsOn || sitsOn > exam.endsOn)) {
    throw new UnprocessableEntityException(
      `${paper.subjectName} on ${sitsOn} is outside the exam, ${exam.startsOn} to ${exam.endsOn}.`,
    );
  }
  if (passMarks !== null && passMarks > totalMarks) {
    throw new UnprocessableEntityException(
      `A pass mark of ${passMarks} is more than ${paper.subjectName}'s ${totalMarks}.`,
    );
  }

  return {
    sitsOn,
    startsAt,
    passMarks,
    totalMarks,
    durationMinutes: change.durationMinutes ?? paper.durationMinutes,
  };
}

function names(rows: readonly { name: string }[]): string {
  const all = rows.map((r) => r.name);
  if (all.length <= 1) return all[0] ?? '';
  return `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`;
}

/** Today in India, where every school this serves keeps its calendar. */
function today(): string {
  return new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

async function firstBranch(client: PoolClient): Promise<string | null> {
  const { rows } = await client.query<{ id: string }>(
    'SELECT id FROM branch ORDER BY created_at LIMIT 1',
  );
  return rows[0]?.id ?? null;
}

/**
 * An optional subject's draft paper with no day: not held, so not counted
 * among the papers a plan is waiting on (S4-API-120).
 */
const NOT_HELD = "coalesce(sub.exam_optional AND p.sits_on IS NULL AND p.status = 'draft', false)";

/** Which of these subjects the school may leave out of an exam (S4-API-120). */
async function optionalSubjects(client: PoolClient, subjectIds: readonly string[]): Promise<Set<string>> {
  if (subjectIds.length === 0) return new Set();
  const { rows } = await client.query<{ id: string }>(
    'SELECT id FROM subject WHERE id = ANY($1::uuid[]) AND exam_optional',
    [[...new Set(subjectIds)]],
  );
  return new Set(rows.map((r) => r.id));
}
