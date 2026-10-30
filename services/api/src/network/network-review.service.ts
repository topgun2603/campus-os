import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { RequestContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import { assertCreatorSeller, creatorSeller, creatorSellerGaps } from '../payments/creator-seller';
import { campusGst } from '../tax/gstin';
import type { NetworkListingStatus, NetworkReview, NetworkReviewQuery } from './network.dto';

/**
 * What a seller still lacks before it may sell to the network (owner decision
 * C4), read inside the seller's own transaction.
 *
 *   gstin           the campus has a GSTIN, under ADR-0012's rule
 *   payout_account  the school's linked account is active, and Razorpay's
 *                   recorded word about that same account is activated - its
 *                   KYC is done, so this is the KYC check too (S2-PAY-19:
 *                   active is never a person's word alone; 0205 refuses it)
 *   invoice_series  a series for this supply in this financial year
 */
export async function networkSellerGaps(
  client: PoolClient,
  branchId: string,
  supply: 'taxable' | 'exempt',
  sellerKind: SellerKind = 'school',
): Promise<string[]> {
  // A creator's branch of C4 (S4-PAY-04, ADR-0020): KYC active, and a GSTIN or
  // the below-threshold declaration - and no GST charged without a GSTIN. No
  // series gap: the checkout opens the creator's own on their first sale.
  if (sellerKind === 'creator') {
    const seller = await creatorSeller(client, branchId);
    return seller ? creatorSellerGaps(seller, supply === 'taxable' ? 1 : 0) : [];
  }
  const gaps: string[] = [];
  const campus = await campusGst(client, branchId);
  if (!campus.gstin) gaps.push('gstin');

  const { rows } = await client.query<{ payout: boolean | null; series: boolean }>(
    `SELECT (SELECT status = 'active' AND aggregator_status = 'activated'
                    AND aggregator_account_ref = provider_account_ref
               FROM payout_account WHERE provider = 'razorpay' LIMIT 1) AS payout,
            EXISTS (SELECT 1 FROM invoice_series
                     WHERE branch_id = $1 AND supply = $2
                       AND financial_year = app_financial_year(now())) AS series`,
    [branchId, supply],
  );
  if (rows[0]?.payout !== true) gaps.push('payout_account');
  if (!rows[0]?.series) gaps.push('invoice_series');
  return gaps;
}

const GAP_WORDS: Record<string, string> = {
  creator_kyc: 'your creator KYC to be active - PAN, bank and a verified Route linked account',
  creator_gst: 'your GSTIN, or a declaration that your turnover is below the GST registration threshold',
  creator_gstin_to_charge_gst: 'a GSTIN to charge GST under - without one, price the course with no GST',
  gstin: 'a GSTIN for this campus',
  payout_account: 'a payout account the aggregator has activated, which needs its KYC finished',
  invoice_series: 'an invoice series for this year',
};

type SellerKind = 'school' | 'creator';

interface ListingRow {
  id: string;
  seller_kind: SellerKind;
  category_slug: string | null;
  course_id: string;
  branch_id: string;
  on_sale: boolean;
  gst_rate_bp: number;
  price_paise: string;
  network_review_state: NetworkListingStatus['reviewState'];
  network_revision: number;
  network_submitted_at: Date | null;
  network_reviewed_at: Date | null;
  network_review_note: string | null;
  title: string;
  summary: string | null;
  course_status: string;
  class_label: string | null;
  subject_label: string | null;
  lessons: string;
  seller_name: string;
  language: string;
}

interface ReviewRow {
  id: string;
  seller_tenant_id: string;
  seller_name: string;
  seller_listing_id: string;
  seller_course_id: string;
  revision: number;
  course_title: string;
  lesson_count: number;
  submitted_at: Date;
  submitted_by_label: string;
  decision: NetworkReview['decision'];
  decided_at: Date | null;
  decided_by_label: string | null;
  note: string | null;
  seller_kind: SellerKind;
}

/** The review moved on while somebody looked at an older version. */
class StaleReview extends ConflictException {
  constructor() {
    super('The course changed after it was submitted. The newer submission is the one to review.');
  }
}

/**
 * Offering a course to the network, and our review of it (S3-API-16,
 * ADR-0014, owner decision C5).
 *
 * The seller's half - the listing's review state - is in the seller's tenant.
 * The queue and the catalogue are in the open tenant. Each step below is one
 * transaction in one tenant, audited there, and the seller's tenant id always
 * comes from the seller's own request or from a queue row the API wrote from
 * one - never from a reviewer's or a learner's request body.
 */
@Injectable()
export class NetworkReviewService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
  ) {}

  // ----------------------------------------------------- the seller's side

  async status(tenantId: string, courseId: string): Promise<NetworkListingStatus> {
    const row = await this.db.withTenant(tenantId, (client) => listingRow(client, 'l.course_id = $1', courseId));
    if (!row) throw new NotFoundException('That course is not for sale.');
    return toStatus(row);
  }

  /**
   * A school offers a listed course to the network, or offers it again after
   * a change or a rejection.
   *
   * Refused unless the course is on sale and published, and the seller has
   * everything C4 asks of it. Each submission is a new revision, so a review
   * is always of one version and a stale approval is refused.
   */
  async submit(courseId: string): Promise<NetworkListingStatus> {
    const context = requireContext();

    const listing = await this.db.mutate(async (client, audit) => {
      const row = await listingRow(client, 'l.course_id = $1', courseId, true);
      if (!row) throw new NotFoundException('That course has no price yet. Put it on sale first.');
      if (!row.on_sale || row.course_status !== 'published') {
        throw new UnprocessableEntityException(
          'Only a published course that is on sale can be offered to the network.',
        );
      }
      if (row.network_review_state === 'approved') {
        throw new ConflictException('That course is already approved for the network.');
      }

      // A creator's course is found by category; a school's may still be shelved without one.
      if (row.seller_kind === 'creator' && !row.category_slug) {
        throw new UnprocessableEntityException('Choose a category for the course before offering it to the network.');
      }

      const gaps = await networkSellerGaps(
        client,
        row.branch_id,
        row.gst_rate_bp > 0 ? 'taxable' : 'exempt',
        row.seller_kind,
      );
      if (gaps.length) {
        throw new UnprocessableEntityException(
          `Selling to the network needs ${gaps.map((g) => GAP_WORDS[g]).join(', ')}. ` +
            'Set those up first.',
        );
      }

      const { rows } = await client.query<{ network_revision: number }>(
        `UPDATE course_listing
            SET network_review_state = 'pending',
                network_revision = network_revision + 1,
                network_submitted_at = now(),
                network_review_note = NULL
          WHERE id = $1
          RETURNING network_revision`,
        [row.id],
      );
      const revision = rows[0]?.network_revision ?? row.network_revision + 1;

      audit({
        action: 'course.network_submitted',
        entityType: 'course',
        entityId: courseId,
        branchId: row.branch_id,
        summary: `"${row.title}" offered to learners outside the school, for the platform's review`,
        before: { reviewState: row.network_review_state, revision: row.network_revision },
        after: { reviewState: 'pending', revision },
      });
      return { ...row, network_revision: revision };
    });

    const open = await this.open.ids();
    const by = context.actorLabel ?? 'Somebody';
    await this.db.mutateAsTenant(
      { tenantId: open.tenantId, actorLabel: `${by}, ${listing.seller_name}`, requestId: currentRequestId() },
      async (client, audit) => {
        await client.query(
          `UPDATE network_review SET decision = 'superseded', decided_at = now()
            WHERE seller_tenant_id = $1 AND seller_listing_id = $2 AND decision = 'pending'`,
          [context.tenantId, listing.id],
        );
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO network_review
             (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id,
              seller_course_id, revision, course_title, lesson_count, submitted_by_label, seller_kind)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id`,
          [
            open.branchId,
            context.tenantId,
            listing.seller_name,
            listing.id,
            courseId,
            listing.network_revision,
            listing.title,
            Number(listing.lessons),
            by,
            listing.seller_kind,
          ],
        );
        // Off the shelf until we have looked again.
        await client.query(
          `UPDATE network_catalogue_entry SET status = 'under_review', status_changed_at = now()
            WHERE seller_tenant_id = $1 AND seller_listing_id = $2 AND status = 'listed'`,
          [context.tenantId, listing.id],
        );
        audit({
          action: 'network_review.submitted',
          entityType: 'network_review',
          entityId: rows[0]?.id,
          branchId: open.branchId,
          summary: `"${listing.title}" from ${listing.seller_name} (${listing.seller_kind}), revision ${listing.network_revision}`,
          after: { sellerKind: listing.seller_kind, categorySlug: listing.category_slug },
        });
      },
    );

    return this.status(context.tenantId, courseId);
  }

  /**
   * The school takes a course off the network. Nothing a buyer holds changes
   * (C8): the entry leaves the shelf, and purchases stay paid.
   */
  async withdraw(courseId: string): Promise<NetworkListingStatus> {
    const context = requireContext();

    const listing = await this.db.mutate(async (client, audit) => {
      const row = await listingRow(client, 'l.course_id = $1', courseId, true);
      if (!row) throw new NotFoundException('That course is not for sale.');
      if (row.network_review_state === 'not_submitted' || row.network_review_state === 'withdrawn') {
        throw new ConflictException('That course is not on the network.');
      }
      await client.query(
        "UPDATE course_listing SET network_review_state = 'withdrawn' WHERE id = $1",
        [row.id],
      );
      audit({
        action: 'course.network_withdrawn',
        entityType: 'course',
        entityId: courseId,
        branchId: row.branch_id,
        summary: `"${row.title}" taken off the network; buyers keep it`,
        before: { reviewState: row.network_review_state },
        after: { reviewState: 'withdrawn' },
      });
      return row;
    });

    const open = await this.open.ids();
    await this.db.mutateAsTenant(
      {
        tenantId: open.tenantId,
        actorLabel: `${context.actorLabel ?? 'Somebody'}, ${listing.seller_name}`,
        requestId: currentRequestId(),
      },
      async (client, audit) => {
        await client.query(
          `UPDATE network_review SET decision = 'superseded', decided_at = now()
            WHERE seller_tenant_id = $1 AND seller_listing_id = $2 AND decision = 'pending'`,
          [context.tenantId, listing.id],
        );
        const { rows } = await client.query<{ id: string }>(
          `UPDATE network_catalogue_entry SET status = 'withdrawn', status_changed_at = now()
            WHERE seller_tenant_id = $1 AND seller_listing_id = $2 AND status <> 'withdrawn'
            RETURNING id`,
          [context.tenantId, listing.id],
        );
        audit({
          action: 'network_catalogue.withdrawn',
          entityType: 'network_catalogue_entry',
          entityId: rows[0]?.id,
          branchId: open.branchId,
          summary: `"${listing.title}" withdrawn by ${listing.seller_name}`,
        });
      },
    );

    return this.status(context.tenantId, courseId);
  }

  // ---------------------------------------------------- the platform's side

  async queue(query: NetworkReviewQuery): Promise<NetworkReview[]> {
    const open = await this.open.ids();
    const rows = await this.db.withTenant(open.tenantId, async (client) => {
      const { rows } = await client.query<ReviewRow>(
        `SELECT * FROM network_review
          WHERE decision = $1 AND ($2::text IS NULL OR seller_kind = $2)
          ORDER BY submitted_at, id LIMIT 500`,
        [query.decision ?? 'pending', query.sellerKind ?? null],
      );
      return rows;
    });
    return rows.map(toReview);
  }

  /**
   * Approves one revision, and puts it on the shelf.
   *
   * Seller first, then the shelf, then our own trail. Every step can be
   * repeated: approving a review already approved finishes whatever an
   * earlier attempt did not, and changes nothing it did.
   */
  async approve(reviewId: string, note: string | undefined): Promise<NetworkReview> {
    const context = requireContext();
    const label = context.actorLabel ?? 'AI School';
    const review = await this.review(reviewId);
    if (review.decision !== 'pending' && review.decision !== 'approved') {
      throw new ConflictException(`That submission is ${review.decision}.`);
    }

    // A suspended creator's courses are not listed again by an approval (S4-API-19).
    const openIds = await this.open.ids();
    const suspended = await this.db.withTenant(openIds.tenantId, async (client) => {
      const { rows } = await client.query(
        'SELECT 1 FROM market_creator_suspension WHERE seller_tenant_id = $1',
        [review.seller_tenant_id],
      );
      return rows.length > 0;
    });
    if (suspended) throw new ConflictException('That creator is suspended from selling.');

    const listing = await this.inSeller(review, label, async (client, audit) => {
      const row = await listingRow(client, 'l.id = $1', review.seller_listing_id, true);
      if (!row) throw new NotFoundException('The seller no longer has that listing.');
      if (row.network_revision !== review.revision) throw new StaleReview();
      if (row.network_review_state === 'approved') {
        audit({
          action: 'course.network_approval_replayed',
          entityType: 'course',
          entityId: row.course_id,
          branchId: row.branch_id,
          summary: 'Approved again; it already was.',
        });
        return row;
      }
      if (row.network_review_state !== 'pending') throw new StaleReview();
      // A creator whose KYC lapsed, or whose GST standing changed, since
      // submitting is not put on the shelf (S4-PAY-01, S4-PAY-04).
      await assertCreatorSeller(client, row.branch_id, row.gst_rate_bp);

      await client.query(
        `UPDATE course_listing
            SET network_review_state = 'approved', network_reviewed_at = now(),
                network_reviewer_label = $2, network_review_note = $3
          WHERE id = $1`,
        [row.id, label, note ?? null],
      );
      audit({
        action: 'course.network_approved',
        entityType: 'course',
        entityId: row.course_id,
        branchId: row.branch_id,
        summary: `"${row.title}" approved for learners outside the school, by AI School's review`,
        after: { reviewState: 'approved', revision: row.network_revision },
      });
      return row;
    });

    const open = await this.open.ids();
    await this.db.mutateAsTenant(
      { tenantId: open.tenantId, actorLabel: label, requestId: currentRequestId() },
      async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO network_catalogue_entry
             (tenant_id, branch_id, seller_tenant_id, seller_name, seller_listing_id,
              seller_course_id, revision, review_id, title, summary, class_label, subject_label,
              lesson_count, price_paise, gst_rate_bp, seller_kind, category_slug, language, status)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
                   $13, $14, $15, $16, $17, 'listed')
           ON CONFLICT (tenant_id, seller_tenant_id, seller_listing_id) DO UPDATE
              SET seller_name = excluded.seller_name, seller_course_id = excluded.seller_course_id,
                  revision = excluded.revision, review_id = excluded.review_id,
                  title = excluded.title, summary = excluded.summary,
                  class_label = excluded.class_label, subject_label = excluded.subject_label,
                  lesson_count = excluded.lesson_count, price_paise = excluded.price_paise,
                  gst_rate_bp = excluded.gst_rate_bp, seller_kind = excluded.seller_kind,
                  category_slug = excluded.category_slug, language = excluded.language,
                  status = 'listed',
                  listed_at = CASE WHEN network_catalogue_entry.status = 'listed'
                                   THEN network_catalogue_entry.listed_at ELSE now() END,
                  status_changed_at = now()
           RETURNING id`,
          [
            open.branchId,
            review.seller_tenant_id,
            listing.seller_name,
            listing.id,
            listing.course_id,
            listing.network_revision,
            review.id,
            listing.title,
            listing.summary,
            listing.class_label,
            listing.subject_label,
            Number(listing.lessons),
            Number(listing.price_paise),
            listing.gst_rate_bp,
            listing.seller_kind,
            listing.category_slug,
            listing.language,
          ],
        );
        await client.query(
          `UPDATE network_review
              SET decision = 'approved', decided_at = coalesce(decided_at, now()),
                  decided_by_label = coalesce(decided_by_label, $2), note = coalesce($3, note)
            WHERE id = $1`,
          [review.id, label, note ?? null],
        );
        audit({
          action: 'network_review.approved',
          entityType: 'network_review',
          entityId: review.id,
          branchId: open.branchId,
          summary: `"${listing.title}" from ${listing.seller_name} listed in the network catalogue`,
          after: { entryId: rows[0]?.id, revision: listing.network_revision },
        });
      },
    );

    await this.db.mutate((_client, audit) => {
      audit({
        action: 'network_review.approved',
        entityType: 'network_review',
        entityId: review.id,
        summary: `Approved "${listing.title}" from ${listing.seller_name} for the network`,
        after: { sellerTenantId: review.seller_tenant_id, revision: listing.network_revision },
      });
      return Promise.resolve();
    });

    return toReview(await this.review(reviewId));
  }

  /** Refuses one revision, with a note the school reads. */
  async reject(reviewId: string, note: string | undefined): Promise<NetworkReview> {
    const context = requireContext();
    const label = context.actorLabel ?? 'AI School';
    if (!note?.trim()) {
      throw new UnprocessableEntityException('Say what the school has to change: a rejection needs a note.');
    }
    const review = await this.review(reviewId);
    if (review.decision !== 'pending') throw new ConflictException(`That submission is ${review.decision}.`);

    const listing = await this.inSeller(review, label, async (client, audit) => {
      const row = await listingRow(client, 'l.id = $1', review.seller_listing_id, true);
      if (!row) throw new NotFoundException('The seller no longer has that listing.');
      if (row.network_revision !== review.revision || row.network_review_state !== 'pending') {
        throw new StaleReview();
      }
      await client.query(
        `UPDATE course_listing
            SET network_review_state = 'rejected', network_reviewed_at = now(),
                network_reviewer_label = $2, network_review_note = $3
          WHERE id = $1`,
        [row.id, label, note],
      );
      audit({
        action: 'course.network_rejected',
        entityType: 'course',
        entityId: row.course_id,
        branchId: row.branch_id,
        reason: note,
        summary: `"${row.title}" not approved for the network by AI School's review`,
      });
      return row;
    });

    const open = await this.open.ids();
    await this.db.mutateAsTenant(
      { tenantId: open.tenantId, actorLabel: label, requestId: currentRequestId() },
      async (client, audit) => {
        await client.query(
          `UPDATE network_review
              SET decision = 'rejected', decided_at = now(), decided_by_label = $2, note = $3
            WHERE id = $1 AND decision = 'pending'`,
          [review.id, label, note],
        );
        audit({
          action: 'network_review.rejected',
          entityType: 'network_review',
          entityId: review.id,
          branchId: open.branchId,
          reason: note,
          summary: `"${listing.title}" from ${listing.seller_name} not approved`,
        });
      },
    );

    await this.db.mutate((_client, audit) => {
      audit({
        action: 'network_review.rejected',
        entityType: 'network_review',
        entityId: review.id,
        reason: note,
        summary: `Rejected "${listing.title}" from ${listing.seller_name}`,
      });
      return Promise.resolve();
    });

    return toReview(await this.review(reviewId));
  }

  // -------------------------------------------------------------- helpers

  private async review(reviewId: string): Promise<ReviewRow> {
    const open = await this.open.ids();
    const row = await this.db.withTenant(open.tenantId, async (client) => {
      const { rows } = await client.query<ReviewRow>('SELECT * FROM network_review WHERE id = $1', [reviewId]);
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such submission.');
    return row;
  }

  /**
   * One transaction in the seller's tenant, as our reviewer, audited there.
   * A stale review is closed as superseded in the queue before the refusal.
   */
  private async inSeller<T>(
    review: ReviewRow,
    label: string,
    fn: (client: PoolClient, audit: AuditRecorder) => Promise<T>,
  ): Promise<T> {
    const seller: RequestContext = {
      tenantId: review.seller_tenant_id,
      actorLabel: `AI School review: ${label}`,
      requestId: currentRequestId(),
    };
    try {
      return await this.db.mutateAsTenant(seller, fn);
    } catch (error) {
      if (error instanceof StaleReview && review.decision === 'pending') {
        const open = await this.open.ids();
        await this.db.mutateAsTenant(
          { tenantId: open.tenantId, actorLabel: label, requestId: currentRequestId() },
          async (client, audit) => {
            await client.query(
              `UPDATE network_review SET decision = 'superseded', decided_at = now()
                WHERE id = $1 AND decision = 'pending'`,
              [review.id],
            );
            audit({
              action: 'network_review.superseded',
              entityType: 'network_review',
              entityId: review.id,
              branchId: open.branchId,
              summary: 'The course changed after this submission.',
            });
          },
        );
      }
      throw error;
    }
  }
}

function requireContext(): RequestContext {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context;
}

async function listingRow(
  client: PoolClient,
  where: string,
  value: string,
  lock = false,
): Promise<ListingRow | undefined> {
  const { rows } = await client.query<ListingRow>(
    `SELECT l.id, l.course_id, l.branch_id, l.on_sale, l.gst_rate_bp, l.price_paise,
            l.network_review_state, l.network_revision, l.network_submitted_at,
            l.network_reviewed_at, l.network_review_note,
            c.title, c.summary, c.status AS course_status,
            cl.name AS class_label, s.name AS subject_label,
            (SELECT count(*) FROM course_item ci WHERE ci.course_id = c.id) AS lessons,
            c.category_slug, c.language,
            (SELECT t.name FROM tenant t) AS seller_name,
            (SELECT CASE WHEN t.kind = 'creator' THEN 'creator' ELSE 'school' END FROM tenant t) AS seller_kind
       FROM course_listing l
       JOIN course c ON c.id = l.course_id
       LEFT JOIN class cl ON cl.id = c.class_id
       LEFT JOIN subject s ON s.id = c.subject_id
      WHERE ${where}
      ${lock ? 'FOR UPDATE OF l' : ''}`,
    [value],
  );
  return rows[0];
}

function toStatus(row: ListingRow): NetworkListingStatus {
  return {
    courseId: row.course_id,
    listingId: row.id,
    reviewState: row.network_review_state,
    revision: row.network_revision,
    submittedAt: row.network_submitted_at?.toISOString() ?? null,
    reviewedAt: row.network_reviewed_at?.toISOString() ?? null,
    reviewNote: row.network_review_note,
  };
}

function toReview(row: ReviewRow): NetworkReview {
  return {
    id: row.id,
    sellerTenantId: row.seller_tenant_id,
    sellerName: row.seller_name,
    courseId: row.seller_course_id,
    courseTitle: row.course_title,
    lessonCount: row.lesson_count,
    sellerKind: row.seller_kind,
    revision: row.revision,
    submittedAt: row.submitted_at.toISOString(),
    submittedBy: row.submitted_by_label,
    decision: row.decision,
    decidedAt: row.decided_at?.toISOString() ?? null,
    decidedBy: row.decided_by_label,
    note: row.note,
  };
}
