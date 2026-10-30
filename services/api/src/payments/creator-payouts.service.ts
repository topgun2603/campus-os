import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { rupees } from '../finance/finance.service';
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import type {
  CreatorCourseSales,
  CreatorCourseSalesPage,
  CreatorCourseSalesQuery,
  CreatorPayoutLine,
  CreatorPayoutLinesPage,
  CreatorPayoutLinesQuery,
  CreatorPayoutRefresh,
  CreatorPayouts,
  CreatorSales,
  CreatorSalesQuery,
  PayoutState,
  PlatformCreatorPayout,
  PlatformCreatorPayoutQuery,
} from './creator-payouts.dto';
import { pageOfList } from '../common/paging';
import { SettlementsService } from './settlements.service';

/** How far back a creator's own refresh asks the aggregator. */
const REFRESH_DAYS = 30;

/**
 * Creator payouts (S4-PAY-03, ADR-0020).
 *
 * Route settles each creator's leg to their bank on its own cycle, and the
 * creator's tenant records those settlements with the service every school
 * uses (`SettlementsService`, S2-PAY): their report is the fact, a
 * disagreement is reported and never resolved. This service adds two
 * readings of what is already recorded.
 *
 * **The creator's statement** - in their own tenant, per settlement: what
 * learners paid, the platform's commission and its GST, refunds, and the net
 * that is theirs, beside what the aggregator says reached the bank.
 *
 * **The platform's view** - the same lines copied, as totals, into the open
 * tenant (0172), so the platform's people read no creator's tenant. The copy
 * is rewritten on every pass; the platform's flag on a line survives it.
 */
@Injectable()
export class CreatorPayoutsService {
  private readonly logger = new Logger(CreatorPayoutsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
    private readonly settlements: SettlementsService,
  ) {}

  // ---------------------------------------------------------- the creator

