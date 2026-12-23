import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import { ScopeService, type StaffScope } from '../authz/scope.service';
import { FEES_READ, rupees } from '../finance/finance.service';
import { readHeldModules } from '../platform/held-modules';
import type { SchoolModule } from '../platform/school-modules';
import type { AttendancePoint, DashQuery, DashSummary, Kpi, UnavailablePanel } from './dash.dto';

const DEFAULT_DAYS = 14;

/**
 * Where "today" is decided.
 *
 * The school's day, not the server's and not Greenwich's. A container in UTC
 * thinks it is still yesterday until half past five in the morning here, which
 * is exactly when a principal opens the dashboard before assembly - and the
 * register (S1-WEB-26) already marks the day the device is in, which in this
 * market is this one. ap-south-1 serves Indian schools; when a school settings
 * table carries a timezone, this constant is the one place that changes.
 */
export const SCHOOL_TIMEZONE = 'Asia/Kolkata';

/**
 * The panel this build still has nothing behind.
 *
 * Fees (S2-API-02) and staff leave (S2-DAT-04) shipped in slice two and are
 * real numbers below. The risk score is a model nobody has written (S4-AI-03).
 *
 * Declared rather than dropped. A dashboard that quietly draws one fewer card
 * looks finished and is not; one that draws a zero is worse, because somebody
 * will read a zero as a fact. Saying "not built yet, and here is the item" is
 * the only version a person can act on - and the same field carries "you may
 * not see this", which is a different reason altogether.
 */
const PLANNED: readonly { key: string; label: string; module: SchoolModule; item: string }[] = [
  { key: 'at_risk_students', label: 'At-risk students', module: 'ai_student_insights', item: 'S4-AI-03' },
];

interface DayRow {
  day: string;
  present: string;
  marked: string;
}

interface RollRow {
  enrolled: string;
}

interface FeesRow {
  today: string;
  month: string;
  previous: string;
}

interface LeaveRow {
  on_leave: string;
  staff: string;
  school_staff: string;
}

interface TeachersRow {
  on_leave: string;
  available: string;
  teachers: string;
  school_teachers: string;
}

type Filter = { sql: string; params: unknown[] };

