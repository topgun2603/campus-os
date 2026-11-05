import { randomInt } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  NotImplementedException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { PermissionService } from '../authz/permission.service';
import { writeAuditEvents, type AuditEvent } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import { Razorpay, type RouteTransfer } from '../payments/razorpay';
import { feeInForce, feeOf } from './market-fee.service';
import { idOfSlug } from './market-shop.service';
import { COD_LIMIT_PAISE, cashOpen } from './shop-place';
import { MAX_COPIES, PRINT_GST_BP, PRINT_SAC, printLabel, quoteJob, validPrintOptions, type PrintOptions, type PrintRates } from './print-job';
import { inclusiveLine } from './print-rates';
import { NOT_HIDDEN, commissionBase, monthOf, pricingAt } from './seller-pricing';
import { withGst } from './orders.shared';

/**
 * A school buys for itself (S4-MKT-06, addendum to ADR-0022).
 *
 * The server prices everything: the page sends what and how many, never a
 * price. One basket becomes one store_checkout and one store_order per seller,
 * each with its own supplier and legs, and the stock comes off in the same
 * transaction, so two buyers cannot have the last one.
 *
 * That transaction crosses tenants once each way, as a creator's sign-up does:
 * it reads and takes the seller's stock in the platform tenant, under that
 * tenant's policy, and writes the order in the school's. Each tenant's audit is
 * written while the transaction is in that tenant. If any write fails, none of
 * it happened.
 *
 * Paying: a Razorpay order with a held transfer to each seller and the
 * commission and the buyer's fee (ADR-0032) to the platform. Nothing here decides money has arrived; only a
 * signed webhook with the right amount does (store-capture.ts). Shipping lifts
 * that seller's hold (`releaseHold`).
 */
export const PURCHASE_MODULE = 'marketplace_purchase';

const MAX_LINES = 60;
const COMMISSION_GST_ROUNDING = 5000;

export interface SchoolOrderInput {
  /** A shopper's delivery: an address, a PIN and the GST state code. Not needed if everything is collected. */
  address?: string;
  pincode?: string;
  state?: string;
  campusId?: string;
  contactName?: string;
  contactPhone?: string;
  poNumber?: string;
  gstin?: string;
  notes?: string;
  idempotencyKey?: string;
  /** The fee the buyer was shown. If it has changed since, they are asked again, not charged more. */
  expectedFeeBp?: number;
  /** Online, or cash to each seller. NEFT against the invoice is not here yet. */
  payment?: string;
  /** Per seller's slug: delivered or collected. A seller not named delivers. */
  methods?: Record<string, string>;
  lines?: { slug?: string; variantId?: string; qty?: number; print?: unknown; fileId?: string; sellerSlug?: string }[];
}

interface Caller {
  tenantId: string;
  userId: string;
  label: string;
}

interface SkuRow {
  id: string;
  sku_code: string;
  name: string;
  hsn: string;
  gst_rate_bp: number;
  unit_price_paise: string;
  stock: number;
  vendor_id: string;
  display_name: string;
  legal_name: string;
  gstin: string;
  state_code: string;
  route_account_id: string;
  commission_rate_bp: number;
  commission_gst_rate_bp: number;
  shop_address: string | null;
  shop_pin: string | null;
  shop_area: string | null;
  shop_city: string | null;
  shop_lat: string | null;
  shop_lng: string | null;
  opens_min: number;
  closes_min: number;
  closed_on: number | null;
  ready_minutes: number;
  offers_delivery: boolean;
  offers_pickup: boolean;
  offers_cod: boolean;
}

