import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { PermissionService } from '../authz/permission.service';
import { ScopeService, placementWithin } from '../authz/scope.service';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { runInTenantContext } from '../database/tenant-context';
import { rupees } from '../finance/finance.service';
import { CommissionInvoicesService } from '../payments/commission-invoices.service';
import { CourseSalesService } from '../payments/course-sales.service';
import { assertCreatorSeller, creatorSeries } from '../payments/creator-seller';
import { PaymentsService } from '../payments/payments.service';
import { RazorpayError, RazorpayUnavailableError } from '../payments/razorpay';
import type { PlatformLeg, SchoolDestination } from '../payments/razorpay';
import type { CommissionScope } from '../payments/commission-rule';
import { CommissionExceedsSellerShare, commissionAmounts, saleAmounts } from '../payments/sale-split';
import { campusGst, gstStateName, isInterState } from '../tax/gstin';
import { documentKind } from '../tax/invoice-paper';
import type {
  BuyCourse,
  BuyCourseForRoom,
  CourseCheckout,
  CourseEntitlement,
  CourseListing,
  CoursePurchase,
  CourseSale,
  CourseSaleQuery,
  CourseSaleReport,
  RefundCoursePurchase,
  SetCourseListing,
} from './purchases.dto';

type Kind = CoursePurchase['kind'];

interface Target {
  kind: Kind;
  studentId: string | null;
  sectionId: string | null;
  classId: string | null;
  /** The seats, for a room. Empty for one person. */
  studentIds: string[];
  /** The buyer's GST state, when they gave one: the place of supply. */
  buyerStateCode: string | null;
  /** A network sale's buyer: an opaque number from the open tenant (ADR-0014). */
  networkBuyerRef?: string | null;
  /** A network sale's commission terms, read in the open tenant (ADR-0015). */
  commission?: NetworkCommissionTerms | null;
}

/**
 * The platform's commission terms in force, as the network checkout read them
 * from the open tenant's network_commission (0100) - never from a client.
 */
export interface NetworkCommissionTerms {
  rateBp: number;
  gstRateBp: number;
  /** The platform's Route linked account. Null only when the rate is zero. */
  platformAccountRef: string | null;
  /** The network_commission row these came from, and its scope (S4-PAY-02). */
  ruleId: string;
  scope: CommissionScope;
}

/** What a network checkout needs from the seller's side, and gets back. */
export interface NetworkOpening {
  sellerTenantId: string;
  courseId: string;
  buyerRef: string;
  buyerStateCode: string | null;
  /** The price and rate the learner was shown, from the catalogue entry. */
  shownPricePaise: number;
  shownGstRateBp: number;
  /** The commission terms in force, from the open tenant (ADR-0015). */
  commission: NetworkCommissionTerms;
  requestId?: string | undefined;
}

/** A network sale to refund, named from the learner's purchase row (S3-API-51). */
export interface NetworkRefunding {
  sellerTenantId: string;
  orderId: string;
  buyerRef: string;
  /** A fixed phrase of ours: never the learner's words (C6). */
  reason: string;
  /** Who the seller's trail says acted: Realtime Schools, never the learner. */
  actorLabel: string;
  requestId?: string | undefined;
}

export interface NetworkRefunded {
  /** False when the seller had already refunded it: nothing was done now. */
  refunded: boolean;
  providerRefundRef: string | null;
  refundedAt: Date;
  creditNoteNumber: string | null;
}

/** A network order the seller's listing no longer allows: under review again. */
export class NetworkListingNotApproved extends UnprocessableEntityException {
  constructor() {
    super(
      'That course is being reviewed again after a change, so it cannot be bought just now.',
    );
  }
}

/**
 * Courses that can be bought.
 *
 * The money path is not here. An order is opened here and paid through
 * exactly the payment row, webhook and reconciliation a fee uses; what
 * happens when the money moves - invoice, entitlement, the creator's share -
 * is CourseSalesService, inside the payment's own transaction. This file is
 * the part a person drives: pricing a course, buying it, refunding it, and
 * reading what was sold.
 *
 * Three rules shape it.
 *
 * **The price is the listing's, never the caller's.** A browser that could
 * name the amount could name a rupee - the same rule a fee payment follows.
 *
 * **Reach decides whose seats can be bought.** A guardian buys for their own
 * child, a class teacher for a child in their section, the school for a room
 * it reaches. Buying for somebody out of reach is refused the same way reading
 * them is.
 *
 * **A refund is a decision a person makes and writes down.** It names its
 * reason, it is audited with the money it returned and the seats it took
 * back, and it goes to the aggregator first: nothing here claims a refund the
 * aggregator did not agree to.
 */
