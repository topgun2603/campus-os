import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { NetworkListingNotApproved, PurchasesService } from '../learning/purchases.service';
import type { NetworkCommissionTerms } from '../learning/purchases.service';
import { currentRequestId } from '../observability/request-context';
import type { BrandScope } from '../market/brands.service';
import { OpenTenant } from '../open/open-tenant';
import { resolveCommission } from '../payments/commission-rule';
import { saleAmounts } from '../payments/sale-split';
import { commissionRulesFor } from './commission-rules';
import type {
  NetworkBuy,
  NetworkCatalogueQuery,
  NetworkCheckout,
  NetworkCourse,
  NetworkPurchase,
} from './network.dto';
import {
  NETWORK_REFUND_DAYS,
  NETWORK_REFUND_POLICY,
  NETWORK_REFUND_WATCH_LIMIT_BP,
  networkRefundDecision,
} from './refund-policy';

interface EntryRow {
  id: string;
  slug: string | null;
  rating_count: number;
  rating_total: number;
  seller_tenant_id: string;
  seller_name: string;
  seller_course_id: string;
  title: string;
  summary: string | null;
  class_label: string | null;
  subject_label: string | null;
  lesson_count: number;
  price_paise: string;
  gst_rate_bp: number;
  status: NetworkCourse['status'];
  seller_kind: 'school' | 'creator';
  category_slug: string | null;
  held: boolean;
}

export interface PurchaseRow {
  id: string;
  entry_id: string;
  learner_id: string | null;
  seller_tenant_id: string;
  seller_order_id: string;
  buyer_ref: string;
  course_title: string;
  seller_name: string;
  price_paise: string;
  tax_paise: string;
  total_paise: string;
  status: NetworkPurchase['status'];
  paid_at: Date | null;
  invoice_number: string | null;
  refunded_at: Date | null;
  refund_days: number;
  refund_watch_limit_bp: number;
  watched_bp: number;
  credit_note_number: string | null;
  refund_request_status: NetworkPurchase['refundRequestStatus'];
  created_at: Date;
}

interface SellerOrder {
  status: NetworkPurchase['status'];
  paid_at: Date | null;
  invoice_number: string | null;
  refunded_at: Date | null;
  credit_note_number: string | null;
}

/**
 * The network catalogue as an open learner uses it: browse, buy, and see what
 * they bought (S3-API-16, ADR-0014).
 *
 * Every read here is of the open tenant's own rows. The one reach into a
 * seller's tenant is the sale itself - PurchasesService.openForNetwork, with
 * the seller taken from a catalogue entry we wrote - and the read of that
 * sale's status, by the order id the sale handed back.
 *
 * Who may act is ownership, as for the rest of open learning: the guard admits
 * a parent signed into the open tenant, and every row read here is filtered
 * to their own user id.
 */
@Injectable()
export class NetworkStoreService {
  private readonly logger = new Logger(NetworkStoreService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
    private readonly purchases: PurchasesService,
  ) {}

