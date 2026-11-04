import { ConflictException, Injectable, Logger, NotFoundException, NotImplementedException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { Razorpay } from '../payments/razorpay';
import type { RazorpayPaymentEntity } from '../payments/payments.service';
import type { MarkChargePaid, SellerChargeView, SellerConcessionInput, SellerConcessionView, SellerPricingInput, SellerPricingView, VendorPlan } from './marketplace.dto';
import { DEFAULT_SELLER_PRICING, addDays, monthCharge, monthOf, nextMonth, pricingAt, type SellerPricing } from './seller-pricing';

const logger = new Logger('SellerCharges');
const HOUR = 3_600_000;

interface ChargeRow {
  id: string;
  vendor_id: string;
  display_name?: string;
  month: Date | string;
  kind: string;
  sales_paise: string;
  threshold_paise: string;
  commission_due_paise: string;
  commission_taken_paise: string;
  base_paise: string;
  base_gst_paise: string;
  cash_fee_paise: string;
  total_paise: string;
  due_on: Date | string;
  hidden_after: Date | string;
  state: string;
  paid_at: Date | null;
  paid_how: string | null;
  paid_reference: string | null;
  provider_order_id: string | null;
}

const COLUMNS = `c.id, c.vendor_id, c.month::text AS month, c.kind, c.sales_paise, c.threshold_paise, c.commission_due_paise, c.commission_taken_paise,
  c.base_paise, c.base_gst_paise, c.cash_fee_paise, c.total_paise, c.due_on::text AS due_on, c.hidden_after::text AS hidden_after, c.state, c.paid_at, c.paid_how, c.paid_reference, c.provider_order_id`;

const today = (): string => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

function view(r: ChargeRow): SellerChargeView {
  const hiddenAfter = String(r.hidden_after);
  return {
    id: r.id,
    vendorId: r.vendor_id,
    vendorName: r.display_name ?? null,
    month: String(r.month),
    kind: r.kind,
    salesPaise: Number(r.sales_paise),
    thresholdPaise: Number(r.threshold_paise),
    commissionDuePaise: Number(r.commission_due_paise),
    commissionTakenPaise: Number(r.commission_taken_paise),
    basePaise: Number(r.base_paise),
    baseGstPaise: Number(r.base_gst_paise),
    cashFeePaise: Number(r.cash_fee_paise),
    totalPaise: Number(r.total_paise),
    dueOn: String(r.due_on),
    hiddenAfter,
    state: r.state,
    overdue: r.state === 'due' && String(r.due_on) < today(),
    hidden: r.state === 'due' && hiddenAfter < today(),
    paidAt: r.paid_at?.toISOString() ?? null,
    paidHow: r.paid_how,
    paidReference: r.paid_reference,
  };
}

/**
 * Raising and settling what a seller owes each month (S4-MKT-09, ADR-0032). A charge is
 * worked out from the orders that stood when the month closed, across every tenant holding
 * this seller's orders, so a cancellation or a refund corrects itself. A charge is raised
 * once: running a month again changes nothing.
 */
@Injectable()
export class SellerChargesService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly razorpay: Razorpay,
  ) {}

  onModuleInit(): void {
    // Hourly, and idempotent: it raises last month's charges for anyone without one.
    if (process.env['NODE_ENV'] === 'test') return;
    this.timer = setInterval(() => void this.raiseLastMonth().catch((e: Error) => logger.error(`Raising charges failed: ${e.message}`)), HOUR);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async platform(): Promise<string> {
    const id = await this.db.platformTenantId();
    if (!id) throw new ServiceUnavailableException('The marketplace is not set up.');
    return id;
  }

  private raiseLastMonth() {
    const last = new Date();
    last.setUTCDate(1);
    last.setUTCMonth(last.getUTCMonth() - 1);
    return this.raise(monthOf(new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), 15))));
  }

  /** Raises a closed month's charge for every approved seller without one. Safe to run again. */
  async raise(month: string): Promise<{ month: string; raised: number; alreadyRaised: number }> {
    if (!/^\d{4}-\d{2}-01$/.test(month)) throw new UnprocessableEntityException({ statusCode: 422, message: 'A month is the first of it, like 2026-11-01.', field: 'month' });
    const closes = nextMonth(month);
    if (closes > today()) throw new ConflictException('That month has not ended yet, so its sales are not final.');
    const platformId = await this.platform();
    const { vendors, pricing } = await this.db.withTenant(platformId, async (client) => {
      const { rows } = await client.query<{ id: string; rate: number; schools: string[]; seen: boolean }>(
        `SELECT v.id, v.commission_rate_bp AS rate, EXISTS (SELECT 1 FROM seller_charge c WHERE c.vendor_id = v.id AND c.month = $1) AS seen,
                ARRAY(SELECT school_id FROM vendor_school s WHERE s.vendor_id = v.id UNION SELECT school_id FROM vendor_buyer_school b WHERE b.vendor_id = v.id) AS schools
           FROM vendor v WHERE v.kyc_state IN ('approved', 'suspended') AND v.approved_at < $2::date ORDER BY v.id`,
        [month, closes],
      );
      // The numbers as they stood when the month closed.
      return { vendors: rows, pricing: await pricingAt(client, new Date(`${closes}T00:00:00+05:30`)) };
    });
    let raised = 0;
    let alreadyRaised = 0;
    for (const v of vendors) {
      if (v.seen) {
        alreadyRaised += 1;
        continue;
      }
      let sales = 0;
      let taken = 0;
      for (const schoolId of v.schools) {
        const sum = await this.db.withTenant(schoolId, async (client) => {
          const { rows } = await client.query<{ sales: string; taken: string }>(
            `SELECT coalesce(sum(taxable_paise), 0) AS sales, coalesce(sum(commission_paise) FILTER (WHERE NOT cash), 0) AS taken
               FROM store_order
              WHERE vendor_id = $1 AND status NOT IN ('pending_payment', 'cancelled', 'refunded')
                AND (created_at AT TIME ZONE 'Asia/Kolkata') >= $2::date AND (created_at AT TIME ZONE 'Asia/Kolkata') < $3::date`,
            [v.id, month, closes],
          );
          return rows[0];
        });
        sales += Number(sum?.sales ?? 0);
        taken += Number(sum?.taken ?? 0);
      }
      if (await this.raiseOne(platformId, v.id, v.rate, month, closes, sales, taken, pricing)) raised += 1;
      else alreadyRaised += 1;
    }
    return { month, raised, alreadyRaised };
  }

  private raiseOne(platformId: string, vendorId: string, rateBp: number, month: string, closes: string, sales: number, taken: number, pricing: SellerPricing): Promise<boolean> {
    const context = currentContext();
    return this.db.mutateAsTenant({ ...context, tenantId: platformId, actorLabel: context?.actorLabel ?? 'Monthly charges' }, async (client, audit) => {
      const { rows: waived } = await client.query('SELECT 1 FROM seller_concession WHERE vendor_id = $1 AND from_month <= $2 AND to_month >= $2 LIMIT 1', [vendorId, month]);
      const { rows: cash } = await client.query<{ id: string; fee: string }>(
        `SELECT id, fee_paise + fee_gst_paise AS fee FROM vendor_payable WHERE vendor_id = $1 AND charge_id IS NULL AND (created_at AT TIME ZONE 'Asia/Kolkata') < $2::date FOR UPDATE`,
        [vendorId, closes],
      );
      const cashFee = cash.reduce((n, r) => n + Number(r.fee), 0);
      const charge = monthCharge({ sales, taken, rateBp, pricing, waived: waived.length > 0, cashFee });
      const dueOn = addDays(closes, pricing.dueDays);
      const hiddenAfter = addDays(dueOn, pricing.graceDays);
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO seller_charge (tenant_id, vendor_id, month, kind, sales_paise, threshold_paise, commission_due_paise, commission_taken_paise, base_paise, base_gst_paise, cash_fee_paise, total_paise, due_on, hidden_after, state)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         ON CONFLICT (vendor_id, month) DO NOTHING RETURNING id`,
        [platformId, vendorId, month, charge.kind, sales, pricing.thresholdPaise, charge.commissionDue, taken, charge.base, charge.baseGst, cashFee, charge.total, dueOn, hiddenAfter, charge.total === 0 ? 'nil' : 'due'],
      );
      const row = rows[0];
      if (!row) {
        audit({ action: 'seller_charge.already_raised', entityType: 'vendor', entityId: vendorId, summary: `The charge for ${month} was already raised.` });
        return false;
      }
      if (cash.length) await client.query('UPDATE vendor_payable SET charge_id = $2 WHERE id = ANY($1::uuid[])', [cash.map((r) => r.id), row.id]);
      audit({ action: 'seller_charge.raised', entityType: 'seller_charge', entityId: row.id, summary: `${charge.kind} for ${month}: ${charge.total} paise on sales of ${sales}`, after: { month, kind: charge.kind, salesPaise: sales, totalPaise: charge.total, dueOn, hiddenAfter } });
      return true;
    });
  }

  // --------------------------------------------------------------- operators

  async list(state: string | undefined): Promise<SellerChargeView[]> {
    return this.db.withTenant(await this.platform(), async (client) => {
      const { rows } = await client.query<ChargeRow>(
        `SELECT ${COLUMNS}, v.display_name FROM seller_charge c JOIN vendor v ON v.id = c.vendor_id
          WHERE ($1::text IS NULL OR c.state = $1) ORDER BY c.month DESC, v.display_name LIMIT 2000`,
        [state ?? null],
      );
      return rows.map(view);
    });
  }

  /** Money that reached us some other way, with the reference to find it by. */
  async markPaid(id: string, body: MarkChargePaid): Promise<SellerChargeView> {
    const reference = body.reference.trim();
    if (!reference) throw new UnprocessableEntityException({ statusCode: 422, message: 'Enter the payment reference.', field: 'reference' });
    const context = currentContext();
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<ChargeRow>(`SELECT ${COLUMNS} FROM seller_charge c WHERE c.id = $1 FOR UPDATE`, [id]);
      const row = rows[0];
      if (!row) throw new NotFoundException('No such charge.');
      if (row.state !== 'due') throw new ConflictException(`This charge is ${row.state}, so there is nothing to mark.`);
      const { rows: done } = await client.query<ChargeRow>(
        `UPDATE seller_charge c SET state = 'paid', paid_at = now(), paid_how = 'by_hand', paid_reference = $2, paid_by_label = $3 WHERE c.id = $1 RETURNING ${COLUMNS}`,
        [id, reference, context?.actorLabel ?? 'An operator'],
      );
      audit({ action: 'seller_charge.marked_paid', entityType: 'seller_charge', entityId: id, summary: `Marked paid by hand: ${reference}`, after: { reference, totalPaise: Number(row.total_paise) } });
      return view(done[0] as ChargeRow);
    });
  }

  async pricing(): Promise<SellerPricingView> {
    return this.db.withTenant(await this.platform(), async (client) => ({ ...(await pricingAt(client)) }));
  }

  async setPricing(body: SellerPricingInput): Promise<SellerPricingView> {
    const from = body.effectiveFrom ? new Date(body.effectiveFrom) : new Date();
    if (from.getTime() < Date.now() - 60_000) throw new UnprocessableEntityException({ statusCode: 422, message: 'New numbers start now or later, never in the past.', field: 'effectiveFrom' });
    const context = currentContext();
    return this.db.mutate(async (client, audit) => {
      const now = await pricingAt(client);
      const next = { ...now, ...Object.fromEntries(Object.entries(body).filter(([k, v]) => k in DEFAULT_SELLER_PRICING && v !== undefined)) } as SellerPricing;
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO seller_pricing (tenant_id, subscription_paise, threshold_paise, default_rate_bp, gst_rate_bp, due_days, grace_days, effective_from, reason, created_by, created_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [next.subscriptionPaise, next.thresholdPaise, next.defaultRateBp, next.gstRateBp, next.dueDays, next.graceDays, from, body.reason.trim(), context?.userId, context?.actorLabel ?? 'An operator'],
      );
      audit({ action: 'seller_pricing.set', entityType: 'seller_pricing', entityId: (rows[0] as { id: string }).id, summary: `Seller pricing changed: ${body.reason.trim()}`, before: { ...now }, after: { ...next, effectiveFrom: from.toISOString() } });
      return { ...(from.getTime() <= Date.now() ? next : now) };
    });
  }

  async grantConcession(body: SellerConcessionInput): Promise<SellerConcessionView> {
    if (body.toMonth < body.fromMonth) throw new UnprocessableEntityException({ statusCode: 422, message: 'A concession ends after it starts.', field: 'toMonth' });
    const context = currentContext();
    return this.db.mutate(async (client, audit) => {
      const { rows: known } = await client.query('SELECT 1 FROM vendor WHERE id = $1', [body.vendorId]);
      if (!known.length) throw new NotFoundException('No such seller.');
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO seller_concession (tenant_id, vendor_id, from_month, to_month, reason, created_by, created_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6) RETURNING id`,
        [body.vendorId, body.fromMonth, body.toMonth, body.reason.trim(), context?.userId, context?.actorLabel ?? 'An operator'],
      );
      const id = (rows[0] as { id: string }).id;
      audit({ action: 'seller_concession.granted', entityType: 'vendor', entityId: body.vendorId, summary: `Subscription waived ${body.fromMonth} to ${body.toMonth}: ${body.reason.trim()}`, after: { concessionId: id, fromMonth: body.fromMonth, toMonth: body.toMonth } });
      return { id, vendorId: body.vendorId, fromMonth: body.fromMonth, toMonth: body.toMonth, reason: body.reason.trim() };
    });
  }

  // --------------------------------------------------------------- a seller's own

  /** What this seller pays and where the month stands. */
  async plan(vendorId: string): Promise<VendorPlan> {
    return this.db.withCurrentTenant(async (client) => {
      const pricing = await pricingAt(client);
      const month = monthOf(new Date());
      const { rows: sold } = await client.query<{ taxable_paise: string }>('SELECT taxable_paise FROM vendor_month_sales WHERE vendor_id = $1 AND month = $2', [vendorId, month]);
      const { rows: rate } = await client.query<{ commission_rate_bp: number }>('SELECT commission_rate_bp FROM vendor WHERE id = $1', [vendorId]);
      const { rows } = await client.query<ChargeRow>(`SELECT ${COLUMNS} FROM seller_charge c WHERE c.vendor_id = $1 ORDER BY c.month DESC LIMIT 120`, [vendorId]);
      const { rows: waived } = await client.query('SELECT 1 FROM seller_concession WHERE vendor_id = $1 AND from_month <= $2 AND to_month >= $2 LIMIT 1', [vendorId, month]);
      const charges = rows.map(view);
      return {
        month,
        salesThisMonthPaise: Number(sold[0]?.taxable_paise ?? 0),
        thresholdPaise: pricing.thresholdPaise,
        subscriptionPaise: pricing.subscriptionPaise,
        rateBp: rate[0]?.commission_rate_bp ?? pricing.defaultRateBp,
        gstRateBp: pricing.gstRateBp,
        waivedThisMonth: waived.length > 0,
        charges,
        hidden: charges.some((c) => c.hidden),
        owedPaise: charges.filter((c) => c.state === 'due').reduce((n, c) => n + c.totalPaise, 0),
      };
    });
  }

  /**
   * Opens a payment for a charge. All of it is the platform's own money, so the order has
   * no transfers. Only a signed capture of the right amount marks it paid. With no keys
   * on this deployment the answer is a plain 501 and the charge stands.
   */
  async pay(vendorId: string, id: string): Promise<{ orderId: string; amountPaise: number; currency: string; keyId: string }> {
    const found = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<ChargeRow>(`SELECT ${COLUMNS} FROM seller_charge c WHERE c.id = $1 AND c.vendor_id = $2`, [id, vendorId]);
      return rows[0];
    });
    if (!found) throw new NotFoundException('No such charge.');
    if (found.state !== 'due') throw new ConflictException(`This charge is ${found.state}, so there is nothing to pay.`);
    const total = Number(found.total_paise);
    const keyId = this.razorpay.config()?.keyId;
    if (found.provider_order_id && keyId) return { orderId: found.provider_order_id, amountPaise: total, currency: 'INR', keyId };
    let order: { id: string };
    try {
      order = await this.razorpay.createPlatformOrder({ amountPaise: total, receipt: id, notes: { seller_charge_id: id } });
    } catch (error) {
      if (error instanceof NotImplementedException) throw error;
      logger.error(`Charge ${id}: the aggregator would not open an order: ${(error as Error).message}`);
      throw new ServiceUnavailableException('The payment could not be opened just now. Nothing was charged; try again.');
    }
    const orderId = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ provider_order_id: string | null; state: string }>('SELECT provider_order_id, state FROM seller_charge WHERE id = $1 FOR UPDATE', [id]);
      const row = rows[0];
      if (row?.state !== 'due') throw new ConflictException('This charge changed while the payment was being opened. Nothing was charged.');
      if (row.provider_order_id) {
        audit({ action: 'seller_charge.payment_reopened', entityType: 'seller_charge', entityId: id, summary: 'Payment already open', after: { unusedOrderId: order.id } });
        return row.provider_order_id;
      }
      await client.query('UPDATE seller_charge SET provider_order_id = $2 WHERE id = $1', [id, order.id]);
      audit({ action: 'seller_charge.payment_opened', entityType: 'seller_charge', entityId: id, summary: 'Payment opened', after: { orderId: order.id, amountPaise: total } });
      return order.id;
    });
    return { orderId, amountPaise: total, currency: 'INR', keyId: this.razorpay.config()?.keyId ?? '' };
  }
}

