import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { likePattern, pageWindow, sqlArgs } from '../common/paging';
import { DatabaseService } from '../database/database.service';
import { currentContext, type RequestContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import type {
  CourseRatingSummary,
  CreatorReview,
  CreatorReviewPage,
  CreatorReviewQuery,
  HideReviewDto,
  MyReview,
  OwnReview,
  PlatformReview,
  PlatformReviewPage,
  PlatformReviewQuery,
  PublicReview,
  PublicReviewPage,
  PublicReviewQuery,
  ReplyToReviewDto,
  ReviewFacets,
  ReviewSort,
  WriteReviewDto,
} from './reviews.dto';

const SELECT = `
  SELECT r.id, r.entry_id, r.stars, r.body, r.reviewer_name, r.status, r.hidden_reason, r.hidden_by_label,
         r.reply_body, r.replied_at, r.created_at, r.edited_at, e.title AS course_title, e.seller_name
    FROM market_review r
    JOIN network_catalogue_entry e ON e.id = r.entry_id`;

interface Row {
  id: string;
  entry_id: string;
  stars: number;
  body: string | null;
  reviewer_name: string;
  status: 'visible' | 'hidden';
  hidden_reason: string | null;
  hidden_by_label: string | null;
  reply_body: string | null;
  replied_at: Date | null;
  created_at: Date;
  edited_at: Date | null;
  course_title: string;
  seller_name: string;
}

const ORDER: Record<ReviewSort, string> = {
  newest: 'r.created_at DESC',
  oldest: 'r.created_at ASC',
  highest: 'r.stars DESC, r.created_at DESC',
  lowest: 'r.stars ASC, r.created_at DESC',
};

const toPublic = (r: Row): PublicReview => ({
  id: r.id,
  stars: r.stars,
  body: r.body,
  reviewerName: r.reviewer_name,
  createdAt: r.created_at.toISOString(),
  editedAt: r.edited_at?.toISOString() ?? null,
  reply:
    r.reply_body && r.replied_at
      ? { body: r.reply_body, sellerName: r.seller_name, repliedAt: r.replied_at.toISOString() }
      : null,
});
const toOwn = (r: Row): OwnReview => ({ ...toPublic(r), status: r.status });
const toCreator = (r: Row): CreatorReview => ({ ...toOwn(r), entryId: r.entry_id, courseTitle: r.course_title });
const toPlatform = (r: Row): PlatformReview => ({
  ...toCreator(r),
  sellerName: r.seller_name,
  hiddenReason: r.hidden_reason,
  hiddenByLabel: r.hidden_by_label,
});

/** The first word of a name, which is all a review shows of who wrote it. */
export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || 'A learner';
}

/**
 * Course reviews (S4-API-34). One per purchase, by the account holding it;
 * the creator replies once, in public; the platform hides one with a reason.
 * All of it in the open tenant. Every write recounts the entry's rating in
 * the same transaction, so a card's average is never a review behind.
 */
