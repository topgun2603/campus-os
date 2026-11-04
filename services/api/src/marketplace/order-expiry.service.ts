import { Injectable, Logger } from '@nestjs/common';
import type { BeforeApplicationShutdown, OnApplicationBootstrap } from '@nestjs/common';
import { registerJob, runJob } from '../common/job-runs';
import { writeAuditEvents } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { OpenTenant } from '../open/open-tenant';
import { letGoOfCheckout, returnCashPart } from './checkout.service';
import { buyerTenants } from './orders.shared';

const ACTOR = 'System: order expiry';
const BATCH = 200;

const setting = (name: string, fallback: number): number => {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

/** How long an order may hold stock. Read each sweep, so a change needs no release. */
export function expiryTimes() {
  return {
    unpaidMinutes: setting('MARKET_UNPAID_MINUTES', 30),
    unacceptedHours: setting('MARKET_UNACCEPTED_HOURS', 48),
    uncollectedDays: setting('MARKET_UNCOLLECTED_DAYS', 3),
  };
}

export interface ExpirySweep {
  unpaid: number;
  unaccepted: number;
  uncollected: number;
  failedTenants: number;
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Orders do not hold stock for ever (S4-MKT-17, ADR-0031). An unpaid checkout, a cash order
 * no shop took on, and a cash pick-up nobody came for go back on sale. An order paid online
 * is never touched: money was taken, so undoing it is a refund, and a person's to make.
 */
@Injectable()
export class OrderExpiryService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(OrderExpiryService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
  ) {}

  onApplicationBootstrap(): void {
    const every = Number(process.env['ORDER_EXPIRY_SWEEP_MS'] ?? 300_000);
    if (!process.env['DATABASE_URL'] || !(every > 0)) return;
    registerJob('order_expiry', 'Orders letting go of stock', every);
    this.timer = setInterval(() => void runJob('order_expiry', () => this.sweep()), every);
    this.timer.unref();
  }

  beforeApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async sweep(): Promise<ExpirySweep> {
    const out: ExpirySweep = { unpaid: 0, unaccepted: 0, uncollected: 0, failedTenants: 0 };
    const platformId = await this.db.platformTenantId();
    if (!platformId) return out;
    const times = expiryTimes();
    for (const tenantId of await buyerTenants(this.db, await this.open.ids())) {
      try {
        out.unpaid += await this.unpaid(tenantId, platformId, times.unpaidMinutes);
        out.unaccepted += await this.cashParts(tenantId, platformId, {
          where: `status = 'placed' AND created_at < now() - make_interval(hours => ${times.unacceptedHours})`,
          action: 'store_order.expired_unaccepted',
          why: `No shop took this on within ${plural(times.unacceptedHours, 'hour')}, so it was called off.`,
        });
        out.uncollected += await this.cashParts(tenantId, platformId, {
          where: `status = 'ready_for_pickup' AND ready_at < now() - make_interval(days => ${times.uncollectedDays})`,
          action: 'store_order.expired_uncollected',
          why: `Not collected within ${plural(times.uncollectedDays, 'day')} of being ready, so it was called off.`,
        });
      } catch (error) {
        out.failedTenants += 1;
        this.logger.error(`Orders in ${tenantId} were not swept: ${(error as Error).message}`);
      }
    }
    return out;
  }

  /** One transaction each, so one that fails leaves the rest. A payment that arrives afterwards is recorded for a person to return. */
  private async unpaid(tenantId: string, platformId: string, minutes: number): Promise<number> {
    const late = `status = 'pending_payment' AND GREATEST(created_at, payment_opened_at) < now() - make_interval(mins => ${minutes})`;
    const { rows } = await this.db.withTenant(tenantId, (client) => client.query<{ id: string }>(`SELECT id FROM store_checkout WHERE ${late} ORDER BY created_at LIMIT ${BATCH}`));
    let done = 0;
    for (const { id } of rows) {
      const went = await this.db.withTenant(tenantId, async (client) => {
        const { rows: found } = await client.query<{ branch_id: string }>(`SELECT branch_id FROM store_checkout WHERE id = $1 AND ${late} FOR UPDATE SKIP LOCKED`, [id]);
        const row = found[0];
        if (!row) return false;
        await letGoOfCheckout(client, { id, why: `Not paid within ${plural(minutes, 'minute')}, so it was called off.`, action: 'store_checkout.expired', branchId: row.branch_id, platformId, tenantId, actorLabel: ACTOR });
        return true;
      });
      if (went) done += 1;
    }
    return done;
  }

  private async cashParts(tenantId: string, platformId: string, kind: { where: string; action: string; why: string }): Promise<number> {
    const late = `cash AND ${kind.where}`;
    const { rows } = await this.db.withTenant(tenantId, (client) => client.query<{ id: string }>(`SELECT id FROM store_order WHERE ${late} ORDER BY created_at LIMIT ${BATCH}`));
    let done = 0;
    for (const { id } of rows) {
      const went = await this.db.withTenant(tenantId, async (client) => {
        const { rows: found } = await client.query<{ status: string; branch_id: string; vendor_id: string; checkout_id: string | null; taxable_paise: string; created_at: Date }>(
          `SELECT status, branch_id, vendor_id, checkout_id, taxable_paise, created_at FROM store_order WHERE id = $1 AND ${late} FOR UPDATE SKIP LOCKED`,
          [id],
        );
        const row = found[0];
        if (!row) return false;
        await client.query("UPDATE store_order SET status = 'cancelled', status_reason = $2 WHERE id = $1", [id, kind.why]);
        await writeAuditEvents(client, { tenantId, actorLabel: ACTOR }, [
          { action: kind.action, entityType: 'store_order', entityId: id, branchId: row.branch_id, summary: kind.why, before: { status: row.status }, after: { status: 'cancelled' } },
        ]);
        await returnCashPart(client, { platformId, schoolId: tenantId, vendorId: row.vendor_id, orderId: id, row, actor: ACTOR });
        return true;
      });
      if (went) done += 1;
    }
    return done;
  }
}