/**
 * A signed capture for a seller's charge. Null when the order is not a charge's, so the
 * webhook goes on looking. A plain function, as store-capture is, so the payments module
 * needs nothing of this one.
 */
export async function applyChargeCapture(db: DatabaseService, orderId: string, entity: RazorpayPaymentEntity): Promise<'applied' | 'ignored' | null> {
  const platformId = await db.platformTenantId();
  if (!platformId) return null;
  const found = await db.withTenant(platformId, async (client: PoolClient) => {
    const { rows } = await client.query<{ id: string }>('SELECT id FROM seller_charge WHERE provider_order_id = $1', [orderId]);
    return rows[0];
  });
  if (!found) return null;
  return db.mutateAsTenant({ tenantId: platformId, actorLabel: 'Razorpay webhook' }, async (client, audit) => {
    const { rows } = await client.query<{ state: string; total_paise: string }>('SELECT state, total_paise FROM seller_charge WHERE id = $1 FOR UPDATE', [found.id]);
    const row = rows[0];
    if (!row || row.state !== 'due') {
      audit({ action: 'seller_charge.capture_replayed', entityType: 'seller_charge', entityId: found.id, summary: 'A capture for a charge already settled arrived.' });
      return 'ignored' as const;
    }
    if (Number(entity.amount) !== Number(row.total_paise)) {
      logger.error(`Charge ${found.id}: captured ${entity.amount} against ${row.total_paise} asked`);
      audit({ action: 'seller_charge.amount_mismatch', entityType: 'seller_charge', entityId: found.id, summary: 'The amount captured is not the amount of the charge.', after: { captured: entity.amount, asked: Number(row.total_paise) } });
      return 'ignored' as const;
    }
    await client.query("UPDATE seller_charge SET state = 'paid', paid_at = now(), paid_how = 'online', paid_reference = $2, provider_payment_id = $2, paid_by_label = 'Razorpay' WHERE id = $1", [found.id, entity.id]);
    audit({ action: 'seller_charge.paid', entityType: 'seller_charge', entityId: found.id, summary: 'Paid online', after: { paymentId: entity.id, amountPaise: Number(entity.amount) } });
    return 'applied' as const;
  });
}

