import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { writeAuditEvents, type AuditEvent } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import type { PlatformModule } from '../platform/platform-permission';
import { BankChangesService, pendingIn } from './bank-changes.service';
import type { Actor } from './bank-changes.service';
import type {
  BankChange,
  KycEvent,
  KycState,
  OrderMove,
  PayoutBucket,
  ProposeBankChange,
  SkuInput,
  SkuPatch,
  VendorKyc,
  VendorKycInput,
  VendorKycMove,
  VendorOrder,
  VendorPayouts,
  VendorShop,
  VendorShopInput,
  VendorSku,
} from './marketplace.dto';
import { ESCROW_STATES } from './marketplace.dto';
import { linesOf, shipTo, withGst } from './orders.shared';
import { cleanSpecifications, skuDetails, specificationsOf, totalStock } from './sku-detail.shared';
import type { SkuDetail } from './sku-detail.shared';
import { schoolNames } from './vendors.service';
import { CheckoutService, returnSales, returnStock } from './checkout.service';
import { feeOf } from './market-fee.service';
import { PrintFilesService } from './print-files.service';
import type { PrintRates } from './print-job';
import { cleanRates, ratesProblem } from './print-rates';

/** The vendor's own people's cell (0155, W since 0185). */
export const VENDOR_PORTAL_MODULE = 'vendor_portal' satisfies PlatformModule;

/**
 * Which order move a vendor makes from where. The database (store_order_guard,
 * 0184) refuses any other; this is the same table, so the answer is the rule
 * in words and not a constraint name.
 */
const ORDER_MOVES: Readonly<Record<OrderMove['to'], readonly string[]>> = {
  accepted: ['paid', 'placed'],
  shipped: ['accepted'],
  delivered: ['shipped'],
  ready_for_pickup: ['accepted'],
  collected: ['ready_for_pickup'],
  cancelled: ['placed', 'accepted', 'shipped', 'ready_for_pickup'],
};

/** Wrong codes in a row before the counter is locked, and for how long. A six-digit code is only as good as this. */
const PICKUP_TRIES = 5;
const PICKUP_LOCK_MINUTES = 15;

/**
 * The vendor portal (S4-MKT-01 read its orders; S4-MKT-02 the rest): a
 * vendor's own KYC, its SKUs, its orders and what it is paid.
 *
 * The cell (vendor_portal) lets a platform-tenant user into these routes; the
 * vendor_user link decides whose rows. A user linked to no vendor holds the
 * cell and reaches nothing - refused, rather than shown an empty portal that
 * looks like a vendor with nothing.
 *
 * Vendor, KYC, SKUs and bank changes are the platform's rows, read and written
 * in the caller's own tenant with the vendor id as the filter. Orders are the
 * schools' rows: read and moved one school at a time, in a transaction scoped
 * to that school, under its own tenant policy, and only at schools the
 * platform ever approved this vendor for - so the vendor id is a filter inside
 * a school's own rows, never a key into all of them. A move on an order is
 * audited in that school's trail, beside the order it moved. Nothing here is
 * SECURITY DEFINER.
 *
 * What a vendor sees of a buyer is the delivery minimum (ADR-0022): what to
 * send, where, to whom by name and phone, and what it is paid. Not the
 * buyer's account, the child, the class, or an order nobody has paid for.
 */
@Injectable()
export class VendorPortalService {
  constructor(
    private readonly db: DatabaseService,
    private readonly checkouts: CheckoutService,
    private readonly bankChanges: BankChangesService,
    private readonly printFiles: PrintFilesService,
  ) {}

  // ---------------------------------------------------------------- orders

  async orders(): Promise<VendorOrder[]> {
    const { vendorId, schools } = await this.reach();
    const all: VendorOrder[] = [];
    for (const [schoolId, schoolName] of schools) {
      all.push(...(await this.atSchool(schoolId, schoolName, vendorId, null)));
    }
    return all.sort((a, b) => (b.paidAt ?? '').localeCompare(a.paidAt ?? '') || a.id.localeCompare(b.id));
  }

  async order(id: string): Promise<VendorOrder> {
    const { vendorId, schools } = await this.reach();
    const found = await this.find(vendorId, schools, id);
    if (!found) throw new NotFoundException('No such order.');
    return found;
  }