@Injectable()
export class PurchasesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
    private readonly scope: ScopeService,
    private readonly payments: PaymentsService,
    private readonly courseSales: CourseSalesService,
    private readonly commissionInvoices: CommissionInvoicesService,
  ) {}

  // ------------------------------------------------------------ the listing

  async listing(tenantId: string, courseId: string): Promise<CourseListing> {
    const row = await this.db.withTenant(tenantId, (client) => this.listingRow(client, courseId));
    if (!row) throw new NotFoundException('That course is not for sale.');
    return toListing(row);
  }

  /**
   * Prices a course, or changes its price, or takes it off sale.
   *
   * Putting a course on sale needs it published and needs something in it
   * that is premium: a course whose every lesson is visible to the whole
   * school anyway would be a price on nothing. The creator must be an author
   * here - W or better on the LMS - which is a row on role_permission, not a
   * role name.
   */
  async setListing(
    tenantId: string,
    courseId: string,
    body: SetCourseListing,
  ): Promise<CourseListing> {
    const onSale = body.onSale ?? true;

    const creator = await this.permissions.accessTo({
      tenantId,
      userId: body.creatorUserId,
      module: 'smart_lms',
    });
    if (!creator || creator.level === 'R') {
      throw new UnprocessableEntityException(
        'The creator has to be somebody who authors LMS content at this school - W or ' +
          'better on smart_lms. Their share is paid against their name.',
      );
    }

    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{
        branch_id: string;
        title: string;
        status: string;
        premium_items: string;
      }>(
        `SELECT c.branch_id, c.title, c.status,
                (SELECT count(*) FROM course_item ci
                   JOIN content_item i ON i.id = ci.content_item_id
                  WHERE ci.course_id = c.id AND i.visibility = 'premium') AS premium_items
           FROM course c WHERE c.id = $1 FOR UPDATE`,
        [courseId],
      );
      const course = rows[0];
      if (!course) throw new NotFoundException('No such course.');

      if (onSale && course.status !== 'published') {
        throw new UnprocessableEntityException(
          'Only a published course can be put on sale. Somebody would be paying for a ' +
            'playlist nobody has signed off.',
        );
      }
      if (onSale && Number(course.premium_items) === 0) {
        throw new UnprocessableEntityException(
          'Nothing in that course is premium, so every lesson in it already plays for the ' +
            'whole school. Mark the lessons that are being sold as premium first.',
        );
      }

      const before = await this.listingRow(client, courseId);

      await client.query(
        `INSERT INTO course_listing
           (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac,
            creator_user_id, creator_share_bp, on_sale)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (tenant_id, course_id) DO UPDATE
            SET price_paise = excluded.price_paise,
                gst_rate_bp = excluded.gst_rate_bp,
                hsn_sac = excluded.hsn_sac,
                creator_user_id = excluded.creator_user_id,
                creator_share_bp = excluded.creator_share_bp,
                on_sale = excluded.on_sale`,
        [
          course.branch_id,
          courseId,
          body.pricePaise,
          body.gstRateBp,
          body.hsnSac,
          body.creatorUserId,
          body.creatorShareBp,
          onSale,
        ],
      );

      const terms = {
        pricePaise: body.pricePaise,
        gstRateBp: body.gstRateBp,
        hsnSac: body.hsnSac,
        creatorUserId: body.creatorUserId,
        creatorShareBp: body.creatorShareBp,
        onSale,
      };
      audit({
        action: before ? 'course.listing_changed' : 'course.listed',
        entityType: 'course',
        entityId: courseId,
        branchId: course.branch_id,
        summary: onSale
          ? `"${course.title}" on sale at ${rupees(body.pricePaise)} a seat plus GST`
          : `"${course.title}" taken off sale`,
        before: before
          ? {
              pricePaise: Number(before.price_paise),
              gstRateBp: before.gst_rate_bp,
              hsnSac: before.hsn_sac,
              creatorUserId: before.creator_user_id,
              creatorShareBp: before.creator_share_bp,
              onSale: before.on_sale,
            }
          : undefined,
        after: terms,
      });
    });

    return this.listing(tenantId, courseId);
  }

  // ----------------------------------------------------------------- buying

  /**
   * One seat: for the buyer themselves, or for one child.
   *
   * The child's reach was checked by the guard (`row: student`). Self means
   * the seat is held by the signed-in user - which is what an open learner,
   * with no child record anywhere, buys.
   */
  async buy(tenantId: string, userId: string, body: BuyCourse): Promise<CourseCheckout> {
    const buyerStateCode = body.buyerStateCode ?? null;
    const target: Target = body.studentId
      ? {
          kind: 'student',
          studentId: body.studentId,
          sectionId: null,
          classId: null,
          studentIds: [],
          buyerStateCode,
        }
      : { kind: 'self', studentId: null, sectionId: null, classId: null, studentIds: [], buyerStateCode };

    const already = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ held: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM course_entitlement
            WHERE course_id = $1 AND status = 'active'
              AND (($2::uuid IS NOT NULL AND student_id = $2::uuid)
                   OR ($2::uuid IS NULL AND holder_user_id = $3))
         ) AS held`,
        [body.courseId, target.studentId, userId],
      );
      return rows[0]?.held ?? false;
    });
    if (already) {
      throw new ConflictException(
        target.kind === 'self'
          ? 'You already have that course.'
          : 'That child already has that course.',
      );
    }

    return this.open(tenantId, userId, body.courseId, target);
  }

  /**
   * Every child in a section or a class: the school buying for a room.
   *
   * A on the LMS at the guard, and reach here: the room has to be one this
   * person reaches the children of - the school, the campus, or the section
   * itself. A class is reached only if every one of its sections is, because
   * buying for a class is buying for all of them.
   *
   * The seats are the room's children on the day the order is opened,
   * excluding anybody who already holds the course, and they are fixed on the
   * order: a child moved in afterwards is not covered by money paid for the
   * children who were there.
   */
  async buyForRoom(
    tenantId: string,
    userId: string,
    body: BuyCourseForRoom,
  ): Promise<CourseCheckout> {
    if (Boolean(body.sectionId) === Boolean(body.classId)) {
      throw new BadRequestException('Name one section or one class to buy for.');
    }

    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');

    const room = await this.db.withTenant(tenantId, async (client) => {
      const sections = await client.query<{ id: string; branch_id: string }>(
        `SELECT sec.id, c.branch_id
           FROM section sec JOIN class c ON c.id = sec.class_id
          WHERE ($1::uuid IS NOT NULL AND sec.id = $1::uuid)
             OR ($2::uuid IS NOT NULL AND sec.class_id = $2::uuid)`,
        [body.sectionId ?? null, body.classId ?? null],
      );
      return sections.rows;
    });

    // Another school's section and one that does not exist are the same
    // answer under row level security, and the same answer here.
    if (!room.length) throw new NotFoundException('No such section or class.');

    const reached = room.every((s) => placementWithin(scope, { branchId: s.branch_id, sectionId: s.id }));
    if (!reached) {
      throw new ForbiddenException('That room is outside the children you can act for.');
    }

    const params: unknown[] = [...filter.params];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };
    const sectionIds = p(room.map((s) => s.id));
    const courseId = p(body.courseId);

    const studentIds = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `SELECT s.id
           FROM student s
          WHERE s.section_id = ANY(${sectionIds}::uuid[])
            -- The same rule enrolment uses: a child who has left is not a seat.
            AND s.status NOT IN ('withdrawn', 'alumni')
            AND ${filter.sql}
            AND NOT EXISTS (
              SELECT 1 FROM course_entitlement e
               WHERE e.course_id = ${courseId} AND e.student_id = s.id AND e.status = 'active'
            )
          ORDER BY s.id`,
        params,
      );
      return rows.map((r) => r.id);
    });

    if (!studentIds.length) {
      throw new ConflictException(
        'Every child in that room already has the course, or there is nobody in it to buy for.',
      );
    }

    return this.open(tenantId, userId, body.courseId, {
      kind: body.sectionId ? 'section' : 'class',
      studentId: null,
      sectionId: body.sectionId ?? null,
      classId: body.classId ?? null,
      studentIds,
      // The seats are the campus's own pupils, so the supply is made where
      // the campus is.
      buyerStateCode: null,
    });
  }

  /**
   * The order and its payment row in one transaction, then the order at the
   * aggregator with no transaction open (S2-PAY-06).
   *
   * The course order and the pending payment are committed first; the
   * aggregator is asked after, so a slow aggregator holds no pooled
   * connection. If it gives no order - refused, timed out - the payment and
   * the course order are closed as failed and the buyer is told to try
   * again; an order nobody was handed cannot be paid.
   *
   * A double tap is one order: the idempotency key is the course, the seat
   * and the minute, and the second press is handed the first press's
   * checkout.
   */
  private async open(
    tenantId: string,
    userId: string,
    courseId: string,
    target: Target,
    shown?: { pricePaise: number; gstRateBp: number },
  ): Promise<CourseCheckout> {
    const network = target.kind === 'network';
    const minute = new Date().toISOString().slice(0, 16);
    const who = target.studentId ?? target.sectionId ?? target.classId ?? userId;
    let key = `buy:${courseId}:${target.kind}:${who}:${minute}`;

    const opened = await this.db.mutate<Opening>(async (client, audit) => {
      const listing = await this.listingRow(client, courseId);
      if (!listing || !listing.on_sale || listing.course_status !== 'published') {
        throw new UnprocessableEntityException('That course is not for sale.');
      }
      /*
       * A network sale also needs our review of the lessons as they are now
       * (C5), and the terms the learner was shown. 0095's trigger refuses an
       * unreviewed one beneath this; this is the refusal a person can read.
       */
      if (network && listing.network_review_state !== 'approved') {
        throw new NetworkListingNotApproved();
      }
      if (
        network &&
        shown &&
        (Number(listing.price_paise) !== shown.pricePaise || listing.gst_rate_bp !== shown.gstRateBp)
      ) {
        throw new NetworkListingNotApproved();
      }

      const existing = await client.query<{ id: string; status: string }>(
        'SELECT id, status FROM course_order WHERE idempotency_key = $1',
        [key],
      );
      /*
       * Only a pending order is a double tap's answer. One that failed or was
       * refunded within the same minute is finished, and buying again is a
       * new purchase - handing back the old checkout would be an order that
       * can never be paid.
       */
      if (existing.rows[0] && existing.rows[0].status !== 'pending') {
        key = `${key}:${randomUUID()}`;
      } else if (existing.rows[0]) {
        // Recorded, as a replayed capture is: the second press reached us,
        // and `mutate` will not commit a transaction that says nothing.
        audit({
          action: 'course_order.open_replayed',
          entityType: 'course_order',
          entityId: existing.rows[0].id,
          branchId: listing.branch_id,
          summary: 'The same purchase was opened again within the minute.',
        });
        return this.opening(client, existing.rows[0].id);
      }

      /*
       * A creator's seller check (S4-PAY-04, ADR-0020): KYC active, and a
       * GSTIN or the below-threshold declaration. Unregistered, the sale is a
       * bill of supply with no GST, on the creator's own series - opened for
       * them here on the first sale of a year, since a creator has no finance
       * office to set one up. 0160 and 0161 are the floor beneath this.
       */
      const creator = await assertCreatorSeller(client, listing.branch_id, listing.gst_rate_bp);
      const unregistered = creator?.unregistered ?? false;
      const supply = unregistered ? 'bill_of_supply' : listing.gst_rate_bp > 0 ? 'taxable' : 'exempt';
      if (creator) await creatorSeries(client, listing.branch_id, supply, audit);

      const series = await client.query<{ year: string; present: boolean }>(
        `SELECT app_financial_year(now()) AS year,
                EXISTS (SELECT 1 FROM invoice_series
                         WHERE branch_id = $1 AND supply = $2
                           AND financial_year = app_financial_year(now())) AS present`,
        [listing.branch_id, supply],
      );
      if (!series.rows[0]?.present) {
        throw new UnprocessableEntityException(
          `This campus has no ${supply} invoice series for ${series.rows[0]?.year ?? 'this year'}, ` +
            'so a sale could not be given a tax invoice number. Set the series up first.',
        );
      }

      /*
       * Who supplies, and where (S3-API-19, ADR-0012). Taken now, before any
       * money is asked for: a taxable sale the campus has no GSTIN for would
       * be issued a tax invoice missing the supplier's GSTIN, so it is
       * refused here rather than taken and invoiced incomplete. The place of
       * supply is the buyer's state, or the campus's when the buyer gave none
       * - section 12(2) of the IGST Act for a buyer who is not registered.
       */
      const campus = await campusGst(client, listing.branch_id);
      // A network seller is GST-registered whatever the course's rate (C4) -
      // except a creator under the threshold, who declared it (ADR-0020).
      if (network && !campus.gstin && !unregistered) {
        throw new UnprocessableEntityException(
          'The seller has no GSTIN recorded for this campus, so it cannot sell to the network.',
        );
      }
      if (supply === 'taxable' && !campus.gstin) {
        throw new UnprocessableEntityException(
          'This campus has no GSTIN recorded, so a taxable sale could not be given a complete ' +
            'tax invoice. Record the school’s GSTIN, or this campus’s own, under settings first.',
        );
      }
      const placeOfSupply = target.buyerStateCode ?? campus.stateCode;

      const seats = target.kind === 'section' || target.kind === 'class' ? target.studentIds.length : 1;
      const amounts = saleAmounts({
        unitPricePaise: Number(listing.price_paise),
        seats,
        gstRateBp: listing.gst_rate_bp,
        creatorShareBp: listing.creator_share_bp,
      });

      /*
       * The platform's commission (S2-PAY-14, ADR-0015): a network sale only,
       * on the terms the checkout read in the open tenant, snapshotted onto
       * the order so a later rate never changes it. It comes out of what the
       * seller keeps, never the GST it must remit or the creator's share.
       */
      const terms = network ? (target.commission ?? null) : null;
      let commission = { commissionPaise: 0, commissionTaxPaise: 0, platformLegPaise: 0 };
      if (terms && terms.rateBp > 0) {
        try {
          commission = commissionAmounts(amounts, { rateBp: terms.rateBp, gstRateBp: terms.gstRateBp });
        } catch (error) {
          if (error instanceof CommissionExceedsSellerShare) {
            throw new UnprocessableEntityException(
              'The platform’s commission on this course would be more than the seller keeps after ' +
                'the creator’s share, so it cannot be sold to the network at this price.',
            );
          }
          throw error;
        }
      }
      let platformLeg: PlatformLeg | null = null;
      if (commission.platformLegPaise > 0) {
        const account = terms?.platformAccountRef;
        if (!account) {
          // 0100 refuses a rate with no account; this is the floor in code.
          throw new ServiceUnavailableException('The network cannot take payments just now.');
        }
        platformLeg = { linkedAccount: account, amountPaise: commission.platformLegPaise };
      }

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO course_order
           (tenant_id, branch_id, course_id, listing_id, kind, buyer_user_id, for_student_id,
            for_section_id, for_class_id, student_ids, seats, unit_price_paise, price_paise,
            gst_rate_bp, tax_paise, total_paise, hsn_sac, creator_user_id, creator_share_bp,
            creator_paise, school_paise, idempotency_key, supplier_gstin, place_of_supply,
            network_buyer_ref, commission_rate_bp, commission_gst_rate_bp, commission_paise,
            commission_tax_paise, commission_account_ref, supplier_unregistered,
            commission_rule_id, commission_scope)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
                 $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27,
                 $28, $29, $30, $31, $32)
         RETURNING id`,
        [
          listing.branch_id,
          courseId,
          listing.id,
          target.kind,
          // A network buyer is nobody of the seller's (C6): a number, below.
          network ? null : userId,
          target.studentId,
          target.sectionId,
          target.classId,
          target.studentIds,
          seats,
          Number(listing.price_paise),
          amounts.pricePaise,
          listing.gst_rate_bp,
          amounts.taxPaise,
          amounts.totalPaise,
          listing.hsn_sac,
          listing.creator_user_id,
          listing.creator_share_bp,
          amounts.creatorPaise,
          amounts.schoolPaise,
          key,
          campus.gstin,
          placeOfSupply,
          target.networkBuyerRef ?? null,
          terms?.rateBp ?? 0,
          terms?.gstRateBp ?? 0,
          commission.commissionPaise,
          commission.commissionTaxPaise,
          platformLeg?.linkedAccount ?? null,
          unregistered,
          terms?.ruleId ?? null,
          terms?.scope ?? null,
        ],
      );
      const orderId = rows[0]?.id;
      if (!orderId) throw new ConflictException('That order could not be opened.');

      audit({
        action: 'course_order.opened',
        entityType: 'course_order',
        entityId: orderId,
        branchId: listing.branch_id,
        summary:
          `"${listing.course_title}" for ${seats} seat${seats === 1 ? '' : 's'} ` +
          `(${target.kind}), ${rupees(amounts.totalPaise)} with GST`,
        after: {
          kind: target.kind,
          seats,
          ...amounts,
          courseId,
          supplierGstin: campus.gstin,
          placeOfSupply,
          // An unregistered creator's bill of supply, or a tax invoice (ADR-0020).
          ...(creator ? { seller: 'creator', supplierUnregistered: unregistered, series: supply } : {}),
          // Whether the place of supply is the buyer's word or the campus's
          // default, which the order itself does not say.
          placeOfSupplyFrom: target.buyerStateCode ? 'buyer' : placeOfSupply ? 'campus' : null,
          ...(terms
            ? {
                commissionRateBp: terms.rateBp,
                commissionRuleId: terms.ruleId,
                commissionScope: terms.scope,
                commissionPaise: commission.commissionPaise,
                commissionTaxPaise: commission.commissionTaxPaise,
                commissionTo: platformLeg?.linkedAccount ?? null,
              }
            : {}),
        },
      });

      const payment = await this.payments.openForCourseOrder(client, {
        courseOrderId: orderId,
        branchId: listing.branch_id,
        amountPaise: amounts.totalPaise,
        platformLeg,
      });

      return {
        checkout: {
          purchaseId: orderId,
          paymentId: payment.paymentId,
          orderId: '',
          seats,
          pricePaise: amounts.pricePaise,
          taxPaise: amounts.taxPaise,
          amountPaise: amounts.totalPaise,
          currency: 'INR',
          keyId: this.payments.publishableKey(),
        },
        place: {
          branchId: listing.branch_id,
          courseId,
          destination: payment.destination,
          platformLeg,
        },
      };
    });

    if (!opened.place) return opened.checkout;

    const { checkout, place } = opened;
    const receipt = `course/${checkout.purchaseId.slice(0, 8)}`;
    const payment = await this.payments.placeOrder({
      paymentId: checkout.paymentId,
      branchId: place.branchId,
      amountPaise: checkout.amountPaise,
      receipt,
      destination: place.destination,
      platformLeg: place.platformLeg,
      notes: { courseOrderId: checkout.purchaseId, courseId: place.courseId },
      summary: `${rupees(checkout.amountPaise)} for course order ${receipt}`,
      after: { courseOrderId: checkout.purchaseId },
    });
    return { ...checkout, orderId: payment.orderId, currency: payment.currency };
  }

  /**
   * The checkout for an order already opened: a double tap's answer.
   *
   * Its aggregator order, when the first press has one. When the first press
   * is still waiting for it (S2-PAY-06), this press asks for the same row's
   * order too, and whichever is written first is both presses' checkout.
   */
  private async opening(client: PoolClient, orderId: string): Promise<Opening> {
    const { rows } = await client.query<{
      seats: number;
      price_paise: string;
      tax_paise: string;
      total_paise: string;
      branch_id: string;
      course_id: string;
      payment_id: string;
      provider_ref: string | null;
      transfer_account_ref: string | null;
      platform_leg_account_ref: string | null;
      platform_leg_paise: string;
    }>(
      `SELECT o.seats, o.price_paise, o.tax_paise, o.total_paise, o.branch_id, o.course_id,
              p.id AS payment_id, p.provider_ref, p.transfer_account_ref,
              p.platform_leg_account_ref, p.platform_leg_paise
         FROM course_order o JOIN payment p ON p.course_order_id = o.id
        WHERE o.id = $1`,
      [orderId],
    );
    const row = rows[0];
    if (!row) throw new ConflictException('That order could not be opened.');
    const checkout: CourseCheckout = {
      purchaseId: orderId,
      paymentId: row.payment_id,
      orderId: row.provider_ref ?? '',
      seats: row.seats,
      pricePaise: Number(row.price_paise),
      taxPaise: Number(row.tax_paise),
      amountPaise: Number(row.total_paise),
      currency: 'INR',
      keyId: this.payments.publishableKey(),
    };
    if (row.provider_ref || !row.transfer_account_ref) return { checkout, place: null };
    return {
      checkout,
      place: {
        branchId: row.branch_id,
        courseId: row.course_id,
        destination: { linkedAccount: row.transfer_account_ref },
        // The commission leg as the first press recorded it (ADR-0015).
        platformLeg: row.platform_leg_account_ref
          ? { linkedAccount: row.platform_leg_account_ref, amountPaise: Number(row.platform_leg_paise) }
          : null,
      },
    };
  }

  /**
   * A network sale, opened in the seller's tenant for a learner in the open
   * tenant (S3-API-16, ADR-0014).
   *
   * The seller's tenant id is the caller's to supply, and the caller is the
   * network checkout, which takes it from a catalogue entry the platform
   * wrote - never from a client. Everything here then runs as the seller,
   * through the same `open` every course sale uses: the listing's price, the
   * seller's GSTIN and invoice series, the seller's linked account. The
   * actor in the seller's audit trail is "an open learner", with no name
   * (owner decision C6).
   */
  async openForNetwork(input: NetworkOpening): Promise<CourseCheckout & { commissionPaise: number; commissionTaxPaise: number }> {
    const context = {
      tenantId: input.sellerTenantId,
      actorLabel: 'An open learner (network sale)',
      requestId: input.requestId,
    };
    const checkout = await runInTenantContext(context, () =>
      this.open(input.sellerTenantId, input.buyerRef, input.courseId, {
        kind: 'network',
        studentId: null,
        sectionId: null,
        classId: null,
        studentIds: [],
        buyerStateCode: input.buyerStateCode,
        networkBuyerRef: input.buyerRef,
        commission: input.commission,
      }, { pricePaise: input.shownPricePaise, gstRateBp: input.shownGstRateBp }),
    );
    // The platform's take as the order fixed it, for the learner's copy in the
    // open tenant - which the platform's analytics read (S4-API-18).
    const fixed = await this.db.withTenant(input.sellerTenantId, async (client) => {
      const { rows } = await client.query<{ commission_paise: string; commission_tax_paise: string }>(
        'SELECT commission_paise, commission_tax_paise FROM course_order WHERE id = $1',
        [checkout.purchaseId],
      );
      return rows[0];
    });
    return {
      ...checkout,
      commissionPaise: Number(fixed?.commission_paise ?? 0),
      commissionTaxPaise: Number(fixed?.commission_tax_paise ?? 0),
    };
  }

  // ---------------------------------------------------------------- refunds

  /**
   * Gives the money back and takes the seats back.
   *
   * The aggregator first, inside the transaction: if it refuses, the
   * transaction rolls back and the order is still paid, with its seats. Only
   * once it has agreed is the payment marked refunded, every entitlement the
   * order granted revoked, and the creator's share reversed - one commit, so
   * there is no moment in which money has gone back and the course has not.
   */
  async refund(
    tenantId: string,
    userId: string,
    id: string,
    body: RefundCoursePurchase,
  ): Promise<CoursePurchase> {
    await this.db
      .mutate(async (client, audit) => {
        const { rows } = await client.query<{ status: string; payment_id: string | null }>(
          `SELECT o.status, p.id AS payment_id
             FROM course_order o LEFT JOIN payment p ON p.course_order_id = o.id
            WHERE o.id = $1
            FOR UPDATE OF o`,
          [id],
        );
        const order = rows[0];
        if (!order) throw new NotFoundException('No such purchase.');
        if (order.status !== 'paid' || !order.payment_id) {
          throw new ConflictException(
            `That purchase is ${order.status}, so there is nothing to refund.`,
          );
        }

        await this.refundPaidOrder(client, audit, id, order.payment_id, {
          reason: body.reason,
          byUserId: userId,
        });
      })
      .catch(refundRefused);

    // The platform's credit note to the seller for the commission the refund
    // reversed, in the platform's tenant now that this one has committed.
    await this.commissionInvoices.syncQuietly(tenantId, id);
    return this.get(tenantId, userId, id);
  }

  /**
   * A network sale refunded at the buyer's request, or on Realtime Schools's decision
   * of their dispute (S3-API-51, ADR-0014).
   *
   * The seller's own refund, run as the seller: the same order lock, the same
   * aggregator call out of the seller's linked account, the same revocation,
   * and the credit note against the seller's invoice - all in one transaction
   * in the seller's tenant, so a refusal by the aggregator changes nothing.
   * The seller's tenant id, the order and the buyer's number come from the
   * learner's purchase row, which the API wrote; the order must be that
   * buyer's or it is not found.
   *
   * The reason is ours, in a fixed phrase - never the learner's words, which
   * could name them (C6). The actor is "Realtime Schools", never the learner.
   *
   * An order the seller has already refunded is not refunded again: what was
   * done is returned, so the learner's side can catch up with it.
   */
  async refundForNetwork(input: NetworkRefunding): Promise<NetworkRefunded> {
    const context = {
      tenantId: input.sellerTenantId,
      actorLabel: input.actorLabel,
      requestId: input.requestId,
    };
    const done = await runInTenantContext(context, () =>
      this.db
        .mutate(async (client, audit) => {
          const { rows } = await client.query<{
            status: string;
            branch_id: string;
            payment_id: string | null;
            refunded_at: Date | null;
            provider_refund_ref: string | null;
          }>(
            `SELECT o.status, o.branch_id, o.refunded_at, o.provider_refund_ref, p.id AS payment_id
               FROM course_order o LEFT JOIN payment p ON p.course_order_id = o.id
              WHERE o.id = $1 AND o.kind = 'network' AND o.network_buyer_ref = $2
              FOR UPDATE OF o`,
            [input.orderId, input.buyerRef],
          );
          const order = rows[0];
          if (!order) throw new NotFoundException('No such purchase.');

          if (order.status === 'refunded') {
            audit({
              action: 'course_order.network_refund_replayed',
              entityType: 'course_order',
              entityId: input.orderId,
              branchId: order.branch_id,
              summary: 'A network refund was asked for an order already refunded.',
            });
            return {
              refunded: false,
              providerRefundRef: order.provider_refund_ref,
              refundedAt: order.refunded_at ?? new Date(),
              creditNoteNumber: await creditNoteOf(client, input.orderId),
            };
          }
          if (order.status !== 'paid' || !order.payment_id) {
            throw new ConflictException(`That purchase is ${order.status}, so there is nothing to refund.`);
          }

          const { refundId } = await this.refundPaidOrder(client, audit, input.orderId, order.payment_id, {
            reason: input.reason,
            byUserId: null,
          });
          const done = await client.query<{ refunded_at: Date }>(
            'SELECT refunded_at FROM course_order WHERE id = $1',
            [input.orderId],
          );
          return {
            refunded: true,
            providerRefundRef: refundId,
            refundedAt: done.rows[0]?.refunded_at ?? new Date(),
            creditNoteNumber: await creditNoteOf(client, input.orderId),
          };
        })
        .catch(refundRefused),
    );
    // The platform's credit note for the commission, once the seller's side
    // has committed (S2-PAY-15). A replay finds it already issued.
    await this.commissionInvoices.syncQuietly(input.sellerTenantId, input.orderId);
    return done;
  }

  /**
   * The money first, then everything that follows it, in the caller's
   * transaction.
   *
   * `reverse_all` takes the refund back out of every Route transfer made from
   * the payment (PaymentsService.refundWithin): the seller's leg and, on a
   * network sale with a commission, the platform's leg too (S2-PAY-14,
   * ADR-0015). refundedWithin records the commission reversed beside the
   * split. Every refund - the seller's, the buyer's, Realtime Schools's decision -
   * goes through here, so there is one way both legs come back.
   */
  private async refundPaidOrder(
    client: PoolClient,
    audit: AuditRecorder,
    orderId: string,
    paymentId: string,
    refund: { reason: string; byUserId: string | null },
  ): Promise<{ refundId: string }> {
    const { refundId } = await this.payments.refundWithin(client, audit, paymentId, {
      courseOrderId: orderId,
      reason: refund.reason.slice(0, 200),
    });
    await this.courseSales.refundedWithin(client, audit, orderId, {
      reason: refund.reason,
      byUserId: refund.byUserId,
      providerRefundRef: refundId,
    });
    return { refundId };
  }

  // ---------------------------------------------------------------- reading

  /**
   * One purchase, for the person who made it or somebody in finance.
   *
   * Anybody else is told it does not exist, which is what row level security
   * says about another school's and what this says about a neighbour's.
   *
   * Finance is R on invoicing_payments through a grant that names no scope
   * (S2-PAY-10). The parent preset holds R there narrowed to its own
   * children, and that is not finance: it read every family's purchase by id.
   */
  async get(tenantId: string, userId: string, id: string): Promise<CoursePurchase> {
    const finance = await this.permissions.isAllowed({
      tenantId,
      userId,
      module: 'invoicing_payments',
      level: 'R',
      unscoped: true,
    });
    const rows = await this.db.withTenant(tenantId, (client) =>
      this.select(client, 'o.id = $1 AND ($2::boolean OR o.buyer_user_id = $3)', [
        id,
        finance,
        userId,
      ]),
    );
    const row = rows[0];
    if (!row) throw new NotFoundException('No such purchase.');
    return toPurchase(row);
  }

  /** What this person has bought, newest first. */
  async mine(tenantId: string, userId: string): Promise<CoursePurchase[]> {
    const rows = await this.db.withTenant(tenantId, (client) =>
      this.select(client, 'o.buyer_user_id = $1', [userId]),
    );
    return rows.map(toPurchase);
  }

  /**
   * Sales with their split, and what is held and owed to creators.
   *
   * Finance (R on invoicing_payments) sees every sale on the campuses it
   * works at. Anybody else sees only the sales they are the creator of -
   * which for a parent is none, and for a teacher who made a course is the
   * payout screen.
   *
   * Finance is R through a grant that names no scope, as in `get`: a
   * parent's R is narrowed to their own children, and read as finance it
   * listed every sale at their campus with its split (S2-PAY-10).
   */
  async sales(tenantId: string, userId: string, query: CourseSaleQuery): Promise<CourseSaleReport> {
    const finance = await this.permissions.isAllowed({
      tenantId,
      userId,
      module: 'invoicing_payments',
      level: 'R',
      unscoped: true,
    });

    const params: unknown[] = [];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };
    const where: string[] = ['TRUE'];

    if (finance) {
      const reach = await this.scope.branchReach(tenantId, userId);
      if (!reach.everyone) {
        where.push(reach.branchIds.length ? `o.branch_id = ANY(${p(reach.branchIds)}::uuid[])` : 'FALSE');
      }
      if (query.creatorUserId) where.push(`o.creator_user_id = ${p(query.creatorUserId)}`);
    } else {
      where.push(`o.creator_user_id = ${p(userId)}`);
    }
    if (query.courseId) where.push(`o.course_id = ${p(query.courseId)}`);
    if (query.splitState) where.push(`o.split_state = ${p(query.splitState)}`);

    const rows = await this.db.withTenant(tenantId, (client) =>
      this.select(client, where.join(' AND '), params),
    );
    const items = rows.map(toSale);

    return {
      items,
      creatorHeldPaise: items
        .filter((s) => s.splitState === 'held')
        .reduce((sum, s) => sum + s.creatorPaise, 0),
      creatorOwedPaise: items
        .filter((s) => s.splitState === 'owed')
        .reduce((sum, s) => sum + s.creatorPaise, 0),
    };
  }

  /** The courses this person - or a child they are guardian of - holds. */
  async entitlements(tenantId: string, userId: string): Promise<CourseEntitlement[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        course_id: string;
        course_title: string;
        order_id: string;
        student_id: string | null;
        student_name: string | null;
        status: 'active' | 'revoked';
        granted_at: Date;
        revoked_at: Date | null;
      }>(
        `SELECT e.id, e.course_id, c.title AS course_title, e.order_id, e.student_id,
                s.full_name AS student_name, e.status, e.granted_at, e.revoked_at
           FROM course_entitlement e
           JOIN course c ON c.id = e.course_id
           LEFT JOIN student s ON s.id = e.student_id
          WHERE e.holder_user_id = $1
             OR e.student_id IN (SELECT g.student_id FROM student_guardian g WHERE g.user_id = $1)
          ORDER BY e.granted_at DESC`,
        [userId],
      );
      return rows.map((r) => ({
        id: r.id,
        courseId: r.course_id,
        courseTitle: r.course_title,
        purchaseId: r.order_id,
        studentId: r.student_id,
        studentName: r.student_name,
        status: r.status,
        grantedAt: r.granted_at.toISOString(),
        revokedAt: r.revoked_at?.toISOString() ?? null,
      }));
    });
  }

  // ---------------------------------------------------------------- helpers

  private async listingRow(client: PoolClient, courseId: string): Promise<ListingRow | undefined> {
    const { rows } = await client.query<ListingRow>(
      `SELECT l.id, l.course_id, l.branch_id, l.price_paise, l.gst_rate_bp, l.hsn_sac,
              l.creator_user_id, u.full_name AS creator_name, l.creator_share_bp, l.on_sale,
              l.network_review_state, c.status AS course_status, c.title AS course_title
         FROM course_listing l
         JOIN course c ON c.id = l.course_id
         LEFT JOIN app_user u ON u.id = l.creator_user_id
        WHERE l.course_id = $1`,
      [courseId],
    );
    return rows[0];
  }

  private async select(client: PoolClient, where: string, params: unknown[]): Promise<OrderRow[]> {
    const { rows } = await client.query<OrderRow>(
      `SELECT o.id, o.course_id, c.title AS course_title, o.kind, o.for_student_id,
              o.for_section_id, o.for_class_id, o.seats, o.status, o.unit_price_paise,
              o.price_paise, o.gst_rate_bp, o.tax_paise, o.total_paise, o.hsn_sac,
              o.invoice_number, o.invoiced_on::text, o.paid_at, o.refunded_at,
              o.refund_reason, o.created_at, o.creator_user_id, u.full_name AS creator_name,
              o.creator_share_bp, o.creator_paise, o.school_paise, o.split_state,
              o.supplier_gstin, o.place_of_supply, o.supplier_unregistered, s.supply AS series_supply,
              n.number AS credit_note_number, n.issued_on::text AS credit_note_issued_on
         FROM course_order o
         JOIN course c ON c.id = o.course_id
         LEFT JOIN app_user u ON u.id = o.creator_user_id
         LEFT JOIN course_credit_note n ON n.order_id = o.id
         LEFT JOIN invoice_series s ON s.id = o.series_id
        WHERE ${where}
        ORDER BY o.created_at DESC, o.id DESC
        LIMIT 500`,
      params,
    );
    return rows;
  }
}

