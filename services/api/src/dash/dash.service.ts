import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import { ScopeService } from '../authz/scope.service';
import type { AttendancePoint, DashQuery, DashSummary, Kpi, UnavailablePanel } from './dash.dto';

const DEFAULT_DAYS = 14;

/**
 * The panels the design system draws, and the reason three of them are not
 * here.
 *
 * The prototype's dashboard has four KPIs: attendance today, fees collected,
 * staff on leave, at-risk students. Exactly one of them has anything behind it
 * in this build - fees arrive in slice two, staff and leave with S2-DAT-04,
 * and the risk score is a model nobody has written (S4-AI-03).
 *
 * They are declared rather than dropped. A dashboard that quietly draws three
 * fewer cards looks finished and is not; one that draws three zeros is worse,
 * because somebody will read a zero as a fact. Saying "not built yet, and here
 * is the item" is the only version a person can act on - and the same field
 * carries "you may not see this" and "your school has not bought this", which
 * are the other two reasons a panel is missing and are not the same reason at
 * all.
 */
const PLANNED: readonly { key: string; label: string; module: string; item: string }[] = [
  { key: 'fees_collected', label: 'Fees collected', module: 'invoicing_payments', item: 'S2-API-02' },
  { key: 'staff_on_leave', label: 'Staff on leave', module: 'staff_hr_payroll', item: 'S2-DAT-04' },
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

@Injectable()
export class DashService {
  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
    private readonly scope: ScopeService,
  ) {}

  async summary(tenantId: string, userId: string, query: DashQuery): Promise<DashSummary> {
    const days = query.days ?? DEFAULT_DAYS;
    const [attendanceAccess, studentAccess, studentScope] = await Promise.all([
      this.permissions.accessTo({ tenantId, userId, module: 'attendance' }),
      this.permissions.accessTo({ tenantId, userId, module: 'student_records' }),
      this.scope.studentScope(tenantId, userId),
    ]);

    const filter = this.scope.studentFilter(studentScope, userId, 's');
    const unavailable: UnavailablePanel[] = [];
    const kpis: Kpi[] = [];
    let attendance: AttendancePoint[] = [];
    let asOf = new Date().toISOString().slice(0, 10);

    if (attendanceAccess) {
      const rows = await this.attendanceByDay(tenantId, filter, query.branchId, days);
      attendance = rows.map((row) => ({
        date: row.day,
        present: Number(row.present),
        marked: Number(row.marked),
        rate: Number(row.marked) ? round1((Number(row.present) / Number(row.marked)) * 100) : 0,
      }));

      const today = attendance.at(-1);
      const yesterday = attendance.at(-2);
      if (today) {
        asOf = today.date;
        kpis.push({
          key: 'attendance_today',
          label: 'Attendance today',
          value: `${today.rate.toFixed(1)}%`,
          // The denominator is the marks recorded, not the roll. A register
          // half filled in reads as an attendance collapse otherwise, and the
          // number a head of department needs is the unmarked one below.
          note: `${fmt(today.present)} of ${fmt(today.marked)} marked present`,
          ...delta(today.rate, yesterday?.rate),
        });
      } else {
        // No marks at all is a real state, and it is not zero per cent
        // attendance - it is a register nobody has filled in.
        unavailable.push({
          key: 'attendance_today',
          label: 'Attendance today',
          reason: 'no_data_yet',
          item: 'S1-WEB-07',
        });
      }
    } else {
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

      const today = attendance.at(-1);
      if (attendanceAccess && today) {
        const unmarked = Math.max(0, enrolled - today.marked);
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
    } else {
      unavailable.push({
        key: 'students_enrolled',
        label: 'Students on the roll',
        reason: 'no_permission',
        item: null,
      });
    }

    for (const panel of PLANNED) {
      const access = await this.permissions.accessTo({ tenantId, userId, module: panel.module });
      unavailable.push({
        key: panel.key,
        label: panel.label,
        // A person who may not see fees and a build that has no fees are two
        // different sentences, and the dashboard should say the right one.
        reason: access ? 'no_data_yet' : 'no_permission',
        item: access ? panel.item : null,
      });
    }

    return { asOf, kpis, attendance, unavailable };
  }

  /**
   * One row per day that has any marks, oldest first.
   *
   * Days with no marks are absent rather than zero. A Sunday is not a day with
   * nobody present, and a chart that plots it as one makes every school week
   * look like a crisis.
   */
  private attendanceByDay(
    tenantId: string,
    filter: { sql: string; params: unknown[] },
    branchId: string | undefined,
    days: number,
  ): Promise<DayRow[]> {
    const params: unknown[] = [...filter.params];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    const limit = p(days);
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
    filter: { sql: string; params: unknown[] },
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
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** 1,842 - the Indian grouping is a formatting decision the console makes. */
const fmt = (n: number): string => n.toLocaleString('en-IN');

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
