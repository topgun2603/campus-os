import { BadRequestException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { OpenTenant } from '../open/open-tenant';
import type {
  AnalyticsPeriod,
  AnalyticsPoint,
  MarketCreatorSales,
  MarketAnalytics,
  SignupPoint,
  TopCourse,
} from './analytics.dto';
import { SUPPRESS_BELOW } from './analytics.dto';

/** The marketplace's own clock: a sale on the evening of the 31st is October's. */
const ZONE = 'Asia/Kolkata';
/** Watched this share or more of a course: completed. */
const COMPLETE_BP = 9000;
/** A range longer than a year is a mistake in the dates, not a question. */
const MAX_DAYS = 366;

/** A count of people, withheld as null from 1 to 4: nothing about a person can be read off a small number. */
const shown = (n: number): number | null => (n > 0 && n < SUPPRESS_BELOW ? null : n);
const num = (v: string | number | null | undefined): number => Number(v ?? 0);

function todayInIndia(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * The platform's marketplace numbers (S4-API-18, ADR-0020).
 *
 * Read from copies in the open tenant only - the learner's record of each
 * purchase, which carries what was paid, the platform's commission (0204),
 * and when it was paid and refunded - so no other tenant is opened and no
 * cross-tenant function exists for it. A school's own in-school sales never
 * reach the open tenant, so they are not here.
 *
 * Money is never withheld; a count of people from 1 to 4 is.
 */
@Injectable()
export class MarketAnalyticsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
  ) {}

  async read(query: { from?: string; to?: string; period?: AnalyticsPeriod }, now = new Date()): Promise<MarketAnalytics> {
    const to = query.to ?? todayInIndia(now);
    const from = query.from ?? addDays(to, -29);
    const period = query.period ?? 'day';
    if (from > to) throw new BadRequestException('from is after to.');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > MAX_DAYS) {
      throw new BadRequestException(`At most ${MAX_DAYS} days at a time.`);
    }
    const { tenantId } = await this.open.ids();
    return this.db.withTenant(tenantId, (client) => this.compute(client, from, to, period));
  }

  private async compute(client: PoolClient, from: string, to: string, period: AnalyticsPeriod): Promise<MarketAnalytics> {
    // [start, end) in India time, and the bucket expression, shared by every read.
    const range = [from, addDays(to, 1), period, ZONE];
    const bucket = (col: string) => `date_trunc($3::text, ${col} AT TIME ZONE $4::text)::date`;
    const within = (col: string) =>
      `${col} >= ($1::date::timestamp AT TIME ZONE $4::text) AND ${col} < ($2::date::timestamp AT TIME ZONE $4::text)`;

    // For a read that buckets nothing, the same window with no period in it:
    // an unused parameter is one Postgres cannot give a type.
    const span = [from, addDays(to, 1), ZONE];
    const inSpan = (col: string) =>
      `${col} >= ($1::date::timestamp AT TIME ZONE $3::text) AND ${col} < ($2::date::timestamp AT TIME ZONE $3::text)`;

    const buckets = (
      await client.query<{ b: string }>(
        `SELECT to_char(g, 'YYYY-MM-DD') AS b
           FROM generate_series(date_trunc($3::text, $1::date::timestamp), ($2::date - 1)::timestamp, ('1 ' || $3::text)::interval) g`,
        range.slice(0, 3),
      )
    ).rows.map((r) => r.b);

    const sales = await client.query<{ b: string; kind: 'school' | 'creator'; n: string; gross: string; com: string; tax: string }>(
      `SELECT to_char(${bucket('p.paid_at')}, 'YYYY-MM-DD') AS b, e.seller_kind AS kind, count(*) AS n,
              sum(p.total_paise) AS gross, sum(p.commission_paise) AS com, sum(p.commission_tax_paise) AS tax
         FROM network_purchase p
         JOIN network_catalogue_entry e ON e.id = p.entry_id
        WHERE p.status IN ('paid', 'refunded') AND ${within('p.paid_at')}
        GROUP BY 1, 2`,
      range,
    );
    const refunds = await client.query<{ b: string; n: string; paise: string; com: string; tax: string }>(
      `SELECT to_char(${bucket('p.refunded_at')}, 'YYYY-MM-DD') AS b, count(*) AS n, sum(p.total_paise) AS paise,
              sum(p.commission_paise) AS com, sum(p.commission_tax_paise) AS tax
         FROM network_purchase p
        WHERE p.status = 'refunded' AND ${within('p.refunded_at')}
        GROUP BY 1`,
      range,
    );

    const points = new Map<string, AnalyticsPoint>(
      buckets.map((b) => [b, { bucket: b, orders: 0, grossPaise: 0, refundsPaise: 0, commissionPaise: 0 }]),
    );
    const totals = {
      orders: 0,
      grossPaise: 0,
      refundsPaise: 0,
      refundCount: 0,
      netPaise: 0,
      commissionPaise: 0,
      commissionTaxPaise: 0,
      school: { orders: 0, grossPaise: 0 },
      creator: { orders: 0, grossPaise: 0 },
    };
    for (const r of sales.rows) {
      const p = points.get(r.b);
      if (p) {
        p.orders += num(r.n);
        p.grossPaise += num(r.gross);
        p.commissionPaise += num(r.com);
      }
      totals.orders += num(r.n);
      totals.grossPaise += num(r.gross);
      totals.commissionPaise += num(r.com);
      totals.commissionTaxPaise += num(r.tax);
      totals[r.kind].orders += num(r.n);
      totals[r.kind].grossPaise += num(r.gross);
    }
    for (const r of refunds.rows) {
      const p = points.get(r.b);
      if (p) {
        p.refundsPaise += num(r.paise);
        p.commissionPaise -= num(r.com);
      }
      totals.refundsPaise += num(r.paise);
      totals.refundCount += num(r.n);
      totals.commissionPaise -= num(r.com);
      totals.commissionTaxPaise -= num(r.tax);
    }
    totals.netPaise = totals.grossPaise - totals.refundsPaise;

    // ----------------------------------------------------------- signups
    const signups = await client.query<{ b: string; who: 'adults' | 'children' | 'creators'; n: string }>(
      `SELECT to_char(${bucket('u.created_at')}, 'YYYY-MM-DD') AS b, 'adults' AS who, count(*) AS n
         FROM app_user u WHERE ${within('u.created_at')} GROUP BY 1
       UNION ALL
       SELECT to_char(${bucket('l.created_at')}, 'YYYY-MM-DD'), 'children', count(*)
         FROM learner_profile l WHERE ${within('l.created_at')} GROUP BY 1
       UNION ALL
       SELECT to_char(${bucket('f.first_at')}, 'YYYY-MM-DD'), 'creators', count(*)
         FROM (SELECT seller_tenant_id, min(created_at) AS first_at FROM network_catalogue_entry
                WHERE seller_kind = 'creator' GROUP BY seller_tenant_id) f
        WHERE ${within('f.first_at')} GROUP BY 1`,
      range,
    );
    const signupPoints = new Map<string, { adults: number; children: number; creators: number }>(
      buckets.map((b) => [b, { adults: 0, children: 0, creators: 0 }]),
    );
    const signupTotals = { adults: 0, children: 0, creators: 0 };
    for (const r of signups.rows) {
      const p = signupPoints.get(r.b);
      if (p) p[r.who] += num(r.n);
      signupTotals[r.who] += num(r.n);
    }
    const signupSeries: SignupPoint[] = [...signupPoints].map(([b, p]) => ({
      bucket: b,
      adults: shown(p.adults),
      children: shown(p.children),
      creators: shown(p.creators),
    }));

    // ------------------------------------------- courses, and completion
    const courses = await client.query<{
      entry_id: string;
      title: string;
      seller_name: string;
      seller_kind: 'school' | 'creator';
      n: string;
      gross: string;
      learners: string;
      done: string;
    }>(
      `SELECT p.entry_id, e.title, e.seller_name, e.seller_kind, count(*) AS n, sum(p.total_paise) AS gross,
              count(*) FILTER (WHERE p.status = 'paid') AS learners,
              count(*) FILTER (WHERE p.status = 'paid' AND p.watched_bp >= ${COMPLETE_BP}) AS done
         FROM network_purchase p
         JOIN network_catalogue_entry e ON e.id = p.entry_id
        WHERE p.status IN ('paid', 'refunded') AND ${inSpan('p.paid_at')}
        GROUP BY p.entry_id, e.title, e.seller_name, e.seller_kind`,
      span,
    );
    const asTop = (r: (typeof courses.rows)[number]): TopCourse => {
      const learners = num(r.learners);
      return {
        entryId: r.entry_id,
        title: r.title,
        sellerName: r.seller_name,
        sellerKind: r.seller_kind,
        orders: num(r.n),
        grossPaise: num(r.gross),
        completionBp: learners >= SUPPRESS_BELOW ? Math.round((num(r.done) * 10_000) / learners) : null,
      };
    };
    const all = courses.rows.map(asTop);
    const topBySales = [...all].sort((a, b) => b.grossPaise - a.grossPaise || b.orders - a.orders).slice(0, 10);
    const topByCompletion = all
      .filter((c) => c.completionBp !== null)
      .sort((a, b) => (b.completionBp ?? 0) - (a.completionBp ?? 0))
      .slice(0, 10);
    const learners = courses.rows.reduce((n, r) => n + num(r.learners), 0);
    const done = courses.rows.reduce((n, r) => n + num(r.done), 0);

    // ---------------------------------------------------------- refunds
    const asked = await client.query<{ route: 'policy' | 'dispute'; status: string; n: string; paise: string }>(
      `SELECT r.route, r.status, count(*) AS n, sum(p.total_paise) AS paise
         FROM network_refund_request r
         JOIN network_purchase p ON p.tenant_id = r.tenant_id AND p.id = r.purchase_id
        WHERE ${inSpan('r.created_at')}
        GROUP BY 1, 2`,
      span,
    );
    const refundRoutes = { policy: { count: 0, paise: 0 }, dispute: { count: 0, paise: 0 }, open: 0, declined: 0 };
    for (const r of asked.rows) {
      refundRoutes[r.route].count += num(r.n);
      refundRoutes[r.route].paise += num(r.paise);
      if (r.status === 'open') refundRoutes.open += num(r.n);
      if (r.status === 'declined') refundRoutes.declined += num(r.n);
    }

    // --------------------------------------------------------- creators
    const creators = await client.query<{ seller_tenant_id: string; name: string; n: string; gross: string; com: string }>(
      `SELECT p.seller_tenant_id, max(e.seller_name) AS name, count(*) AS n, sum(p.total_paise) AS gross,
              sum(p.commission_paise) AS com
         FROM network_purchase p
         JOIN network_catalogue_entry e ON e.id = p.entry_id
        WHERE e.seller_kind = 'creator' AND p.status IN ('paid', 'refunded') AND ${inSpan('p.paid_at')}
        GROUP BY p.seller_tenant_id
        ORDER BY sum(p.total_paise) DESC
        LIMIT 20`,
      span,
    );

    return {
      from,
      to,
      period,
      suppressBelow: SUPPRESS_BELOW,
      totals,
      series: [...points.values()],
      signups: {
        adults: shown(signupTotals.adults),
        children: shown(signupTotals.children),
        creators: shown(signupTotals.creators),
        series: signupSeries,
      },
      topBySales,
      topByCompletion,
      completion: {
        learners: shown(learners),
        rateBp: learners >= SUPPRESS_BELOW ? Math.round((done * 10_000) / learners) : null,
      },
      refunds: refundRoutes,
      creators: creators.rows.map(
        (r): MarketCreatorSales => ({
          sellerTenantId: r.seller_tenant_id,
          name: r.name,
          orders: num(r.n),
          grossPaise: num(r.gross),
          commissionPaise: num(r.com),
        }),
      ),
    };
  }
}
