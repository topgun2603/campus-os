import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import { schoolDay } from '../dash/dash.service';
import type {
  BenchmarkFigure,
  BranchBenchmark,
  GroupBenchmark,
  GroupBenchmarkQuery,
  GroupFigure,
} from './group-benchmark.dto';
import { figure, MIN_PUPILS } from './disclosure';

/** The longest period one request may cover: a school year. */
export const MAX_MONTHS = 12;

/** The read this route asks through: the module's only level. */
const BENCHMARK_READ = { module: 'group_benchmarking', level: 'R' } as const;

interface BranchRow {
  id: string;
  code: string;
  name: string;
  status: string;
  enrolled: string;
}

/**
 * One campus's sums, over the blocks that cleared MIN_PUPILS. `any_data` is
 * whether anything was recorded at all, so an empty period and a withheld one
 * are two different answers.
 */
interface SumRow {
  branch_id: string;
  any_data: boolean;
  numerator: string | null;
  denominator: string | null;
}

interface Sums {
  anyData: boolean;
  numerator: number;
  denominator: number;
}

/**
 * Group benchmarking: campuses side by side on attendance, fee collection
 * and marks (S4-API-12). The disclosure rules are ./disclosure.ts.
 *
 * Tenancy is the whole risk here, so it is held in three places. Every query
 * runs in withTenant, as campus_os_app under row level security: a campus,
 * a register or a bill of another school is not in any table this reads, and
 * nothing here is a SECURITY DEFINER or a view that could see past it. Which
 * of the school's campuses is the caller's grant - staffScope, asked through
 * the grants that carry group_benchmarking R, and only those that reach a
 * campus whole (no section or class narrowing) - and every query is handed
 * that explicit list rather than "the school". And nothing returned is a row
 * about a pupil: each query groups to a campus before it leaves the database.
 *
 * Reads only, so nothing is audited.
 */
@Injectable()
export class GroupBenchmarkService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  /** Today at the school. A method so a test could stand it on a known day. */
  today(): string {
    return schoolDay(new Date());
  }

  async benchmark(tenantId: string, userId: string, query: GroupBenchmarkQuery): Promise<GroupBenchmark> {
    const today = this.today();
    const to = query.to ?? today.slice(0, 7);
    const from = query.from ?? addMonths(to, -2);
    if (from > to) throw new BadRequestException('from must not be after to.');
    if (monthsBetween(from, to) > MAX_MONTHS) {
      throw new BadRequestException(`A period is at most ${MAX_MONTHS} months.`);
    }
    const periodStart = `${from}-01`;
    // A period that has not begun has nothing to compare, and a window that
    // ends before it starts is a strange shape to hand a screen.
    if (periodStart > today) throw new BadRequestException(`${from} has not begun at the school yet.`);
    const lastDay = lastDayOf(to);
    const periodEnd = lastDay < today ? lastDay : today;

    const reach = await this.scope.staffScope(tenantId, userId, BENCHMARK_READ);

    return this.db.withTenant(tenantId, async (client) => {
      // The campuses, and only the ones the grant reaches whole. A campus
      // outside it is not listed, not listed as hidden.
      const { rows: campuses } = await client.query<BranchRow>(
        `SELECT b.id, b.code, b.name, b.status,
                (SELECT count(*) FROM student s
                  WHERE s.branch_id = b.id AND s.status = 'enrolled') AS enrolled
           FROM branch b
          WHERE $1::boolean OR b.id = ANY ($2::uuid[])
          ORDER BY b.name, b.code`,
        [reach.everyone, [...reach.branchIds]],
      );

      const ids = campuses.map((c) => c.id);
      const params = [ids, periodStart, periodEnd, MIN_PUPILS];
      // One after another: they share the transaction withTenant opened.
      const sums = async (sql: string): Promise<Map<string, Sums>> =>
        ids.length ? byBranch((await client.query<SumRow>(sql, params)).rows) : new Map();
      const attendance = await sums(ATTENDANCE_SQL);
      const fees = await sums(FEES_SQL);
      const marks = await sums(MARKS_SQL);

      const branches: BranchBenchmark[] = campuses.map((c) => ({
        branchId: c.id,
        code: c.code,
        name: c.name,
        status: c.status,
        pupilsEnrolled: Number(c.enrolled),
        attendance: branchFigure(attendance.get(c.id)),
        feeCollection: branchFigure(fees.get(c.id)),
        marksAverage: branchFigure(marks.get(c.id)),
      }));

      return {
        from,
        to,
        periodStart,
        periodEnd,
        minimumPupils: MIN_PUPILS,
        branches,
        group: {
          attendance: groupFigure(ids, attendance),
          feeCollection: groupFigure(ids, fees),
          marksAverage: groupFigure(ids, marks),
        },
      };
    });
  }
}