interface ListingRow {
  id: string;
  course_id: string;
  branch_id: string;
  price_paise: string;
  gst_rate_bp: number;
  hsn_sac: string;
  creator_user_id: string;
  creator_name: string | null;
  creator_share_bp: number;
  on_sale: boolean;
  network_review_state: string;
  course_status: string;
  course_title: string;
}

function toListing(row: ListingRow): CourseListing {
  const one = saleAmounts({
    unitPricePaise: Number(row.price_paise),
    seats: 1,
    gstRateBp: row.gst_rate_bp,
    creatorShareBp: row.creator_share_bp,
  });
  return {
    id: row.id,
    courseId: row.course_id,
    pricePaise: Number(row.price_paise),
    gstRateBp: row.gst_rate_bp,
    taxPaise: one.taxPaise,
    totalPaise: one.totalPaise,
    hsnSac: row.hsn_sac,
    creatorUserId: row.creator_user_id,
    creatorName: row.creator_name,
    creatorShareBp: row.creator_share_bp,
    onSale: row.on_sale,
  };
}

interface OrderRow {
  id: string;
  course_id: string;
  course_title: string;
  kind: Kind;
  for_student_id: string | null;
  for_section_id: string | null;
  for_class_id: string | null;
  seats: number;
  status: CoursePurchase['status'];
  unit_price_paise: string;
  price_paise: string;
  gst_rate_bp: number;
  tax_paise: string;
  total_paise: string;
  hsn_sac: string;
  invoice_number: string | null;
  invoiced_on: string | null;
  paid_at: Date | null;
  refunded_at: Date | null;
  refund_reason: string | null;
  created_at: Date;
  creator_user_id: string | null;
  creator_name: string | null;
  creator_share_bp: number;
  creator_paise: string;
  school_paise: string;
  split_state: CourseSale['splitState'];
  supplier_gstin: string | null;
  place_of_supply: string | null;
  supplier_unregistered: boolean;
  series_supply: string | null;
  credit_note_number: string | null;
  credit_note_issued_on: string | null;
}

