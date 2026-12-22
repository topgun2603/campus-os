import {
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import type { PlaybackGrant } from '../learning/learning.dto';
import { LibraryService } from '../learning/library.service';
import { OpenTenant } from '../open/open-tenant';
import { hasMedia, sellerCourseLessons, toLesson } from './network-playback.service';
import type { SellerLesson } from './network-playback.service';
import { NETWORK_PREVIEW_DEFAULT_MINUTES, NETWORK_PREVIEW_MAX_MINUTES } from './network.dto';
import type { NetworkPreview, NetworkPreviewOpen } from './network.dto';

interface ReviewRow {
  id: string;
  seller_tenant_id: string;
  seller_name: string;
  seller_listing_id: string;
  seller_course_id: string;
  revision: number;
  course_title: string;
  decision: 'pending' | 'approved' | 'rejected' | 'superseded';
}

interface PreviewRow {
  id: string;
  course_id: string;
  revision: number;
  reason: string;
  expires_at: Date;
}

interface Operator {
  id: string;
  label: string;
}

/**
 * A reviewer's look at a course under network review (S3-API-53, ADR-0014 C5).
 *
 * THE NARROW DOOR. Before this a reviewer opened the seller's whole school as
 * a support session, which PermissionGuard lets through every module, writes
 * included, to answer a question about one course's lessons. A preview is
 * that course's lessons and their media, and nothing else of the school:
 *
 *   opening   reads the review we wrote in the open tenant - the seller's id
 *             comes from there, never from the request - and then, in ONE
 *             transaction in the seller's tenant, checks the listing is still
 *             the revision under review, writes the preview row and the audit
 *             event the school reads, with the reviewer's reason. Either both
 *             land or neither does.
 *   playing   finds this operator's live preview of this review, and reads
 *             the preview's own course in a READ ONLY transaction in the
 *             seller's tenant. A lesson outside that course is not found.
 *
 * It expires on its own (a column, checked on every play), and stops the
 * moment the review is decided or the school withdraws or changes the course.
 * No token is minted: the operator stays signed into the platform, and the
 * grants are the library's usual ten-minute ones for the seller's media.
 */
@Injectable()
export class NetworkPreviewService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
    private readonly library: LibraryService,
  ) {}

  async start(reviewId: string, body: NetworkPreviewOpen): Promise<NetworkPreview> {
    const operator = who();
    const review = await this.review(reviewId);
    const minutes = Math.min(body.minutes ?? NETWORK_PREVIEW_DEFAULT_MINUTES, NETWORK_PREVIEW_MAX_MINUTES);
    const reason = body.reason.trim();

    return this.db.mutateAsTenant(
      {
        tenantId: review.seller_tenant_id,
        userId: operator.id,
        actorLabel: operator.label,
        actorRole: currentContext()?.actorRole,
        ip: currentContext()?.ip,
        requestId: currentRequestId(),
        // As a support session's events are, so a school filtering its trail
        // for "what did the platform do" finds this too.
        impersonatedBy: { userId: operator.id, label: operator.label },
      },
      async (client, audit) => {
        const listing = await stillUnderReview(client, review, true);
        const { rows } = await client.query<PreviewRow>(
          `INSERT INTO network_review_preview
             (tenant_id, branch_id, listing_id, course_id, review_id, revision,
              operator_user_id, operator_label, reason, expires_at)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8,
                   now() + ($9 || ' minutes')::interval)
           RETURNING id, course_id, revision, reason, expires_at`,
          [
            listing.branch_id,
            listing.id,
            listing.course_id,
            review.id,
            review.revision,
            operator.id,
            operator.label,
            reason,
            String(minutes),
          ],
        );
        const preview = rows[0];
        if (!preview) throw new ConflictException('The preview could not be recorded.');

        audit({
          action: 'network_review.preview_opened',
          entityType: 'course',
          entityId: listing.course_id,
          branchId: listing.branch_id,
          reason,
          summary:
            `${operator.label} previewed "${listing.title}", revision ${review.revision}, ` +
            `for Realtime Schools's network review, for ${minutes} minutes`,
          after: {
            previewId: preview.id,
            reviewId: review.id,
            revision: review.revision,
            minutes,
            expiresAt: preview.expires_at.toISOString(),
          },
        });

        const lessons = await sellerCourseLessons(client, listing.course_id);
        return toPreview(review, preview, lessons);
      },
    );
  }

  /** This operator's live preview of this review, with the lessons as they are now. */
  async current(reviewId: string): Promise<NetworkPreview> {
    const operator = who();
    const review = await this.review(reviewId);
    const { preview, lessons } = await this.inPreview(review, operator);
    return toPreview(review, preview, lessons);
  }

  /** The usual short grant, for a lesson of the previewed course and no other. */
  async play(reviewId: string, contentItemId: string): Promise<PlaybackGrant> {
    const operator = who();
    const review = await this.review(reviewId);
    const { lessons } = await this.inPreview(review, operator);
    const lesson = lessons.find((l) => l.content_item_id === contentItemId);
    if (!lesson || !hasMedia(lesson)) throw new NotFoundException('That lesson has no media to play.');
    return this.library.mintGrant(review.seller_tenant_id, contentItemId, operator.id, lesson);
  }

  // -------------------------------------------------------------- helpers

  /** The review, from the open tenant. Only a pending one can be previewed. */
  private async review(reviewId: string): Promise<ReviewRow> {
    const open = await this.open.ids();
    const row = await this.db.withTenant(open.tenantId, async (client) => {
      const { rows } = await client.query<ReviewRow>(
        `SELECT id, seller_tenant_id, seller_name, seller_listing_id, seller_course_id, revision,
                course_title, decision
           FROM network_review WHERE id = $1`,
        [reviewId],
      );
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such submission.');
    if (row.decision !== 'pending') {
      throw new ConflictException(`That submission is ${row.decision}; only one under review can be previewed.`);
    }
    return row;
  }

  /**
   * One read-only transaction in the seller's tenant: the live preview, the
   * listing still at the revision under review, and the preview's course's
   * lessons. Nothing else of the school is asked.
   */
  private async inPreview(
    review: ReviewRow,
    operator: Operator,
  ): Promise<{ preview: PreviewRow; lessons: SellerLesson[] }> {
    return this.db.withTenant(review.seller_tenant_id, async (client) => {
      await client.query('SET TRANSACTION READ ONLY');
      const { rows } = await client.query<PreviewRow>(
        `SELECT id, course_id, revision, reason, expires_at
           FROM network_review_preview
          WHERE review_id = $1 AND operator_user_id = $2 AND expires_at > now()
          ORDER BY started_at DESC
          LIMIT 1`,
        [review.id, operator.id],
      );
      const preview = rows[0];
      if (!preview) throw new GoneException('The preview has ended. Open it again from the review queue.');
      await stillUnderReview(client, review, false);
      return { preview, lessons: await sellerCourseLessons(client, preview.course_id) };
    });
  }
}

/**
 * The seller's listing, refused unless it is still the revision under review.
 * Withdrawn, decided or changed since it was offered: the review is over, and
 * so is anything to preview.
 */
async function stillUnderReview(
  client: PoolClient,
  review: ReviewRow,
  lock: boolean,
): Promise<{ id: string; branch_id: string; course_id: string; title: string }> {
  const { rows } = await client.query<{
    id: string;
    branch_id: string;
    course_id: string;
    title: string;
    network_review_state: string;
    network_revision: number;
  }>(
    `SELECT l.id, l.branch_id, l.course_id, c.title, l.network_review_state, l.network_revision
       FROM course_listing l
       JOIN course c ON c.id = l.course_id
      WHERE l.id = $1
      ${lock ? 'FOR SHARE OF l' : ''}`,
    [review.seller_listing_id],
  );
  const listing = rows[0];
  if (!listing) throw new NotFoundException('The seller no longer has that listing.');
  if (listing.network_review_state === 'withdrawn') {
    throw new ConflictException('The school withdrew that course from the network.');
  }
  if (listing.network_review_state !== 'pending' || listing.network_revision !== review.revision) {
    throw new ConflictException('The course changed after it was submitted. The newer submission is the one to review.');
  }
  return listing;
}

function who(): Operator {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { id: context.userId, label: `${context.actorLabel ?? 'Realtime Schools review'} (platform)` };
}

function toPreview(review: ReviewRow, preview: PreviewRow, lessons: SellerLesson[]): NetworkPreview {
  return {
    id: preview.id,
    reviewId: review.id,
    courseId: preview.course_id,
    courseTitle: review.course_title,
    sellerName: review.seller_name,
    revision: preview.revision,
    reason: preview.reason,
    expiresAt: preview.expires_at.toISOString(),
    lessons: lessons.map((l) => toLesson(l, undefined)),
  };
}