/*
 * The three metrics. Each takes $1 the campus ids, $2 and $3 the period's
 * first and last day, $4 MIN_PUPILS, and returns one row per campus that has
 * anything in the period: whether it does, and the numerator and denominator
 * summed over the blocks that cleared the minimum.
 */

/**
 * Attendance. A block is one campus's register on one day. Each pupil's day is
 * folded the way the parent app and the class comparison fold it: the day's
 * own mark wins; otherwise every period absent is absent, any absent is half a
 * day, none is a day. Present and late are both at school.
 */
const ATTENDANCE_SQL = `
  WITH days AS (
    SELECT m.branch_id, m.student_id, m.attendance_date AS day,
           bool_or(m.period_id IS NULL) AS has_day_mark,
           bool_or(m.period_id IS NULL AND m.state = 'absent') AS day_absent,
           count(*) FILTER (WHERE m.period_id IS NOT NULL) AS periods,
           count(*) FILTER (WHERE m.period_id IS NOT NULL AND m.state = 'absent') AS periods_absent
      FROM attendance_mark m
     WHERE m.branch_id = ANY ($1::uuid[])
       AND m.attendance_date BETWEEN $2::date AND $3::date
     GROUP BY m.branch_id, m.student_id, m.attendance_date
  ),
  blocks AS (
    SELECT branch_id, day, count(*) AS pupils,
           sum(CASE
                 WHEN has_day_mark THEN CASE WHEN day_absent THEN 0 ELSE 1 END
                 WHEN periods_absent = periods THEN 0
                 WHEN periods_absent > 0 THEN 0.5
                 ELSE 1
               END::numeric) AS attended
      FROM days
     GROUP BY branch_id, day
  )
  SELECT branch_id, true AS any_data,
         sum(attended) FILTER (WHERE pupils >= $4) AS numerator,
         sum(pupils) FILTER (WHERE pupils >= $4) AS denominator
    FROM blocks
   GROUP BY branch_id`;

/**
 * Fee collection. A block is one campus's bills falling due in one calendar
 * month. Issued bills only - a draft is not yet a bill and a void one never
 * was - and paid is capped at the bill, so an overpayment awaiting refund does
 * not make a campus collect more than it billed.
 */
const FEES_SQL = `
  WITH blocks AS (
    SELECT i.branch_id, date_trunc('month', i.due_on) AS month,
           count(DISTINCT i.student_id) AS pupils,
           sum(least(i.paid_paise, i.net_paise)) AS paid,
           sum(i.net_paise) AS billed
      FROM invoice i
     WHERE i.branch_id = ANY ($1::uuid[])
       AND i.due_on BETWEEN $2::date AND $3::date
       AND i.status IN ('issued', 'part_paid', 'paid')
       AND i.net_paise > 0
     GROUP BY i.branch_id, date_trunc('month', i.due_on)
  )
  SELECT branch_id, true AS any_data,
         sum(paid) FILTER (WHERE pupils >= $4) AS numerator,
         sum(billed) FILTER (WHERE pupils >= $4) AS denominator
    FROM blocks
   GROUP BY branch_id`;

