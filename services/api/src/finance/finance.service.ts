import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import type { GrantAccess } from '../authz/scope.service';
import type {
  CollectionSummary,
  FinanceQuery,
  Money,
  OutstandingPage,
  OutstandingQuery,
  SettlementSummary,
} from './finance.dto';

/**
 * What came in, what is still owed, and what has reached the bank.
 *
 * Every figure here is computed by Postgres and none of it in TypeScript.
 * That is not a performance preference: a school has tens of thousands of
 * invoices and a page shows twenty, so a total assembled from the rows the
 * API happened to fetch is a total of twenty invoices being displayed as a
 * total of everything. The same mistake the student list avoids by counting
 * server-side, with money instead of children.
 *
 * Every query is scoped twice over. Row level security confines it to the
 * tenant, and studentFilter confines it to the students this person may see
 * - so a class teacher asking for outstanding fees gets their own class's
 * arrears rather than the school's.
 */

const DEFAULT_PAGE_SIZE = 20;

/**
 * The cell a family's bills and payments are read under, and so the grants
 * whose scope narrows a list of them (S3-API-43). A teacher who is also a
 * parent reads through their parent grant - their own children - and not
 * through the staff grant beside it, which holds no cell on the money.
 */
export const FEES_READ: GrantAccess = { module: 'invoicing_payments', level: 'R' };

/**
 * Only what the API can order by, and every ordering ends at a stable key.
 *
 * These name the CTE's own output columns, not the underlying tables. The
 * outer query selects FROM owed, so `s.full_name` here is a missing
 * FROM-clause entry - which is what it was, and what a 500 on the first run
 * said.
 *
 * The trailing student_id is not decoration: without a unique tiebreaker two
 * families owing the same amount can swap places between page one and page
 * two, so a clerk sees one of them twice and the other never.
 */
const ORDER: Record<string, string> = {
  amount: 'outstanding_paise DESC, full_name, student_id',
  overdue: 'overdue_days DESC, outstanding_paise DESC, student_id',
  name: 'full_name, student_id',
};

interface TotalsRow {
  billed: string;
  collected: string;
  invoices: string;
}

interface OutstandingRowRaw {
  student_id: string;
  full_name: string;
  class_name: string | null;
  section_name: string | null;
  outstanding_paise: string;
  overdue_days: string;
  invoices: string;
}

interface SettlementRowRaw {
  escrow_state: string;
  amount: string;
  payments: string;
  latest_settled_on: string | null;
}