function toPurchase(row: OrderRow): CoursePurchase {
  return {
    id: row.id,
    courseId: row.course_id,
    courseTitle: row.course_title,
    kind: row.kind,
    studentId: row.for_student_id,
    sectionId: row.for_section_id,
    classId: row.for_class_id,
    seats: row.seats,
    status: row.status,
    unitPricePaise: Number(row.unit_price_paise),
    pricePaise: Number(row.price_paise),
    gstRateBp: row.gst_rate_bp,
    taxPaise: Number(row.tax_paise),
    totalPaise: Number(row.total_paise),
    total: rupees(Number(row.total_paise)),
    hsnSac: row.hsn_sac,
    invoiceNumber: row.invoice_number,
    invoicedOn: row.invoiced_on,
    documentKind: row.invoice_number ? documentKind(row.series_supply, Number(row.tax_paise)) : null,
    supplierUnregistered: row.supplier_unregistered,
    supplierGstin: row.supplier_gstin,
    placeOfSupply: row.place_of_supply,
    placeOfSupplyState: gstStateName(row.place_of_supply),
    interState: isInterState(row.supplier_gstin, row.place_of_supply),
    paidAt: row.paid_at?.toISOString() ?? null,
    refundedAt: row.refunded_at?.toISOString() ?? null,
    refundReason: row.refund_reason,
    creditNoteNumber: row.credit_note_number,
    creditNoteIssuedOn: row.credit_note_issued_on,
    createdAt: row.created_at.toISOString(),
  };
}

