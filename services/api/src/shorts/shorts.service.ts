import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { LessonVideoService } from '../learning/lesson-video.service';
import { LibraryService } from '../learning/library.service';
import { currentRequestId } from '../observability/request-context';
import { OpenTenant } from '../open/open-tenant';
import type { CreateShortDto, CreatorShortDto, ShortProblem, ShortState, ShortUploadDto, UpdateShortDto } from './shorts.dto';
import { SHORT_MAX_SECONDS } from './shorts.dto';

interface ShortRow {
  id: string;
  branch_id: string;
  content_item_id: string;
  caption: string;
  course_id: string | null;
  course_title: string | null;
  status: 'draft' | 'in_review' | 'listed' | 'rejected' | 'withdrawn' | 'delisted';
  review_note: string | null;
  submitted_at: Date | null;
  created_at: Date;
  duration_seconds: number | null;
  video_status: string | null;
  playback_id: string | null;
  width: number | null;
  height: number | null;
}

const SELECT_SHORT = `
  SELECT s.id, s.branch_id, s.content_item_id, s.caption, s.course_id, c.title AS course_title,
         s.status, s.review_note, s.submitted_at, s.created_at, ci.duration_seconds,
         v.status AS video_status, v.playback_id, v.width, v.height
    FROM creator_short s
    JOIN content_item ci ON ci.id = s.content_item_id
    LEFT JOIN content_video v ON v.content_item_id = s.content_item_id
    LEFT JOIN course c ON c.id = s.course_id`;

/** Why a video that is ready still cannot be a short, or null when it can. */
export function shortProblem(row: Pick<ShortRow, 'video_status' | 'width' | 'height' | 'duration_seconds'>): ShortProblem | null {
  if (row.video_status === 'errored') return 'video_failed';
  if (row.video_status !== 'ready') return null;
  if (row.width === null || row.height === null || row.height <= row.width) return 'not_vertical';
  if (row.duration_seconds === null || row.duration_seconds > SHORT_MAX_SECONDS) return 'too_long';
  return null;
}

/** Where a short stands, from its own status and its video's. */
export function shortState(row: Pick<ShortRow, 'status' | 'video_status' | 'width' | 'height' | 'duration_seconds'>): ShortState {
  switch (row.status) {
    case 'in_review':
      return 'in_review';
    case 'listed':
      return 'live';
    case 'rejected':
    case 'withdrawn':
    case 'delisted':
      return row.status;
    default:
      break;
  }
  if (!row.video_status || row.video_status === 'awaiting_upload') return 'awaiting_upload';
  if (row.video_status === 'processing') return 'processing';
  return shortProblem(row) ? 'needs_fixing' : 'ready';
}

function toDto(row: ShortRow): CreatorShortDto {
  return {
    id: row.id,
    caption: row.caption,
    courseId: row.course_id,
    courseTitle: row.course_title,
    state: shortState(row),
    problem: row.status === 'draft' ? shortProblem(row) : null,
    reviewNote: row.review_note,
    durationSeconds: row.duration_seconds,
    width: row.width,
    height: row.height,
    submittedAt: row.submitted_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
  };
}

/** What may change while a short is not in front of a reviewer or on the feed. */
const EDITABLE = new Set(['draft', 'rejected', 'withdrawn']);

const PROBLEM_WORDS: Record<ShortProblem, string> = {
  not_vertical: 'A short must be vertical - taller than it is wide. Record it holding the phone upright.',
  too_long: `A short is at most ${SHORT_MAX_SECONDS} seconds. Trim it and upload again.`,
  video_failed: 'The video could not be processed. Upload it again.',
};

/**
 * A creator's shorts (S4-API-26, ADR-0024): free vertical clips of at most
 * two minutes, each a library video so the bytes travel the lesson pipeline
 * unchanged. Submitting checks the clip against what the provider measured
 * and writes the public copy into the open tenant for review (S4-API-27).
 */