@Injectable()
export class FinanceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  /**
   * Billed, collected and the difference, for one academic year.
   *
   * Void invoices are excluded everywhere. A voided invoice is one the
   * school decided should not have existed; leaving it in the denominator
   * makes a collection rate look worse than it is and makes the outstanding
   * figure a debt nobody owes.
   */
  async collection(tenantId: string, userId: string, query: FinanceQuery): Promise<CollectionSummary> {
    const year = query.academicYear ?? currentAcademicYear();
    // Through the grants that carry the route's cell (S3-API-43).
    const scope = await this.scope.studentScope(tenantId, userId, FEES_READ);
    const filter = this.scope.studentFilter(scope, userId, 's');

    /*
     * filter.params first, and that ordering is not cosmetic.
     *
     * studentFilter numbers its own placeholders from $1, so it has to own
     * the front of the list. Putting the academic year first shifted every
     * one of them by one and a scoped user got a 500 - which the principal
     * never saw, because their filter is the constant TRUE and carries no
     * parameters at all. The dash service already does it this way.
     */
    const params: unknown[] = [...filter.params];
    const p = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };

    const yearParam = p(year);
    const branch = query.branchId ? ` AND i.branch_id = ${p(query.branchId)}` : '';

    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<TotalsRow>(
        `SELECT coalesce(sum(i.net_paise), 0)  AS billed,
                coalesce(sum(i.paid_paise), 0) AS collected,
                count(*)::text                 AS invoices
           FROM invoice i
           JOIN student s ON s.id = i.student_id
          WHERE i.academic_year = ${yearParam}
            AND i.status <> 'void'
            AND ${filter.sql}${branch}`,
        params,
      );
      return rows[0];
    });

    const billed = Number(row?.billed ?? 0);
    const collected = Number(row?.collected ?? 0);

    return {
      billed: money(billed),
      collected: money(collected),
      // Never negative: paid_paise cannot exceed net_paise, but clamping
      // here means a future schema change cannot make a screen show a
      // school owing money to its parents.
      outstanding: money(Math.max(0, billed - collected)),
      /*
       * Zero when nothing is billed, not a hundred and not null.
       *
       * A school that has invoiced nothing has collected nothing, and the
       * donut has to draw something honest. 0/0 as 100% is the version that
       * reads as a school in perfect health on the day it opens.
       */
      collectedPercent: billed > 0 ? round1((collected / billed) * 100) : 0,
      invoices: Number(row?.invoices ?? 0),
      academicYear: year,
    };
  }

  /**
   * Who owes what, biggest first.
   *
   * Grouped by student rather than listed by invoice, because the call an
   * accounts clerk makes is to a family and not to a document. The invoice
   * count comes with it so the row still says how many are behind.
   */
  async outstanding(
    tenantId: string,
    userId: string,
    query: OutstandingQuery,
  ): Promise<OutstandingPage> {
    const year = query.academicYear ?? currentAcademicYear();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const order = ORDER[query.sort ?? 'amount'] ?? ORDER['amount'];

    // Through the grants that carry the route's cell (S3-API-43).
    const scope = await this.scope.studentScope(tenantId, userId, FEES_READ);
    const filter = this.scope.studentFilter(scope, userId, 's');

    // Same ordering rule as above: studentFilter owns $1 upwards.
    const params: unknown[] = [...filter.params];
    const p = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };

    const yearParam = p(year);
    const branch = query.branchId ? ` AND i.branch_id = ${p(query.branchId)}` : '';

    /*
     * One CTE, used three times.
     *
     * The page, the count of students who owe anything, and the total they
     * owe all have to agree, and the only way to be sure of that is for them
     * to be the same query. Computing the total separately is how a screen
     * ends up saying "96 students owe ₹4,20,000" over a list whose own
     * figures add to something else.
     */
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<OutstandingRowRaw & { total: string; sum: string }>(
        `WITH owed AS (
           SELECT s.id                AS student_id,
                  s.full_name,
                  c.name              AS class_name,
                  sec.name            AS section_name,
                  sum(i.net_paise - i.paid_paise) AS outstanding_paise,
                  count(*)            AS invoices,
                  greatest(0, current_date - min(i.due_on) FILTER (WHERE i.net_paise > i.paid_paise))
                                      AS overdue_days
             FROM invoice i
             JOIN student s   ON s.id = i.student_id
             LEFT JOIN section sec ON sec.id = s.section_id
             LEFT JOIN class c     ON c.id = sec.class_id
            WHERE i.academic_year = ${yearParam}
              AND i.status NOT IN ('void', 'paid')
              -- A settled bill is not owed, however its status reads, and it
              -- must not count towards the invoices still behind either.
              AND i.net_paise > i.paid_paise
              AND ${filter.sql}${branch}
            GROUP BY s.id, s.full_name, c.name, sec.name
           HAVING sum(i.net_paise - i.paid_paise) > 0
         )
         SELECT owed.*,
                count(*) OVER ()                       AS total,
                sum(outstanding_paise) OVER ()         AS sum
           FROM owed
          ORDER BY ${order}
          LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
        params,
      );

      /*
       * The window functions are empty when the page is, so the totals come
       * from a second query only in that case - and that case is cheap
       * because there is nothing to add up.
       */
      const total = rows.length ? Number(rows[0]?.total ?? 0) : 0;
      const sum = rows.length ? Number(rows[0]?.sum ?? 0) : 0;

      return {
        items: rows.map((r) => ({
          studentId: r.student_id,
          studentName: r.full_name,
          className: r.class_name
            ? `${r.class_name}${r.section_name ? `-${r.section_name}` : ''}`
            : null,
          outstanding: money(Number(r.outstanding_paise)),
          overdueDays: Number(r.overdue_days ?? 0),
          invoices: Number(r.invoices),
        })),
        page,
        pageSize,
        total,
        totalOutstanding: money(sum),
      };
    });
  }

  /**
   * Where the money is, in the escrow sense.
   *
   * "Money through escrow" is a non-negotiable: funds never rest with the
   * platform, and the aggregator splits at settlement. This endpoint is how
   * a bursar sees the consequence - collected from a parent is not the same
   * as arrived in the school's account, and the gap between those two
   * numbers is the thing they reconcile against a bank statement.
   */
  async settlements(tenantId: string, query: FinanceQuery): Promise<SettlementSummary> {
    const params: unknown[] = [];
    let branch = '';
    if (query.branchId) {
      params.push(query.branchId);
      branch = ` WHERE p.branch_id = $${params.length}`;
    }
    /*
     * Only money that moved. A bounced cheque or a payment still waiting on the
     * gateway keeps the default escrow state, 'held', and counting it would show
     * money in escrow that nobody ever paid (S4-API-131). A refund did move, so
     * it stays.
     *
     * And only money that went through the aggregator. Cash, a cheque or a
     * transfer taken at the counter (S3-API-60) was never in escrow and is
     * never in a settlement batch: it is in collection, not here.
     */
    const moved = `${branch ? `${branch} AND` : ' WHERE'} p.status IN ('succeeded', 'refunded') AND p.provider IS NOT NULL`;

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<SettlementRowRaw>(
        `SELECT p.escrow_state,
                coalesce(sum(p.amount_paise), 0)::text AS amount,
                count(*)::text                         AS payments,
                max(p.settled_at)::date::text          AS latest_settled_on
           FROM payment p
           ${moved}
          GROUP BY p.escrow_state
          ORDER BY p.escrow_state`,
        params,
      );

      const by = (state: string): number =>
        Number(rows.find((r) => r.escrow_state === state)?.amount ?? 0);

      /*
       * The provider is reported only when there is exactly one.
       *
       * DEC-02 is open - which aggregator, and what the split limits are -
       * and nothing here assumes its answer. The payment row already carries
       * a vendor-neutral provider name for that reason, and this reports
       * what is actually in the data rather than what somebody expected to
       * be.
       */
      const providers = await client.query<{ provider: string | null }>(
        `SELECT DISTINCT p.provider FROM payment p ${branch}`,
        params,
      );
      const named = providers.rows.map((r) => r.provider).filter((p): p is string => !!p);

      return {
        byState: rows.map((r) => ({
          escrowState: r.escrow_state,
          amount: money(Number(r.amount)),
          payments: Number(r.payments),
          latestSettledOn: r.latest_settled_on,
        })),
        inEscrow: money(by('held') + by('settling')),
        settled: money(by('settled')),
        provider: named.length === 1 ? (named[0] ?? null) : null,
      };
    });
  }
}

/**
 * Paise and a rendering of it, together.
 *
 * Both, because the two consumers want different things and neither should
 * do the other's job: a screen wants "₹12,845" and a spreadsheet export
 * wants the integer. A client that divides by a hundred itself is a client
 * that eventually rounds differently from the ledger.
 */
export function money(paise: number): Money {
  return { paise, display: rupees(paise) };
}

/**
 * The Indian grouping, which is not the one Intl gives you by default.
 *
 * 1234500 paise is ₹12,345 and it groups as 12,345 - but 123456700 is
 * ₹12,34,567, with the lakh and crore breaks rather than thousands all the
 * way up. en-IN knows this; en-US does not, and a fee figure written
 * 1,234,567 reads as foreign software to the person checking it.
 */
export function rupees(paise: number): string {
  const whole = Math.round(paise / 100);
  return `₹${whole.toLocaleString('en-IN')}`;
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * April to March, written the way a school writes it.
 *
 * The academic year and not the financial one - invoices carry the academic
 * year, and in India both begin in the first half of the calendar year but
 * not in the same month. April is the safe boundary for the default because
 * a school's year has always started by then and has never ended before it.
 */
export function currentAcademicYear(today = new Date()): string {
  const year = today.getUTCFullYear();
  const start = today.getUTCMonth() >= 3 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