  /**
   * Accept, dispatch or deliver. Only from the state before it; a suspended
   * vendor takes on nothing new, though it may still send what it already
   * accepted - the family has paid for it.
   */
  async moveOrder(id: string, body: OrderMove): Promise<VendorOrder> {
    const me = await this.reach();
    const found = await this.find(me.vendorId, me.schools, id);
    // Another vendor's order, an unpaid one and an id that names nothing are the same answer.
    if (!found) throw new NotFoundException('No such order.');
    if (body.to === 'accepted' && me.kycState !== 'approved') {
      throw new ConflictException(
        `Your vendor account is ${me.kycState}, so it cannot accept orders. Orders already accepted can still be sent.`,
      );
    }
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException();
    if (body.to === 'collected') await this.checkPickupCode(found.schoolId, id, me.vendorId, me.vendorName, body.code);
    const platformId = await this.db.platformTenantId();
    const actor = `${context.actorLabel ?? 'A vendor'} (${me.vendorName})`;

    await this.db.mutateAsTenant(
      { ...context, tenantId: found.schoolId, actorLabel: actor },
      async (client, audit) => {
        const { rows } = await client.query<{ status: string; branch_id: string; fulfilment: string; cash: boolean; checkout_id: string | null; taxable_paise: string; gst_paise: string; commission_paise: string; commission_gst_paise: string; created_at: Date }>(
          `SELECT status, branch_id, fulfilment, cash, checkout_id, taxable_paise, gst_paise, commission_paise, commission_gst_paise, created_at FROM store_order
            WHERE id = $1 AND vendor_id = $2 AND status <> 'pending_payment'
            FOR UPDATE`,
          [id, me.vendorId],
        );
        const row = rows[0];
        if (!row) throw new NotFoundException('No such order.');
        const from = ORDER_MOVES[body.to];
        if (!from.includes(row.status)) {
          throw new ConflictException(`An order goes to ${body.to} only from ${from.join(' or ')}; this one is ${row.status}.`);
        }
        if (body.to === 'cancelled' && !row.cash) throw new ConflictException('An order paid online is refunded, not cancelled.');
        const reason = body.reason?.trim() ?? '';
        if (body.to === 'cancelled' && !reason) throw new UnprocessableEntityException({ statusCode: 422, message: 'Say why it is called off: refused at the door, or never collected.', field: 'reason' });
        await client
          .query('UPDATE store_order SET status = $2, status_reason = COALESCE($3, status_reason) WHERE id = $1', [id, body.to, body.to === 'cancelled' ? reason : null])
          .catch((error: { code?: string; message?: string }) => {
            if (error?.code === '23514') throw new ConflictException(error.message ?? 'Refused by a rule.');
            throw error;
          });
        audit({
          action: `store_order.${body.to}`,
          entityType: 'store_order',
          entityId: id,
          branchId: row.branch_id,
          summary: `${me.vendorName} marked an order ${body.to}`,
          before: { status: row.status },
          after: { status: body.to },
        });
        // Handed over: the shop has no more need of the file, and it goes within the week.
        if (body.to === 'delivered' || body.to === 'collected') {
          await client.query("UPDATE print_file SET delete_after = LEAST(delete_after, now() + interval '7 days') WHERE order_id = $1", [id]);
        }
        if (row.cash && platformId && (body.to === 'delivered' || body.to === 'collected' || body.to === 'cancelled')) {
          await this.settleCash(client, { platformId, schoolId: found.schoolId, vendorId: me.vendorId, orderId: id, row, to: body.to, userId: context.userId as string, actor });
        }
      },
    );
    // After it has committed: an order stays shipped whatever the aggregator says.
    if (!found.cash && (body.to === 'shipped' || body.to === 'delivered' || body.to === 'collected')) await this.checkouts.releaseHold(found.schoolId, id);
    return this.order(id);
  }

  /**
   * The code the buyer shows at the counter. Tries are counted in their own
   * transaction, so a wrong code is remembered though the move is refused.
   * Neither the code nor what was typed is audited or logged.
   */
  private async checkPickupCode(schoolId: string, id: string, vendorId: string, vendorName: string, typed: string | undefined): Promise<void> {
    const context = currentContext();
    const outcome = await this.db.mutateAsTenant(
      { ...context, tenantId: schoolId, actorLabel: `${context?.actorLabel ?? 'A vendor'} (${vendorName})` },
      async (client, audit) => {
        const { rows } = await client.query<{ pickup_code: string | null; pickup_tries: number; locked: boolean; branch_id: string }>(
          `SELECT pickup_code, pickup_tries, COALESCE(pickup_locked_until > now(), false) AS locked, branch_id
             FROM store_order WHERE id = $1 AND vendor_id = $2 FOR UPDATE`,
          [id, vendorId],
        );
        const row = rows[0];
        if (!row?.pickup_code) {
          audit({ action: 'store_order.pickup_code_refused', entityType: 'store_order', entityId: id, summary: 'A pick-up code was entered for an order being delivered.' });
          return 'not_pickup' as const;
        }
        if (row.locked) {
          audit({ action: 'store_order.pickup_code_refused', entityType: 'store_order', entityId: id, branchId: row.branch_id, summary: 'A pick-up code was entered while the counter is locked.' });
          return 'locked' as const;
        }
        if (typed === row.pickup_code) {
          if (row.pickup_tries > 0) await client.query('UPDATE store_order SET pickup_tries = 0, pickup_locked_until = NULL WHERE id = $1', [id]);
          audit({ action: 'store_order.pickup_code_accepted', entityType: 'store_order', entityId: id, branchId: row.branch_id, summary: 'The buyer’s pick-up code was entered.' });
          return 'ok' as const;
        }
        const tries = row.pickup_tries + 1;
        const lock = tries >= PICKUP_TRIES;
        await client.query(`UPDATE store_order SET pickup_tries = $2, pickup_locked_until = CASE WHEN $3 THEN now() + make_interval(mins => $4) ELSE pickup_locked_until END WHERE id = $1`, [id, lock ? 0 : tries, lock, PICKUP_LOCK_MINUTES]);
        audit({ action: 'store_order.pickup_code_refused', entityType: 'store_order', entityId: id, branchId: row.branch_id, summary: lock ? 'Too many wrong pick-up codes: locked for a while.' : 'A wrong pick-up code was entered.' });
        return lock ? ('locked' as const) : ('wrong' as const);
      },
    );
    if (outcome === 'not_pickup') throw new ConflictException('This order is being delivered, not collected.');
    if (outcome === 'locked') throw new ConflictException(`Too many wrong codes. Try again in ${PICKUP_LOCK_MINUTES} minutes.`);
    if (outcome === 'wrong') throw new UnprocessableEntityException({ statusCode: 422, message: 'That is not the code for this order. Ask the buyer to show it again.', field: 'code' });
  }