@Injectable()
export class DashService {
  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
    private readonly scope: ScopeService,
  ) {}

  /**
   * Today, in the school's timezone, as an ISO date.
   *
   * A method rather than a call inline so that the tests can stand the
   * dashboard on a known day: every number here is "as at today", and a test
   * that depends on the day it happens to run is a test that fails on the
   * first of the month.
   */
  today(): string {
    return schoolDay(new Date());
  }

  async summary(tenantId: string, userId: string, query: DashQuery): Promise<DashSummary> {
    const days = query.days ?? DEFAULT_DAYS;
    const today = this.today();
    /*
     * A module the school does not hold has no tile and asks nothing (ADR-0029).
     * Not "you may not see this", which is a sentence about a person's role and
     * sends them to the wrong office; there is simply no such thing here.
     */
    const held = await readHeldModules(this.db, tenantId);
    const accessTo = (module: SchoolModule) =>
      held.holds(module) ? this.permissions.accessTo({ tenantId, userId, module }) : Promise.resolve(null);
    const [attendanceAccess, studentAccess, feesAccess, staffAccess, studentScope] =
      await Promise.all([
        accessTo('attendance'),
        accessTo('student_records'),
        accessTo('invoicing_payments'),
        accessTo('staff_hr_payroll'),
        this.scope.studentScope(tenantId, userId),
      ]);

    const filter = this.scope.studentFilter(studentScope, userId, 's');
    const unavailable: UnavailablePanel[] = [];
    const kpis: Kpi[] = [];
    let attendance: AttendancePoint[] = [];
    let todays: AttendancePoint | undefined;

    if (attendanceAccess) {
      const rows = await this.attendanceByDay(tenantId, filter, query.branchId, days, today);
      attendance = rows.map((row) => ({
        date: row.day,
        present: Number(row.present),
        marked: Number(row.marked),
        rate: Number(row.marked) ? round1((Number(row.present) / Number(row.marked)) * 100) : 0,
      }));

      /*
       * Today's register, and only today's.
       *
       * This used to take the last day with marks as "today", so on a morning
       * before anybody had marked - or a whole week after the last register -
       * the tile showed Friday's rate under the word "today". The chart keeps
       * the older days, because that is what a chart is for; the tile says
       * today has not been marked, which is the true sentence and the one the
       * head of department needs at nine o'clock.
       */
      todays = attendance.find((point) => point.date === today);
      const previous = attendance.filter((point) => point.date < today).at(-1);
      if (todays) {
        kpis.push({
          key: 'attendance_today',
          label: 'Attendance today',
          value: `${todays.rate.toFixed(1)}%`,
          // The denominator is the marks recorded, not the roll. A register
          // half filled in reads as an attendance collapse otherwise, and the
          // number a head of department needs is the unmarked one below.
          note: `${fmt(todays.present)} of ${fmt(todays.marked)} marked present`,
          ...delta(todays.rate, previous?.rate),
        });
      } else {
        // Not zero per cent: a register nobody has filled in yet is not a
        // school with nobody in it. And not "not built" either - it is.
        unavailable.push({
          key: 'attendance_today',
          label: 'Attendance today',
          reason: 'not_marked_today',
          item: null,
        });
      }
    } else if (held.holds('attendance')) {
      unavailable.push({
        key: 'attendance_today',
        label: 'Attendance today',
        reason: 'no_permission',
        item: null,
      });
    }

    if (studentAccess) {
      const enrolled = await this.enrolled(tenantId, filter, query.branchId);
      kpis.push({
        key: 'students_enrolled',
        label: 'Students on the roll',
        value: fmt(enrolled),
        // Their reach, not the school. A class teacher's dashboard counting
        // nineteen hundred children they cannot open is a dashboard about
        // somebody else.
        note: studentScope.everyone ? 'Across the school' : 'In the classes you reach',
        delta: null,
        deltaTone: null,
      });

      if (attendanceAccess) {
        // Before the first register, every child is unmarked - which is the
        // useful number at nine in the morning, not a missing one.
        const unmarked = Math.max(0, enrolled - (todays?.marked ?? 0));
        kpis.push({
          key: 'registers_unmarked',
          label: 'Not yet marked',
          value: fmt(unmarked),
          note: unmarked === 0 ? 'Every register is in' : `of ${fmt(enrolled)} students, today`,
          delta: null,
          // Not "bad": at nine in the morning most registers are legitimately
          // unmarked, and colouring it red every morning teaches people to
          // ignore the colour.
          deltaTone: 'neutral',
        });
      }
    } else if (held.holds('student_records')) {
      unavailable.push({
        key: 'students_enrolled',
        label: 'Students on the roll',
        reason: 'no_permission',
        item: null,
      });
    }

    if (feesAccess) {
      // Counted through the grants that carry the fees cell, not every grant:
      // a teacher who is also a parent sees their own children's bills here,
      // not their campus's (S3-API-43).
      const fees = await this.scope.studentScope(tenantId, userId, FEES_READ);
      const feesFilter = this.scope.studentFilter(fees, userId, 's');
      kpis.push(await this.feesCollected(tenantId, feesFilter, query.branchId, today));
    } else if (held.holds('invoicing_payments')) {
      unavailable.push({
        key: 'fees_collected',
        label: 'Fees collected',
        reason: 'no_permission',
        item: null,
      });
    }

    if (staffAccess) {
      const reach = await this.scope.staffScope(tenantId, userId);
      const [teachers, leave] = await Promise.all([
        this.teachersToday(tenantId, reach, query.branchId, today),
        this.staffOnLeave(tenantId, reach, query.branchId, today),
      ]);
      kpis.push(teachers, leave);
    } else if (held.holds('staff_hr_payroll')) {
      unavailable.push(
        { key: 'teachers_today', label: 'Teachers available today', reason: 'no_permission', item: null },
        { key: 'staff_on_leave', label: 'Staff on leave', reason: 'no_permission', item: null },
      );
    }

    for (const panel of PLANNED) {
      if (!held.holds(panel.module)) continue;
      const access = await this.permissions.accessTo({ tenantId, userId, module: panel.module });
      unavailable.push({
        key: panel.key,
        label: panel.label,
        // A person who may not see it and a build that has none of it are two
        // different sentences, and the dashboard should say the right one.
        reason: access ? 'no_data_yet' : 'no_permission',
        item: access ? panel.item : null,
      });
    }

    return { asOf: today, kpis, attendance, unavailable };
  }

  /**
   * One row per day that has any marks, oldest first, up to and including
   * today.
   *
   * Days with no marks are absent rather than zero. A Sunday is not a day with
   * nobody present, and a chart that plots it as one makes every school week
   * look like a crisis.
   */
  private attendanceByDay(
    tenantId: string,
    filter: Filter,
    branchId: string | undefined,
    days: number,
    today: string,
  ): Promise<DayRow[]> {
    const params: unknown[] = [...filter.params];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    const limit = p(days);
    const until = p(today);
    const branch = branchId ? `AND m.branch_id = ${p(branchId)}` : '';

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<DayRow>(
        `SELECT to_char(d.attendance_date, 'YYYY-MM-DD') AS day,
                d.present, d.marked
           FROM (
             SELECT m.attendance_date,
                    count(*) FILTER (WHERE m.state = 'present') AS present,
                    count(*) AS marked
               FROM attendance_mark m
               JOIN student s ON s.id = m.student_id
              WHERE ${filter.sql} ${branch}
                AND m.attendance_date <= ${until}::date
                -- A daily mark and a period mark are different claims; the
                -- chart is of days, so period-level marks are not counted
                -- twice into it.
                AND m.period_id IS NULL
              GROUP BY m.attendance_date
              ORDER BY m.attendance_date DESC
              LIMIT ${limit}::int
           ) d
          ORDER BY d.attendance_date`,
        params,
      );
      return rows;
    });
  }

  private async enrolled(
    tenantId: string,
    filter: Filter,
    branchId: string | undefined,
  ): Promise<number> {
    const params: unknown[] = [...filter.params];
    let branch = '';
    if (branchId) {
      params.push(branchId);
      branch = `AND s.branch_id = $${params.length}`;
    }

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<RollRow>(
        `SELECT count(*) AS enrolled FROM student s
          WHERE ${filter.sql} ${branch} AND s.status = 'enrolled'`,
        params,
      );
      return Number(rows[0]?.enrolled ?? 0);
    });
  }

  /**
   * Money received today, with the month so far as the note.
   *
   * "Received" is `payment.status = 'succeeded'`: the state the capture
   * webhook writes, the state invoice_recompute credits a bill from, and the
   * only state that may settle. Escrow is not the test - money held for
   * settlement has still been paid by a family, and a principal asking what
   * came in today means that. Pending is an order nobody has paid, failed is
   * nothing, and refunded is money that went back.
   *
   * Against an invoice, because that is what makes it a fee and what reaches
   * a student: the AutoPay registration rupee has no bill and is not fee
   * income, and the reader's reach is the invoice's student - the same rule
   * as every other row about a child.
   *
   * The day is the school's day of `paid_at`, so a payment at one in the
   * morning here is today's and not Greenwich's yesterday's.
   *
   * The delta is the month so far against the same days of last month: the
   * first to the seventh of September against the first to the seventh of
   * August. A day against the day before is noise - fees fall due on dates,
   * not evenly - and would colour every quiet Tuesday red.
   */
  private async feesCollected(
    tenantId: string,
    filter: Filter,
    branchId: string | undefined,
    today: string,
  ): Promise<Kpi> {
    const span = monthSpans(today);
    const params: unknown[] = [...filter.params];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    const tz = p(SCHOOL_TIMEZONE);
    const day = p(today);
    const monthStart = p(span.monthStart);
    const previousStart = p(span.previousStart);
    const previousEnd = p(span.previousEnd);
    const branch = branchId ? `AND p.branch_id = ${p(branchId)}` : '';

    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<FeesRow>(
        `SELECT coalesce(sum(p.amount_paise) FILTER (WHERE d.day = ${day}::date), 0) AS today,
                coalesce(sum(p.amount_paise)
                  FILTER (WHERE d.day BETWEEN ${monthStart}::date AND ${day}::date), 0) AS month,
                coalesce(sum(p.amount_paise)
                  FILTER (WHERE d.day BETWEEN ${previousStart}::date AND ${previousEnd}::date), 0)
                  AS previous
           FROM payment p
           JOIN invoice i ON i.id = p.invoice_id
           JOIN student s ON s.id = i.student_id
           CROSS JOIN LATERAL (SELECT (p.paid_at AT TIME ZONE ${tz})::date AS day) d
          WHERE ${filter.sql} ${branch}
            AND p.status = 'succeeded'
            AND p.paid_at >= (${previousStart}::date::timestamp AT TIME ZONE ${tz})
            AND p.paid_at < ((${day}::date + 1)::timestamp AT TIME ZONE ${tz})`,
        params,
      );
      return rows[0];
    });

    const todayPaise = Number(row?.today ?? 0);
    const monthPaise = Number(row?.month ?? 0);
    const previousPaise = Number(row?.previous ?? 0);

    return {
      key: 'fees_collected',
      label: 'Fees collected today',
      value: rupees(todayPaise),
      note: `${rupees(monthPaise)} this month`,
      ...moneyDelta(monthPaise, previousPaise, span.previousMonth),
    };
  }

  /**
   * Staff on approved leave that covers today, of the staff this person
   * reaches.
   *
   * Approved only. A pending request is a question, and a rejected or
   * cancelled one is an answer that says they are in. Both ends of the leave
   * are inclusive, the way a person says it and the way the table stores it.
   *
   * The reach is the staff rule (S2-API-15), not the student one: a class
   * teacher's grant narrows to sections, and reaches nobody on the register.
   * Somebody who has left is not on leave and not staff, so is in neither
   * number.
   */
  private async staffOnLeave(
    tenantId: string,
    reach: StaffScope,
    branchId: string | undefined,
    today: string,
  ): Promise<Kpi> {
    const params: unknown[] = [];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    const day = p(today);
    const clauses = [`s.status <> 'left'`];
    if (!reach.everyone) clauses.push(`s.branch_id = ANY(${p(reach.branchIds)}::uuid[])`);
    if (branchId) clauses.push(`s.branch_id = ${p(branchId)}`);

    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<LeaveRow>(
        `SELECT count(*) FILTER (WHERE EXISTS (
                  SELECT 1 FROM leave_request l
                   WHERE l.staff_id = s.id
                     AND l.status = 'approved'
                     AND ${day}::date BETWEEN l.starts_on AND l.ends_on
                )) AS on_leave,
                count(*) AS staff,
                -- The whole school's register, under row level security, so
                -- an empty answer can say which kind of empty it is.
                (SELECT count(*) FROM staff a WHERE a.status <> 'left') AS school_staff
           FROM staff s
          WHERE ${clauses.join(' AND ')}`,
        params,
      );
      return rows[0];
    });

    const onLeave = Number(row?.on_leave ?? 0);
    const staff = Number(row?.staff ?? 0);
    const schoolStaff = Number(row?.school_staff ?? 0);
    return {
      key: 'staff_on_leave',
      label: 'Staff on leave today',
      value: fmt(onLeave),
      /*
       * Two different empties. A school that has not put anybody on the staff
       * register yet should be told that plainly - it is the next thing to do,
       * not a fact about this reader. A school with staff, none of whom this
       * person reaches (another campus, a narrower grant), is the other one.
       */
      note:
        staff > 0
          ? `of ${fmt(staff)} staff`
          : schoolStaff === 0
            ? 'No staff on the register yet'
            : 'Nobody on the register you reach',
      delta: null,
      // Leave is neither good news nor bad; it is who needs covering.
      deltaTone: null,
    };
  }

  /**
   * Teachers in today, and teachers on leave today, of the staff this person
   * reaches (S4-API-137).
   *
   * The staff tile counts the cook with the chemistry teacher; a principal
   * arranging the day's cover needs the teachers. A teacher is staff whose
   * category is teaching, in any case, as the appraisal cycle reads it - a
   * blank category is not assumed to be one, because counting the gardener as
   * an available teacher is the wrong way to be wrong.
   *
   * On leave is the staff tile's rule exactly - approved leave covering today
   * - so the two tiles never disagree about the same person. Available is
   * everyone else, less anyone suspended: they are not on leave and not in
   * a classroom either, so they are in the total and in neither part.
   */
  private async teachersToday(
    tenantId: string,
    reach: StaffScope,
    branchId: string | undefined,
    today: string,
  ): Promise<Kpi> {
    const params: unknown[] = [];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    const day = p(today);
    const clauses = [`s.status <> 'left'`, `lower(s.category) = 'teaching'`];
    if (!reach.everyone) clauses.push(`s.branch_id = ANY(${p(reach.branchIds)}::uuid[])`);
    if (branchId) clauses.push(`s.branch_id = ${p(branchId)}`);

    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<TeachersRow>(
        `SELECT count(*) FILTER (WHERE l.on_leave) AS on_leave,
                count(*) FILTER (WHERE NOT l.on_leave AND s.status <> 'suspended') AS available,
                count(*) AS teachers,
                (SELECT count(*) FROM staff a
                  WHERE a.status <> 'left' AND lower(a.category) = 'teaching') AS school_teachers
           FROM staff s
          CROSS JOIN LATERAL (
            SELECT EXISTS (
              SELECT 1 FROM leave_request r
               WHERE r.staff_id = s.id
                 AND r.status = 'approved'
                 AND ${day}::date BETWEEN r.starts_on AND r.ends_on
            ) AS on_leave
          ) l
          WHERE ${clauses.join(' AND ')}`,
        params,
      );
      return rows[0];
    });

    const onLeave = Number(row?.on_leave ?? 0);
    const available = Number(row?.available ?? 0);
    const teachers = Number(row?.teachers ?? 0);
    const schoolTeachers = Number(row?.school_teachers ?? 0);
    return {
      key: 'teachers_today',
      label: 'Teachers available today',
      value: fmt(available),
      // The same two empties as the staff tile, said about teachers: a school
      // whose register has nobody marked teaching is told so, not that the
      // reader's reach is narrow.
      note:
        teachers > 0
          ? `of ${fmt(teachers)} teachers`
          : schoolTeachers === 0
            ? 'No teachers on the register yet'
            : 'No teachers on the register you reach',
      delta: null,
      deltaTone: null,
      parts: [
        { key: 'available', label: 'Available', value: fmt(available), highlight: true },
        { key: 'on_leave', label: 'On leave', value: fmt(onLeave), highlight: false },
      ],
    };
  }
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** 1,842 - the Indian grouping, which en-IN gives and en-US does not. */
const fmt = (n: number): string => n.toLocaleString('en-IN');