  /**
   * The creator's sales per course in a period - by the day each was paid,
   * India time - with refunds, the platform's commission and its GST, and
   * the net. No buyer, not even the network's alias for one (C6).
   */
  async sales(query: CreatorSalesQuery): Promise<CreatorSales> {
    const from = query.from ?? null;
    const to = query.to ?? null;
    if (from && to && from > to) throw new UnprocessableEntityException('The period ends before it starts.');
    const rows = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        course_id: string;
        title: string;
        order_count: number;
        refunded_count: number;
        sales_paise: string;
        refunds_paise: string;
        commission_paise: string;
        commission_tax_paise: string;
      }>(
        `SELECT o.course_id, c.title,
                count(*)::int AS order_count,
                count(*) FILTER (WHERE o.status = 'refunded')::int AS refunded_count,
                sum(o.total_paise) AS sales_paise,
                coalesce(sum(o.total_paise) FILTER (WHERE o.status = 'refunded'), 0) AS refunds_paise,
                coalesce(sum(o.commission_paise) FILTER (WHERE o.status = 'paid'), 0) AS commission_paise,
                coalesce(sum(o.commission_tax_paise) FILTER (WHERE o.status = 'paid'), 0) AS commission_tax_paise
           FROM course_order o
           JOIN course c ON c.id = o.course_id
          WHERE o.kind = 'network' AND o.status IN ('paid', 'refunded')
            AND ($1::date IS NULL OR (o.paid_at AT TIME ZONE 'Asia/Kolkata')::date >= $1::date)
            AND ($2::date IS NULL OR (o.paid_at AT TIME ZONE 'Asia/Kolkata')::date <= $2::date)
          GROUP BY o.course_id, c.title
          ORDER BY count(*) DESC, c.title`,
        [from, to],
      );
      return rows;
    });
    const courses = rows.map((r): CreatorCourseSales => {
      const salesPaise = Number(r.sales_paise);
      const refundsPaise = Number(r.refunds_paise);
      const commissionPaise = Number(r.commission_paise);
      const commissionTaxPaise = Number(r.commission_tax_paise);
      return {
        courseId: r.course_id,
        title: r.title,
        orderCount: r.order_count,
        refundedCount: r.refunded_count,
        salesPaise,
        refundsPaise,
        commissionPaise,
        commissionTaxPaise,
        netPaise: salesPaise - refundsPaise - commissionPaise - commissionTaxPaise,
      };
    });
    const sum = (k: Exclude<keyof CreatorCourseSales, 'courseId' | 'title'>): number =>
      courses.reduce((n, c) => n + c[k], 0);
    return {
      from,
      to,
      courses,
      total: {
        courseId: '',
        title: '',
        orderCount: sum('orderCount'),
        refundedCount: sum('refundedCount'),
        salesPaise: sum('salesPaise'),
        refundsPaise: sum('refundsPaise'),
        commissionPaise: sum('commissionPaise'),
        commissionTaxPaise: sum('commissionTaxPaise'),
        netPaise: sum('netPaise'),
      },
    };
  }

  /** One page of the sales per course (S4-PUB-23): searched by title, sorted, paged. */
  async salesPage(query: CreatorCourseSalesQuery): Promise<CreatorCourseSalesPage> {
    const { courses } = await this.sales(query);
    const words = (query.q ?? '').trim().toLowerCase();
    const found = words ? courses.filter((c) => c.title.toLowerCase().includes(words)) : courses;
    const sort = query.sort ?? 'sales_desc';
    const [field, dir] = sort.split('_') as [string, 'asc' | 'desc'];
    const key = (c: CreatorCourseSales): number | string =>
      field === 'orders' ? c.orderCount : field === 'net' ? c.netPaise : field === 'title' ? c.title.toLowerCase() : c.salesPaise;
    const sorted = [...found].sort((a, b) => {
      const x = key(a);
      const y = key(b);
      const by = typeof x === 'string' ? x.localeCompare(y as string) : x - (y as number);
      return (dir === 'asc' ? by : -by) || a.title.localeCompare(b.title);
    });
    return pageOfList(sorted, query);
  }

  /** One page of the payout lines (S4-PUB-23): by state, by the day settled, sorted, with counts per state. */
  async linesPage(query: CreatorPayoutLinesQuery): Promise<CreatorPayoutLinesPage> {
    const { lines } = await this.statement();
    const inDates = (l: CreatorPayoutLine): boolean =>
      (!query.from && !query.to) ||
      (l.settledOn !== null && (!query.from || l.settledOn >= query.from) && (!query.to || l.settledOn <= query.to));
    const dated = lines.filter(inDates);
    const matching = query.states?.length ? dated.filter((l) => query.states!.includes(l.state)) : dated;
    if (query.sort) {
      const s = query.sort;
      matching.sort((a, b) =>
        s === 'net_desc'
          ? b.netPaise - a.netPaise
          : s === 'net_asc'
            ? a.netPaise - b.netPaise
            : s === 'oldest'
              ? (a.settledOn ?? '9999').localeCompare(b.settledOn ?? '9999')
              : (b.settledOn ?? '9999').localeCompare(a.settledOn ?? '9999'),
      );
    }
    const count = (state: PayoutState) => dated.filter((l) => l.state === state).length;
    return {
      ...pageOfList(matching, query),
      facets: { state: { pending: count('pending'), settled: count('settled'), failed: count('failed'), reversed: count('reversed') } },
    };
  }

  /** The signed-in creator's statement, read in their own tenant. */
  async statement(): Promise<CreatorPayouts> {
    return this.db.withCurrentTenant((client) => readStatement(client));
  }

  /**
   * Ask the aggregator what it has settled to this creator, write it down as
   * any school's settlements are, and copy the lines to the platform's view.
   * No payout account yet is not a failure: there is nothing to have settled.
   */
  async refresh(): Promise<CreatorPayoutRefresh> {
    const me = currentContext()?.tenantId;
    if (!me) throw new UnauthorizedException('Sign-in required.');
    let recorded = 0;
    try {
      recorded = (await this.settlements.importSettlements(REFRESH_DAYS)).recorded;
    } catch (error) {
      if (!/no payout account/i.test((error as Error)?.message ?? '')) throw error;
    }
    await this.sync(me, currentContext()?.actorLabel ?? 'The creator');
    return { recorded, payouts: await this.statement() };
  }

  /**
   * Copies one creator's lines into the open tenant. Called after every
   * import - the creator's refresh and the daily settlement cycle - and safe
   * to repeat: the same lines write the same rows.
   */
  async sync(sellerTenantId: string, actorLabel = 'Settlement cycle'): Promise<void> {
    const { lines, name } = await this.db.withTenant(sellerTenantId, async (client) => {
      const statement = await readStatement(client);
      const { rows } = await client.query<{ display_name: string }>(
        'SELECT display_name FROM creator_profile LIMIT 1',
      );
      return { lines: statement.lines, name: rows[0]?.display_name };
    });
    // Not a creator's tenant: there is no creator to copy.
    if (name === undefined) return;

    const open = await this.open.ids();
    await this.db.mutateAsTenant(
      { tenantId: open.tenantId, actorLabel, requestId: currentRequestId() },
      async (client, audit) => {
        const keys: string[] = [];
        for (const line of lines) {
          const key = line.settlementRef ?? line.state;
          keys.push(key);
          await client.query(
            `INSERT INTO market_creator_payout
               (tenant_id, branch_id, seller_tenant_id, seller_name, line_key, state, settlement_ref,
                settled_on, order_count, sales_paise, commission_paise, commission_tax_paise,
                refunds_paise, net_paise, settled_paise, synced_at)
             VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
                     $14, now())
             ON CONFLICT (tenant_id, seller_tenant_id, line_key) DO UPDATE
                SET seller_name = excluded.seller_name, state = excluded.state,
                    settlement_ref = excluded.settlement_ref, settled_on = excluded.settled_on,
                    order_count = excluded.order_count, sales_paise = excluded.sales_paise,
                    commission_paise = excluded.commission_paise,
                    commission_tax_paise = excluded.commission_tax_paise,
                    refunds_paise = excluded.refunds_paise, net_paise = excluded.net_paise,
                    settled_paise = excluded.settled_paise, synced_at = now()`,
            [
              open.branchId,
              sellerTenantId,
              name,
              key,
              line.state,
              line.settlementRef,
              line.settledOn,
              line.orderCount,
              line.salesPaise,
              line.commissionPaise,
              line.commissionTaxPaise,
              line.refundsPaise,
              line.netPaise,
              line.settledPaise,
            ],
          );
        }
        // A pending or failed line that is no longer either has gone.
        const { rowCount: removed } = await client.query(
          `DELETE FROM market_creator_payout
            WHERE seller_tenant_id = $1 AND NOT (line_key = ANY($2::text[]))`,
          [sellerTenantId, keys],
        );
        audit({
          action: 'market_creator_payout.synced',
          entityType: 'market_creator_payout',
          branchId: open.branchId,
          summary: `${name}: ${lines.length} payout line${lines.length === 1 ? '' : 's'} copied`,
          after: {
            sellerTenantId,
            lines: lines.length,
            removed: removed ?? 0,
            netPaise: lines.reduce((sum, l) => sum + l.netPaise, 0),
          },
        });
      },
    );
  }

  // --------------------------------------------------------- the platform

  async list(query: PlatformCreatorPayoutQuery): Promise<PlatformCreatorPayout[]> {
    const open = await this.open.ids();
    const rows = await this.db.withTenant(open.tenantId, async (client) => {
      const params: unknown[] = [];
      const where: string[] = [];
      if (query.state) {
        params.push(query.state);
        where.push(`state = $${params.length}`);
      }
      if (query.sellerTenantId) {
        params.push(query.sellerTenantId);
        where.push(`seller_tenant_id = $${params.length}`);
      }
      const { rows } = await client.query<PayoutRow>(
        `SELECT ${PAYOUT_COLUMNS} FROM market_creator_payout
          ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
          ORDER BY (state IN ('failed', 'reversed')) DESC, settled_on DESC NULLS FIRST, seller_name, id
          LIMIT 500`,
        params,
      );
      return rows;
    });
    return rows.map(toPlatform);
  }

  /** Puts a line in front of somebody: a failed transfer, a short settlement. */
  async flag(id: string, note: string): Promise<PlatformCreatorPayout> {
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
    const label = `${context.actorLabel ?? 'An operator'} (platform)`;
    const open = await this.open.ids();
    const row = await this.db.mutateAsTenant(
      { tenantId: open.tenantId, actorLabel: label, requestId: currentRequestId() },
      async (client, audit) => {
        const { rows } = await client.query<PayoutRow>(
          `SELECT ${PAYOUT_COLUMNS} FROM market_creator_payout WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const before = rows[0];
        if (!before) throw new NotFoundException('No such payout line.');
        if (before.flagged_at) throw new ConflictException('That line is flagged already.');
        const { rows: after } = await client.query<PayoutRow>(
          `UPDATE market_creator_payout
              SET flagged_at = now(), flagged_by_label = $2, flag_note = $3
            WHERE id = $1
            RETURNING ${PAYOUT_COLUMNS}`,
          [id, label, note.trim()],
        );
        audit({
          action: 'market_creator_payout.flagged',
          entityType: 'market_creator_payout',
          entityId: id,
          branchId: open.branchId,
          summary: `Flagged ${before.seller_name}’s ${before.state} payout of ${rupees(Number(before.net_paise))}`,
          reason: note.trim(),
          after: { sellerTenantId: before.seller_tenant_id, state: before.state, lineKey: before.line_key },
        });
        return after[0] as PayoutRow;
      },
    );
    // The platform's own trail too, as every platform act has one.
    await this.db.mutate((_client, audit) => {
      audit({
        action: 'market_creator_payout.flagged',
        entityType: 'market_creator_payout',
        entityId: id,
        summary: `Flagged ${row.seller_name}’s ${row.state} payout`,
        reason: note.trim(),
      });
      return Promise.resolve();
    });
    return toPlatform(row);
  }

  /** For the settlement cycle: copy the tenant's lines if it is a creator's. */
  async syncQuietly(tenantId: string): Promise<void> {
    try {
      await this.sync(tenantId);
    } catch (error) {
      // The copy is a view; the next pass writes it again.
      this.logger.warn(`Payout lines of ${tenantId}: ${(error as Error).message}`);
    }
  }
}

// ------------------------------------------------------------ statement

interface SaleRow {
  status: 'paid' | 'refunded';
  total_paise: string;
  commission_paise: string;
  commission_tax_paise: string;
  transfer_status: string | null;
  settlement_ref: string | null;
  settled_on: string | null;
  settlement_status: 'processed' | 'reversed' | 'failed' | null;
  settlement_net_paise: string | null;
}

/**
 * The creator's lines, from their own orders and settlements. The client
 * must be in the creator's tenant; row level security keeps it there.
 *
 * Every network sale that was paid is in exactly one line: its settlement's
 * once it has one, else failed if its transfer failed, else pending. A sale
 * refunded after it settled stays in that settlement's line, its refund shown
 * beside it - Route takes the leg back from a later payout, not this one.
 */
async function readStatement(client: PoolClient): Promise<CreatorPayouts> {
  const { rows: account } = await client.query('SELECT 1 FROM payout_account LIMIT 1');
  const { rows } = await client.query<SaleRow>(
    `SELECT o.status, o.total_paise, o.commission_paise, o.commission_tax_paise,
            p.transfer_status, s.provider_ref AS settlement_ref,
            to_char(s.settled_on, 'YYYY-MM-DD') AS settled_on, s.status AS settlement_status,
            s.net_paise AS settlement_net_paise
       FROM course_order o
       JOIN LATERAL (
              SELECT p.transfer_status, p.settlement_id
                FROM payment p
               WHERE p.course_order_id = o.id AND p.status IN ('succeeded', 'refunded')
               ORDER BY p.created_at DESC
               LIMIT 1
            ) p ON true
       LEFT JOIN settlement s ON s.id = p.settlement_id
      WHERE o.kind = 'network' AND o.status IN ('paid', 'refunded')`,
  );

  const lines = new Map<string, CreatorPayoutLine>();
  for (const row of rows) {
    const state: PayoutState = row.settlement_ref
      ? row.settlement_status === 'processed'
        ? 'settled'
        : (row.settlement_status ?? 'settled')
      : row.transfer_status === 'failed'
        ? 'failed'
        : 'pending';
    const key = row.settlement_ref ?? state;
    const line =
      lines.get(key) ??
      ({
        state,
        settlementRef: row.settlement_ref,
        settledOn: row.settled_on,
        orderCount: 0,
        salesPaise: 0,
        commissionPaise: 0,
        commissionTaxPaise: 0,
        refundsPaise: 0,
        netPaise: 0,
        settledPaise: row.settlement_net_paise === null ? null : Number(row.settlement_net_paise),
      } satisfies CreatorPayoutLine);
    const total = Number(row.total_paise);
    line.orderCount += 1;
    line.salesPaise += total;
    if (row.status === 'refunded') {
      // Repaid in full, and both legs taken back: nothing kept by anyone.
      line.refundsPaise += total;
    } else {
      line.commissionPaise += Number(row.commission_paise);
      line.commissionTaxPaise += Number(row.commission_tax_paise);
    }
    line.netPaise = line.salesPaise - line.commissionPaise - line.commissionTaxPaise - line.refundsPaise;
    lines.set(key, line);
  }

  const order: Record<PayoutState, number> = { failed: 0, pending: 1, reversed: 2, settled: 2 };
  const sorted = [...lines.values()].sort(
    (a, b) => order[a.state] - order[b.state] || (b.settledOn ?? '').localeCompare(a.settledOn ?? ''),
  );
  return {
    hasPayoutAccount: account.length > 0,
    lines: sorted,
    settledNetPaise: sorted.filter((l) => l.state === 'settled').reduce((sum, l) => sum + l.netPaise, 0),
    pendingNetPaise: sorted.filter((l) => l.state === 'pending').reduce((sum, l) => sum + l.netPaise, 0),
  };
}

// --------------------------------------------------------------- platform

const PAYOUT_COLUMNS = `id, seller_tenant_id, seller_name, line_key, state, settlement_ref,
       to_char(settled_on, 'YYYY-MM-DD') AS settled_on, order_count, sales_paise, commission_paise,
       commission_tax_paise, refunds_paise, net_paise, settled_paise, flagged_at, flagged_by_label,
       flag_note, synced_at`;

interface PayoutRow {
  id: string;
  seller_tenant_id: string;
  seller_name: string;
  line_key: string;
  state: PayoutState;
  settlement_ref: string | null;
  settled_on: string | null;
  order_count: number;
  sales_paise: string;
  commission_paise: string;
  commission_tax_paise: string;
  refunds_paise: string;
  net_paise: string;
  settled_paise: string | null;
  flagged_at: Date | null;
  flagged_by_label: string | null;
  flag_note: string | null;
  synced_at: Date;
}

function toPlatform(row: PayoutRow): PlatformCreatorPayout {
  return {
    id: row.id,
    sellerTenantId: row.seller_tenant_id,
    sellerName: row.seller_name,
    state: row.state,
    settlementRef: row.settlement_ref,
    settledOn: row.settled_on,
    orderCount: row.order_count,
    salesPaise: Number(row.sales_paise),
    commissionPaise: Number(row.commission_paise),
    commissionTaxPaise: Number(row.commission_tax_paise),
    refundsPaise: Number(row.refunds_paise),
    netPaise: Number(row.net_paise),
    settledPaise: row.settled_paise === null ? null : Number(row.settled_paise),
    flaggedAt: row.flagged_at?.toISOString() ?? null,
    flaggedBy: row.flagged_by_label,
    flagNote: row.flag_note,
    syncedAt: row.synced_at.toISOString(),
  };
}