/**
 * Marks. A block is one published paper. A paper is set for one exam, and an
 * exam for one class, so the campus is the class's. Absent pupils have no
 * mark and are not in it; only published sheets count, as everywhere marks
 * are read by anybody but the people entering them.
 */
const MARKS_SQL = `
  WITH marks AS (
    SELECT c.branch_id, p.id AS paper_id, m.student_id,
           m.marks_awarded::numeric / p.total_marks AS share
      FROM exam_mark m
      JOIN exam_paper p ON p.id = m.paper_id
      JOIN exam_mark_sheet ms ON ms.paper_id = p.id AND ms.status = 'published'
      JOIN exam e ON e.id = m.exam_id
      JOIN class c ON c.id = e.class_id
     WHERE c.branch_id = ANY ($1::uuid[])
       AND e.starts_on BETWEEN $2::date AND $3::date
       AND NOT m.absent
       AND m.marks_awarded IS NOT NULL
       AND p.total_marks > 0
  ),
  blocks AS (
    SELECT branch_id, paper_id, count(DISTINCT student_id) AS pupils,
           sum(share) AS total, count(*) AS marks
      FROM marks
     GROUP BY branch_id, paper_id
  )
  SELECT branch_id, true AS any_data,
         sum(total) FILTER (WHERE pupils >= $4) AS numerator,
         sum(marks) FILTER (WHERE pupils >= $4) AS denominator
    FROM blocks
   GROUP BY branch_id`;

function byBranch(rows: SumRow[]): Map<string, Sums> {
  return new Map(
    rows.map((r) => [
      r.branch_id,
      { anyData: r.any_data, numerator: Number(r.numerator ?? 0), denominator: Number(r.denominator ?? 0) },
    ]),
  );
}

/**
 * Numerator over denominator, as a percentage: paid over billed, days attended
 * over pupil-days, or the sum of each mark's share of its paper over the number
 * of marks.
 */
function percentOf(sums: Sums): number {
  return figure((sums.numerator / sums.denominator) * 100);
}

function branchFigure(sums: Sums | undefined): BenchmarkFigure {
  if (!sums?.anyData) return { percent: null, withheld: 'no_data' };
  if (sums.denominator <= 0) return { percent: null, withheld: 'too_few_pupils' };
  return { percent: percentOf(sums), withheld: null };
}

/**
 * The group figure, over the campuses whose own figure is shown: their
 * cleared blocks pooled, so a large campus weighs what it is. A withheld
 * campus contributes nothing, or the group figure minus the others would be
 * it.
 */
function groupFigure(ids: string[], sums: Map<string, Sums>): GroupFigure {
  const shown = ids.map((id) => sums.get(id)).filter((s): s is Sums => !!s && s.denominator > 0);
  if (shown.length === 0) {
    const anyData = ids.some((id) => sums.get(id)?.anyData);
    return { percent: null, withheld: anyData ? 'too_few_pupils' : 'no_data', branchesCounted: 0 };
  }
  const pooled = shown.reduce(
    (acc, s) => ({ anyData: true, numerator: acc.numerator + s.numerator, denominator: acc.denominator + s.denominator }),
    { anyData: true, numerator: 0, denominator: 0 },
  );
  return { percent: percentOf(pooled), withheld: null, branchesCounted: shown.length };
}

/** YYYY-MM moved by n months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const at = new Date(Date.UTC(y, m - 1 + n, 1));
  return at.toISOString().slice(0, 7);
}

/** How many calendar months from..to covers, both included. */
export function monthsBetween(from: string, to: string): number {
  const [fy, fm] = from.split('-').map(Number) as [number, number];
  const [ty, tm] = to.split('-').map(Number) as [number, number];
  return (ty - fy) * 12 + (tm - fm) + 1;
}

/** The last day of a YYYY-MM month: day zero of the next. */
export function lastDayOf(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
