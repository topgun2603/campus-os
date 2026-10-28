import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import { schoolDay } from '../dash/dash.service';
import { addMonths, lastDayOf, MAX_MONTHS, monthsBetween } from './group-benchmark.service';
import type { BranchFinance, GroupFinance, GroupFinanceQuery } from './group-finance.dto';
import {
  addAgeing,
  campusMonths,
  consolidate,
  paiseOf,
  periodTotal,
} from './group-finance.lines';
import type { Ageing, EliminationEntry, Fact, FinanceLineKey, FinanceSource, FirstMonth, Month, Totals } from './group-finance.lines';

/** The read this route asks through: the module's only level. */
export const GROUP_FINANCE_READ = { module: 'group_finance', level: 'R' } as const;

/**
 * How the consolidation treats a movement between campuses, said once so the
 * response, the CSV and the screen all say the same thing.
 */
export const ELIMINATION_METHOD =
  'An inter-campus movement would be taken out of the consolidated figures on both sides, so money moving ' +
  'inside the group is neither income nor expense of the group. The books record none: every payment, course ' +
  'order, payroll run and donation belongs to exactly one campus, and no record moves money between campuses.';

interface BranchRow {
  id: string;
  code: string;
  name: string;
  status: string;
}

interface FactRow {
  branch_id: string;
  source: FinanceSource;
  key: FinanceLineKey;
  month: string;
  paise: string;
}

interface AgeingRow {
  branch_id: string;
  not_due: string;
  d30: string;
  d60: string;
  d90: string;
  over90: string;
}

/**
 * Consolidated finance and the group P&L (S4-GRP-02): per campus and for the
 * group, by month, read from the records the school already keeps. The lines
 * and their arithmetic are ./group-finance.lines.ts.
 *
 * Tenancy, as in benchmarking: every query runs in withTenant, as
 * ai_school_app under row level security, and is handed the explicit list of
 * campuses the caller's group_finance grant reaches - staffScope through that
 * cell, which a grant narrowed to sections or classes never satisfies. There
 * is no SECURITY DEFINER and no view. Nothing returned is about one family:
 * every query groups to a campus and a month before it leaves the database.
 *
 * Reads only, so nothing is audited.
 */
@Injectable()
export class GroupFinanceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  /** Today at the school. A method so a test could stand it on a known day. */
  today(): string {
    return schoolDay(new Date());
  }

  async finance(tenantId: string, userId: string, query: GroupFinanceQuery): Promise<GroupFinance> {
    const today = this.today();
    const thisMonth = today.slice(0, 7);
    const to = query.to ?? thisMonth;
    const from = query.from ?? addMonths(to, -2);
    if (from > to) throw new BadRequestException('from must not be after to.');
    if (monthsBetween(from, to) > MAX_MONTHS) throw new BadRequestException(`A period is at most ${MAX_MONTHS} months.`);
    const periodStart = `${from}-01`;
    if (periodStart > today) throw new BadRequestException(`${from} has not begun at the school yet.`);
    const lastMonth = to < thisMonth ? to : thisMonth;
    const lastDay = lastDayOf(lastMonth);
    const periodEnd = lastDay < today ? lastDay : today;
    const months = Array.from({ length: monthsBetween(from, lastMonth) }, (_, i) => addMonths(from, i));

    const reach = await this.scope.staffScope(tenantId, userId, GROUP_FINANCE_READ);

    return this.db.withTenant(tenantId, async (client) => {
      // The campuses the grant reaches, and only those. One outside it is not
      // listed, not listed as hidden.
      const { rows: campuses } = await client.query<BranchRow>(
        `SELECT b.id, b.code, b.name, b.status
           FROM branch b
          WHERE $1::boolean OR b.id = ANY ($2::uuid[])
          ORDER BY b.name, b.code`,
        [reach.everyone, [...reach.branchIds]],
      );
      const ids = campuses.map((c) => c.id);

      const facts = ids.length ? (await client.query<FactRow>(FACTS_SQL, [ids, lastMonth])).rows : [];
      const ageing = ids.length ? (await client.query<AgeingRow>(AGEING_SQL, [ids, periodEnd])).rows : [];

      const factsOf = new Map<string, Fact[]>();
      const firstsOf = new Map<string, Map<FinanceSource, string>>();
      for (const row of facts) {
        const firsts = firstsOf.get(row.branch_id) ?? new Map<FinanceSource, string>();
        const seen = firsts.get(row.source);
        if (seen === undefined || row.month < seen) firsts.set(row.source, row.month);
        firstsOf.set(row.branch_id, firsts);
        if (row.month < from) continue;
        const list = factsOf.get(row.branch_id) ?? [];
        list.push({ branchId: row.branch_id, key: row.key, month: row.month, paise: paiseOf(row.paise) });
        factsOf.set(row.branch_id, list);
      }
      const ageingOf = new Map<string, Ageing>(ageing.map((r) => [r.branch_id, ageingFrom(periodEnd, r)]));

      const branches: BranchFinance[] = campuses.map((c) => {
        const firsts: FirstMonth[] = [...(firstsOf.get(c.id) ?? new Map<FinanceSource, string>()).entries()].map(([source, month]) => ({
          branchId: c.id,
          source,
          month,
        }));
        const campus = campusMonths(months, factsOf.get(c.id) ?? [], firsts);
        return {
          branchId: c.id,
          code: c.code,
          name: c.name,
          status: c.status,
          months: campus,
          total: periodTotal(campus),
          receivables: ageingOf.get(c.id) ?? null,
        };
      });

      // Nothing in the books moves money between campuses, so there is nothing
      // to take out; consolidate() would subtract it if there were.
      const entries: EliminationEntry[] = [];
      const groupMonths: Month[] = consolidate(
        months,
        branches.map((b) => b.months),
        entries,
      );

      return {
        from,
        to,
        periodStart,
        periodEnd,
        months,
        branches,
        consolidated: {
          months: groupMonths,
          total: periodTotal(groupMonths),
          receivables: addAgeing(periodEnd, branches.map((b) => b.receivables)),
        },
        eliminations: { recorded: false, method: ELIMINATION_METHOD, entries },
      };
    });
  }

  /** The same figures as CSV: one row per campus or the group, month, and line; amounts in paise and in rupees. */
  async csv(tenantId: string, userId: string, query: GroupFinanceQuery): Promise<string> {
    return toCsv(await this.finance(tenantId, userId, query));
  }
}