  /**
   * A cash order's end. Handed over: what the platform is owed becomes a row, in
   * this transaction, or none of it happened. Called off: nothing is owed, its stock
   * goes back, and a checkout with every part called off is cancelled too.
   */
  private async settleCash(
    client: PoolClient,
    o: {
      platformId: string;
      schoolId: string;
      vendorId: string;
      orderId: string;
      row: { checkout_id: string | null; taxable_paise: string; gst_paise: string; commission_paise: string; commission_gst_paise: string; branch_id: string; created_at: Date };
      to: string;
      userId: string;
      actor: string;
    },
  ): Promise<void> {
    const events: AuditEvent[] = [];
    let lines: { sku_id: string; variant_id: string | null; quantity: number }[] = [];
    let owed: { fee: number; feeGst: number } = { fee: 0, feeGst: 0 };
    if (o.to === 'cancelled') {
      ({ rows: lines } = await client.query('SELECT sku_id, variant_id, quantity FROM store_order_line WHERE order_id = $1 ORDER BY sku_id', [o.orderId]));
      if (o.row.checkout_id) {
        await client.query(
          `UPDATE store_checkout SET status = 'cancelled', status_reason = 'Every seller called it off'
            WHERE id = $1 AND status = 'cash' AND NOT EXISTS (SELECT 1 FROM store_order WHERE checkout_id = $1 AND status <> 'cancelled')`,
          [o.row.checkout_id],
        );
      }
    } else if (o.row.checkout_id) {
      const { rows } = await client.query<{ fee_rate_bp: number; fee_gst_rate_bp: number }>('SELECT fee_rate_bp, fee_gst_rate_bp FROM store_checkout WHERE id = $1', [o.row.checkout_id]);
      const terms = rows[0];
      if (terms) owed = feeOf(Number(o.row.taxable_paise) + Number(o.row.gst_paise), { rateBp: terms.fee_rate_bp, gstRateBp: terms.fee_gst_rate_bp });
    }

    await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', o.platformId]);
    if (o.to === 'cancelled') {
      await returnStock(client, lines, events);
      await returnSales(client, o.vendorId, o.row.created_at, Number(o.row.taxable_paise));
    } else {
      const commission = Number(o.row.commission_paise);
      const commissionGst = Number(o.row.commission_gst_paise);
      const total = commission + commissionGst + owed.fee + owed.feeGst;
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO vendor_payable (tenant_id, vendor_id, school_id, store_order_id, commission_paise, commission_gst_paise, fee_paise, fee_gst_paise, total_paise)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [o.platformId, o.vendorId, o.schoolId, o.orderId, commission, commissionGst, owed.fee, owed.feeGst, total],
      );
      events.push({ action: 'vendor_payable.recorded', entityType: 'vendor_payable', entityId: (rows[0] as { id: string }).id, summary: 'A cash order was handed over: commission and the buyer\u2019s fee are owed to the platform.', after: { totalPaise: total, feePaise: owed.fee, commissionPaise: commission } });
    }
    await writeAuditEvents(client, { tenantId: o.platformId, userId: o.userId, actorLabel: o.actor, requestId: currentRequestId() }, events);
    await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', o.schoolId]);
  }

  // ------------------------------------------------------------------ the shop

  /** Where the shop is, its hours and what it offers. */
  async shop(): Promise<VendorShop> {
    const me = await this.reach();
    return this.db.withCurrentTenant((client) => readShop(client, me.vendorId));
  }

  /** A shop's rate card (S4-MKT-08). Null: it stops taking print jobs, and jobs already paid for carry on. */
  async setPrintRates(rates: PrintRates | null): Promise<VendorShop> {
    const me = await this.reach();
    if (rates !== null) {
      const problem = ratesProblem(rates);
      if (problem) throw new UnprocessableEntityException({ statusCode: 422, message: problem, field: 'printRates' });
    }
    const clean = rates === null ? null : cleanRates(rates);
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ branch_id: string }>('UPDATE vendor SET print_rates = $2 WHERE id = $1 RETURNING branch_id', [me.vendorId, clean === null ? null : JSON.stringify(clean)]);
      audit({ action: 'vendor.print_rates_changed', entityType: 'vendor', entityId: me.vendorId, ...(rows[0] ? { branchId: rows[0].branch_id } : {}), summary: clean ? `${me.vendorName} changed its print rates` : `${me.vendorName} stopped taking print jobs`, after: { rates: clean } });
    });
    return this.shop();
  }

  /** The bytes of a buyer's file, for this shop, on its own paid order. */
  async printFile(orderId: string, fileId: string) {
    const me = await this.reach();
    const found = await this.find(me.vendorId, me.schools, orderId);
    if (!found) throw new NotFoundException('No such file.');
    return this.printFiles.openForShop(found.schoolId, me.vendorId, orderId, fileId, me.label);
  }

  /** A seller's own to set, with no second person: hours change, and a shop moves. Orders placed keep the place they named. */
  async setShop(body: VendorShopInput): Promise<VendorShop> {
    const me = await this.reach();
    if (body.opensMin >= body.closesMin) throw new UnprocessableEntityException({ statusCode: 422, message: 'A shop closes after it opens.', field: 'closesMin' });
    await this.db.mutate(async (client, audit) => {
      const before = await readShop(client, me.vendorId);
      const { rows } = await client.query<{ branch_id: string }>(
        `UPDATE vendor SET shop_kind = $2, shop_address = $3, shop_area = $4, shop_city = $5, shop_pin = $6, shop_lat = $7, shop_lng = $8,
                opens_min = $9, closes_min = $10, closed_on = $11, ready_minutes = $12, offers_delivery = $13, offers_pickup = $14, offers_cod = $15
          WHERE id = $1 RETURNING branch_id`,
        [me.vendorId, body.kind, body.address.trim(), body.area.trim(), body.city.trim(), body.pin, body.lat, body.lng, body.opensMin, body.closesMin, body.closedOn ?? null, body.readyMinutes, body.offersDelivery, body.offersPickup, body.offersCod],
      );
      audit({ action: 'vendor.shop_changed', entityType: 'vendor', entityId: me.vendorId, ...(rows[0] ? { branchId: rows[0].branch_id } : {}), summary: `${me.vendorName} changed its shop details`, before: { ...before }, after: { ...body } });
    });
    return this.shop();
  }

  // ------------------------------------------------------------------- KYC

  async kyc(): Promise<VendorKyc> {
    const { vendorId } = await this.reach();
    return this.db.withCurrentTenant((client) => readKyc(client, vendorId));
  }

  /**
   * The vendor enters its own KYC, in draft only. Whoever enters it is the
   * enterer, who may never approve it - and a vendor's people cannot approve
   * anything anyway. The bank account number is kept as its last four digits.
   */
  async enterKyc(body: VendorKycInput): Promise<VendorKyc> {
    const me = await this.reach();
    const values: Record<string, unknown> = {
      legal_name: body.legalName,
      categories: body.categories,
      gstin: body.gstin,
      pan: body.pan,
      bank_account_holder: body.bankAccountHolder,
      bank_ifsc: body.bankIfsc,
      bank_account_last4:
        body.bankAccountNumber === undefined ? undefined : (body.bankAccountNumber?.slice(-4) ?? null),
    };
    const sets: string[] = [];
    const params: unknown[] = [me.vendorId];
    const changed: string[] = [];
    for (const [column, value] of Object.entries(values)) {
      if (value === undefined) continue;
      params.push(typeof value === 'string' ? value.trim() || null : value);
      sets.push(`${column} = $${params.length}`);
      changed.push(column);
    }
    if (!sets.length) throw new UnprocessableEntityException('Nothing to change.');

    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ kyc_state: KycState; branch_id: string }>(
        'SELECT kyc_state, branch_id FROM vendor WHERE id = $1 FOR UPDATE',
        [me.vendorId],
      );
      const state = rows[0]?.kyc_state;
      if (state !== 'draft') {
        throw new ConflictException(
          state === 'approved' || state === 'suspended'
            ? 'Your KYC is approved. To change the bank you are paid into, propose a bank change.'
            : `Your KYC is ${state}. It can be edited only in draft.`,
        );
      }
      params.push(me.userId, me.label);
      sets.push(`kyc_entered_by = $${params.length - 1}`, `kyc_entered_by_label = $${params.length}`);
      await client.query(`UPDATE vendor SET ${sets.join(', ')} WHERE id = $1`, params).catch(kycRefusal);
      audit({
        action: 'vendor.kyc_entered',
        entityType: 'vendor',
        entityId: me.vendorId,
        branchId: rows[0]?.branch_id,
        summary: `${me.vendorName} entered its KYC: ${changed.join(', ')}`,
        // That the PAN and bank changed, never what they are.
        after: Object.fromEntries(
          changed.map((c) => [c, ['pan', 'bank_account_last4'].includes(c) ? '(set)' : values[c]]),
        ),
      });
    });
    return this.kyc();
  }

  /** draft -> submitted, or a submission withdrawn back to draft. */
  async moveKyc(body: VendorKycMove): Promise<VendorKyc> {
    const me = await this.reach();
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ kyc_state: KycState; branch_id: string }>(
        'SELECT kyc_state, branch_id FROM vendor WHERE id = $1 FOR UPDATE',
        [me.vendorId],
      );
      const from = rows[0]?.kyc_state;
      const legal = (from === 'draft' && body.to === 'submitted') || (from === 'submitted' && body.to === 'draft');
      if (!legal) throw new ConflictException(`Your KYC cannot go from ${from} to ${body.to}.`);
      await client
        .query(
          `UPDATE vendor SET kyc_state = $2, state_changed_by = $3, state_changed_by_label = $4, state_reason = NULL
            WHERE id = $1`,
          [me.vendorId, body.to, me.userId, me.label],
        )
        .catch(kycRefusal);
      audit({
        action: `vendor.kyc_${body.to}`,
        entityType: 'vendor',
        entityId: me.vendorId,
        branchId: rows[0]?.branch_id,
        summary: `${me.vendorName}: KYC ${from} to ${body.to}, by the vendor`,
        before: { kycState: from },
        after: { kycState: body.to },
      });
    });
    return this.kyc();
  }

  // ------------------------------------------------------------------- SKUs

  async skus(): Promise<VendorSku[]> {
    const { vendorId } = await this.reach();
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<SkuRow>(
        `SELECT ${SKU_COLUMNS} FROM vendor_sku WHERE vendor_id = $1 ORDER BY state, name, sku_code LIMIT 1000`,
        [vendorId],
      );
      return withDetail(client, rows);
    });
  }

  async createSku(body: SkuInput): Promise<VendorSku> {
    const me = await this.reach();
    const id = await this.db.mutate(async (client, audit) => {
      const branchId = await this.mayList(client, me.vendorId, body.category);
      const { rows } = await client
        .query<{ id: string }>(
          `INSERT INTO vendor_sku
             (tenant_id, branch_id, vendor_id, sku_code, name, category, variant, hsn, gst_rate_bp, unit_price_paise,
              description, specifications, stock)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12)
           RETURNING id`,
          [
            branchId,
            me.vendorId,
            body.skuCode,
            body.name.trim(),
            body.category,
            body.variant?.trim() || null,
            body.hsn,
            body.gstRateBp,
            body.unitPricePaise,
            body.description?.trim() || null,
            JSON.stringify(cleanSpecifications(body.specifications ?? [])),
            body.stock ?? 0,
          ],
        )
        .catch(skuRefusal);
      const made = rows[0];
      if (!made) throw new ConflictException('The SKU could not be recorded.');
      audit({
        action: 'vendor_sku.created',
        entityType: 'vendor_sku',
        entityId: made.id,
        branchId,
        summary: `${me.vendorName} listed ${body.skuCode} (${body.name.trim()})`,
        after: body,
      });
      return made.id;
    });
    return this.sku(me.vendorId, id);
  }

  /**
   * Edits or retires a SKU. A price changes what the next parent pays; an
   * order already placed copied its price and keeps it.
   */
  async updateSku(id: string, body: SkuPatch): Promise<VendorSku> {
    const me = await this.reach();
    const columns: Array<[keyof SkuPatch, string]> = [
      ['name', 'name'],
      ['variant', 'variant'],
      ['hsn', 'hsn'],
      ['gstRateBp', 'gst_rate_bp'],
      ['unitPricePaise', 'unit_price_paise'],
      ['state', 'state'],
      ['description', 'description'],
      ['specifications', 'specifications'],
      ['stock', 'stock'],
    ];
    const sets: string[] = [];
    const params: unknown[] = [id, me.vendorId];
    const after: Record<string, unknown> = {};
    for (const [key, column] of columns) {
      const value = body[key];
      if (value === undefined) continue;
      if (key === 'specifications') {
        const list = cleanSpecifications(body.specifications ?? []);
        params.push(JSON.stringify(list));
        sets.push(`${column} = $${params.length}::jsonb`);
        after[key] = list;
        continue;
      }
      const next = typeof value === 'string' ? value.trim() || null : value;
      params.push(next);
      sets.push(`${column} = $${params.length}`);
      after[key] = next;
    }
    if (!sets.length) throw new UnprocessableEntityException('Nothing to change.');

    await this.db.mutate(async (client, audit) => {
      // The vendor id is in the WHERE: another vendor's SKU is simply not found.
      const { rows: before } = await client.query<SkuRow & { branch_id: string }>(
        `SELECT ${SKU_COLUMNS}, branch_id FROM vendor_sku WHERE id = $1 AND vendor_id = $2 FOR UPDATE`,
        [id, me.vendorId],
      );
      const old = before[0];
      if (!old) throw new NotFoundException('No such SKU.');
      if (body.unitPricePaise !== undefined) {
        // Said here in words; the database (0243) refuses it all the same.
        const { rows: tier } = await client.query<{ highest: string | null }>(
          'SELECT max(unit_price_paise) AS highest FROM vendor_sku_price_tier WHERE sku_id = $1',
          [id],
        );
        const highest = tier[0]?.highest == null ? null : Number(tier[0].highest);
        if (highest !== null && highest > body.unitPricePaise) {
          throw new UnprocessableEntityException(
            `A bulk tier sells at ${highest} paise a unit, above the new price. Lower the tiers first.`,
          );
        }
      }
      await client
        .query(`UPDATE vendor_sku SET ${sets.join(', ')} WHERE id = $1 AND vendor_id = $2`, params)
        .catch(skuRefusal);
      audit({
        action: body.state === 'retired' && old.state !== 'retired' ? 'vendor_sku.retired' : 'vendor_sku.updated',
        entityType: 'vendor_sku',
        entityId: id,
        branchId: old.branch_id,
        summary: `${me.vendorName} changed ${Object.keys(after).join(', ')} of ${old.sku_code}`,
        before: Object.fromEntries(Object.keys(after).map((k) => [k, plainSku(old)[k as keyof VendorSku]])),
        after,
      });
    });
    return this.sku(me.vendorId, id);
  }

  // ---------------------------------------------------------------- payouts

  /**
   * Read-only: the vendor's legs, by where the aggregator's settlement has
   * them, per school and in total, beside the account it is paid into (the
   * last four digits) and any bank change waiting.
   */
  async payouts(): Promise<VendorPayouts> {
    const { vendorId, schools } = await this.reach();
    const { account, pending } = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        bank_account_holder: string | null;
        bank_ifsc: string | null;
        bank_account_last4: string | null;
        route_account_id: string | null;
      }>(
        'SELECT bank_account_holder, bank_ifsc, bank_account_last4, route_account_id FROM vendor WHERE id = $1',
        [vendorId],
      );
      const v = rows[0];
      return {
        account: {
          bankAccountHolder: v?.bank_account_holder ?? null,
          bankIfsc: v?.bank_ifsc ?? null,
          bankAccountLast4: v?.bank_account_last4 ?? null,
          linkedAccountRecorded: Boolean(v?.route_account_id),
        },
        pending: await pendingIn(client, vendorId),
      };
    });

    const totals = new Map<string, PayoutBucket>(ESCROW_STATES.map((s) => [s, empty(s)]));
    const perSchool: VendorPayouts['schools'] = [];
    for (const [schoolId, schoolName] of schools) {
      const buckets = await this.db.withTenant(schoolId, async (client) => {
        const { rows } = await client.query<{
          escrow_state: string;
          orders: number;
          vendor_leg: string;
          platform_leg: string;
        }>(
          `SELECT escrow_state, count(*)::int AS orders, sum(vendor_leg_paise) AS vendor_leg,
                  sum(commission_paise + commission_gst_paise) AS platform_leg
             FROM store_order
            WHERE vendor_id = $1 AND status <> 'pending_payment'
            GROUP BY escrow_state`,
          [vendorId],
        );
        return rows.map((r) => ({
          escrowState: r.escrow_state,
          orders: r.orders,
          vendorLegPaise: Number(r.vendor_leg),
          platformLegPaise: Number(r.platform_leg),
        }));
      });
      if (!buckets.length) continue;
      for (const b of buckets) {
        const t = totals.get(b.escrowState) ?? empty(b.escrowState);
        t.orders += b.orders;
        t.vendorLegPaise += b.vendorLegPaise;
        t.platformLegPaise += b.platformLegPaise;
        totals.set(b.escrowState, t);
      }
      perSchool.push({ schoolId, schoolName, buckets });
    }
    return { account, pendingBankChange: pending, totals: [...totals.values()], schools: perSchool };
  }

  // ------------------------------------------------------------ bank change

  async proposeBankChange(body: ProposeBankChange): Promise<BankChange> {
    const me = await this.reach();
    return this.bankChanges.propose(me.vendorId, body, me);
  }

  async withdrawBankChange(): Promise<BankChange> {
    const me = await this.reach();
    return this.bankChanges.withdraw(me.vendorId, me);
  }

  // ---------------------------------------------------------------- helpers

  /**
   * The caller's vendor, its state, and every school it was ever approved
   * for (orders outlive a revocation).
   */
  async reach(): Promise<
    Actor & { vendorId: string; vendorName: string; kycState: KycState; schools: Map<string, string | null> }
  > {
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException();
    const userId = context.userId;
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ vendor_id: string; display_name: string; kyc_state: KycState }>(
        `SELECT u.vendor_id, v.display_name, v.kyc_state
           FROM vendor_user u JOIN vendor v ON v.id = u.vendor_id
          WHERE u.user_id = $1 AND u.revoked_at IS NULL`,
        [userId],
      );
      const link = rows[0];
      if (!link) throw new ForbiddenException('This account acts for no vendor.');
      // Approved to sell to a school's parents, or bought from by the school itself (0244).
      const { rows: approved } = await client.query<{ school_id: string }>(
        `SELECT school_id FROM vendor_school WHERE vendor_id = $1
         UNION
         SELECT school_id FROM vendor_buyer_school WHERE vendor_id = $1`,
        [link.vendor_id],
      );
      const names = await schoolNames(client);
      return {
        userId,
        label: `${context.actorLabel ?? 'A vendor'} (${link.display_name})`,
        vendorId: link.vendor_id,
        vendorName: link.display_name,
        kycState: link.kyc_state,
        schools: new Map(approved.map((r) => [r.school_id, names.get(r.school_id) ?? null])),
      };
    });
  }

  private async find(
    vendorId: string,
    schools: Map<string, string | null>,
    orderId: string,
  ): Promise<VendorOrder | null> {
    for (const [schoolId, schoolName] of schools) {
      const found = await this.atSchool(schoolId, schoolName, vendorId, orderId);
      if (found[0]) return found[0];
    }
    return null;
  }

  /** A vendor lists only in the categories its KYC names; the vendor's branch files the SKU. */
  private async mayList(client: PoolClient, vendorId: string, category: string): Promise<string> {
    const { rows } = await client.query<{ categories: string[]; branch_id: string }>(
      'SELECT categories, branch_id FROM vendor WHERE id = $1',
      [vendorId],
    );
    const vendor = rows[0];
    if (!vendor) throw new ForbiddenException('This account acts for no vendor.');
    if (!vendor.categories.includes(category)) {
      throw new UnprocessableEntityException(
        `Your KYC lists you for ${vendor.categories.join(', ') || 'no category yet'}, not ${category}.`,
      );
    }
    return vendor.branch_id;
  }

  /** One of the vendor's SKUs, with its photographs, variants and tiers. Another vendor's is not found. */
  async sku(vendorId: string, id: string): Promise<VendorSku> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<SkuRow>(
        `SELECT ${SKU_COLUMNS} FROM vendor_sku WHERE id = $1 AND vendor_id = $2`,
        [id, vendorId],
      );
      if (!rows[0]) throw new NotFoundException('No such SKU.');
      const [sku] = await withDetail(client, rows);
      return sku as VendorSku;
    });
  }

  private atSchool(
    schoolId: string,
    schoolName: string | null,
    vendorId: string,
    orderId: string | null,
  ): Promise<VendorOrder[]> {
    return this.db.withTenant(schoolId, async (client) => {
      const { rows } = await client.query<VendorOrderRow>(
        `SELECT o.id, o.status, o.fulfilment, o.cash, o.ready_at, o.collected_at, o.created_at, c.fee_rate_bp, c.fee_gst_rate_bp, o.ship_to_name, o.ship_to_phone, o.ship_to_address, o.ship_to_pincode,
                o.supply_type, o.place_of_supply_state_code, o.taxable_paise, o.gst_paise, o.total_paise,
                o.commission_paise + o.commission_gst_paise AS platform_leg_paise, o.vendor_leg_paise,
                o.escrow_state, o.paid_at, o.accepted_at, o.shipped_at, o.delivered_at
           FROM store_order o
           LEFT JOIN store_checkout c ON c.id = o.checkout_id
          WHERE o.vendor_id = $1
            AND o.status <> 'pending_payment'
            AND ($2::uuid IS NULL OR o.id = $2::uuid)
          ORDER BY COALESCE(o.paid_at, o.created_at) DESC, o.id
          LIMIT 500`,
        [vendorId, orderId],
      );
      const lines = await linesOf(
        client,
        rows.map((r) => r.id),
      );
      return rows.map((r) => ({
        id: r.id,
        schoolId,
        schoolName,
        status: r.status,
        fulfilment: r.fulfilment,
        cash: r.cash,
        // What the shop takes in hand: the order and the buyer's fee on it (ADR-0032). Never the pick-up code.
        collectPaise: r.cash ? Number(r.total_paise) + cashFee(r) : 0,
        placedAt: r.created_at.toISOString(),
        readyAt: r.ready_at?.toISOString() ?? null,
        collectedAt: r.collected_at?.toISOString() ?? null,
        shipTo: shipTo(r),
        supplyType: r.supply_type,
        placeOfSupplyStateCode: r.place_of_supply_state_code,
        taxablePaise: Number(r.taxable_paise),
        gstPaise: Number(r.gst_paise),
        totalPaise: Number(r.total_paise),
        platformLegPaise: Number(r.platform_leg_paise),
        vendorLegPaise: Number(r.vendor_leg_paise),
        escrowState: r.escrow_state,
        lines: lines.get(r.id) ?? [],
        paidAt: r.paid_at?.toISOString() ?? null,
        acceptedAt: r.accepted_at?.toISOString() ?? null,
        shippedAt: r.shipped_at?.toISOString() ?? null,
        deliveredAt: r.delivered_at?.toISOString() ?? null,
      }));
    });
  }
}