@Injectable()
export class ShortsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly library: LibraryService,
    private readonly videos: LessonVideoService,
    private readonly open: OpenTenant,
  ) {}

  async list(): Promise<CreatorShortDto[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<ShortRow>(`${SELECT_SHORT} ORDER BY s.created_at DESC, s.id DESC LIMIT 200`);
      return rows.map(toDto);
    });
  }

  async get(id: string): Promise<CreatorShortDto> {
    return toDto(await this.db.withCurrentTenant((client) => this.row(client, id)));
  }

  /**
   * A new short: the library video it plays from, then the short beside it.
   * Then the creator asks for an upload URL and sends the clip.
   */
  async create(body: CreateShortDto): Promise<CreatorShortDto> {
    const { tenantId, userId } = caller();
    const caption = body.caption.trim();
    if (!caption) throw new BadRequestException('A short needs a caption.');
    if (body.courseId) await this.ownCourse(body.courseId);

    const item = await this.library.create(tenantId, userId, {
      kind: 'video',
      title: caption.slice(0, 300),
      durationSeconds: body.durationSeconds,
    } as Parameters<LibraryService['create']>[2]);

    const id = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string; branch_id: string }>(
        `INSERT INTO creator_short (tenant_id, branch_id, content_item_id, caption, course_id, created_by_user_id)
         SELECT $1, b.id, $2, $3, $4, $5
           FROM branch b WHERE b.tenant_id = $1 ORDER BY b.id LIMIT 1
         RETURNING id, branch_id`,
        [tenantId, item.id, caption, body.courseId ?? null, userId],
      );
      const created = rows[0];
      if (!created) throw new NotFoundException('This account has no studio to keep a short in.');
      audit({
        action: 'short.created',
        entityType: 'creator_short',
        entityId: created.id,
        branchId: created.branch_id,
        summary: `Short "${caption.slice(0, 80)}" created`,
        after: { caption, courseId: body.courseId ?? null, contentItemId: item.id },
      });
      return created.id;
    });
    return this.get(id);
  }

  /** A one-time upload URL for the clip. A short in review or on the feed is withdrawn first. */
  async upload(id: string, corsOrigin: string): Promise<ShortUploadDto> {
    const { tenantId, userId } = caller();
    const row = await this.db.withCurrentTenant((client) => this.row(client, id));
    if (!EDITABLE.has(row.status)) {
      throw new ConflictException('Withdraw the short before replacing its video.');
    }
    const upload = await this.videos.createUpload(tenantId, userId, row.content_item_id, corsOrigin);
    return { shortId: id, uploadUrl: upload.uploadUrl, expiresAt: upload.expiresAt };
  }

  async update(id: string, body: UpdateShortDto): Promise<CreatorShortDto> {
    if (body.caption === undefined && body.courseId === undefined) {
      throw new UnprocessableEntityException('Nothing to change: send caption or courseId.');
    }
    if (body.caption !== undefined && !body.caption.trim()) throw new BadRequestException('A short needs a caption.');
    if (body.courseId) await this.ownCourse(body.courseId);
    await this.db.mutate(async (client, audit) => {
      const row = await this.row(client, id, true);
      if (!EDITABLE.has(row.status)) {
        throw new ConflictException('Withdraw the short before changing it.');
      }
      const caption = body.caption?.trim();
      await client.query(
        `UPDATE creator_short
            SET caption = COALESCE($2, caption),
                course_id = CASE WHEN $3::boolean THEN $4::uuid ELSE course_id END
          WHERE id = $1`,
        [id, caption ?? null, body.courseId !== undefined, body.courseId ?? null],
      );
      audit({
        action: 'short.updated',
        entityType: 'creator_short',
        entityId: id,
        branchId: row.branch_id,
        summary: `Short "${(caption ?? row.caption).slice(0, 80)}" changed`,
        before: { caption: row.caption, courseId: row.course_id },
        after: { caption: caption ?? row.caption, courseId: body.courseId === undefined ? row.course_id : body.courseId },
      });
    });
    return this.get(id);
  }

  /**
   * Sends a short for review. It must be ready and qualify by the provider's
   * own measurement: vertical, at most two minutes. The public copy is written
   * into the open tenant as pending; nothing is on the feed until a platform
   * operator approves it.
   */
  async submit(id: string): Promise<CreatorShortDto> {
    const { tenantId } = caller();
    const open = await this.open.ids();
    const suspended = await this.db.withTenant(open.tenantId, async (client) => {
      const { rows } = await client.query('SELECT 1 FROM market_creator_suspension WHERE seller_tenant_id = $1', [tenantId]);
      return rows.length > 0;
    });
    if (suspended) throw new ConflictException('Your account is suspended from the marketplace; shorts cannot be sent.');
    const row = await this.db.mutate(async (client, audit) => {
      const r = await this.row(client, id, true);
      if (!EDITABLE.has(r.status)) {
        throw new ConflictException(r.status === 'in_review' ? 'This short is already in review.' : 'This short is already on the feed.');
      }
      if (r.video_status !== 'ready' || !r.playback_id) {
        if (r.video_status === 'errored') throw new UnprocessableEntityException(PROBLEM_WORDS.video_failed);
        throw new UnprocessableEntityException('Upload the clip and wait until it is processed before submitting.');
      }
      const problem = shortProblem(r);
      if (problem) throw new UnprocessableEntityException(PROBLEM_WORDS[problem]);

      await client.query(
        `UPDATE creator_short SET status = 'in_review', submitted_at = now(), review_note = NULL, decided_at = NULL
          WHERE id = $1`,
        [id],
      );
      audit({
        action: 'short.submitted',
        entityType: 'creator_short',
        entityId: id,
        branchId: r.branch_id,
        summary: `Short "${r.caption.slice(0, 80)}" sent for review`,
        before: { status: r.status },
        after: { status: 'in_review', durationSeconds: r.duration_seconds, width: r.width, height: r.height },
      });
      return r;
    });

    const sellerName = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ display_name: string }>('SELECT display_name FROM creator_profile');
      return rows[0]?.display_name ?? 'A teacher';
    });
    const by = currentContext()?.actorLabel ?? sellerName;
    await this.db.mutateAsTenant(
      { tenantId: open.tenantId, actorLabel: `${by}, ${sellerName}`, requestId: currentRequestId() },
      async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO market_short
             (tenant_id, branch_id, seller_tenant_id, seller_short_id, seller_name, seller_course_id, caption,
              playback_id, duration_seconds, width, height, status, submitted_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending', $11)
           ON CONFLICT (tenant_id, seller_tenant_id, seller_short_id) DO UPDATE
              SET seller_name = EXCLUDED.seller_name, seller_course_id = EXCLUDED.seller_course_id,
                  caption = EXCLUDED.caption, playback_id = EXCLUDED.playback_id,
                  duration_seconds = EXCLUDED.duration_seconds, width = EXCLUDED.width, height = EXCLUDED.height,
                  status = 'pending', review_note = NULL, submitted_at = now(),
                  submitted_by_label = EXCLUDED.submitted_by_label, decided_at = NULL, decided_by_label = NULL,
                  listed_at = NULL
           RETURNING id`,
          [
            open.branchId,
            tenantId,
            id,
            sellerName,
            row.course_id,
            row.caption,
            row.playback_id,
            row.duration_seconds,
            row.width,
            row.height,
            by,
          ],
        );
        audit({
          action: 'market_short.submitted',
          entityType: 'market_short',
          entityId: rows[0]?.id,
          branchId: open.branchId,
          summary: `Short "${row.caption.slice(0, 80)}" from ${sellerName}, for review`,
          after: { sellerTenantId: tenantId, durationSeconds: row.duration_seconds },
        });
      },
    );
    return this.get(id);
  }

  /** Takes a short out of review or off the feed. It can be changed and sent again. */
  async withdraw(id: string): Promise<CreatorShortDto> {
    const { tenantId } = caller();
    const row = await this.db.mutate(async (client, audit) => {
      const r = await this.row(client, id, true);
      if (r.status !== 'in_review' && r.status !== 'listed') {
        throw new ConflictException('Only a short in review or on the feed can be withdrawn.');
      }
      await client.query("UPDATE creator_short SET status = 'withdrawn' WHERE id = $1", [id]);
      audit({
        action: 'short.withdrawn',
        entityType: 'creator_short',
        entityId: id,
        branchId: r.branch_id,
        summary: `Short "${r.caption.slice(0, 80)}" withdrawn`,
        before: { status: r.status },
        after: { status: 'withdrawn' },
      });
      return r;
    });
    const open = await this.open.ids();
    await this.db.mutateAsTenant(
      { tenantId: open.tenantId, actorLabel: currentContext()?.actorLabel ?? 'The creator', requestId: currentRequestId() },
      async (client, audit) => {
        const { rows } = await client.query<{ id: string }>(
          `UPDATE market_short SET status = 'withdrawn'
            WHERE seller_tenant_id = $1 AND seller_short_id = $2 AND status IN ('pending', 'listed')
            RETURNING id`,
          [tenantId, id],
        );
        if (rows[0]) {
          audit({
            action: 'market_short.withdrawn',
            entityType: 'market_short',
            entityId: rows[0].id,
            branchId: open.branchId,
            summary: `Short "${row.caption.slice(0, 80)}" withdrawn by its creator`,
            after: { status: 'withdrawn' },
          });
        }
      },
    );
    return this.get(id);
  }

  private async row(client: PoolClient, id: string, lock = false): Promise<ShortRow> {
    const { rows } = await client.query<ShortRow>(`${SELECT_SHORT} WHERE s.id = $1${lock ? ' FOR UPDATE OF s' : ''}`, [id]);
    const row = rows[0];
    if (!row) throw new NotFoundException('No such short.');
    return row;
  }

  /** A course of this creator's own; another tenant's is not found, by row level security. */
  private async ownCourse(courseId: string): Promise<void> {
    const found = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query('SELECT 1 FROM course WHERE id = $1', [courseId]);
      return rows.length > 0;
    });
    if (!found) throw new NotFoundException('No such course of yours.');
  }
}

function caller(): { tenantId: string; userId: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: context.userId };
}