const PHONE = /^(\+91)?[6-9][0-9]{9}$/;
const PO = /^[A-Za-z0-9][A-Za-z0-9/_.-]{2,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The platform's own linked account for commission. Configuration: it is the owner's account. */
const platformAccount = (): string | null => process.env['MARKET_PLATFORM_ACCOUNT']?.trim() || null;

/** What the money is, per seller's part. ADR-0015's arithmetic, ADR-0022's legs; the database checks every sum. */
export function legsOf(taxable: number, gst: number, rateBp: number, gstRateBp: number, base: number = taxable) {
  const commission = Math.floor((base * rateBp) / 10000);
  const commissionGst = Math.floor((commission * gstRateBp + COMMISSION_GST_ROUNDING) / 10000);
  return { commission, commissionGst, vendorLeg: taxable + gst - commission - commissionGst };
}

function caller(): Caller {
  const context = currentContext();
  if (!context?.userId || !context.tenantId) throw new UnauthorizedException();
  return { tenantId: context.tenantId, userId: context.userId, label: context.actorLabel ?? 'A buyer' };
}

const field = (name: string, message: string) => new UnprocessableEntityException({ statusCode: 422, message, field: name });

@Injectable()
export class CheckoutService {
  private readonly logger = new Logger(CheckoutService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
    private readonly razorpay: Razorpay,
    private readonly open: OpenTenant,
  ) {}

  /**
   * Whether this caller buys for a school, under its permission cell, or for
   * themselves, in the open tenant (S4-MKT-13). That tenant has no modules, so a
   * cell would refuse everyone there; what stands in its place is `ownerOf`.
   */
  private async isShopper(me: Caller): Promise<boolean> {
    return (await this.open.ids()).tenantId === me.tenantId;
  }

  private async mayBuy(me: Caller, level: 'R' | 'W'): Promise<void> {
    if (await this.isShopper(me)) return;
    const allowed = await this.permissions.isAllowed({ tenantId: me.tenantId, userId: me.userId, module: PURCHASE_MODULE, level, unscoped: true });
    if (!allowed) throw new ForbiddenException('Your role does not allow this.');
  }

  /**
   * Shoppers share a tenant, so row level security does not keep them apart: this
   * does. Null reads everything the tenant holds, as a school's buyers may. A
   * school's rows are all its own, and another shopper's order is simply not found.
   */
  private async ownerOf(me: Caller): Promise<string | null> {
    return (await this.isShopper(me)) ? me.userId : null;
  }

  // -------------------------------------------------------------------- buyer

  /** Who is signed in, as the storefront draws them. */
  async me() {
    const me = caller();
    const platformId = await this.db.platformTenantId();
    if (me.tenantId === platformId) throw new ForbiddenException('This account does not buy here.');
    if (await this.isShopper(me)) {
      return this.db.withTenant(me.tenantId, async (client) => {
        const { rows } = await client.query<{ full_name: string; phone: string | null }>('SELECT full_name, phone FROM app_user WHERE id = $1', [me.userId]);
        const person = rows[0];
        if (!person) throw new UnauthorizedException();
        return { kind: 'shopper' as const, name: person.full_name, phone: person.phone ?? '', campuses: [] };
      });
    }
    const canPurchase = await this.permissions.isAllowed({ tenantId: me.tenantId, userId: me.userId, module: PURCHASE_MODULE, level: 'W', unscoped: true });
    const canRead = await this.permissions.isAllowed({ tenantId: me.tenantId, userId: me.userId, module: PURCHASE_MODULE, level: 'R', unscoped: true });
    return this.db.withTenant(me.tenantId, async (client) => {
      const { rows: people } = await client.query<{ full_name: string; email: string | null; phone: string | null }>('SELECT full_name, email, phone FROM app_user WHERE id = $1', [me.userId]);
      const person = people[0];
      if (!person) throw new UnauthorizedException();
      const { rows: tenants } = await client.query<{ name: string; slug: string; gstin: string | null; state_code: string | null }>(
        'SELECT name, slug, gstin, state_code FROM tenant',
      );
      const school = tenants[0];
      if (!school) throw new UnauthorizedException();
      const { rows: branches } = await client.query<{ id: string; name: string; address: string | null; state_code: string | null }>(
        "SELECT id, name, address, state_code FROM branch WHERE status = 'active' ORDER BY name, id",
      );
      const campuses = branches.map((b) => ({ id: b.id, name: b.name, address: b.address ?? '', city: '', pin: pinIn(b.address), stateCode: b.state_code ?? school.state_code ?? '' }));
      const { rows: guardian } = await client.query(
        `SELECT 1 FROM role_grant WHERE user_id = $1 AND (scope -> 'own_children')::boolean IS TRUE
         UNION ALL SELECT 1 FROM student_guardian WHERE user_id = $1 LIMIT 1`,
        [me.userId],
      );
      // Someone who can buy for the school is its buyer here, even if a child is enrolled too.
      if (canPurchase || canRead || guardian.length === 0) {
        const { rows: roles } = await client.query<{ name: string }>(
          'SELECT r.name FROM role_grant g JOIN role r ON r.id = g.role_id WHERE g.user_id = $1 ORDER BY r.name LIMIT 1',
          [me.userId],
        );
        return {
          kind: 'school' as const,
          name: person.full_name,
          role: roles[0]?.name ?? '',
          email: person.email ?? '',
          school: { name: school.name, legalName: school.name, gstin: school.gstin ?? '', stateCode: school.state_code ?? '' },
          campuses,
          canPurchase,
        };
      }
      const { rows: children } = await client.query<{ id: string; full_name: string; class_name: string | null; branch_id: string }>(
        `SELECT s.id, s.full_name, c.name AS class_name, s.branch_id
           FROM student_guardian sg
           JOIN student s ON s.id = sg.student_id AND s.tenant_id = sg.tenant_id
           LEFT JOIN section sec ON sec.id = s.section_id AND sec.tenant_id = s.tenant_id
           LEFT JOIN class c ON c.id = sec.class_id AND c.tenant_id = sec.tenant_id
          WHERE sg.user_id = $1 AND s.status IN ('enrolled', 'suspended')
          ORDER BY s.full_name, s.id`,
        [me.userId],
      );
      return {
        kind: 'parent' as const,
        name: person.full_name,
        phone: person.phone ?? '',
        school: { name: school.name, slug: school.slug },
        campuses,
        children: children.map((c) => ({ id: c.id, name: c.full_name, className: c.class_name ?? '', campusId: c.branch_id })),
      };
    });
  }

  // -------------------------------------------------------------------- place

  async place(input: SchoolOrderInput) {
    const me = caller();
    await this.mayBuy(me, 'W');
    const shopper = await this.isShopper(me);
    const checked = checkInput(input, shopper);
    const platformId = await this.db.platformTenantId();
    if (!platformId) throw new ServiceUnavailableException('The marketplace is not set up.');
    const openBranch = shopper ? (await this.open.ids()).branchId : null;

    const id = await this.db.withTenant(me.tenantId, async (client) => {
      // A retry after a dropped connection is the first order, never a second.
      const seen = await client.query<{ id: string }>('SELECT id FROM store_checkout WHERE buyer_user_id = $1 AND idempotency_key = $2', [me.userId, checked.idempotencyKey]);
      if (seen.rows[0]) return seen.rows[0].id;

      // Where it goes, and who it is invoiced to: a school's campus and GSTIN, or a person.
      let destination: { branchId: string; address: string; pincode: string; stateCode: string };
      let buyerName: string;
      if (shopper) {
        destination = { branchId: openBranch as string, address: checked.address, pincode: checked.pincode, stateCode: checked.stateCode };
        buyerName = checked.contactName;
        if (checked.stateCode) {
          const { rows: known } = await client.query<{ name: string | null }>('SELECT gst_state_name($1) AS name', [checked.stateCode]);
          if (!known[0]?.name) throw field('state', 'Choose your state.');
        }
      } else {
        const { rows: campus } = await client.query<{ id: string; name: string; address: string | null; state_code: string | null }>(
          "SELECT id, name, address, state_code FROM branch WHERE id = $1 AND status = 'active'",
          [checked.campusId],
        );
        const place = campus[0];
        if (!place) throw field('campusId', 'Choose one of your campuses.');
        const pincode = pinIn(place.address);
        if (!place.address || !pincode) throw field('campusId', `${place.name} has no full address with a PIN code. Add it in campus settings first.`);
        if (!place.state_code) throw field('campusId', `${place.name} has no state on record, so the tax on this order cannot be worked out. Add it in campus settings first.`);
        const { rows: tenants } = await client.query<{ name: string; gstin_ok: boolean }>('SELECT name, gstin_is_valid($1) AS gstin_ok FROM tenant', [checked.gstin]);
        const school = tenants[0];
        if (!school?.gstin_ok) throw field('gstin', 'That is not a valid GSTIN.');
        destination = { branchId: place.id, address: place.address.replace(/[\s,]*[1-9][0-9]{5}\s*$/, ''), pincode, stateCode: place.state_code };
        buyerName = school.name;
      }

      // ---- the buyer's own files, and that the job fits what is in them.
      const files = await filesFor(client, checked.prints, me.userId);

      // ---- the platform's side: the live price, and the stock taken.
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', platformId]);
      const platformEvents: AuditEvent[] = [];
      const terms = await feeInForce(client);
      if (checked.expectedFeeBp !== null && checked.expectedFeeBp !== terms.rateBp) {
        throw new ConflictException({ statusCode: 409, message: `The platform fee is now ${terms.rateBp / 100}%, not the ${checked.expectedFeeBp / 100}% you were shown. Check the new total and place the order again.`, field: 'fee' });
      }
      const priced = await this.takeStock(client, checked.lines, platformEvents);
      await this.pricePrints(client, checked.prints, files, priced);
      // Commission on a leg only above the month's threshold (ADR-0032). In vendor order, so two baskets queue rather than deadlock.
      const pricing = await pricingAt(client);
      const month = monthOf(new Date());
      const bases = new Map<string, number>();
      for (const vendorId of [...priced.keys()].sort()) {
        const taxablePart = (priced.get(vendorId) as { taxable: number }).taxable;
        const { rows: sold } = await client.query<{ taxable_paise: string }>(
          `INSERT INTO vendor_month_sales (tenant_id, vendor_id, month, taxable_paise) VALUES ($1, $2, $3, $4)
           ON CONFLICT (vendor_id, month) DO UPDATE SET taxable_paise = vendor_month_sales.taxable_paise + EXCLUDED.taxable_paise
           RETURNING taxable_paise`,
          [platformId, vendorId, month, taxablePart],
        );
        bases.set(vendorId, commissionBase(Number((sold[0] as { taxable_paise: string }).taxable_paise) - taxablePart, taxablePart, pricing.thresholdPaise));
      }
      for (const vendorId of priced.keys()) {
        await client.query(
          `INSERT INTO vendor_buyer_school (tenant_id, vendor_id, school_id) VALUES ($1, $2, $3)
           ON CONFLICT (vendor_id, school_id) DO NOTHING`,
          [platformId, vendorId, me.tenantId],
        );
      }
      await writeAuditEvents(client, { tenantId: platformId, userId: me.userId, actorLabel: `${me.label} (${buyerName})`, requestId: currentRequestId() }, platformEvents);

      // ---- back in the school's.
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', me.tenantId]);
      const parts = [...priced.values()];
      const taxable = parts.reduce((sum, p) => sum + p.taxable, 0);
      const gst = parts.reduce((sum, p) => sum + p.gst, 0);
      const fees = parts.map((p) => feeOf(p.taxable + p.gst, terms));
      const plans = parts.map((p, i) => planOf(p.supplier, checked, p.taxable + p.gst + (fees[i] as { fee: number }).fee + (fees[i] as { feeGst: number }).feeGst));
      const fee = fees.reduce((sum, f) => sum + f.fee, 0);
      const feeGst = fees.reduce((sum, f) => sum + f.feeGst, 0);
      const account = platformAccount();
      if (fee + feeGst > 0 && !account) {
        throw new ServiceUnavailableException('Orders cannot be placed yet: the platform\u2019s account for its fee is not set up.');
      }
      const total = taxable + gst + fee + feeGst;
      const { rows: made } = await client.query<{ id: string }>(
        `INSERT INTO store_checkout (tenant_id, branch_id, buyer_user_id, po_number, buyer_legal_name, buyer_gstin, notes, taxable_paise, gst_paise, total_paise, idempotency_key,
                                     fee_rate_bp, fee_gst_rate_bp, fee_paise, fee_gst_paise, fee_account_ref, status, buyer_kind)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id`,
        [me.tenantId, destination.branchId, me.userId, shopper ? null : checked.poNumber, shopper ? null : buyerName, shopper ? null : checked.gstin, checked.notes, taxable, gst, total, checked.idempotencyKey,
         terms.rateBp, terms.gstRateBp, fee, feeGst, fee + feeGst > 0 ? account : null, checked.cash ? 'cash' : 'pending_payment', shopper ? 'shopper' : 'school'],
      );
      const checkoutId = (made[0] as { id: string }).id;
      const events: AuditEvent[] = [];
      for (const [index, part] of parts.entries()) {
        const plan = plans[index] as PartPlan;
        // Collected, it is supplied at the shop, and the tax follows; delivered, it follows the delivery.
        const ship = shopper && plan.fulfilment === 'pickup'
          ? { address: 'Collected from the shop', pincode: part.supplier.shop_pin ?? '', stateCode: part.supplier.state_code }
          : destination;
        if (shopper && plan.fulfilment === 'delivery') {
          if (ship.address.length < 10) throw field('address', 'Enter the full delivery address.');
          if (!/^[1-9][0-9]{5}$/.test(ship.pincode)) throw field('pincode', 'Enter a six-digit PIN code.');
          if (!ship.stateCode) throw field('state', 'Choose your state, so the tax on this order is right.');
        }
        const commissionBasePaise = bases.get(part.supplier.vendor_id) ?? part.taxable;
        const legs = legsOf(part.taxable, part.gst, part.supplier.commission_rate_bp, part.supplier.commission_gst_rate_bp, commissionBasePaise);
        if (legs.commission + legs.commissionGst > 0 && !account) {
          throw new ServiceUnavailableException(`${part.supplier.display_name} cannot be sold from yet: the platform's commission account is not set up.`);
        }
        const { rows: order } = await client.query<{ id: string }>(
          `INSERT INTO store_order
             (tenant_id, branch_id, buyer_user_id, vendor_id, checkout_id, supplier_legal_name, supplier_gstin, supplier_state_code,
              place_of_supply_state_code, ship_to_name, ship_to_phone, ship_to_address, ship_to_pincode,
              taxable_paise, gst_paise, total_paise, commission_rate_bp, commission_gst_rate_bp, commission_paise, commission_gst_paise,
              vendor_account_ref, platform_account_ref, vendor_leg_paise, idempotency_key,
              fulfilment, cash, status, escrow_state, pickup_code, pickup_place, commission_base_paise)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31)
           RETURNING id`,
          [
            me.tenantId, destination.branchId, me.userId, part.supplier.vendor_id, checkoutId, part.supplier.legal_name, part.supplier.gstin, part.supplier.state_code,
            ship.stateCode, checked.contactName, checked.contactPhone, ship.address, ship.pincode,
            part.taxable, part.gst, part.taxable + part.gst, part.supplier.commission_rate_bp, part.supplier.commission_gst_rate_bp, legs.commission, legs.commissionGst,
            part.supplier.route_account_id, legs.commission + legs.commissionGst > 0 ? account : null, legs.vendorLeg, `${checkoutId}:${part.supplier.vendor_id}`,
            plan.fulfilment, checked.cash, checked.cash ? 'placed' : 'pending_payment', checked.cash ? 'cash' : 'awaiting_payment', plan.pickupCode, plan.pickupPlace ? JSON.stringify(plan.pickupPlace) : null, commissionBasePaise,
          ],
        );
        const orderId = (order[0] as { id: string }).id;
        for (const job of part.prints) {
          await client.query(
            `INSERT INTO store_order_line (tenant_id, order_id, vendor_id, sku_id, variant_label, sku_code, description, hsn, quantity, unit_price_paise, taxable_paise, gst_rate_bp, gst_paise, total_paise, print_file_id, print_job)
             VALUES ($1, $2, $3, NULL, $4, 'PRINT', $5, $6, 1, $7, $7, $8, $9, $10, $11, $12)`,
            [me.tenantId, orderId, part.supplier.vendor_id, job.label, `Print: ${job.fileName}`, PRINT_SAC, job.taxable, PRINT_GST_BP, job.gst, job.taxable + job.gst, job.fileId, JSON.stringify({ ...job.job, copies: job.copies })],
          );
          // On an order now. Thirty days at the outside; handing it over brings that to seven.
          await client.query("UPDATE print_file SET state = 'attached', order_id = $2, branch_id = $3, delete_after = now() + interval '30 days' WHERE id = $1", [job.fileId, orderId, destination.branchId]);
        }
        for (const line of part.lines) {
          await client.query(
            `INSERT INTO store_order_line (tenant_id, order_id, vendor_id, sku_id, variant_id, variant_label, sku_code, description, hsn, quantity, unit_price_paise, taxable_paise, gst_rate_bp, gst_paise, total_paise)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
            [me.tenantId, orderId, part.supplier.vendor_id, line.skuId, line.variantId, line.variantLabel, line.skuCode, line.description, line.hsn, line.qty, line.unit, line.taxable, line.gstRateBp, line.gst, line.taxable + line.gst],
          );
        }
        events.push({ action: 'store_order.placed', entityType: 'store_order', entityId: orderId, branchId: destination.branchId, summary: `Order to ${part.supplier.display_name}${shopper ? '' : `, PO ${checked.poNumber}`}`, after: { totalPaise: part.taxable + part.gst, fulfilment: plan.fulfilment, cash: checked.cash } });
      }
      events.push({ action: 'store_checkout.placed', entityType: 'store_checkout', entityId: checkoutId, branchId: destination.branchId, summary: `${shopper ? 'Order' : `PO ${checked.poNumber}`} placed with ${parts.length} seller${parts.length === 1 ? '' : 's'}`, after: { totalPaise: total, feeRateBp: terms.rateBp, feePaise: fee, feeGstPaise: feeGst, cash: checked.cash } });
      await writeAuditEvents(client, { tenantId: me.tenantId, userId: me.userId, actorLabel: me.label, requestId: currentRequestId() }, events);
      return checkoutId;
    });
    return this.order(id);
  }

  /**
   * The live price of every line, and the stock taken. Runs in the platform
   * tenant. Locks SKUs in id order so two baskets queue rather than deadlock.
   * A conditional UPDATE is what refuses the last one twice.
   */
  /**
   * Print jobs, priced from each shop's own rate card (ADR-0031 rule 6). Runs in the
   * platform tenant beside the stock. The page's price is never read.
   */
  private async pricePrints(client: PoolClient, prints: CheckedPrint[], files: Map<string, FileRow>, parts: Map<string, PricedPart>): Promise<void> {
    if (!prints.length) return;
    const vendorIds = [...new Set(prints.map((p) => p.vendorId))];
    const { rows } = await client.query<SkuRow & { print_rates: PrintRates | null }>(
      `SELECT v.id AS vendor_id, v.display_name, v.legal_name, v.gstin, v.state_code, v.route_account_id, v.commission_rate_bp, v.commission_gst_rate_bp,
              v.shop_address, v.shop_pin, v.shop_area, v.shop_city, v.shop_lat, v.shop_lng, v.opens_min, v.closes_min, v.closed_on, v.ready_minutes,
              v.offers_delivery, v.offers_pickup, v.offers_cod, v.print_rates
         FROM vendor v WHERE v.id = ANY($1::uuid[]) AND v.kyc_state = 'approved' AND ${NOT_HIDDEN}`,
      [vendorIds],
    );
    const vendors = new Map(rows.map((r) => [r.vendor_id, r]));
    for (const p of prints) {
      const shop = vendors.get(p.vendorId);
      if (!shop?.print_rates) throw field('lines', 'That shop is not taking print jobs right now. Choose another shop.');
      const quote = quoteJob(p.job, shop.print_rates);
      if (!quote) throw field('lines', `${shop.display_name} cannot do this job as it is set up. Choose another shop, or change the job.`);
      const file = files.get(p.fileId) as FileRow;
      const money = inclusiveLine(quote.perCopyPaise * p.copies, PRINT_GST_BP);
      const part = parts.get(p.vendorId) ?? { supplier: shop, lines: [], prints: [], taxable: 0, gst: 0 };
      part.prints.push({ fileId: p.fileId, fileName: file.file_name, job: p.job, copies: p.copies, label: `${printLabel(p.job)} · ${p.copies} ${p.copies === 1 ? 'copy' : 'copies'}`, taxable: money.taxable, gst: money.gst });
      part.taxable += money.taxable;
      part.gst += money.gst;
      parts.set(p.vendorId, part);
    }
  }

  private async takeStock(client: PoolClient, lines: CheckedLine[], events: AuditEvent[]) {
    const skuIds = [...new Set(lines.map((l) => l.skuId))].sort();
    const { rows } = await client.query<SkuRow>(
      `SELECT s.id, s.sku_code, s.name, s.hsn, s.gst_rate_bp, s.unit_price_paise, s.stock, s.vendor_id,
              v.display_name, v.legal_name, v.gstin, v.state_code, v.route_account_id, v.commission_rate_bp, v.commission_gst_rate_bp,
              v.shop_address, v.shop_pin, v.shop_area, v.shop_city, v.shop_lat, v.shop_lng, v.opens_min, v.closes_min, v.closed_on, v.ready_minutes,
              v.offers_delivery, v.offers_pickup, v.offers_cod
         FROM vendor_sku s JOIN vendor v ON v.id = s.vendor_id
        WHERE s.id = ANY($1::uuid[]) AND s.state = 'active' AND v.kyc_state = 'approved' AND ${NOT_HIDDEN}
        ORDER BY s.id FOR UPDATE OF s`,
      [skuIds],
    );
    const skus = new Map(rows.map((r) => [r.id, r]));
    const parts = new Map<string, PricedPart>();

    for (const line of lines) {
      const sku = skus.get(line.skuId);
      if (!sku) throw new ConflictException({ statusCode: 409, message: 'Something in your basket is no longer on sale.', field: 'lines', slug: line.slug });
      const { rows: variantCount } = await client.query<{ n: number }>('SELECT count(*)::int AS n FROM vendor_sku_variant WHERE sku_id = $1', [sku.id]);
      const hasVariants = (variantCount[0]?.n ?? 0) > 0;
      const namesVariant = line.variantId !== sku.id;
      if (hasVariants && !namesVariant) throw field('lines', `Choose a size or colour for ${sku.name}.`);

      let base = Number(sku.unit_price_paise);
      let variantId: string | null = null;
      let variantLabel: string | null = null;
      if (namesVariant) {
        const { rows: variants } = await client.query<{ size: string | null; colour: string | null; unit_price_paise: string | null }>(
          `UPDATE vendor_sku_variant SET stock = stock - $3 WHERE id = $1 AND sku_id = $2 AND stock >= $3 RETURNING size, colour, unit_price_paise`,
          [line.variantId, sku.id, line.qty],
        );
        const variant = variants[0];
        if (!variant) throw new ConflictException({ statusCode: 409, message: `Not enough ${sku.name} left in that size or colour.`, field: 'lines', slug: line.slug });
        if (variant.unit_price_paise !== null) base = Number(variant.unit_price_paise);
        variantId = line.variantId;
        variantLabel = [variant.size, variant.colour].filter(Boolean).join(' · ') || null;
      } else {
        const { rowCount } = await client.query('UPDATE vendor_sku SET stock = stock - $2 WHERE id = $1 AND stock >= $2', [sku.id, line.qty]);
        if (!rowCount) throw new ConflictException({ statusCode: 409, message: `Not enough ${sku.name} left.`, field: 'lines', slug: line.slug });
      }

      const { rows: tiers } = await client.query<{ unit_price_paise: string }>(
        'SELECT unit_price_paise FROM vendor_sku_price_tier WHERE sku_id = $1 AND min_quantity <= $2 ORDER BY min_quantity DESC LIMIT 1',
        [sku.id, line.qty],
      );
      const unit = tiers[0] ? Math.min(Number(tiers[0].unit_price_paise), base) : base;
      const taxable = unit * line.qty;
      const gst = withGst(taxable, sku.gst_rate_bp) - taxable;
      const part = parts.get(sku.vendor_id) ?? { supplier: sku, lines: [], prints: [], taxable: 0, gst: 0 };
      part.lines.push({ skuId: sku.id, variantId, variantLabel, skuCode: sku.sku_code, description: sku.name, hsn: sku.hsn, qty: line.qty, unit, taxable, gstRateBp: sku.gst_rate_bp, gst });
      part.taxable += taxable;
      part.gst += gst;
      parts.set(sku.vendor_id, part);
      events.push({ action: 'vendor_sku.stock_sold', entityType: 'vendor_sku', entityId: sku.id, summary: `${line.qty} of ${sku.name} sold`, after: { quantity: line.qty, ...(variantId ? { variantId } : {}) } });
    }
    return parts;
  }

  // ---------------------------------------------------------------------- pay

  /**
   * Opens the aggregator's order for an unpaid checkout, or hands back the one
   * already open. With no keys on this deployment the answer is a plain 501:
   * the order stands, unpaid, and nothing was charged.
   */
  async pay(id: string) {
    const me = caller();
    await this.mayBuy(me, 'W');
    if (!UUID.test(id)) throw new NotFoundException('No such order.');
    const owner = await this.ownerOf(me);
    const opened = await this.db.withTenant(me.tenantId, async (client) => {
      const { rows } = await client.query<{ status: string; total_paise: string; provider_order_id: string | null; po_number: string | null; fee_paise: string; fee_gst_paise: string; fee_account_ref: string | null }>(
        'SELECT status, total_paise, provider_order_id, po_number, fee_paise, fee_gst_paise, fee_account_ref FROM store_checkout WHERE id = $1 AND ($2::uuid IS NULL OR buyer_user_id = $2)',
        [id, owner],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such order.');
      if (row.status !== 'pending_payment') throw new ConflictException(`This order is ${row.status}, so there is nothing to pay.`);
      const { rows: parts } = await client.query<{ id: string; vendor_account_ref: string; vendor_leg_paise: string; platform_account_ref: string | null; commission_paise: string; commission_gst_paise: string }>(
        'SELECT id, vendor_account_ref, vendor_leg_paise, platform_account_ref, commission_paise, commission_gst_paise FROM store_order WHERE checkout_id = $1 ORDER BY id',
        [id],
      );
      return { row, parts };
    });
    const total = Number(opened.row.total_paise);
    const keyId = this.razorpay.config()?.keyId;
    if (opened.row.provider_order_id && keyId) return { orderId: opened.row.provider_order_id, amountPaise: total, currency: 'INR', keyId };

    const transfers = transfersFor(opened.parts, opened.row.fee_account_ref, Number(opened.row.fee_paise) + Number(opened.row.fee_gst_paise));
    let order: { id: string };
    try {
      order = await this.razorpay.createMarketOrder({ amountPaise: total, receipt: id, transfers, notes: { store_checkout_id: id } });
    } catch (error) {
      if (error instanceof NotImplementedException) throw error;
      this.logger.error(`Checkout ${id}: the aggregator would not open an order: ${(error as Error).message}`);
      throw new ServiceUnavailableException('The payment could not be opened just now. Nothing was charged; try again.');
    }
    const orderId = await this.db.mutateAsTenant({ tenantId: me.tenantId, userId: me.userId, actorLabel: me.label }, async (client, audit) => {
      const { rows } = await client.query<{ provider_order_id: string | null; status: string }>('SELECT provider_order_id, status FROM store_checkout WHERE id = $1 FOR UPDATE', [id]);
      const row = rows[0];
      if (row?.status !== 'pending_payment') throw new ConflictException('This order changed while the payment was being opened. Nothing was charged.');
      // A double tap may have made two; only the first written is ever shown.
      if (row.provider_order_id) {
        audit({ action: 'store_checkout.payment_reopened', entityType: 'store_checkout', entityId: id, summary: 'Payment already open', after: { unusedOrderId: order.id } });
        await client.query('UPDATE store_checkout SET payment_opened_at = now() WHERE id = $1', [id]);
        return row.provider_order_id;
      }
      await client.query('UPDATE store_checkout SET provider_order_id = $2, payment_opened_at = now() WHERE id = $1', [id, order.id]);
      audit({ action: 'store_checkout.payment_opened', entityType: 'store_checkout', entityId: id, summary: 'Payment opened', after: { orderId: order.id, transfers: transfers.map((t) => ({ to: t.account, amount: t.amount, onHold: t.on_hold })) } });
      return order.id;
    });
    return { orderId, amountPaise: total, currency: 'INR', keyId: this.razorpay.config()?.keyId ?? '' };
  }

  // ------------------------------------------------------------------- cancel

  /** An unpaid checkout, called off by the buyer. The stock goes back in the same transaction. */
  async cancel(id: string, reason: string | undefined) {
    const me = caller();
    await this.mayBuy(me, 'W');
    if (!UUID.test(id)) throw new NotFoundException('No such order.');
    const platformId = await this.db.platformTenantId();
    if (!platformId) throw new ServiceUnavailableException('The marketplace is not set up.');
    const why = reason?.trim().slice(0, 300) || 'Cancelled by the buyer before paying';
    const owner = await this.ownerOf(me);
    await this.db.withTenant(me.tenantId, async (client) => {
      const { rows } = await client.query<{ status: string; branch_id: string }>('SELECT status, branch_id FROM store_checkout WHERE id = $1 AND ($2::uuid IS NULL OR buyer_user_id = $2) FOR UPDATE', [id, owner]);
      const row = rows[0];
      if (!row) throw new NotFoundException('No such order.');
      if (row.status !== 'pending_payment' && row.status !== 'cash') throw new ConflictException(`This order is ${row.status}, so it cannot be cancelled here.`);
      if (row.status === 'cash') {
        // Once a shop has taken it on, calling it off is between the buyer and the shop.
        const { rows: moved } = await client.query("SELECT 1 FROM store_order WHERE checkout_id = $1 AND status <> 'placed' LIMIT 1", [id]);
        if (moved.length) throw new ConflictException('A seller has already taken this order on, so ask them to call it off.');
      }
      await letGoOfCheckout(client, { id, why, action: 'store_checkout.cancelled', branchId: row.branch_id, platformId, tenantId: me.tenantId, userId: me.userId, actorLabel: me.label, requestId: currentRequestId() });
    });
    return this.order(id);
  }

  // ------------------------------------------------------------------ escrow

  /**
   * A vendor has shipped: lift the hold on their transfer (ADR-0022). The order
   * stays shipped whatever the aggregator says; if the hold cannot be lifted the
   * escrow stays `held`, audited, and marking it delivered tries again.
   */
  async releaseHold(tenantId: string, orderId: string): Promise<void> {
    const found = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ provider_order_id: string | null; vendor_account_ref: string; escrow_state: string; status: string }>(
        `SELECT c.provider_order_id, o.vendor_account_ref, o.escrow_state, o.status
           FROM store_order o JOIN store_checkout c ON c.id = o.checkout_id
          WHERE o.id = $1`,
        [orderId],
      );
      return rows[0];
    });
    if (!found?.provider_order_id || found.escrow_state !== 'held' || !['shipped', 'delivered', 'collected'].includes(found.status)) return;
    const failed = async (why: string) => {
      this.logger.error(`Order ${orderId}: the hold was not lifted: ${why}`);
      await this.db.mutateAsTenant({ tenantId, actorLabel: 'Marketplace' }, (_client, audit) => {
        audit({ action: 'store_order.hold_not_released', entityType: 'store_order', entityId: orderId, summary: 'The seller’s share is still held at the aggregator. Marking it delivered tries again.', after: { why } });
        return Promise.resolve();
      });
    };
    let transferId: string;
    try {
      const transfers = await this.razorpay.orderTransfers(found.provider_order_id);
      const transfer = transfers.find((t) => t.notes?.['store_order_id'] === orderId && t.recipient === found.vendor_account_ref);
      if (!transfer) return await failed('The aggregator names no transfer for this order.');
      transferId = transfer.id;
      await this.razorpay.releaseTransferHold(transferId);
    } catch (error) {
      return await failed((error as Error).message);
    }
    await this.db.mutateAsTenant({ tenantId, actorLabel: 'Marketplace' }, async (client, audit) => {
      await client.query("UPDATE store_order SET escrow_state = 'released', vendor_transfer_ref = $2 WHERE id = $1 AND escrow_state = 'held'", [orderId, transferId]);
      audit({ action: 'store_order.hold_released', entityType: 'store_order', entityId: orderId, summary: 'Shipped, so the seller’s share is released to settle.', after: { transferId } });
    });
  }

  // -------------------------------------------------------------------- reads

  async orders() {
    const me = caller();
    await this.mayBuy(me, 'R');
    const owner = await this.ownerOf(me);
    return this.db.withTenant(me.tenantId, async (client) => {
      const { rows } = await client.query<{ id: string }>('SELECT id FROM store_checkout WHERE ($1::uuid IS NULL OR buyer_user_id = $1) ORDER BY created_at DESC, id LIMIT 200', [owner]);
      const items = [];
      for (const r of rows) items.push(await this.readOne(client, r.id, owner));
      return { items };
    });
  }

  async order(id: string) {
    const me = caller();
    await this.mayBuy(me, 'R');
    if (!UUID.test(id)) throw new NotFoundException('No such order.');
    const owner = await this.ownerOf(me);
    return this.db.withTenant(me.tenantId, (client) => this.readOne(client, id, owner));
  }

  private async readOne(client: PoolClient, id: string, owner: string | null) {
    const { rows } = await client.query<CheckoutRow>(
      `SELECT c.id, c.status, c.po_number, c.buyer_gstin, c.taxable_paise, c.gst_paise, c.total_paise, c.created_at, b.name AS campus_name,
              c.fee_rate_bp, c.fee_gst_rate_bp, c.fee_paise, c.fee_gst_paise, c.buyer_kind
         FROM store_checkout c JOIN branch b ON b.id = c.branch_id WHERE c.id = $1 AND ($2::uuid IS NULL OR c.buyer_user_id = $2)`,
      [id, owner],
    );
    const c = rows[0];
    if (!c) throw new NotFoundException('No such order.');
    const { rows: parts } = await client.query<PartRow>(
      `SELECT id, vendor_id, status, escrow_state, supplier_legal_name, supplier_gstin, supply_type, taxable_paise, gst_paise, total_paise,
              ship_to_name, ship_to_phone, ship_to_address, ship_to_pincode, fulfilment, cash, pickup_code, pickup_place, status_reason
         FROM store_order WHERE checkout_id = $1 ORDER BY id`,
      [id],
    );
    const { rows: lines } = await client.query<OrderLineRow>(
      `SELECT l.order_id, l.sku_id, l.sku_code, l.description, l.variant_label, l.hsn, l.quantity, l.unit_price_paise, l.taxable_paise, l.gst_rate_bp, l.gst_paise, l.total_paise
         FROM store_order_line l JOIN store_order o ON o.id = l.order_id WHERE o.checkout_id = $1 ORDER BY l.created_at, l.id`,
      [id],
    );
    const first = parts[0];
    return {
      id: c.id,
      number: `MK-${c.id.slice(-8).toUpperCase()}`,
      buyerKind: c.buyer_kind,
      placedAt: c.created_at.toISOString(),
      // Refunded part by part, on one payment, so the checkout itself stays paid.
      status: c.status === 'cash' ? 'placed' : parts.length > 0 && parts.every((p) => p.status === 'refunded') ? 'refunded' : c.status,
      isQuote: false,
      poNumber: c.po_number,
      buyerGstin: c.buyer_gstin,
      forChild: null,
      shipTo: { name: first?.ship_to_name ?? '', phone: first?.ship_to_phone ?? '', address: first?.ship_to_address ?? '', pincode: first?.ship_to_pincode ?? '', campusName: c.buyer_kind === 'school' ? c.campus_name : null },
      parts: parts.map((p) => ({
        id: p.id,
        // The supplier as the order recorded it: an order does not change with the seller's profile.
        seller: {
          slug: p.vendor_id,
          name: p.supplier_legal_name,
          kind: 'maker',
          area: '',
          city: '',
          state: '',
          pin: '',
          address: '',
          lat: 0,
          lng: 0,
          hours: { opens: 0, closes: 1440, closedOn: null },
          services: { delivery: true, pickup: false, cod: false },
          print: null,
          rating: 0,
          verified: true,
          initials: p.supplier_legal_name.slice(0, 2).toUpperCase(),
          palette: 0,
        },
        supplierGstinMasked: `${p.supplier_gstin.slice(0, 2)}••••••••••${p.supplier_gstin.slice(-3)}`,
        supplyType: p.supply_type,
        status: p.status,
        escrowState: p.escrow_state,
        lines: lines
          .filter((l) => l.order_id === p.id)
          .map((l) => ({
            slug: l.sku_id ? `item-${l.sku_id}` : 'print',
            skuCode: l.sku_code,
            description: l.description,
            variantLabel: l.variant_label,
            hsn: l.hsn,
            image: { src: '/demo/no-photo.png', alt: '' },
            quantity: l.quantity,
            unitPricePaise: Number(l.unit_price_paise),
            taxablePaise: Number(l.taxable_paise),
            gstRateBp: l.gst_rate_bp,
            gstPaise: Number(l.gst_paise),
            totalPaise: Number(l.total_paise),
          })),
        taxablePaise: Number(p.taxable_paise),
        gstPaise: Number(p.gst_paise),
        deliveryPaise: 0,
        totalPaise: Number(p.total_paise),
        ...partFee(Number(p.taxable_paise) + Number(p.gst_paise), { rateBp: c.fee_rate_bp, gstRateBp: c.fee_gst_rate_bp }),
        expectedBy: null,
        fulfilment: p.fulfilment,
        // The buyer's, to show at the counter. No vendor route returns it, and a called-off order has nothing to collect.
        pickup: p.pickup_code && p.pickup_place && p.status !== 'cancelled' && p.status !== 'refunded' ? { code: p.pickup_code, ...p.pickup_place } : null,
        statusReason: p.status === 'cancelled' || p.status === 'refunded' ? p.status_reason : null,
        cash: p.cash,
      })),
      taxablePaise: Number(c.taxable_paise),
      gstPaise: Number(c.gst_paise),
      deliveryPaise: 0,
      feeRateBp: c.fee_rate_bp,
      feePaise: Number(c.fee_paise),
      feeGstPaise: Number(c.fee_gst_paise),
      totalPaise: Number(c.total_paise),
      paymentMethod: c.status === 'cash' ? 'Cash on delivery' : 'online',
    };
  }
}

interface CheckoutRow {
  id: string;
  status: string;
  po_number: string | null;
  buyer_gstin: string | null;
  taxable_paise: string;
  gst_paise: string;
  total_paise: string;
  created_at: Date;
  campus_name: string;
  fee_rate_bp: number;
  fee_gst_rate_bp: number;
  fee_paise: string;
  fee_gst_paise: string;
  buyer_kind: string;
}

function partFee(goodsPaise: number, terms: { rateBp: number; gstRateBp: number }) {
  const { fee, feeGst } = feeOf(goodsPaise, terms);
  return { feePaise: fee, feeGstPaise: feeGst };
}

interface PartRow {
  id: string;
  vendor_id: string;
  status: string;
  escrow_state: string;
  supplier_legal_name: string;
  supplier_gstin: string;
  supply_type: string;
  taxable_paise: string;
  gst_paise: string;
  total_paise: string;
  ship_to_name: string;
  ship_to_phone: string;
  ship_to_address: string;
  ship_to_pincode: string;
  fulfilment: string;
  cash: boolean;
  pickup_code: string | null;
  pickup_place: PickupPlace | null;
  status_reason: string | null;
}

interface PickupPlace {
  address: string;
  area: string;
  city: string;
  lat: number;
  lng: number;
  hours: { opens: number; closes: number; closedOn: number | null };
  readyMinutes: number;
}

interface PartPlan {
  fulfilment: 'delivery' | 'pickup';
  pickupCode: string | null;
  pickupPlace: PickupPlace | null;
}

/**
 * How one seller's part reaches the buyer, and whether this seller can do it.
 * The server decides, whatever the page offered: a seller may have switched a
 * service off since, and a seller with no place has nowhere to collect from.
 */
function planOf(supplier: SkuRow, checked: ReturnType<typeof checkInput>, partTotalWithFee: number): PartPlan {
  const name = supplier.display_name;
  if (checked.cash) {
    if (!cashOpen()) throw field('payment', 'Cash is not open yet. Choose an online payment.');
    if (!supplier.offers_cod) throw field('payment', `${name} does not take cash. Choose an online payment.`);
    if (partTotalWithFee > COD_LIMIT_PAISE) throw field('payment', `Cash is available up to Rs ${COD_LIMIT_PAISE / 100} per seller, including the platform fee. Choose an online payment for this order.`);
  }
  const asked = Object.entries(checked.methods).find(([slug]) => idOfSlug(slug) === supplier.vendor_id)?.[1];
  if (asked !== 'pickup') {
    if (!supplier.offers_delivery) throw field('lines', `${name} does not deliver. Choose to collect from the shop.`);
    return { fulfilment: 'delivery', pickupCode: null, pickupPlace: null };
  }
  // Paid first: a shop gets it ready for someone who may never come (ADR-0031 rule 3).
  if (checked.cash) throw field('payment', 'Collecting from a shop is paid online first. To pay in cash, have it delivered.');
  if (!supplier.offers_pickup || supplier.shop_lat === null || supplier.shop_lng === null) {
    throw field('lines', `${name} does not offer collection from a shop. Choose delivery.`);
  }
  return {
    fulfilment: 'pickup',
    pickupCode: String(randomInt(100000, 1000000)),
    pickupPlace: {
      address: supplier.shop_address ?? '',
      area: supplier.shop_area ?? '',
      city: supplier.shop_city ?? '',
      lat: Number(supplier.shop_lat),
      lng: Number(supplier.shop_lng),
      hours: { opens: supplier.opens_min, closes: supplier.closes_min, closedOn: supplier.closed_on },
      readyMinutes: supplier.ready_minutes,
    },
  };
}

/**
 * An unpaid checkout let go, by its buyer or by the clock: every part cancelled, its files
 * marked to go, its stock and its place in the month's sales given back. Begins and ends
 * in the buyer's tenant.
 */
export async function letGoOfCheckout(client: PoolClient, c: { id: string; why: string; action: string; branchId: string; platformId: string; tenantId: string; userId?: string; actorLabel: string; requestId?: string | undefined }): Promise<void> {
  const { id, why, platformId } = c;
  const who = { tenantId: c.tenantId, ...(c.userId ? { userId: c.userId } : {}), actorLabel: c.actorLabel, ...(c.requestId ? { requestId: c.requestId } : {}) };
  await client.query("UPDATE store_checkout SET status = 'cancelled', status_reason = $2 WHERE id = $1", [id, why]);
  await client.query("UPDATE store_order SET status = 'cancelled', status_reason = $2 WHERE checkout_id = $1", [id, why]);
  // Called off: nobody will print it, so the file goes at the next sweep.
  await client.query('UPDATE print_file SET delete_after = now() WHERE order_id IN (SELECT id FROM store_order WHERE checkout_id = $1)', [id]);
  const { rows: soldParts } = await client.query<{ vendor_id: string; taxable_paise: string; created_at: Date }>('SELECT vendor_id, taxable_paise, created_at FROM store_order WHERE checkout_id = $1', [id]);
  const { rows: lines } = await client.query<{ sku_id: string; variant_id: string | null; quantity: number }>(
    'SELECT l.sku_id, l.variant_id, l.quantity FROM store_order_line l JOIN store_order o ON o.id = l.order_id WHERE o.checkout_id = $1 AND l.sku_id IS NOT NULL ORDER BY l.sku_id',
    [id],
  );
  await writeAuditEvents(client, who, [
    { action: c.action, entityType: 'store_checkout', entityId: id, branchId: c.branchId, summary: why },
  ]);

  await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', platformId]);
  const events: AuditEvent[] = [];
  await returnStock(client, lines, events);
  for (const sold of soldParts) await returnSales(client, sold.vendor_id, sold.created_at, Number(sold.taxable_paise));
  await writeAuditEvents(client, { ...who, tenantId: platformId }, events);
  await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', c.tenantId]);
}

/**
 * A cash part called off, by the shop or by the clock: nothing is owed, its stock goes back,
 * and a checkout with every part called off is cancelled too. Begins and ends in the buyer's tenant.
 */
export async function returnCashPart(
  client: PoolClient,
  o: { platformId: string; schoolId: string; vendorId: string; orderId: string; row: { checkout_id: string | null; taxable_paise: string; created_at: Date }; userId?: string; actor: string },
): Promise<void> {
  const events: AuditEvent[] = [];
  const { rows: lines } = await client.query<{ sku_id: string; variant_id: string | null; quantity: number }>('SELECT sku_id, variant_id, quantity FROM store_order_line WHERE order_id = $1 AND sku_id IS NOT NULL ORDER BY sku_id', [o.orderId]);
  if (o.row.checkout_id) {
    await client.query(
      `UPDATE store_checkout SET status = 'cancelled', status_reason = 'Every seller called it off'
        WHERE id = $1 AND status = 'cash' AND NOT EXISTS (SELECT 1 FROM store_order WHERE checkout_id = $1 AND status <> 'cancelled')`,
      [o.row.checkout_id],
    );
  }
  await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', o.platformId]);
  await returnStock(client, lines, events);
  await returnSales(client, o.vendorId, o.row.created_at, Number(o.row.taxable_paise));
  await writeAuditEvents(client, { tenantId: o.platformId, ...(o.userId ? { userId: o.userId } : {}), actorLabel: o.actor, requestId: currentRequestId() }, events);
  await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', o.schoolId]);
}

/** A called-off order leaves the month's running total. In the platform tenant, like the stock. */
export async function returnSales(client: PoolClient, vendorId: string, placedAt: Date, taxable: number): Promise<void> {
  await client.query('UPDATE vendor_month_sales SET taxable_paise = GREATEST(0, taxable_paise - $3) WHERE vendor_id = $1 AND month = $2', [vendorId, monthOf(placedAt), taxable]);
}

/** Stock back from a called-off order. The transaction must be in the platform tenant. */
export async function returnStock(client: PoolClient, lines: { sku_id: string; variant_id: string | null; quantity: number }[], events: AuditEvent[]): Promise<void> {
  for (const line of lines) {
    if (line.variant_id) await client.query('UPDATE vendor_sku_variant SET stock = stock + $2 WHERE id = $1', [line.variant_id, line.quantity]);
    else await client.query('UPDATE vendor_sku SET stock = stock + $2 WHERE id = $1', [line.sku_id, line.quantity]);
    events.push({ action: 'vendor_sku.stock_returned', entityType: 'vendor_sku', entityId: line.sku_id, summary: `${line.quantity} back in stock from a cancelled order`, after: { quantity: line.quantity } });
  }
}

interface OrderLineRow {
  order_id: string;
  sku_id: string | null;
  sku_code: string;
  description: string;
  variant_label: string | null;
  hsn: string;
  quantity: number;
  unit_price_paise: string;
  taxable_paise: string;
  gst_rate_bp: number;
  gst_paise: string;
  total_paise: string;
}

interface FileRow {
  id: string;
  file_name: string;
  page_count: number | null;
  content_type: string;
}

interface CheckedPrint {
  fileId: string;
  vendorId: string;
  copies: number;
  job: PrintOptions;
}

interface PricedPrint {
  fileId: string;
  fileName: string;
  job: PrintOptions;
  copies: number;
  label: string;
  taxable: number;
  gst: number;
}

interface PricedPart {
  supplier: SkuRow;
  lines: PricedLine[];
  prints: PricedPrint[];
  taxable: number;
  gst: number;
}

/**
 * The buyer's own files, unused, and each job true to its file: a PDF's pages are what
 * was read from it, so nobody prices a hundred pages as ten. Locked, so one file cannot go
 * on two orders. The transaction must be in the buyer's tenant.
 */
async function filesFor(client: PoolClient, prints: CheckedPrint[], userId: string): Promise<Map<string, FileRow>> {
  if (!prints.length) return new Map();
  const { rows } = await client.query<FileRow>(
    "SELECT id, file_name, page_count, content_type FROM print_file WHERE id = ANY($1::uuid[]) AND uploaded_by = $2 AND state = 'staged' FOR UPDATE",
    [prints.map((p) => p.fileId), userId],
  );
  const files = new Map(rows.map((r) => [r.id, r]));
  for (const p of prints) {
    const file = files.get(p.fileId);
    if (!file) throw field('lines', 'A file in your basket has expired or was already ordered. Remove that print job and send the file again.');
    if (p.job.kind === 'image') {
      if (file.page_count !== null) throw field('lines', 'A print job is set up as a picture, but its file is a PDF. Set it up again.');
      continue;
    }
    if (file.page_count === null) throw field('lines', 'A print job is set up as a document, but its file is a picture. Set it up again.');
    if ((p.job.totalPages ?? null) !== file.page_count) throw field('lines', `${file.file_name} has ${file.page_count} ${file.page_count === 1 ? 'page' : 'pages'}, not what the job says. Set it up again.`);
  }
  return files;
}

interface CheckedLine {
  slug: string;
  skuId: string;
  variantId: string;
  qty: number;
}

interface PricedLine {
  skuId: string;
  variantId: string | null;
  variantLabel: string | null;
  skuCode: string;
  description: string;
  hsn: string;
  qty: number;
  unit: number;
  taxable: number;
  gstRateBp: number;
  gst: number;
}

/** A six-digit PIN at the end of an address, which is where a campus's is written. */
export function pinIn(address: string | null): string {
  return /\b([1-9][0-9]{5})\s*$/.exec(address ?? '')?.[1] ?? '';
}

function checkInput(input: SchoolOrderInput, shopper: boolean) {
  const idempotencyKey = (input.idempotencyKey ?? '').trim();
  if (idempotencyKey.length < 16 || idempotencyKey.length > 80) throw new BadRequestException('An order needs an idempotency key.');
  const campusId = input.campusId ?? '';
  if (!shopper && !UUID.test(campusId)) throw field('campusId', 'Choose one of your campuses.');
  const contactName = (input.contactName ?? '').trim();
  if (contactName.length < 2 || contactName.length > 80) throw field('contactName', 'Enter the name of the person receiving it.');
  const rawPhone = (input.contactPhone ?? '').replace(/[\s-]/g, '');
  if (!PHONE.test(rawPhone)) throw field('contactPhone', 'Enter a ten-digit Indian mobile number.');
  const contactPhone = rawPhone.startsWith('+') ? rawPhone : `+91${rawPhone}`;
  const poNumber = (input.poNumber ?? '').trim();
  if (!shopper && !PO.test(poNumber)) throw field('poNumber', 'Enter your purchase order number.');
  const gstin = (input.gstin ?? '').trim().toUpperCase();
  const notes = (input.notes ?? '').trim().slice(0, 500) || null;
  // A person picks a way to pay online; to this service they are all paying online.
  const online = shopper ? ['escrow-online', 'upi', 'card', 'netbanking'] : ['escrow-online'];
  if (input.payment !== undefined && !online.includes(input.payment) && input.payment !== 'cod') throw field('payment', 'Pay online, or in cash where a seller takes it.');
  const methods = input.methods ?? {};
  if (Object.values(methods).some((m) => m !== 'delivery' && m !== 'pickup')) throw field('lines', 'Choose delivery or collecting from the shop.');
  const raw = input.lines ?? [];
  if (!Array.isArray(raw) || raw.length === 0) throw field('lines', 'Your basket is empty.');
  if (raw.length > MAX_LINES) throw field('lines', `A single order can hold up to ${MAX_LINES} lines.`);
  const seen = new Set<string>();
  const prints: CheckedPrint[] = [];
  const skuLines = raw.filter((line) => {
    if (line.print === undefined) return true;
    const vendorId = idOfSlug(line.sellerSlug ?? '');
    const copies = line.qty;
    if (!validPrintOptions(line.print as Partial<PrintOptions>) || !UUID.test(line.fileId ?? '') || !vendorId || !Number.isInteger(copies) || (copies as number) < 1 || (copies as number) > MAX_COPIES) {
      throw field('lines', 'One of the print jobs in your basket is not valid. Remove it and set it up again.');
    }
    if (prints.some((p) => p.fileId === line.fileId)) throw field('lines', 'The same file is in your basket twice. Remove one and send the file again for different pages.');
    prints.push({ fileId: line.fileId as string, vendorId, copies: copies as number, job: line.print as PrintOptions });
    return false;
  });
  // The shop opens a buyer's file only once the job is paid (ADR-0032 rule 5), and cash comes after the printing.
  if (prints.length && input.payment === 'cod') throw field('payment', 'Print jobs are paid online, because the shop opens your file only after you pay.');
  const lines = skuLines.map((line): CheckedLine => {
    const skuId = idOfSlug(line.slug ?? '');
    const qty = line.qty;
    const variantId = line.variantId ?? skuId ?? '';
    if (!skuId || !UUID.test(variantId) || !Number.isInteger(qty) || (qty as number) < 1 || (qty as number) > 100000) {
      throw field('lines', 'One of the lines in your basket is not valid. Remove it and add it again.');
    }
    if (seen.has(variantId)) throw field('lines', 'The same item is in your basket twice.');
    seen.add(variantId);
    return { slug: line.slug as string, skuId, variantId, qty: qty as number };
  });
  const expectedFeeBp = input.expectedFeeBp === undefined ? null : input.expectedFeeBp;
  if (expectedFeeBp !== null && !Number.isInteger(expectedFeeBp)) throw field('fee', 'The platform fee shown was not valid. Reload the page.');
  const address = (input.address ?? '').trim().slice(0, 200);
  const pincode = (input.pincode ?? '').trim();
  const stateCode = (input.state ?? '').trim();
  if (stateCode && !/^[0-9]{2}$/.test(stateCode)) throw field('state', 'Choose your state.');
  return { campusId, contactName, contactPhone, poNumber, gstin, notes, idempotencyKey, expectedFeeBp, lines, prints, methods, cash: input.payment === 'cod', address, pincode, stateCode };
}

function transfersFor(
  parts: { id: string; vendor_account_ref: string; vendor_leg_paise: string; platform_account_ref: string | null; commission_paise: string; commission_gst_paise: string }[],
  feeAccount: string | null,
  feeLegPaise: number,
): RouteTransfer[] {
  const out: RouteTransfer[] = parts.map((p) => ({
    account: p.vendor_account_ref,
    amount: Number(p.vendor_leg_paise),
    currency: 'INR',
    // ADR-0022: the hold is the escrow, lifted when this seller ships.
    on_hold: true,
    notes: { store_order_id: p.id },
  }));
  const platform = new Map<string, number>();
  for (const p of parts) {
    const leg = Number(p.commission_paise) + Number(p.commission_gst_paise);
    if (leg > 0 && p.platform_account_ref) platform.set(p.platform_account_ref, (platform.get(p.platform_account_ref) ?? 0) + leg);
  }
  // The buyer's fee is the platform's own money, on the platform's leg (ADR-0032). No seller's leg changes.
  if (feeLegPaise > 0 && feeAccount) platform.set(feeAccount, (platform.get(feeAccount) ?? 0) + feeLegPaise);
  for (const [account, amount] of platform) out.push({ account, amount, currency: 'INR', on_hold: false, notes: { leg: 'platform' } });
  return out;
}