// ------------------------------------------------------------------ helpers

function empty(escrowState: string): PayoutBucket {
  return { escrowState, orders: 0, vendorLegPaise: 0, platformLegPaise: 0 };
}

function cashFee(r: { taxable_paise: string; gst_paise: string; fee_rate_bp: number | null; fee_gst_rate_bp: number | null }): number {
  const { fee, feeGst } = feeOf(Number(r.taxable_paise) + Number(r.gst_paise), { rateBp: r.fee_rate_bp ?? 0, gstRateBp: r.fee_gst_rate_bp ?? 0 });
  return fee + feeGst;
}

async function readShop(client: PoolClient, vendorId: string): Promise<VendorShop> {
  const { rows } = await client.query<{ shop_kind: string | null; shop_address: string | null; shop_area: string | null; shop_city: string | null; shop_pin: string | null; shop_lat: string | null; shop_lng: string | null; opens_min: number; closes_min: number; closed_on: number | null; ready_minutes: number; offers_delivery: boolean; offers_pickup: boolean; offers_cod: boolean; print_rates: Record<string, unknown> | null }>(
    `SELECT print_rates, shop_kind, shop_address, shop_area, shop_city, shop_pin, shop_lat, shop_lng, opens_min, closes_min, closed_on, ready_minutes, offers_delivery, offers_pickup, offers_cod
       FROM vendor WHERE id = $1`,
    [vendorId],
  );
  const v = rows[0];
  if (!v) throw new NotFoundException('No such vendor.');
  return {
    kind: v.shop_kind,
    address: v.shop_address,
    area: v.shop_area,
    city: v.shop_city,
    pin: v.shop_pin,
    lat: v.shop_lat === null ? null : Number(v.shop_lat),
    lng: v.shop_lng === null ? null : Number(v.shop_lng),
    opensMin: v.opens_min,
    closesMin: v.closes_min,
    closedOn: v.closed_on,
    readyMinutes: v.ready_minutes,
    offersDelivery: v.offers_delivery,
    offersPickup: v.offers_pickup,
    offersCod: v.offers_cod,
    printRates: v.print_rates,
  };
}