  async catalogue(userId: string, query: NetworkCatalogueQuery, scope: BrandScope = null): Promise<NetworkCourse[]> {
    const { tenantId } = await this.open.ids();
    const words = (query.q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 10);
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const params: unknown[] = [userId];
      const where = words.map((word) => {
        params.push(`%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
        return `(e.title ILIKE $${params.length} OR coalesce(e.summary, '') ILIKE $${params.length})`;
      });
      // A white-label app lists its own seller's courses only (S4-API-40).
      if (scope) {
        params.push(scope.sellerTenantId);
        where.push(`e.seller_tenant_id = $${params.length}`);
      }
      const { rows } = await client.query<EntryRow>(
        `${ENTRY_SELECT}
          WHERE e.status = 'listed' ${where.length ? `AND ${where.join(' AND ')}` : ''}
          ORDER BY e.listed_at DESC, e.id
          LIMIT 200`,
        params,
      );
      return rows;
    });
    return rows.map(toCourse);
  }

  /**
   * One course. A withdrawn one is still shown to somebody who bought it.
   * Another seller's course is not in a white-label app (S4-API-40) - unless
   * this learner holds it: a learner keeps what they bought, wherever.
   */
  async course(userId: string, entryId: string, scope: BrandScope = null): Promise<NetworkCourse> {
    const row = await this.entry(userId, entryId);
    if (!row || ((row.status === 'withdrawn' || row.status === 'delisted') && !row.held)) throw new NotFoundException('No such course.');
    if (scope && row.seller_tenant_id !== scope.sellerTenantId && !row.held) throw new NotFoundException('No such course.');
    return toCourse(row);
  }

  /**
   * Opens a purchase: the seller's order and payment in the seller's tenant,
   * then the learner's record of it here.
   *
   * A double tap within the minute is one order at the seller (its own
   * idempotency rule), and so one record here, keyed on that order.
   */
  async buy(userId: string, entryId: string, body: NetworkBuy): Promise<NetworkCheckout> {
    const { tenantId, branchId } = await this.open.ids();
    const entry = await this.entry(userId, entryId);
    if (!entry || entry.status === 'withdrawn' || entry.status === 'delisted') {
      throw new NotFoundException('No such course.');
    }
    if (entry.held) throw new ConflictException('You already have that course.');
    // A suspended creator makes no new sales (S4-API-19). Purchases already made are untouched.
    if (await this.sellerSuspended(tenantId, entry.seller_tenant_id)) {
      throw new ForbiddenException('That seller is not taking new orders.');
    }
    if (entry.status === 'under_review') throw new NetworkListingNotApproved();

    const ownChild = !body.learnerId || (await this.ownsLearner(tenantId, userId, body.learnerId));
    if (!ownChild) throw new NotFoundException('No such child in this family.');

    const alias = await this.alias(userId, entry, branchId);
    const commission = await this.commissionTerms(tenantId, entry);

    let checkout;
    try {
      checkout = await this.purchases.openForNetwork({
        sellerTenantId: entry.seller_tenant_id,
        courseId: entry.seller_course_id,
        buyerRef: alias.ref,
        buyerStateCode: body.buyerStateCode ?? null,
        shownPricePaise: Number(entry.price_paise),
        shownGstRateBp: entry.gst_rate_bp,
        commission,
        requestId: currentRequestId(),
      });
    } catch (error) {
      // The seller's lessons or terms moved since we approved them: off the
      // shelf until we have looked again (C5).
      if (error instanceof NetworkListingNotApproved) await this.underReview(entry);
      throw error;
    }

    const purchaseId = await this.db.mutate(async (client, audit) => {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO network_purchase
           (tenant_id, branch_id, user_id, learner_id, entry_id, alias_id, seller_tenant_id,
            seller_order_id, seller_payment_id, course_title, seller_name, price_paise, tax_paise,
            total_paise, refund_days, refund_watch_limit_bp, idempotency_key, commission_paise,
            commission_tax_paise)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
                 $14, $15, $16, $17, $18)
         ON CONFLICT (seller_tenant_id, seller_order_id) DO NOTHING
         RETURNING id`,
        [
          branchId,
          userId,
          body.learnerId ?? null,
          entry.id,
          alias.id,
          entry.seller_tenant_id,
          checkout.purchaseId,
          checkout.paymentId,
          entry.title,
          entry.seller_name,
          checkout.pricePaise,
          checkout.taxPaise,
          checkout.amountPaise,
          NETWORK_REFUND_DAYS,
          NETWORK_REFUND_WATCH_LIMIT_BP,
          `order:${checkout.purchaseId}`,
          checkout.commissionPaise,
          checkout.commissionTaxPaise,
        ],
      );
      const id =
        inserted.rows[0]?.id ??
        (
          await client.query<{ id: string }>(
            'SELECT id FROM network_purchase WHERE seller_tenant_id = $1 AND seller_order_id = $2 AND user_id = $3',
            [entry.seller_tenant_id, checkout.purchaseId, userId],
          )
        ).rows[0]?.id;
      if (!id) throw new ConflictException('That purchase could not be opened.');

      audit({
        action: inserted.rows[0] ? 'network_purchase.opened' : 'network_purchase.open_replayed',
        entityType: 'network_purchase',
        entityId: id,
        branchId,
        summary: `"${entry.title}" from ${entry.seller_name}`,
        after: {
          entryId: entry.id,
          sellerTenantId: entry.seller_tenant_id,
          sellerOrderId: checkout.purchaseId,
          totalPaise: checkout.amountPaise,
          refundDays: NETWORK_REFUND_DAYS,
          refundWatchLimitBp: NETWORK_REFUND_WATCH_LIMIT_BP,
          commissionRateBp: commission.rateBp,
          commissionRuleId: commission.ruleId,
          commissionScope: commission.scope,
        },
      });
      return id;
    });

    return {
      purchaseId,
      orderId: checkout.orderId,
      amountPaise: checkout.amountPaise,
      currency: checkout.currency,
      keyId: checkout.keyId,
      sellerName: entry.seller_name,
      refundPolicy: NETWORK_REFUND_POLICY,
    };
  }

