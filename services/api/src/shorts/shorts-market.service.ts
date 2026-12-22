import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { RequestContext } from '../database/tenant-context';
import { playbackTtlSeconds } from '../learning/playback-grant';
import { videoUnavailable } from '../learning/library.service';
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import { saleAmounts } from '../payments/sale-split';
import { FileStore } from '../storage/storage.service';
import { VideoProvider } from '../video/video-provider';
import { thumbnailOf, thumbnailVersion } from './shorts.service';
import type { Thumbnail } from './shorts.service';
import type {
  FeedPageDto,
  FeedShortDto,
  PlatformShortDto,
  ReportShortDto,
  ShortLikeDto,
  ShortPlaybackDto,
  ShortReportReceivedDto,
  ShortsLikedDto,
} from './shorts.dto';
import { MARKET_SHORT_STATUSES } from './shorts.dto';

interface MarketShortRow {
  id: string;
  seller_tenant_id: string;
  seller_short_id: string;
  seller_name: string;
  caption: string;
  playback_id: string;
  duration_seconds: number;
  width: number;
  height: number;
  status: (typeof MARKET_SHORT_STATUSES)[number];
  review_note: string | null;
  submitted_at: Date;
  submitted_by_label: string;
  decided_at: Date | null;
  decided_by_label: string | null;
  view_count: string;
  course_title: string | null;
  open_reports: string;
}

const PLATFORM_SELECT = `
  SELECT s.id, s.seller_tenant_id, s.seller_short_id, s.seller_name, s.caption, s.playback_id,
         s.duration_seconds, s.width, s.height, s.status, s.review_note, s.submitted_at,
         s.submitted_by_label, s.decided_at, s.decided_by_label, s.view_count,
         (SELECT e.title FROM network_catalogue_entry e
           WHERE e.seller_tenant_id = s.seller_tenant_id AND e.seller_course_id = s.seller_course_id
             AND e.status = 'listed' LIMIT 1) AS course_title,
         (SELECT count(*) FROM market_short_report r WHERE r.short_id = s.id AND r.status = 'open') AS open_reports
    FROM market_short s`;

const FEED_PAGE = 10;