async function readKyc(client: PoolClient, vendorId: string): Promise<VendorKyc> {
  const { rows } = await client.query<{
    id: string;
    display_name: string;
    legal_name: string | null;
    categories: string[];
    gstin: string | null;
    pan: string | null;
    bank_account_holder: string | null;
    bank_ifsc: string | null;
    bank_account_last4: string | null;
    route_account_id: string | null;
    commission_rate_bp: number;
    kyc_state: KycState;
    state_reason: string | null;
  }>(
    `SELECT id, display_name, legal_name, categories, gstin, pan, bank_account_holder, bank_ifsc,
            bank_account_last4, route_account_id, commission_rate_bp, kyc_state, state_reason
       FROM vendor WHERE id = $1`,
    [vendorId],
  );
  const v = rows[0];
  if (!v) throw new NotFoundException('No such vendor.');
  const { rows: events } = await client.query<{
    from_state: KycState | null;
    to_state: KycState;
    reason: string | null;
    actor_label: string;
    occurred_at: Date;
  }>(
    `SELECT from_state, to_state, reason, actor_label, occurred_at
       FROM vendor_kyc_event WHERE vendor_id = $1 ORDER BY occurred_at, id`,
    [vendorId],
  );
  const missing: string[] = [];
  for (const [value, name] of [
    [v.legal_name, 'legalName'],
    [v.gstin, 'gstin'],
    [v.pan, 'pan'],
    [v.bank_account_holder, 'bankAccountHolder'],
    [v.bank_ifsc, 'bankIfsc'],
    [v.bank_account_last4, 'bankAccountNumber'],
    [v.route_account_id, 'linkedAccount'],
  ] as const) {
    if (!value) missing.push(name);
  }
  if (!v.categories.length) missing.push('categories');
  return {
    vendorId: v.id,
    displayName: v.display_name,
    legalName: v.legal_name,
    categories: v.categories as VendorKyc['categories'],
    gstin: v.gstin,
    pan: v.pan,
    bankAccountHolder: v.bank_account_holder,
    bankIfsc: v.bank_ifsc,
    bankAccountLast4: v.bank_account_last4,
    linkedAccountRecorded: Boolean(v.route_account_id),
    commissionRateBp: v.commission_rate_bp,
    kycState: v.kyc_state,
    stateReason: v.state_reason,
    editable: v.kyc_state === 'draft',
    missingForApproval: missing,
    history: events.map(
      (e): KycEvent => ({
        from: e.from_state,
        to: e.to_state,
        reason: e.reason,
        byLabel: e.actor_label,
        at: e.occurred_at.toISOString(),
      }),
    ),
  };
}