  /**
   * What this learner bought, each brought up to date with the seller's
   * order first.
   *
   * The seller's order is the truth - the capture webhook writes it - so a
   * record still pending here, or paid and since refunded there, is moved to
   * match. Reading the truth and writing it is safe to repeat, which is why
   * there is no outbox. A paid record moves only to refunded (0094), so a
   * seller who has left takes nothing back by being unreadable.
   */
  async mine(userId: string): Promise<NetworkPurchase[]> {
    const { tenantId } = await this.open.ids();
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<PurchaseRow>(
        `${PURCHASE_SELECT} WHERE p.user_id = $1 ORDER BY p.created_at DESC, p.id DESC LIMIT 200`,
        [userId],
      );
      return rows;
    });

    const now = new Date();
    const current: PurchaseRow[] = [];
    for (const row of rows) current.push(await this.reconcile(row));
    return current.map((row) => toPurchase(row, now));
  }

  // ------------------------------------------------------------- helpers

  private async entry(userId: string, entryId: string): Promise<EntryRow | undefined> {
    const { tenantId } = await this.open.ids();
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<EntryRow>(`${ENTRY_SELECT} WHERE e.id = $2`, [userId, entryId]);
      return rows[0];
    });
  }

  /**
   * The platform's commission terms for this sale (S2-PAY-14, S4-PAY-02): the
   * rule commission-rule.ts picks from the open tenant's network_commission -
   * course, creator, category, then default. The seller's transaction is
   * handed these, as it is handed the seller's tenant id from our catalogue
   * entry; it never reads them itself.
   *
   * No rule at all is a deployment 0100 or 0162 did not seed. Selling without
   * knowing the rate would be guessing at somebody's money, so it refuses.
   */
  private async commissionTerms(tenantId: string, entry: EntryRow): Promise<NetworkCommissionTerms> {
    const at = new Date();
    const rules = await this.db.withTenant(tenantId, (client) =>
      commissionRulesFor(client, entry.seller_kind, [entry.id, entry.seller_tenant_id, entry.category_slug]),
    );
    const rule = resolveCommission(rules, {
      sellerKind: entry.seller_kind,
      courseRef: entry.id,
      creatorRef: entry.seller_tenant_id,
      categoryRef: entry.category_slug,
      at,
    });
    if (!rule) {
      this.logger.error(`No ${entry.seller_kind} commission terms are in force; have 0100 and 0162 run?`);
      throw new ServiceUnavailableException('The network cannot take payments just now.');
    }
    return {
      rateBp: rule.rateBp,
      gstRateBp: rule.gstRateBp,
      platformAccountRef: rule.platformAccountRef,
      ruleId: rule.id,
      scope: rule.scope,
    };
  }

  private async sellerSuspended(tenantId: string, sellerTenantId: string): Promise<boolean> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query(
        'SELECT 1 FROM market_creator_suspension WHERE seller_tenant_id = $1',
        [sellerTenantId],
      );
      return rows.length > 0;
    });
  }

  private async ownsLearner(tenantId: string, userId: string, learnerId: string): Promise<boolean> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query(
        `SELECT 1 FROM learner_profile l JOIN family f ON f.id = l.family_id
          WHERE l.id = $1 AND f.owner_user_id = $2`,
        [learnerId, userId],
      );
      return rows.length > 0;
    });
  }

  /** This learner's number at this seller, made the first time they buy there. */
  private async alias(
    userId: string,
    entry: EntryRow,
    branchId: string,
  ): Promise<{ id: string; ref: string }> {
    return this.db.mutate(async (client, audit) => {
      const made = await client.query<{ id: string; ref: string }>(
        `INSERT INTO network_buyer_alias (tenant_id, branch_id, user_id, seller_tenant_id)
         VALUES (app_current_tenant_id(), $1, $2, $3)
         ON CONFLICT (tenant_id, user_id, seller_tenant_id) DO NOTHING
         RETURNING id, ref`,
        [branchId, userId, entry.seller_tenant_id],
      );
      const row =
        made.rows[0] ??
        (
          await client.query<{ id: string; ref: string }>(
            'SELECT id, ref FROM network_buyer_alias WHERE user_id = $1 AND seller_tenant_id = $2',
            [userId, entry.seller_tenant_id],
          )
        ).rows[0];
      if (!row) throw new ConflictException('That purchase could not be opened.');
      audit({
        action: made.rows[0] ? 'network_buyer.alias_made' : 'network_buyer.alias_used',
        entityType: 'network_buyer_alias',
        entityId: row.id,
        branchId,
        summary: `Buying from ${entry.seller_name} under a number, not a name`,
      });
      return row;
    });
  }

  private async underReview(entry: EntryRow): Promise<void> {
    const { branchId } = await this.open.ids();
    await this.db
      .mutate(async (client, audit) => {
        await client.query(
          `UPDATE network_catalogue_entry SET status = 'under_review', status_changed_at = now()
            WHERE id = $1 AND status = 'listed'`,
          [entry.id],
        );
        audit({
          action: 'network_catalogue.under_review',
          entityType: 'network_catalogue_entry',
          entityId: entry.id,
          branchId,
          summary: `"${entry.title}" changed at ${entry.seller_name} since it was approved`,
        });
      })
      .catch((error: unknown) =>
        this.logger.error(`Could not mark entry ${entry.id} under review: ${(error as Error).message}`),
      );
  }

  /**
   * One of this learner's purchases, brought up to date with the seller's
   * order. Undefined when there is no such purchase of theirs - another
   * learner's is the same answer as none (S3-API-52).
   */
  async own(userId: string, purchaseId: string): Promise<PurchaseRow | undefined> {
    const { tenantId } = await this.open.ids();
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<PurchaseRow>(
        `${PURCHASE_SELECT} WHERE p.id = $1 AND p.user_id = $2`,
        [purchaseId, userId],
      );
      return rows[0];
    });
    return row ? this.reconcile(row) : undefined;
  }

  /**
   * A purchase brought up to date with the seller's order. A refund there -
   * the seller's own, or the aggregator's notice - also settles any refund
   * request still waiting here, with the seller's credit note (S3-API-51).
   */
  async reconcile(row: PurchaseRow): Promise<PurchaseRow> {
    if (row.status !== 'pending' && row.status !== 'paid') return row;

    let seller: SellerOrder | undefined;
    try {
      seller = await this.db.withTenant(row.seller_tenant_id, async (client) => {
        const { rows } = await client.query<SellerOrder>(
          `SELECT o.status, o.paid_at, o.invoice_number, o.refunded_at,
                  (SELECT c.number FROM course_credit_note c WHERE c.order_id = o.id) AS credit_note_number
             FROM course_order o
            WHERE o.id = $1 AND o.kind = 'network' AND o.network_buyer_ref = $2`,
          [row.seller_order_id, row.buyer_ref],
        );
        return rows[0];
      });
    } catch (error) {
      this.logger.warn(`Could not read seller order ${row.seller_order_id}: ${(error as Error).message}`);
      return row;
    }
    if (!seller || seller.status === row.status || seller.status === 'pending') return row;
    // Paid here moves only to refunded, whatever the seller's row says.
    if (row.status === 'paid' && seller.status !== 'refunded') return row;

    const next = seller;
    const { branchId } = await this.open.ids();
    await this.db.mutate(async (client, audit) => {
      await client.query(
        `UPDATE network_purchase
            SET status = $2, paid_at = coalesce(paid_at, $3), invoice_number = coalesce(invoice_number, $4),
                refunded_at = $5, credit_note_number = coalesce(credit_note_number, $7)
          WHERE id = $1 AND status = $6`,
        [
          row.id,
          next.status,
          next.paid_at,
          next.invoice_number,
          next.refunded_at,
          row.status,
          next.credit_note_number,
        ],
      );
      if (next.status === 'refunded') {
        const settled = await client.query<{ id: string }>(
          `UPDATE network_refund_request
              SET status = 'refunded', refunded_at = $2,
                  credit_note_number = coalesce(credit_note_number, $3)
            WHERE purchase_id = $1 AND status IN ('open', 'failed', 'refunding')
            RETURNING id`,
          [row.id, next.refunded_at ?? new Date(), next.credit_note_number],
        );
        if (settled.rows[0]) {
          audit({
            action: 'network_refund.settled_by_seller',
            entityType: 'network_refund_request',
            entityId: settled.rows[0].id,
            branchId,
            summary: `"${row.course_title}" was refunded at ${row.seller_name}, which settles the request`,
            after: { creditNoteNumber: next.credit_note_number },
          });
        }
      }
      audit({
        action: `network_purchase.${next.status}`,
        entityType: 'network_purchase',
        entityId: row.id,
        branchId,
        summary: `"${row.course_title}" is ${next.status} at ${row.seller_name}`,
        before: { status: row.status },
        after: { status: next.status, invoiceNumber: next.invoice_number },
      });
    });
    return {
      ...row,
      status: next.status,
      paid_at: row.paid_at ?? next.paid_at,
      invoice_number: row.invoice_number ?? next.invoice_number,
      refunded_at: next.refunded_at,
      credit_note_number: row.credit_note_number ?? next.credit_note_number,
      refund_request_status:
        next.status === 'refunded' && row.refund_request_status ? 'refunded' : row.refund_request_status,
    };
  }
}