function ageingFrom(asOf: string, r: AgeingRow): Ageing {
  const a = {
    asOf,
    notDuePaise: paiseOf(r.not_due),
    days1To30Paise: paiseOf(r.d30),
    days31To60Paise: paiseOf(r.d60),
    days61To90Paise: paiseOf(r.d90),
    over90Paise: paiseOf(r.over90),
    totalPaise: 0,
  };
  a.totalPaise = a.notDuePaise + a.days1To30Paise + a.days31To60Paise + a.days61To90Paise + a.over90Paise;
  return a;
}

/*
 * Every sum a campus has recorded, by line and calendar month, from the
 * beginning up to the period's last month - the months before the period are
 * read only for when each campus began recording each source. $1 the campus
 * ids, $2 the last month (YYYY-MM). Timestamps are read in the school's
 * timezone, so a payment at 11 pm on the 31st is that month's.
 *
 *   fees_collected       payment: succeeded, and not a course order's or a
 *                        donation's. A refunded payment is in no month; a
 *                        pending or failed one never arrived.
 *   course_sales         course_order paid: the school's share of the price,
 *                        before GST (owed to the government) and after the
 *                        creator's share (owed to the creator).
 *   platform_commission  the same orders: the commission and its GST that
 *                        went to the platform on a network sale.
 *   payroll              payroll_run approved or paid: its gross, in the month
 *                        it is for. A draft is not yet a cost; a cancelled one
 *                        never was.
 *   donations_*          donation received, in the month received.
 */
const FACTS_SQL = `
  WITH facts AS (
    SELECT p.branch_id, 'payment' AS source, 'fees_collected' AS key,
           to_char(coalesce(p.paid_at, p.created_at) AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month,
           p.amount_paise AS paise
      FROM payment p
     WHERE p.branch_id = ANY ($1::uuid[])
       AND p.status = 'succeeded'
       AND p.course_order_id IS NULL
       AND p.donation_id IS NULL
    UNION ALL
    SELECT o.branch_id, 'course_order', 'course_sales',
           to_char(o.paid_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM'), o.school_paise
      FROM course_order o
     WHERE o.branch_id = ANY ($1::uuid[]) AND o.status = 'paid' AND o.paid_at IS NOT NULL
    UNION ALL
    SELECT o.branch_id, 'course_order', 'platform_commission',
           to_char(o.paid_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM'), o.commission_paise + o.commission_tax_paise
      FROM course_order o
     WHERE o.branch_id = ANY ($1::uuid[]) AND o.status = 'paid' AND o.paid_at IS NOT NULL
    UNION ALL
    SELECT r.branch_id, 'payroll_run', 'payroll', to_char(r.period, 'YYYY-MM'), r.gross_paise
      FROM payroll_run r
     WHERE r.branch_id = ANY ($1::uuid[]) AND r.status IN ('approved', 'paid')
    UNION ALL
    SELECT d.branch_id, 'donation',
           CASE WHEN d.campaign_id IS NULL THEN 'donations_general' ELSE 'donations_campaign' END,
           to_char(d.received_on, 'YYYY-MM'), d.amount_paise
      FROM donation d
     WHERE d.branch_id = ANY ($1::uuid[]) AND d.status = 'received' AND d.received_on IS NOT NULL
  )
  SELECT branch_id, source, key, month, sum(paise)::text AS paise
    FROM facts
   WHERE month <= $2
   GROUP BY branch_id, source, key, month`;