const SKU_COLUMNS = `id, sku_code, name, category, variant, hsn, gst_rate_bp, unit_price_paise, state, updated_at,
  description, specifications, stock`;

interface SkuRow {
  id: string;
  sku_code: string;
  name: string;
  category: VendorSku['category'];
  variant: string | null;
  hsn: string;
  gst_rate_bp: number;
  unit_price_paise: string;
  state: 'active' | 'retired';
  updated_at: Date;
  description: string | null;
  specifications: unknown;
  stock: number;
}

/** The vendor's path to one of its own photographs. */
export function vendorImagePath(skuId: string, imageId: string): string {
  return `/v1/vendor/skus/${skuId}/images/${imageId}`;
}

async function withDetail(client: PoolClient, rows: SkuRow[]): Promise<VendorSku[]> {
  const details = await skuDetails(
    client,
    new Map(rows.map((r) => [r.id, { unitPricePaise: Number(r.unit_price_paise), gstRateBp: r.gst_rate_bp }])),
    vendorImagePath,
  );
  return rows.map((r) => toSku(r, details.get(r.id) ?? { images: [], variants: [], tiers: [] }));
}

/** The SKU's own columns, for an audit's before: no detail read. */
function plainSku(row: SkuRow): VendorSku {
  return toSku(row, { images: [], variants: [], tiers: [] });
}