function encodeCursor(listedAt: Date, id: string): string {
  return Buffer.from(`${listedAt.toISOString()}|${id}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string | undefined): { at: string; id: string } | null {
  if (!cursor) return null;
  const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (!at || !id || Number.isNaN(Date.parse(at)) || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw new BadRequestException('That page cursor is not valid.');
  }
  return { at, id };
}

function toPlatform(row: MarketShortRow): PlatformShortDto {
  return {
    id: row.id,
    caption: row.caption,
    sellerName: row.seller_name,
    sellerTenantId: row.seller_tenant_id,
    courseTitle: row.course_title,
    durationSeconds: row.duration_seconds,
    width: row.width,
    height: row.height,
    status: row.status,
    reviewNote: row.review_note,
    submittedAt: row.submitted_at.toISOString(),
    submittedByLabel: row.submitted_by_label,
    decidedAt: row.decided_at?.toISOString() ?? null,
    decidedByLabel: row.decided_by_label,
    openReports: Number(row.open_reports),
    viewCount: Number(row.view_count),
  };
}

/**
 * Shorts beyond the creator (S4-API-27, ADR-0024): the platform's review of
 * what creators submit, the public feed of what it approved, playback signed
 * per request, and learners' reports. All of it reads and writes the public
 * copy in the open tenant; a decision is mirrored into the creator's own
 * short so their studio says where it stands.
 */
@Injectable()
export class ShortsMarketService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
    private readonly video: VideoProvider,
    private readonly files: FileStore,
  ) {}

  // ------------------------------------------------------------ the platform

  async queue(status: (typeof MARKET_SHORT_STATUSES)[number] = 'pending'): Promise<PlatformShortDto[]> {
    const { tenantId } = await this.open.ids();
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<MarketShortRow>(
        `${PLATFORM_SELECT} WHERE s.status = $1
          ORDER BY ${status === 'pending' ? 's.submitted_at ASC' : 's.updated_at DESC'}, s.id LIMIT 200`,
        [status],
      );
      return rows.map(toPlatform);
    });
  }

  /** A reviewer watches any short, whatever its state: that is what reviewing is. */
  async reviewPlayback(id: string): Promise<ShortPlaybackDto> {
    const { tenantId } = await this.open.ids();
    const row = await this.db.withTenant(tenantId, (client) => this.row(client, id));
    return this.sign(row.playback_id);
  }

  async approve(id: string): Promise<PlatformShortDto> {
    return this.decide(id, 'listed', null, ['pending']);
  }

  async reject(id: string, reason: string): Promise<PlatformShortDto> {
    return this.decide(id, 'rejected', reason.trim(), ['pending']);
  }

  /** Off the feed - from review or from the feed - with the reason, and its open reports closed. */
  async delist(id: string, reason: string): Promise<PlatformShortDto> {
    return this.decide(id, 'delisted', reason.trim(), ['pending', 'listed']);
  }

  private async decide(
    id: string,
    to: 'listed' | 'rejected' | 'delisted',
    note: string | null,
    from: string[],
  ): Promise<PlatformShortDto> {
    const label = requireLabel();
    const open = await this.open.ids();
    const row = await this.db.mutateAsTenant(asTenant(open.tenantId, label), async (client, audit) => {
      const before = await this.row(client, id, true);
      if (!from.includes(before.status)) {
        throw new ConflictException(`This short is ${before.status}; it cannot be ${to} from there.`);
      }
      if (to === 'listed') {
        const suspended = await client.query('SELECT 1 FROM market_creator_suspension WHERE seller_tenant_id = $1', [
          before.seller_tenant_id,
        ]);
        if (suspended.rows.length) throw new ConflictException('This creator is suspended; their shorts stay off the feed.');
      }
      await client.query(
        `UPDATE market_short
            SET status = $2, review_note = $3, decided_at = now(), decided_by_label = $4,
                listed_at = CASE WHEN $2 = 'listed' THEN now() ELSE listed_at END
          WHERE id = $1`,
        [id, to, note, label],
      );
      if (to === 'delisted') {
        await client.query(
          `UPDATE market_short_report SET status = 'actioned', decided_at = now(), decided_by_label = $2
            WHERE short_id = $1 AND status = 'open'`,
          [id, label],
        );
      }
      audit({
        action: `market_short.${to === 'listed' ? 'approved' : to}`,
        entityType: 'market_short',
        entityId: id,
        branchId: open.branchId,
        summary: `Short "${before.caption.slice(0, 80)}" from ${before.seller_name} ${to === 'listed' ? 'approved for the feed' : to}`,
        before: { status: before.status },
        after: { status: to, ...(note ? { reason: note } : {}) },
      });
      return before;
    });

    // The creator's studio says where it stands, in their own audit trail.
    await this.db.mutateAsTenant(
      { tenantId: row.seller_tenant_id, actorLabel: `Realtime Schools review: ${label}`, requestId: currentRequestId() },
      async (client, audit) => {
        const { rows } = await client.query<{ branch_id: string }>(
          `UPDATE creator_short SET status = $2, review_note = $3, decided_at = now()
            WHERE id = $1 RETURNING branch_id`,
          [row.seller_short_id, to, note],
        );
        if (rows[0]) {
          audit({
            action: `short.${to === 'listed' ? 'approved' : to}`,
            entityType: 'creator_short',
            entityId: row.seller_short_id,
            branchId: rows[0].branch_id,
            summary: `Short "${row.caption.slice(0, 80)}" ${to === 'listed' ? 'approved: it is on the feed' : to}`,
            after: { status: to, ...(note ? { reason: note } : {}) },
          });
        }
      },
    );
    const { tenantId } = await this.open.ids();
    return toPlatform(await this.db.withTenant(tenantId, (client) => this.row(client, id)));
  }

  // -------------------------------------------------------------- the public

  async feed(cursor?: string): Promise<FeedPageDto> {
    const after = decodeCursor(cursor);
    const { tenantId } = await this.open.ids();
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        caption: string;
        duration_seconds: number;
        width: number;
        height: number;
        listed_at: Date;
        seller_name: string;
        seller_slug: string | null;
        photo_key: string | null;
        photo_updated_at: Date | null;
        course_slug: string | null;
        course_title: string | null;
        price_paise: string | null;
        gst_rate_bp: number | null;
        thumbnail_seconds: string;
        cover_updated_at: Date | null;
        playback_id: string;
        like_count: string;
      }>(
        `SELECT s.id, s.caption, s.duration_seconds, s.width, s.height, s.listed_at, s.seller_name,
                s.thumbnail_seconds, s.cover_updated_at, s.playback_id,
                (SELECT e.seller_slug FROM network_catalogue_entry e
                  WHERE e.seller_tenant_id = s.seller_tenant_id AND e.status = 'listed' LIMIT 1) AS seller_slug,
                p.photo_key, p.photo_updated_at,
                c.slug AS course_slug, c.title AS course_title, c.price_paise, c.gst_rate_bp,
                (SELECT count(*) FROM market_short_like l WHERE l.short_id = s.id) AS like_count
           FROM market_short s
           LEFT JOIN market_seller_profile p ON p.seller_tenant_id = s.seller_tenant_id
           LEFT JOIN LATERAL (
             SELECT e.slug, e.title, e.price_paise, e.gst_rate_bp FROM network_catalogue_entry e
              WHERE e.seller_tenant_id = s.seller_tenant_id AND e.seller_course_id = s.seller_course_id
                AND e.status = 'listed' LIMIT 1) c ON true
          WHERE s.status = 'listed'
            AND ($1::timestamptz IS NULL OR (s.listed_at, s.id) < ($1::timestamptz, $2::uuid))
          ORDER BY s.listed_at DESC, s.id DESC
          LIMIT ${FEED_PAGE + 1}`,
        [after?.at ?? null, after?.id ?? null],
      );
      return rows;
    });
    const page = rows.slice(0, FEED_PAGE);
    const last = page.at(-1);
    return {
      items: page.map(
        (r): FeedShortDto => ({
          id: r.id,
          caption: r.caption,
          durationSeconds: r.duration_seconds,
          width: r.width,
          height: r.height,
          seller: {
            name: r.seller_name,
            slug: r.seller_slug,
            photoVersion: r.seller_slug && r.photo_key ? (r.photo_updated_at?.toISOString() ?? 'current') : null,
          },
          course:
            r.course_slug && r.course_title && r.price_paise !== null
              ? {
                  slug: r.course_slug,
                  title: r.course_title,
                  totalPaise: saleAmounts({
                    unitPricePaise: Number(r.price_paise),
                    seats: 1,
                    gstRateBp: r.gst_rate_bp ?? 0,
                    creatorShareBp: 0,
                  }).totalPaise,
                }
              : null,
          listedAt: r.listed_at.toISOString(),
          thumbnailVersion: thumbnailVersion(r),
          likeCount: Number(r.like_count),
        }),
      ),
      nextCursor: rows.length > FEED_PAGE && last ? encodeCursor(last.listed_at, last.id) : null,
    };
  }

  /** A token for one listed short. A short taken off the feed stops playing with the next token. */
  async playback(id: string): Promise<ShortPlaybackDto> {
    const { tenantId } = await this.open.ids();
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ playback_id: string }>(
        "SELECT playback_id FROM market_short WHERE id = $1 AND status = 'listed'",
        [id],
      );
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such short.');
    return this.sign(row.playback_id);
  }

  /** The thumbnail of a listed short, for anybody. */
  async publicThumbnail(id: string): Promise<Thumbnail> {
    return this.thumbnailWhere(id, true);
  }

  /** The thumbnail of any short, for a reviewer. */
  async reviewThumbnail(id: string): Promise<Thumbnail> {
    return this.thumbnailWhere(id, false);
  }

  private async thumbnailWhere(id: string, listedOnly: boolean): Promise<Thumbnail> {
    const { tenantId } = await this.open.ids();
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        seller_tenant_id: string;
        cover_key: string | null;
        playback_id: string;
        thumbnail_seconds: string;
      }>(
        `SELECT seller_tenant_id, cover_key, playback_id, thumbnail_seconds FROM market_short
          WHERE id = $1 ${listedOnly ? "AND status = 'listed'" : ''}`,
        [id],
      );
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such short.');
    return thumbnailOf(this.files, this.video, {
      ownerTenantId: row.seller_tenant_id,
      coverKey: row.cover_key,
      playbackId: row.playback_id,
      seconds: Number(row.thumbnail_seconds),
    });
  }

  /** An adult reports a listed short. One open report per person per short. */
  async report(userId: string, id: string, body: ReportShortDto): Promise<ShortReportReceivedDto> {
    if (!userId) throw new UnauthorizedException('Sign-in required.');
    const open = await this.open.ids();
    return this.db.mutateAsTenant(
      { tenantId: open.tenantId, actorLabel: currentContext()?.actorLabel ?? 'A learner', requestId: currentRequestId() },
      async (client, audit) => {
        const listed = await client.query<{ caption: string }>(
          "SELECT caption FROM market_short WHERE id = $1 AND status = 'listed'",
          [id],
        );
        if (!listed.rows[0]) throw new NotFoundException('No such short.');
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO market_short_report (tenant_id, branch_id, short_id, reporter_user_id, reason, details)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)
           ON CONFLICT (tenant_id, short_id, reporter_user_id) WHERE status = 'open' DO NOTHING
           RETURNING id`,
          [open.branchId, id, userId, body.reason, body.details?.trim() || null],
        );
        if (!rows[0]) throw new ConflictException('You have already reported this short; the platform is looking at it.');
        audit({
          action: 'market_short.reported',
          entityType: 'market_short',
          entityId: id,
          branchId: open.branchId,
          summary: `Short "${listed.rows[0].caption.slice(0, 80)}" reported: ${body.reason}`,
          after: { reason: body.reason },
        });
        return { id: rows[0].id };
      },
    );
  }

  // ---------------------------------------------------------------- likes

  /**
   * An adult likes a listed short, or stops liking it (S4-API-36). Setting
   * what is already so writes nothing - no row, no audit - so a replayed tap
   * is safe. Clearing works on a short that has since left the feed, so a
   * like never gets stuck.
   */
  async setLike(userId: string, id: string, like: boolean): Promise<ShortLikeDto> {
    if (!userId) throw new UnauthorizedException('Sign-in required.');
    const open = await this.open.ids();
    // Read first, outside any write: what is already so is answered without
    // a transaction, because a mutation that records nothing is refused.
    const now = await this.db.withTenant(open.tenantId, (client) => this.likeState(client, id, userId));
    if (!now.status || (like && now.status !== 'listed')) throw new NotFoundException('No such short.');
    if (now.liked === like) return { liked: like, likeCount: now.count };
    try {
      return await this.db.mutateAsTenant(
        { tenantId: open.tenantId, actorLabel: currentContext()?.actorLabel ?? 'A learner', requestId: currentRequestId() },
        async (client, audit) => {
          const changed = like
            ? await client.query(
                `INSERT INTO market_short_like (tenant_id, branch_id, short_id, user_id)
                 VALUES (app_current_tenant_id(), $1, $2, $3)
                 ON CONFLICT DO NOTHING`,
                [open.branchId, id, userId],
              )
            : await client.query('DELETE FROM market_short_like WHERE short_id = $1 AND user_id = $2', [id, userId]);
          // Another tap got there between the read and this write.
          if ((changed.rowCount ?? 0) === 0) throw new LikeUnchanged();
          audit({
            action: like ? 'market_short.liked' : 'market_short.unliked',
            entityType: 'market_short',
            entityId: id,
            branchId: open.branchId,
            summary: `Short "${now.caption.slice(0, 80)}" ${like ? 'liked' : 'no longer liked'}`,
          });
          const after = await this.likeState(client, id, userId);
          return { liked: like, likeCount: after.count };
        },
      );
    } catch (error) {
      if (!(error instanceof LikeUnchanged)) throw error;
      const after = await this.db.withTenant(open.tenantId, (client) => this.likeState(client, id, userId));
      return { liked: after.liked, likeCount: after.count };
    }
  }

  private async likeState(
    client: PoolClient,
    id: string,
    userId: string,
  ): Promise<{ status: string | null; caption: string; liked: boolean; count: number }> {
    const { rows } = await client.query<{ status: string; caption: string; liked: boolean; n: string }>(
      `SELECT s.status, s.caption,
              EXISTS (SELECT 1 FROM market_short_like l WHERE l.short_id = s.id AND l.user_id = $2) AS liked,
              (SELECT count(*) FROM market_short_like l WHERE l.short_id = s.id) AS n
         FROM market_short s WHERE s.id = $1`,
      [id, userId],
    );
    const r = rows[0];
    return r ? { status: r.status, caption: r.caption, liked: r.liked, count: Number(r.n) } : { status: null, caption: '', liked: false, count: 0 };
  }

  /** Which of [ids] this account likes: the feed is public, so it asks for the page on screen. */
  async liked(userId: string, ids: string[]): Promise<ShortsLikedDto> {
    if (!userId) throw new UnauthorizedException('Sign-in required.');
    if (ids.length === 0) return { liked: [] };
    const { tenantId } = await this.open.ids();
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ short_id: string }>(
        'SELECT short_id FROM market_short_like WHERE user_id = $1 AND short_id = ANY($2::uuid[])',
        [userId, ids],
      );
      return rows;
    });
    return { liked: rows.map((r) => r.short_id) };
  }

  // --------------------------------------------------------------- helpers

  private async sign(playbackId: string): Promise<ShortPlaybackDto> {
    try {
      const signed = await this.video.signPlayback(playbackId, playbackTtlSeconds());
      return { url: signed.url, expiresAt: signed.expiresAt.toISOString() };
    } catch (error) {
      throw videoUnavailable(error);
    }
  }

  private async row(client: PoolClient, id: string, lock = false): Promise<MarketShortRow> {
    const { rows } = await client.query<MarketShortRow>(`${PLATFORM_SELECT} WHERE s.id = $1${lock ? ' FOR UPDATE OF s' : ''}`, [id]);
    if (!rows[0]) throw new NotFoundException('No such short.');
    return rows[0];
  }
}

/** A like raced another tap and there was nothing left to change. */
class LikeUnchanged extends Error {}

function requireLabel(): string {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context.actorLabel ?? 'Realtime Schools';
}

function asTenant(tenantId: string, label: string): RequestContext {
  return { tenantId, actorLabel: label, requestId: currentRequestId() };
}