/**
 * The calendar day at the school, as YYYY-MM-DD.
 *
 * en-CA because it is the locale whose short date is already ISO-shaped; the
 * locale is only a formatting trick here, the timezone is the point.
 */
export function schoolDay(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SCHOOL_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/**
 * This month so far, and the same days of the month before.
 *
 * "The same days" is clamped to that month's length: on 31 March the span
 * before is 1-28 February, not a February 31st that Postgres would roll into
 * March.
 */
export function monthSpans(today: string): {
  monthStart: string;
  previousStart: string;
  previousEnd: string;
  previousMonth: string;
} {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  const previousStart = new Date(Date.UTC(y, m - 2, 1));
  // Day zero of this month is the last day of the one before.
  const previousLast = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  const previousEnd = new Date(Date.UTC(y, m - 2, Math.min(d, previousLast)));
  return {
    monthStart: iso(new Date(Date.UTC(y, m - 1, 1))),
    previousStart: iso(previousStart),
    previousEnd: iso(previousEnd),
    previousMonth: new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' }).format(
      previousStart,
    ),
  };
}

/**
 * The change since the previous day with marks, and whether it is good news.
 *
 * Said rather than inferred: attendance up is good, and there is no rule that
 * makes the sign enough on its own.
 */
function delta(today: number, previous: number | undefined): Pick<Kpi, 'delta' | 'deltaTone'> {
  if (previous === undefined) return { delta: null, deltaTone: null };
  const change = round1(today - previous);
  if (change === 0) return { delta: 'no change', deltaTone: 'neutral' };
  return {
    delta: `${change > 0 ? '+' : ''}${change.toFixed(1)}%`,
    deltaTone: change > 0 ? 'good' : 'bad',
  };
}

/**
 * The month so far against the same days of the month before, as a percentage
 * that names the month it is against.
 *
 * Nothing at all last month is no comparison rather than "+∞%": a school in
 * its first month has no history, and a delta invented from a zero is the
 * trend these screens refuse to draw.
 */
function moneyDelta(
  current: number,
  previous: number,
  previousMonth: string,
): Pick<Kpi, 'delta' | 'deltaTone'> {
  if (previous === 0) return { delta: null, deltaTone: null };
  const change = round1(((current - previous) / previous) * 100);
  if (change === 0) return { delta: `same as ${previousMonth}`, deltaTone: 'neutral' };
  return {
    delta: `${change > 0 ? '+' : ''}${change.toFixed(1)}% vs ${previousMonth}`,
    deltaTone: change > 0 ? 'good' : 'bad',
  };
}