function toSku(row: SkuRow, detail: SkuDetail): VendorSku {
  const price = Number(row.unit_price_paise);
  return {
    id: row.id,
    skuCode: row.sku_code,
    name: row.name,
    category: row.category,
    variant: row.variant,
    hsn: row.hsn,
    gstRateBp: row.gst_rate_bp,
    unitPricePaise: price,
    unitTotalPaise: withGst(price, row.gst_rate_bp),
    state: row.state,
    description: row.description,
    specifications: specificationsOf(row.specifications),
    stock: row.stock,
    totalStock: totalStock(row.stock, detail),
    images: detail.images,
    variants: detail.variants,
    tiers: detail.tiers,
    updatedAt: row.updated_at.toISOString(),
  };
}

function skuRefusal(error: unknown): never {
  const e = error as { code?: string; message?: string; constraint?: string };
  if (e?.code === '23505') throw new ConflictException('You already have a SKU with that code.');
  if (e?.code === '23514') throw new UnprocessableEntityException(e.message ?? 'Refused by a rule.');
  throw error;
}

function kycRefusal(error: unknown): never {
  const e = error as { code?: string; message?: string; constraint?: string };
  if (e?.code === '23505') {
    if (e.constraint === 'vendor_gstin_unique') {
      throw new ConflictException('A vendor with that GSTIN is already on the platform.');
    }
    throw new ConflictException('That would duplicate an existing record.');
  }
  if (e?.code === '23514') throw new UnprocessableEntityException(e.message ?? 'Refused by a rule.');
  throw error;
}

interface VendorOrderRow {
  id: string;
  status: string;
  ship_to_name: string;
  ship_to_phone: string;
  ship_to_address: string;
  ship_to_pincode: string;
  supply_type: string;
  place_of_supply_state_code: string;
  taxable_paise: string;
  gst_paise: string;
  total_paise: string;
  platform_leg_paise: string;
  vendor_leg_paise: string;
  escrow_state: string;
  paid_at: Date | null;
  accepted_at: Date | null;
  shipped_at: Date | null;
  fulfilment: string;
  cash: boolean;
  ready_at: Date | null;
  collected_at: Date | null;
  created_at: Date;
  fee_rate_bp: number | null;
  fee_gst_rate_bp: number | null;
  delivered_at: Date | null;
}
