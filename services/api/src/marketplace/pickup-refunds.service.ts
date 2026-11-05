import { ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException, UnprocessableEntityException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { writeAuditEvents, type AuditEvent } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import { Razorpay } from '../payments/razorpay';
import { returnSales, returnStock } from './checkout.service';
import { feeOf } from './market-fee.service';
import type { UncollectedOrder } from './marketplace.dto';
import { expiryTimes } from './order-expiry.service';
import { buyerTenants } from './orders.shared';

/** A claim older than this is a run that died: longer than every call it makes can wait. */
const CLAIM_MINUTES = 5;

interface Targets {
  /** Each transfer's total reversed once this refund is through. */
  reversals: { transferId: string; amount: number; target: number }[];
  /** The payment's total refunded once this refund is through. */
  refundTarget: number;
}

interface Claimed {
  paymentId: string;
  providerOrderId: string;
  amount: number;
  legs: { account: string; amount: number; own: boolean }[];
  targets: Targets | null;
  why: string;
  actor: Actor;
}

interface Actor {
  userId: string;
  label: string;
}

/**
 * A pick-up paid online and never collected (S4-MKT-22, ADR-0031). The clock only puts it in
 * front of a person. The money is still held, because a pick-up pays the shop only when the
 * buyer's code is entered, and refunding it touches nobody else: one payment can cover several
 * sellers, so this reverses this order's share of each transfer and refunds that amount alone.
 * `reverse_all` is not used, since on a part of a split payment it cannot say whose money to take.
 *
 * The money first, then the record, as every refund here: nothing claims what the aggregator
 * refused. Stopped part way, the order stays out of the shop's hands and asking again finishes it.
 */
@Injectable()
export class PickupRefundsService {
  private readonly logger = new Logger(PickupRefundsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
    private readonly razorpay: Razorpay,
  ) {}

  async list(): Promise<UncollectedOrder[]> {
    const days = expiryTimes().uncollectedRefundDays;
    const out: (UncollectedOrder & { vendorId: string })[] = [];
    for (const tenantId of await buyerTenants(this.db, await this.open.ids())) {
      const rows = await this.db.withTenant(tenantId, async (client) => {
        const found = await client.query<QueueRow>(
          `SELECT o.id, o.checkout_id, o.vendor_id, o.ready_at, o.taxable_paise, o.gst_paise, o.total_paise, o.ship_to_name, o.ship_to_phone,
                  c.fee_rate_bp, c.fee_gst_rate_bp, r.state, r.last_error, r.decided_by_label
             FROM store_order o
             JOIN store_checkout c ON c.id = o.checkout_id
             LEFT JOIN store_order_refund r ON r.order_id = o.id
            WHERE o.fulfilment = 'pickup' AND NOT o.cash AND o.status = 'ready_for_pickup' AND o.escrow_state = 'held'
              AND (r.id IS NOT NULL OR o.ready_at < now() - make_interval(days => $1))
            ORDER BY o.ready_at`,
          [days],
        );
        return found.rows;
      });
      for (const r of rows) {
        out.push({
          id: r.id,
          tenantId,
          vendorId: r.vendor_id,
          number: `MK-${r.checkout_id.slice(-8).toUpperCase()}`,
          sellerName: '',
          buyerName: r.ship_to_name,
          buyerPhone: r.ship_to_phone,
          amountPaise: refundOf(r),
          readyAt: (r.ready_at as Date).toISOString(),
          refund: r.state === 'processing' || r.state === 'failed' ? r.state : 'due',
          lastError: r.last_error,
          decidedByLabel: r.decided_by_label,
        });
      }
    }
    const platformId = await this.db.platformTenantId();
    if (platformId && out.length) {
      const names = await this.db.withTenant(platformId, async (client) => {
        const { rows } = await client.query<{ id: string; display_name: string }>('SELECT id, display_name FROM vendor WHERE id = ANY($1::uuid[])', [[...new Set(out.map((o) => o.vendorId))]]);
        return new Map(rows.map((v) => [v.id, v.display_name]));
      });
      for (const o of out) o.sellerName = names.get(o.vendorId) ?? 'A seller';
    }
    return out.map(({ vendorId: _vendorId, ...order }) => order);
  }

  async refund(tenantId: string, orderId: string, note: string): Promise<void> {
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException();
    const actor: Actor = { userId: context.userId, label: `${context.actorLabel ?? 'An operator'} (platform)` };
    const said = note.trim();
    if (!said) throw new UnprocessableEntityException({ statusCode: 422, message: 'Write down why this is being refunded.', field: 'note' });
    if (!(await buyerTenants(this.db, await this.open.ids())).includes(tenantId)) throw new NotFoundException('No such order.');
    const platformId = await this.db.platformTenantId();
    if (!platformId) throw new ServiceUnavailableException('The marketplace is not set up.');

    const claimed = await this.claim(tenantId, orderId, said, actor);
    let refundRef: string | null;
    try {
      refundRef = await this.moveTheMoney(tenantId, orderId, claimed);
    } catch (error) {
      const why = (error as Error).message;
      this.logger.error(`Order ${orderId}: the refund stopped: ${why}`);
      await this.stopped(tenantId, orderId, why, actor);
      throw new ServiceUnavailableException(`The refund did not finish: ${why}. The shop cannot hand this order over now. Try again, and it carries on from where it stopped.`);
    }
    await this.finish(tenantId, orderId, platformId, claimed, refundRef);
  }

  /** Takes the order out of the shop's hands, in the same lock a hand-over takes. */
  private claim(tenantId: string, orderId: string, note: string, actor: Actor): Promise<Claimed> {
    return this.db.mutateAsTenant({ tenantId, userId: actor.userId, actorLabel: actor.label }, async (client, audit) => {
      const { rows } = await client.query<ClaimRow>(
        `SELECT o.status, o.cash, o.fulfilment, o.escrow_state, o.branch_id, o.checkout_id, o.ready_at, o.taxable_paise, o.gst_paise, o.total_paise, o.vendor_account_ref, o.platform_account_ref, o.commission_paise, o.commission_gst_paise, o.vendor_leg_paise,
                c.provider_order_id, c.provider_payment_id, c.fee_account_ref, c.fee_rate_bp, c.fee_gst_rate_bp
           FROM store_order o JOIN store_checkout c ON c.id = o.checkout_id
          WHERE o.id = $1 FOR UPDATE OF o`,
        [orderId],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such order.');
      const days = expiryTimes().uncollectedRefundDays;
      const amount = refundOf(row);
      const legs = legsOf(row);
      const { rows: mine } = await client.query<{ state: string; targets: Targets | null; stale: boolean }>(
        `SELECT state, targets, updated_at < now() - make_interval(mins => $2) AS stale FROM store_order_refund WHERE order_id = $1`,
        [orderId, CLAIM_MINUTES],
      );
      const already = mine[0];
      if (already?.state === 'done') throw new ConflictException('This order has already been refunded.');
      if (already?.state === 'processing' && !already.stale) throw new ConflictException('Someone is refunding this order right now.');
      if (!already) {
        if (row.fulfilment !== 'pickup' || row.cash || row.status !== 'ready_for_pickup' || row.escrow_state !== 'held') throw new ConflictException(`This order is ${row.status}, so it is not one to refund here.`);
        if (!row.ready_at || row.ready_at.getTime() > Date.now() - days * 86_400_000) throw new ConflictException(`A buyer has ${days} days to collect, so this is not due yet.`);
        const { rows: other } = await client.query("SELECT 1 FROM store_order_refund WHERE checkout_id = $1 AND order_id <> $2 AND state <> 'done' LIMIT 1", [row.checkout_id, orderId]);
        // Targets are read from totals on one payment, so two at once would count each other.
        if (other.length) throw new ConflictException('Another part of this order is being refunded. Finish that one first.');
      }
      if (!row.provider_order_id || !row.provider_payment_id) throw new ConflictException('The aggregator has no payment on record for this order, so it cannot be refunded here.');
      if (already) {
        await client.query("UPDATE store_order_refund SET state = 'processing', last_error = NULL WHERE order_id = $1", [orderId]);
      } else {
        await client.query(
          'INSERT INTO store_order_refund (tenant_id, branch_id, order_id, checkout_id, amount_paise, note, decided_by, decided_by_label) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
          [tenantId, row.branch_id, orderId, row.checkout_id, amount, note, actor.userId, actor.label],
        );
      }
      audit({ action: 'store_order.refund_started', entityType: 'store_order', entityId: orderId, branchId: row.branch_id, summary: note, after: { amountPaise: amount, retry: Boolean(already) } });
      return {
        paymentId: row.provider_payment_id,
        providerOrderId: row.provider_order_id,
        amount,
        legs,
        targets: already?.targets ?? null,
        why: `Not collected within ${days} days of being ready, so it was refunded.`,
        actor,
      };
    });
  }

  /** Each step reads the aggregator's own total first, so a call that went unanswered is not made twice. */
  private async moveTheMoney(tenantId: string, orderId: string, c: Claimed): Promise<string | null> {
    const notes = { store_order_id: orderId };
    const transfers = await this.razorpay.orderTransfers(c.providerOrderId);
    let targets = c.targets;
    if (!targets) {
      const reversals = c.legs.map((leg) => {
        const transfer = transfers.find((t) => t.recipient === leg.account && (leg.own ? t.notes?.['store_order_id'] === orderId : t.notes?.['leg'] === 'platform'));
        if (!transfer) throw new Error('the aggregator names no transfer for this order');
        return { transferId: transfer.id, amount: leg.amount, target: Number(transfer.amount_reversed ?? 0) + leg.amount };
      });
      const payment = await this.razorpay.getPayment(c.paymentId);
      targets = { reversals, refundTarget: Number(payment.amount_refunded ?? 0) + c.amount };
      // Written before anything moves, or a retry could not tell what this run had done.
      await this.db.withTenant(tenantId, (client) => client.query('UPDATE store_order_refund SET targets = $2 WHERE order_id = $1', [orderId, JSON.stringify(targets)]));
    }
    for (const leg of targets.reversals) {
      const now = Number(transfers.find((t) => t.id === leg.transferId)?.amount_reversed ?? 0);
      if (leg.target > now) await this.razorpay.reverseTransfer({ transferId: leg.transferId, amountPaise: leg.target - now, notes });
    }
    const payment = await this.razorpay.getPayment(c.paymentId);
    const left = targets.refundTarget - Number(payment.amount_refunded ?? 0);
    if (left <= 0) return null;
    return (await this.razorpay.refundWithoutReversal({ paymentId: c.paymentId, amountPaise: left, notes })).id;
  }

  private stopped(tenantId: string, orderId: string, why: string, actor: Actor): Promise<void> {
    return this.db.mutateAsTenant({ tenantId, userId: actor.userId, actorLabel: actor.label }, async (client, audit) => {
      await client.query("UPDATE store_order_refund SET state = 'failed', last_error = $2 WHERE order_id = $1", [orderId, why.slice(0, 500)]);
      audit({ action: 'store_order.refund_stopped', entityType: 'store_order', entityId: orderId, summary: 'The refund stopped part way. Asking again carries on from there.', after: { why: why.slice(0, 500) } });
    });
  }

  /** The record of it, all or nothing, starting and ending in the buyer's tenant. */
  private finish(tenantId: string, orderId: string, platformId: string, c: Claimed, refundRef: string | null): Promise<void> {
    return this.db.withTenant(tenantId, async (client: PoolClient) => {
      const who = { userId: c.actor.userId, actorLabel: c.actor.label, requestId: currentRequestId() };
      const { rows } = await client.query<{ vendor_id: string; branch_id: string; taxable_paise: string; created_at: Date }>('SELECT vendor_id, branch_id, taxable_paise, created_at FROM store_order WHERE id = $1 FOR UPDATE', [orderId]);
      const row = rows[0] as { vendor_id: string; branch_id: string; taxable_paise: string; created_at: Date };
      await client.query("UPDATE store_order SET status = 'refunded', escrow_state = 'reversed', status_reason = $2 WHERE id = $1", [orderId, c.why]);
      await client.query("UPDATE store_order_refund SET state = 'done', provider_refund_ref = $2, last_error = NULL, finished_at = now() WHERE order_id = $1", [orderId, refundRef]);
      await client.query('UPDATE print_file SET delete_after = now() WHERE order_id = $1', [orderId]);
      const { rows: lines } = await client.query<{ sku_id: string; variant_id: string | null; quantity: number }>('SELECT sku_id, variant_id, quantity FROM store_order_line WHERE order_id = $1 AND sku_id IS NOT NULL ORDER BY sku_id', [orderId]);
      await writeAuditEvents(client, { tenantId, ...who }, [
        { action: 'store_order.refunded', entityType: 'store_order', entityId: orderId, branchId: row.branch_id, summary: c.why, before: { status: 'ready_for_pickup' }, after: { status: 'refunded', amountPaise: c.amount, refundRef } },
      ]);

      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', platformId]);
      const events: AuditEvent[] = [];
      await returnStock(client, lines, events);
      await returnSales(client, row.vendor_id, row.created_at, Number(row.taxable_paise));
      await writeAuditEvents(client, { tenantId: platformId, ...who }, events);
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
    });
  }
}

interface QueueRow {
  id: string;
  checkout_id: string;
  vendor_id: string;
  ready_at: Date | null;
  taxable_paise: string;
  gst_paise: string;
  total_paise: string;
  ship_to_name: string;
  ship_to_phone: string;
  fee_rate_bp: number | null;
  fee_gst_rate_bp: number | null;
  state: string | null;
  last_error: string | null;
  decided_by_label: string | null;
}

interface ClaimRow {
  status: string;
  cash: boolean;
  fulfilment: string;
  escrow_state: string;
  branch_id: string;
  checkout_id: string;
  ready_at: Date | null;
  taxable_paise: string;
  gst_paise: string;
  total_paise: string;
  vendor_account_ref: string;
  platform_account_ref: string | null;
  commission_paise: string;
  commission_gst_paise: string;
  vendor_leg_paise: string;
  provider_order_id: string | null;
  provider_payment_id: string | null;
  fee_account_ref: string | null;
  fee_rate_bp: number | null;
  fee_gst_rate_bp: number | null;
}

/** The buyer's fee on this part, worked out as it was charged at checkout. */
function feeOn(r: { taxable_paise: string; gst_paise: string; fee_rate_bp: number | null; fee_gst_rate_bp: number | null }): { fee: number; feeGst: number } {
  if (r.fee_rate_bp === null || r.fee_gst_rate_bp === null) return { fee: 0, feeGst: 0 };
  return feeOf(Number(r.taxable_paise) + Number(r.gst_paise), { rateBp: r.fee_rate_bp, gstRateBp: r.fee_gst_rate_bp });
}

function refundOf(r: { total_paise: string; taxable_paise: string; gst_paise: string; fee_rate_bp: number | null; fee_gst_rate_bp: number | null }): number {
  const { fee, feeGst } = feeOn(r);
  return Number(r.total_paise) + fee + feeGst;
}

/** Whose transfers this part's money went on: the seller's own, and its share of the platform's. */
function legsOf(r: ClaimRow): { account: string; amount: number; own: boolean }[] {
  const platform = new Map<string, number>();
  const commission = Number(r.commission_paise) + Number(r.commission_gst_paise);
  if (commission > 0 && r.platform_account_ref) platform.set(r.platform_account_ref, commission);
  const { fee, feeGst } = feeOn(r);
  if (fee + feeGst > 0 && r.fee_account_ref) platform.set(r.fee_account_ref, (platform.get(r.fee_account_ref) ?? 0) + fee + feeGst);
  return [{ account: r.vendor_account_ref, amount: Number(r.vendor_leg_paise), own: true }, ...[...platform].map(([account, amount]) => ({ account, amount, own: false }))];
}