@Injectable()
export class ReviewsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
  ) {}

  // ------------------------------------------------------------ the course page

  async forCourse(slug: string, query: PublicReviewQuery): Promise<PublicReviewPage> {
    const { tenantId } = await this.open.ids();
    const w = pageWindow(query);
    return this.db.withTenant(tenantId, async (client) => {
      const entry = await client.query<{ id: string }>(
        `SELECT id FROM network_catalogue_entry WHERE slug = $1 AND status = 'listed'`,
        [slug],
      );
      const entryId = entry.rows[0]?.id;
      if (!entryId) throw new NotFoundException('No such course.');

      const { params, arg } = sqlArgs();
      const where = [`r.entry_id = ${arg(entryId)}`, `r.status = 'visible'`];
      if (query.stars?.length) where.push(`r.stars = ANY(${arg(query.stars)}::smallint[])`);
      if (query.withWords) where.push('r.body IS NOT NULL');
      const q = likePattern(query.q);
      if (q) where.push(`(r.body ILIKE ${arg(q)} OR r.reply_body ILIKE ${arg(q)})`);

      const { rows, total, page, pageSize } = await this.page(client, where, params, arg, query.sort, w);
      return { items: rows.map(toPublic), total, page, pageSize, summary: await summaryOf(client, entryId) };
    });
  }

  // ------------------------------------------------------------ the buyer

  async mine(purchaseId: string): Promise<MyReview> {
    const userId = this.userId();
    return this.db.withCurrentTenant(async (client) => {
      const p = await this.purchase(client, purchaseId, userId);
      const r = await client.query<Row>(`${SELECT} WHERE r.purchase_id = $1`, [purchaseId]);
      return { courseTitle: p.title, mayReview: p.status === 'paid', review: r.rows[0] ? toOwn(r.rows[0]) : null };
    });
  }

  async write(purchaseId: string, body: WriteReviewDto): Promise<OwnReview> {
    const userId = this.userId();
    const words = body.body?.trim() || null;
    return this.db.mutate(async (client, audit) => {
      const p = await this.purchase(client, purchaseId, userId);
      if (p.status !== 'paid') throw new ConflictException('A refunded course cannot be reviewed.');
      const before = await client.query<{ stars: number; body: string | null }>(
        'SELECT stars, body FROM market_review WHERE purchase_id = $1',
        [purchaseId],
      );
      const name = await client.query<{ full_name: string }>('SELECT full_name FROM app_user WHERE id = $1', [userId]);
      const saved = await client.query<{ id: string }>(
        `INSERT INTO market_review (tenant_id, branch_id, purchase_id, entry_id, user_id, seller_tenant_id,
                                    stars, body, reviewer_name)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (tenant_id, purchase_id) DO UPDATE
           SET stars = EXCLUDED.stars, body = EXCLUDED.body, edited_at = now(), updated_at = now()
         RETURNING id`,
        [p.branch_id, purchaseId, p.entry_id, userId, p.seller_tenant_id, body.stars, words, firstName(name.rows[0]?.full_name ?? '')],
      );
      const id = saved.rows[0]!.id;
      await recount(client, p.entry_id);
      const old = before.rows[0];
      audit({
        action: old ? 'market_review.edited' : 'market_review.written',
        entityType: 'market_review',
        entityId: id,
        branchId: p.branch_id,
        summary: `${body.stars}-star review of "${p.title}"`,
        before: old ? { stars: old.stars, body: old.body } : undefined,
        after: { stars: body.stars, body: words },
      });
      const r = await client.query<Row>(`${SELECT} WHERE r.id = $1`, [id]);
      return toOwn(r.rows[0]!);
    });
  }

  async remove(purchaseId: string): Promise<void> {
    const userId = this.userId();
    await this.db.mutate(async (client, audit) => {
      const p = await this.purchase(client, purchaseId, userId);
      const gone = await client.query<{ id: string; stars: number }>(
        'DELETE FROM market_review WHERE purchase_id = $1 RETURNING id, stars',
        [purchaseId],
      );
      const row = gone.rows[0];
      if (!row) throw new NotFoundException('No review to remove.');
      await recount(client, p.entry_id);
      audit({
        action: 'market_review.removed',
        entityType: 'market_review',
        entityId: row.id,
        branchId: p.branch_id,
        summary: `Review of "${p.title}" removed by its writer`,
        before: { stars: row.stars },
      });
    });
  }

  // ------------------------------------------------------------ the creator

  async forCreator(query: CreatorReviewQuery): Promise<CreatorReviewPage> {
    const seller = this.tenantId();
    const { rows, ...rest } = await this.list({ ...query, status: 'all' }, seller);
    return { ...rest, items: rows.map(toCreator) };
  }

  async reply(reviewId: string, body: ReplyToReviewDto): Promise<CreatorReview> {
    const seller = this.tenantId();
    const label = currentContext()?.actorLabel ?? 'The creator';
    const open = await this.open.ids();
    const text = body.body.trim();
    if (!text) throw new ConflictException('A reply needs words.');
    return this.db.mutateAsTenant(this.asOpen(open.tenantId, label), async (client, audit) => {
      const before = await client.query<{ reply_body: string | null }>(
        'SELECT reply_body FROM market_review WHERE id = $1 AND seller_tenant_id = $2',
        [reviewId, seller],
      );
      if (!before.rows[0]) throw new NotFoundException('No such review.');
      await client.query(
        `UPDATE market_review SET reply_body = $2, reply_by_label = $3, replied_at = now(), updated_at = now()
          WHERE id = $1`,
        [reviewId, text, label],
      );
      audit({
        action: before.rows[0].reply_body ? 'market_review.reply_edited' : 'market_review.replied',
        entityType: 'market_review',
        entityId: reviewId,
        branchId: open.branchId,
        summary: 'The creator replied to a review',
        before: before.rows[0].reply_body ? { reply: before.rows[0].reply_body } : undefined,
        after: { reply: text },
      });
      const r = await client.query<Row>(`${SELECT} WHERE r.id = $1`, [reviewId]);
      return toCreator(r.rows[0]!);
    });
  }

  // ------------------------------------------------------------ the platform

  async forPlatform(query: PlatformReviewQuery): Promise<PlatformReviewPage> {
    const { rows, ...rest } = await this.list(query, null);
    return { ...rest, items: rows.map(toPlatform) };
  }

  async hide(reviewId: string, body: HideReviewDto): Promise<PlatformReview> {
    return this.decide(reviewId, 'hidden', body.reason.trim());
  }

  async show(reviewId: string): Promise<PlatformReview> {
    return this.decide(reviewId, 'visible', null);
  }

  private async decide(reviewId: string, to: 'visible' | 'hidden', reason: string | null): Promise<PlatformReview> {
    const label = currentContext()?.actorLabel ?? 'The platform';
    const open = await this.open.ids();
    return this.db.mutateAsTenant(this.asOpen(open.tenantId, label), async (client, audit) => {
      const done = await client.query<{ entry_id: string }>(
        `UPDATE market_review
            SET status = $2,
                hidden_reason = CASE WHEN $2 = 'hidden' THEN $3 END,
                hidden_by_label = CASE WHEN $2 = 'hidden' THEN $4 END,
                hidden_at = CASE WHEN $2 = 'hidden' THEN now() END,
                updated_at = now()
          WHERE id = $1 AND status <> $2
          RETURNING entry_id`,
        [reviewId, to, reason, label],
      );
      const entryId = done.rows[0]?.entry_id;
      if (!entryId) {
        const exists = await client.query('SELECT 1 FROM market_review WHERE id = $1', [reviewId]);
        if (!exists.rows[0]) throw new NotFoundException('No such review.');
        throw new ConflictException(to === 'hidden' ? 'That review is hidden already.' : 'That review is not hidden.');
      }
      await recount(client, entryId);
      audit({
        action: to === 'hidden' ? 'market_review.hidden' : 'market_review.shown',
        entityType: 'market_review',
        entityId: reviewId,
        branchId: open.branchId,
        reason: reason ?? undefined,
        summary: to === 'hidden' ? 'A review was hidden' : 'A hidden review was shown again',
      });
      const r = await client.query<Row>(`${SELECT} WHERE r.id = $1`, [reviewId]);
      return toPlatform(r.rows[0]!);
    });
  }

  // ------------------------------------------------------------ the lists

  /**
   * The creator's (one seller's) or the platform's (every seller's) list:
   * filtered, paged, and counted per facet - each facet with every filter
   * but its own, so a table's filter shows what choosing it would leave.
   */
  private async list(
    query: PlatformReviewQuery,
    seller: string | null,
  ): Promise<{ rows: Row[]; total: number; page: number; pageSize: number; facets: ReviewFacets }> {
    const open = await this.open.ids();
    const w = pageWindow(query);
    return this.db.withTenant(open.tenantId, async (client) => {
      const build = (skip: 'stars' | 'replied' | null) => {
        const { params, arg } = sqlArgs();
        const where: string[] = ['TRUE'];
        if (seller) where.push(`r.seller_tenant_id = ${arg(seller)}`);
        if (query.status && query.status !== 'all') where.push(`r.status = ${arg(query.status)}`);
        if (query.entryId) where.push(`r.entry_id = ${arg(query.entryId)}`);
        if (skip !== 'stars' && query.stars?.length) where.push(`r.stars = ANY(${arg(query.stars)}::smallint[])`);
        if (skip !== 'replied' && query.replied !== undefined)
          where.push(query.replied ? 'r.reply_body IS NOT NULL' : 'r.reply_body IS NULL');
        if (query.from) where.push(`(r.created_at AT TIME ZONE 'Asia/Kolkata')::date >= ${arg(query.from)}::date`);
        if (query.to) where.push(`(r.created_at AT TIME ZONE 'Asia/Kolkata')::date <= ${arg(query.to)}::date`);
        const q = likePattern(query.q);
        if (q) {
          const p = arg(q);
          where.push(`(r.body ILIKE ${p} OR r.reply_body ILIKE ${p} OR e.title ILIKE ${p} OR r.reviewer_name ILIKE ${p})`);
        }
        return { where, params, arg };
      };

      const main = build(null);
      const { rows, total } = await this.page(client, main.where, main.params, main.arg, query.sort, w);

      const byStars = build('stars');
      const starRows = await client.query<{ stars: number; n: number }>(
        `SELECT r.stars, count(*)::int AS n FROM market_review r JOIN network_catalogue_entry e ON e.id = r.entry_id
          WHERE ${byStars.where.join(' AND ')} GROUP BY r.stars`,
        byStars.params,
      );
      const byReply = build('replied');
      const replyRows = await client.query<{ replied: boolean; n: number }>(
        `SELECT (r.reply_body IS NOT NULL) AS replied, count(*)::int AS n
           FROM market_review r JOIN network_catalogue_entry e ON e.id = r.entry_id
          WHERE ${byReply.where.join(' AND ')} GROUP BY 1`,
        byReply.params,
      );
      const stars = [1, 2, 3, 4, 5].map((s) => starRows.rows.find((x) => x.stars === s)?.n ?? 0);
      return {
        rows,
        total,
        page: w.page,
        pageSize: w.pageSize,
        facets: {
          stars,
          replied: replyRows.rows.find((x) => x.replied)?.n ?? 0,
          unreplied: replyRows.rows.find((x) => !x.replied)?.n ?? 0,
        },
      };
    });
  }

  private async page(
    client: PoolClient,
    where: string[],
    params: unknown[],
    arg: (v: unknown) => string,
    sort: ReviewSort | undefined,
    w: ReturnType<typeof pageWindow>,
  ): Promise<{ rows: Row[]; total: number; page: number; pageSize: number }> {
    const filter = where.join(' AND ');
    const count = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM market_review r JOIN network_catalogue_entry e ON e.id = r.entry_id WHERE ${filter}`,
      params,
    );
    const limit = arg(w.limit);
    const offset = arg(w.offset);
    const rows = await client.query<Row>(
      `${SELECT} WHERE ${filter} ORDER BY ${ORDER[sort ?? 'newest']}, r.id LIMIT ${limit} OFFSET ${offset}`,
      params,
    );
    return { rows: rows.rows, total: count.rows[0]?.n ?? 0, page: w.page, pageSize: w.pageSize };
  }

  // ------------------------------------------------------------ helpers

  /** The signed-in learner's own purchase, or 404 - another's is not admitted to exist. */
  private async purchase(
    client: PoolClient,
    purchaseId: string,
    userId: string,
  ): Promise<{ branch_id: string; entry_id: string; seller_tenant_id: string; status: string; title: string }> {
    const p = await client.query<{
      branch_id: string;
      entry_id: string;
      seller_tenant_id: string;
      status: string;
      title: string;
    }>(
      `SELECT p.branch_id, p.entry_id, p.seller_tenant_id, p.status, e.title
         FROM network_purchase p JOIN network_catalogue_entry e ON e.id = p.entry_id
        WHERE p.id = $1 AND p.user_id = $2 AND p.status IN ('paid', 'refunded')`,
      [purchaseId, userId],
    );
    if (!p.rows[0]) throw new NotFoundException('No such purchase.');
    return p.rows[0];
  }

  private userId(): string {
    const userId = currentContext()?.userId;
    if (!userId) throw new UnauthorizedException('Sign-in required.');
    return userId;
  }

  private tenantId(): string {
    const tenantId = currentContext()?.tenantId;
    if (!tenantId) throw new UnauthorizedException('Sign-in required.');
    return tenantId;
  }

  private asOpen(tenantId: string, label: string): RequestContext {
    return { tenantId, actorLabel: label, requestId: currentRequestId() };
  }
}

/** The entry's visible reviews, counted onto it: the card's average reads these. */
async function recount(client: PoolClient, entryId: string): Promise<void> {
  await client.query(
    `UPDATE network_catalogue_entry e
        SET rating_count = s.n, rating_total = s.t
       FROM (SELECT count(*)::int AS n, coalesce(sum(stars), 0)::int AS t
               FROM market_review WHERE entry_id = $1 AND status = 'visible') s
      WHERE e.id = $1`,
    [entryId],
  );
}

async function summaryOf(client: PoolClient, entryId: string): Promise<CourseRatingSummary> {
  const { rows } = await client.query<{ stars: number; n: number }>(
    `SELECT stars, count(*)::int AS n FROM market_review
      WHERE entry_id = $1 AND status = 'visible' GROUP BY stars`,
    [entryId],
  );
  const byStars = [1, 2, 3, 4, 5].map((s) => rows.find((r) => r.stars === s)?.n ?? 0);
  const count = byStars.reduce((a, b) => a + b, 0);
  const total = byStars.reduce((a, n, i) => a + n * (i + 1), 0);
  return { average: count ? Math.round((total / count) * 10) / 10 : null, count, byStars };
}

/** A card's average, to one decimal, from the entry's two numbers. */
export function ratingAverage(count: number, total: number): number | null {
  return count ? Math.round((total / count) * 10) / 10 : null;
}