/*
 * What was owed at the period's last day ($2), by how far past due. A bill
 * counts once issued by then (never a draft or a void one); what was owed is
 * the bill less the payments that had succeeded by then, never below zero.
 * Grouped by the bill's campus. A campus with no bill issued by then has no
 * row: its receivables are not recorded, rather than nothing owed.
 */
const AGEING_SQL = `
  WITH paid AS (
    SELECT p.invoice_id, sum(p.amount_paise) AS paid
      FROM payment p
      JOIN invoice i ON i.id = p.invoice_id
     WHERE i.branch_id = ANY ($1::uuid[])
       AND p.status = 'succeeded'
       AND (coalesce(p.paid_at, p.created_at) AT TIME ZONE 'Asia/Kolkata')::date <= $2::date
     GROUP BY p.invoice_id
  ),
  owed AS (
    SELECT i.branch_id, $2::date - i.due_on AS late,
           greatest(i.net_paise - coalesce(paid.paid, 0), 0) AS owed
      FROM invoice i
      LEFT JOIN paid ON paid.invoice_id = i.id
     WHERE i.branch_id = ANY ($1::uuid[])
       AND i.status IN ('issued', 'part_paid', 'paid')
       AND i.issued_on <= $2::date
  )
  SELECT branch_id,
         coalesce(sum(owed) FILTER (WHERE late <= 0), 0)::text              AS not_due,
         coalesce(sum(owed) FILTER (WHERE late BETWEEN 1 AND 30), 0)::text  AS d30,
         coalesce(sum(owed) FILTER (WHERE late BETWEEN 31 AND 60), 0)::text AS d60,
         coalesce(sum(owed) FILTER (WHERE late BETWEEN 61 AND 90), 0)::text AS d90,
         coalesce(sum(owed) FILTER (WHERE late > 90), 0)::text              AS over90
    FROM owed
   GROUP BY branch_id`;

// ------------------------------------------------------------------- CSV

/** Paise as rupees with Indian digit grouping: 1234567 -> "12,345.67", -5 -> "-0.05". */
export function rupees(paise: number): string {
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const whole = String(Math.floor(abs / 100));
  const fraction = String(abs % 100).padStart(2, '0');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${negative ? '-' : ''}${grouped}.${fraction}`;
}

const NOT_RECORDED = 'not recorded';

const text = (value: string): string => {
  // A leading =, +, - or @ is a formula to a spreadsheet; quote it out. Names
  // only - an amount is written by us and a negative net must stay a number.
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

const amount = (paise: number | null): [string, string] =>
  paise === null ? [NOT_RECORDED, NOT_RECORDED] : [String(paise), `"${rupees(paise)}"`];

export function toCsv(data: GroupFinance): string {
  const out = ['scope,campus_code,campus_name,month,section,line,amount_paise,amount_inr'];
  const put = (scope: string, code: string, name: string, month: string, section: string, line: string, paise: number | null) =>
    out.push([scope, text(code), text(name), month, section, line, ...amount(paise)].join(','));
  const statement = (scope: string, code: string, name: string, months: readonly Month[], total: Totals) => {
    const rows: Month[] = [...months, { month: 'total', ...total }];
    for (const m of rows) {
      for (const l of m.lines) put(scope, code, name, m.month, l.section, l.key, l.paise);
      put(scope, code, name, m.month, 'total', 'income', m.incomePaise);
      put(scope, code, name, m.month, 'total', 'expenses', m.expensesPaise);
      put(scope, code, name, m.month, 'total', 'net', m.netPaise);
    }
  };
  const ageing = (scope: string, code: string, name: string, a: Ageing | null) => {
    const buckets: [string, keyof Ageing][] = [
      ['not_due', 'notDuePaise'],
      ['1_30_days', 'days1To30Paise'],
      ['31_60_days', 'days31To60Paise'],
      ['61_90_days', 'days61To90Paise'],
      ['over_90_days', 'over90Paise'],
      ['total', 'totalPaise'],
    ];
    for (const [line, field] of buckets) {
      put(scope, code, name, `as of ${data.periodEnd}`, 'receivables', line, a ? (a[field] as number) : null);
    }
  };

  for (const b of data.branches) {
    statement('campus', b.code, b.name, b.months, b.total);
    ageing('campus', b.code, b.name, b.receivables);
  }
  statement('group', '', 'Consolidated', data.consolidated.months, data.consolidated.total);
  ageing('group', '', 'Consolidated', data.consolidated.receivables);
  out.push(['group', '', 'Consolidated', '', 'eliminations', 'inter_campus_transfers', ...(data.eliminations.recorded ? ['', ''] : ['none recorded', 'none recorded'])].join(','));
  return `${out.join('\r\n')}\r\n`;
}