function toSale(row: OrderRow): CourseSale {
  return {
    ...toPurchase(row),
    creatorUserId: row.creator_user_id,
    creatorName: row.creator_name,
    creatorShareBp: row.creator_share_bp,
    creatorPaise: Number(row.creator_paise),
    schoolPaise: Number(row.school_paise),
    splitState: row.split_state,
  };
}

/**
 * What the opening transaction hands on: the checkout, and - when its
 * aggregator order is still to be asked for - what asking needs.
 */
interface Opening {
  checkout: CourseCheckout;
  place: {
    branchId: string;
    courseId: string;
    destination: SchoolDestination;
    platformLeg: PlatformLeg | null;
  } | null;
}

/** The credit note reversing an order's invoice, when it has one (0110). */
async function creditNoteOf(client: PoolClient, orderId: string): Promise<string | null> {
  const { rows } = await client.query<{ number: string }>(
    'SELECT number FROM course_credit_note WHERE order_id = $1',
    [orderId],
  );
  return rows[0]?.number ?? null;
}

/** What a refund the aggregator refused, or did not answer, says to a person. */
function refundRefused(error: unknown): never {
  if (error instanceof RazorpayError) {
    throw new BadGatewayException(
      `The payment aggregator did not accept the refund: ${error.detail}. Nothing was changed.`,
    );
  }
  /*
   * No answer in time (S2-PAY-06). The refund call is the one the
   * transaction still waits on - bounded, so it cannot hold a
   * connection for longer than the deadline - and nothing here was
   * changed. Whether the aggregator acted is unknown, so the buyer is
   * not told it failed: its refund notice settles the purchase if it
   * did, and asking again is refused there if it already happened.
   */
  if (error instanceof RazorpayUnavailableError) {
    throw new ServiceUnavailableException(
      'The payment aggregator did not answer in time. Nothing was changed here; if the ' +
        'refund went through, the aggregator’s notice will record it. Check before trying again.',
    );
  }
  throw error;
}