const ENTRY_SELECT = `
  SELECT e.id, e.seller_tenant_id, e.seller_name, e.seller_course_id, e.title, e.summary,
         e.class_label, e.subject_label, e.lesson_count, e.price_paise, e.gst_rate_bp, e.status,
         e.seller_kind, e.category_slug, e.slug, e.rating_count, e.rating_total,
         EXISTS (SELECT 1 FROM network_purchase p
                  WHERE p.entry_id = e.id AND p.user_id = $1 AND p.status = 'paid') AS held
    FROM network_catalogue_entry e`;

const PURCHASE_SELECT = `
  SELECT p.id, p.entry_id, p.learner_id, p.seller_tenant_id, p.seller_order_id, a.ref AS buyer_ref,
         p.course_title, p.seller_name, p.price_paise, p.tax_paise, p.total_paise, p.status,
         p.paid_at, p.invoice_number, p.refunded_at, p.refund_days, p.refund_watch_limit_bp,
         p.watched_bp, p.credit_note_number, r.status AS refund_request_status, p.created_at
    FROM network_purchase p
    JOIN network_buyer_alias a ON a.id = p.alias_id
    LEFT JOIN network_refund_request r ON r.purchase_id = p.id`;

function toCourse(row: EntryRow): NetworkCourse {
  const one = saleAmounts({
    unitPricePaise: Number(row.price_paise),
    seats: 1,
    gstRateBp: row.gst_rate_bp,
    creatorShareBp: 0,
  });
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    classLabel: row.class_label,
    subjectLabel: row.subject_label,
    lessonCount: row.lesson_count,
    sellerName: row.seller_name,
    pricePaise: one.pricePaise,
    gstRateBp: row.gst_rate_bp,
    taxPaise: one.taxPaise,
    totalPaise: one.totalPaise,
    status: row.status,
    held: row.held,
    refundPolicy: NETWORK_REFUND_POLICY,
    slug: row.slug,
    ratingAverage: row.rating_count ? Math.round((row.rating_total / row.rating_count) * 10) / 10 : null,
    ratingCount: row.rating_count,
  };
}

function toPurchase(row: PurchaseRow, now: Date): NetworkPurchase {
  const refund = networkRefundDecision(
    {
      status: row.status,
      paidAt: row.paid_at,
      refundDays: row.refund_days,
      watchLimitBp: row.refund_watch_limit_bp,
      watchedBp: row.watched_bp,
    },
    now,
  );
  return {
    id: row.id,
    courseId: row.entry_id,
    courseTitle: row.course_title,
    sellerName: row.seller_name,
    learnerId: row.learner_id,
    pricePaise: Number(row.price_paise),
    taxPaise: Number(row.tax_paise),
    totalPaise: Number(row.total_paise),
    status: row.status,
    access: row.status === 'paid',
    paidAt: row.paid_at?.toISOString() ?? null,
    invoiceNumber: row.invoice_number,
    refundedAt: row.refunded_at?.toISOString() ?? null,
    refundable: refund.allowed,
    refundableUntil: refund.until?.toISOString() ?? null,
    refundRefusal: refund.allowed ? null : refund.reason,
    watchedBp: row.watched_bp,
    creditNoteNumber: row.credit_note_number,
    refundRequestStatus: row.refund_request_status,
    createdAt: row.created_at.toISOString(),
  };
}
