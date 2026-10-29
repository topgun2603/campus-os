import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { CourseAssignmentForLearner, CourseQuizForLearner, CourseQuizResult, PlaybackGrant, SubmitCourseQuizAttempt, TextLesson } from '../learning/learning.dto';
import type { AttemptPlace } from '../learning/quizzes.service';
import { QuizzesService } from '../learning/quizzes.service';
import type { HandIn, SubmissionPlace } from '../learning/assignments.service';
import { AssignmentsService } from '../learning/assignments.service';
import { orientationOf } from '../learning/learning.dto';
import { LessonMedia, LibraryService } from '../learning/library.service';
import { OpenTenant } from '../open/open-tenant';
import type {
  NetworkCourseLessons,
  NetworkLesson,
  NetworkLessonProgress,
  NetworkProgressResult,
  NetworkProgressSync,
} from './network.dto';
import { NetworkStoreService, type PurchaseRow } from './network-store.service';

/** One lesson of the seller's course, read under the buyer's live seat. */
export interface SellerLesson extends LessonMedia {
  content_item_id: string;
  position: number;
  section_title: string | null;
  is_required: boolean;
  locked_until_previous_complete: boolean;
  title: string;
  description: string | null;
  kind: NetworkLesson['kind'];
  video_width?: number | null;
  video_height?: number | null;
}

interface ProgressRow {
  seller_content_item_id: string;
  furthest_position_ms: string;
  watched_ms: string;
  first_opened_at: Date;
  completed_at: Date | null;
}

/**
 * A network buyer plays what they bought (S3-API-52, ADR-0014).
 *
 * THE SEAT IS FOUND FROM THE BUYER'S SIDE AND PROVEN ON THE SELLER'S.
 *
 * The learner names one of their own purchases. It is read in the open tenant,
 * filtered to their user id, and brought up to date with the seller's order
 * (so a refund at the seller is a refund here before anything plays). Only a
 * paid purchase goes further. Then one read in the seller's tenant - its id
 * taken from that purchase row, which we wrote, never from the client - finds
 * the live course_entitlement held by the buyer's number for that very order,
 * and the course's lessons through it. No seat, no lessons. That read is
 * ordinary row level security scoped to the seller, the same shape as the
 * checkout and the reconciliation (ADR-0014): no policy matches another
 * tenant's row and no definer function is involved.
 *
 * It does not ask whether the seller is still open or the course still listed.
 * Owner decision C8 is that buyers keep access when the seller leaves or
 * withdraws the course, and a network seat is revoked only by its order's
 * refund (0095). The seller's rows are read by tenant id, which does not
 * depend on the seller being active.
 *
 * NOTHING IS WRITTEN AT THE SELLER (C6). Progress is the open tenant's
 * network_lesson_progress, and the course share watched is recomputed onto the
 * buyer's network_purchase in the same transaction - which is what the refund
 * promise (C7, S3-API-51) reads. A grant is issued to the buyer's number, not
 * their account, so even a grant read out of a log names nobody.
 */
@Injectable()
export class NetworkPlaybackService {
  private readonly logger = new Logger(NetworkPlaybackService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
    private readonly store: NetworkStoreService,
    private readonly library: LibraryService,
    private readonly quizzes: QuizzesService,
    private readonly assignments: AssignmentsService,
  ) {}

  async lessons(userId: string, purchaseId: string): Promise<NetworkCourseLessons> {
    const purchase = await this.held(userId, purchaseId);
    const lessons = await this.seat(purchase);
    const progress = await this.progress(purchase.id);
    return {
      purchaseId: purchase.id,
      courseTitle: purchase.course_title,
      sellerName: purchase.seller_name,
      watchedBp: purchase.watched_bp,
      lessons: lessons.map((lesson) => toLesson(lesson, progress.get(lesson.content_item_id))),
    };
  }

  async play(userId: string, purchaseId: string, contentItemId: string): Promise<PlaybackGrant> {
    const purchase = await this.held(userId, purchaseId);
    const lesson = (await this.seat(purchase)).find((l) => l.content_item_id === contentItemId);
    if (!lesson || !hasMedia(lesson)) throw new NotFoundException('That lesson has no media to play.');
    // The seller's media under the seller's tenant id; the grant names the
    // buyer's number, which is all the seller would ever see of them.
    return this.library.mintGrant(purchase.seller_tenant_id, contentItemId, purchase.buyer_ref, lesson);
  }

  /**
   * A quiz of a course this learner bought (S4-API-32): the seller's
   * questions without the key, and this learner's attempts, which are kept
   * here in the open tenant beside their progress.
   */
  async quiz(userId: string, purchaseId: string, contentItemId: string): Promise<CourseQuizForLearner> {
    const { def, place } = await this.quizPlace(userId, purchaseId, contentItemId);
    return this.quizzes.viewAt(place, def);
  }

  /**
   * Hands in an attempt at the seller's quiz, marked against the seller's
   * key. The first pass finishes the lesson, as watching a film to the end
   * does, through the same progress record.
   */
  async submitQuiz(userId: string, purchaseId: string, contentItemId: string, body: SubmitCourseQuizAttempt): Promise<CourseQuizResult> {
    const { def, place } = await this.quizPlace(userId, purchaseId, contentItemId);
    const { firstPass, ...result } = await this.quizzes.submitAt(place, def, body);
    if (firstPass) {
      await this.record(userId, purchaseId, {
        packets: [
          { contentItemId, completed: true, clientTs: new Date().toISOString(), idempotencyKey: `quiz-pass:${result.attemptId}` },
        ],
      });
    }
    return result;
  }

  /**
   * An assignment of a course this learner bought (S4-API-33): the seller's
   * brief, and this learner's rounds, kept here in the open tenant; the
   * seller sees them by the order's buyer reference alone.
   */
  async assignment(userId: string, purchaseId: string, contentItemId: string): Promise<CourseAssignmentForLearner> {
    const { purchase, def, place } = await this.assignmentPlace(userId, purchaseId, contentItemId);
    return this.assignments.viewAt(place, def, purchase.seller_tenant_id);
  }

  async handInAssignment(userId: string, purchaseId: string, contentItemId: string, input: HandIn): Promise<CourseAssignmentForLearner> {
    const { purchase, def, place } = await this.assignmentPlace(userId, purchaseId, contentItemId);
    await this.assignments.handInAt(place, def, input);
    return this.assignments.viewAt(place, def, purchase.seller_tenant_id);
  }

  private async assignmentPlace(userId: string, purchaseId: string, contentItemId: string) {
    const purchase = await this.held(userId, purchaseId);
    const lesson = (await this.seat(purchase)).find((l) => l.content_item_id === contentItemId);
    if (!lesson || lesson.kind !== 'assignment') throw new NotFoundException('That lesson is not an assignment in this course.');
    const def = await this.assignments.definition(purchase.seller_tenant_id, contentItemId);
    const { tenantId } = await this.open.ids();
    const place: SubmissionPlace = {
      tenantId,
      learnerId: userId,
      assignmentId: contentItemId,
      purchase: { id: purchase.id, sellerTenantId: purchase.seller_tenant_id, buyerRef: purchase.buyer_ref },
    };
    return { purchase, def, place };
  }

  private async quizPlace(userId: string, purchaseId: string, contentItemId: string) {
    const purchase = await this.held(userId, purchaseId);
    const lesson = (await this.seat(purchase)).find((l) => l.content_item_id === contentItemId);
    if (!lesson || lesson.kind !== 'quiz') throw new NotFoundException('That lesson is not a quiz in this course.');
    const def = await this.quizzes.definition(purchase.seller_tenant_id, contentItemId);
    const { tenantId } = await this.open.ids();
    const place: AttemptPlace = {
      tenantId,
      learnerId: userId,
      quizId: contentItemId,
      purchase: { id: purchase.id, sellerTenantId: purchase.seller_tenant_id },
    };
    return { purchase, def, place };
  }

  /**
   * A text lesson of a course this learner bought (S4-API-31): its body, and
   * links to its pictures, read under the seller's tenant id; the links name
   * the buyer's number, as a playback grant does.
   */
  async text(userId: string, purchaseId: string, contentItemId: string): Promise<TextLesson> {
    const purchase = await this.held(userId, purchaseId);
    const lesson = (await this.seat(purchase)).find((l) => l.content_item_id === contentItemId);
    if (!lesson || lesson.kind !== 'text') throw new NotFoundException('That lesson is not a text lesson in this course.');
    return this.library.textOf(purchase.seller_tenant_id, contentItemId, purchase.buyer_ref);
  }

  /**
   * A queue of watch progress from a device that may have been offline.
   *
   * Replays are safe as in the school's own sync: one row per purchase per
   * lesson, high-water marks that never rewind, finished stays finished. A
   * packet for a lesson no longer in the course is dropped rather than
   * refused - the seller may have changed the playlist while the phone was
   * offline, and refusing would wedge the queue on a packet no retry can fix.
   */
  async record(
    userId: string,
    purchaseId: string,
    body: NetworkProgressSync,
  ): Promise<NetworkProgressResult> {
    const seen = new Set<string>();
    for (const packet of body.packets) {
      if (seen.has(packet.contentItemId)) {
        throw new BadRequestException('The same lesson appears twice in one batch.');
      }
      seen.add(packet.contentItemId);
    }

    const purchase = await this.held(userId, purchaseId);
    const lessons = await this.seat(purchase);
    const byId = new Map(lessons.map((l) => [l.content_item_id, l]));
    const accepted = body.packets.filter((p) => byId.has(p.contentItemId));
    const { branchId } = await this.open.ids();

    return this.db.mutate(async (client, audit) => {
      const records: NetworkLessonProgress[] = [];
      for (const packet of accepted) {
        const lesson = byId.get(packet.contentItemId)!;
        const durationMs = lesson.duration_seconds === null ? null : lesson.duration_seconds * 1000;
        const { rows } = await client.query<ProgressRow>(
          `INSERT INTO network_lesson_progress AS p
             (tenant_id, branch_id, user_id, purchase_id, seller_content_item_id, duration_ms,
              furthest_position_ms, watched_ms, completed_at, last_client_ts, last_idempotency_key)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7,
                   CASE WHEN $8 THEN now() END, $9, $10)
           ON CONFLICT (tenant_id, purchase_id, seller_content_item_id) DO UPDATE
             SET duration_ms = EXCLUDED.duration_ms,
                 furthest_position_ms = EXCLUDED.furthest_position_ms,
                 watched_ms = EXCLUDED.watched_ms,
                 completed_at = EXCLUDED.completed_at,
                 last_client_ts = EXCLUDED.last_client_ts,
                 last_idempotency_key = EXCLUDED.last_idempotency_key,
                 synced_at = now()
           RETURNING seller_content_item_id, furthest_position_ms, watched_ms, first_opened_at,
                     completed_at`,
          [
            branchId,
            userId,
            purchase.id,
            packet.contentItemId,
            durationMs,
            packet.furthestPositionMs ?? 0,
            packet.watchedMs ?? 0,
            packet.completed === true,
            packet.clientTs,
            packet.idempotencyKey,
          ],
        );
        records.push(toProgress(rows[0]!));
      }

      const { rows: all } = await client.query<ProgressRow>(
        `SELECT seller_content_item_id, furthest_position_ms, watched_ms, first_opened_at, completed_at
           FROM network_lesson_progress WHERE purchase_id = $1`,
        [purchase.id],
      );
      const share = watchedBasisPoints(
        lessons.map((l) => ({ contentItemId: l.content_item_id, durationSeconds: l.duration_seconds })),
        new Map(all.map((r) => [r.seller_content_item_id, toProgress(r)])),
      );
      // Only ever raised: what was watched cannot be un-watched, whatever the
      // seller later does to the playlist. Paid only - a refund settles it.
      const updated = await client.query<{ watched_bp: number }>(
        `UPDATE network_purchase SET watched_bp = GREATEST(watched_bp, $2)
          WHERE id = $1 AND user_id = $3 AND status = 'paid'
          RETURNING watched_bp`,
        [purchase.id, share, userId],
      );
      const watchedBp = updated.rows[0]?.watched_bp ?? purchase.watched_bp;

      audit({
        action: 'network_purchase.progress_recorded',
        entityType: 'network_purchase',
        entityId: purchase.id,
        branchId,
        summary: `Watched ${(watchedBp / 100).toFixed(2)}% of "${purchase.course_title}"`,
        before: { watchedBp: purchase.watched_bp },
        after: {
          watchedBp,
          lessons: records.map((r) => r.contentItemId),
          dropped: body.packets.length - accepted.length,
          idempotencyKeys: accepted.map((p) => p.idempotencyKey),
        },
      });
      return { records, watchedBp };
    });
  }

  // ------------------------------------------------------------- helpers

  /** The learner's own purchase, up to date with the seller, and paid. */
  private async held(userId: string, purchaseId: string): Promise<PurchaseRow> {
    const purchase = await this.store.own(userId, purchaseId);
    // Another learner's purchase is the same answer as one that does not exist.
    if (!purchase) throw new NotFoundException('No such purchase.');
    if (purchase.status !== 'paid') {
      throw new HttpException(
        purchase.status === 'refunded'
          ? 'That course was refunded, so it no longer plays.'
          : 'That course is not paid for yet.',
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
    return purchase;
  }

  /**
   * The seller's lessons, through the buyer's live seat for this order.
   *
   * One transaction in the seller's tenant, read-only. The seat must be held
   * by this buyer's number, for this purchase's order, and active; the course
   * is the seat's, not the catalogue entry's.
   */
  private async seat(purchase: PurchaseRow): Promise<SellerLesson[]> {
    const found = await this.db.withTenant(purchase.seller_tenant_id, async (client) => {
      const seat = await client.query<{ course_id: string }>(
        `SELECT e.course_id
           FROM course_entitlement e
           JOIN course_order o ON o.id = e.order_id
          WHERE e.order_id = $1
            AND e.network_buyer_ref = $2
            AND e.status = 'active'
            AND o.kind = 'network'
            AND o.network_buyer_ref = $2`,
        [purchase.seller_order_id, purchase.buyer_ref],
      );
      const courseId = seat.rows[0]?.course_id;
      if (!courseId) return null;
      return sellerCourseLessons(client, courseId);
    });
    if (!found) {
      // Paid here and no live seat there: a refund the reconciliation has not
      // seen, or something worth looking at. Either way, nothing plays.
      this.logger.warn(`Network purchase ${purchase.id} is paid but holds no live seat at the seller`);
      throw new HttpException('That course is no longer yours to play.', HttpStatus.PAYMENT_REQUIRED);
    }
    return found;
  }

  private async progress(purchaseId: string): Promise<Map<string, NetworkLessonProgress>> {
    const { tenantId } = await this.open.ids();
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<ProgressRow>(
        `SELECT seller_content_item_id, furthest_position_ms, watched_ms, first_opened_at, completed_at
           FROM network_lesson_progress WHERE purchase_id = $1`,
        [purchaseId],
      );
      return rows;
    });
    return new Map(rows.map((r) => [r.seller_content_item_id, toProgress(r)]));
  }
}

/**
 * One course's lessons and their media, in order, read in the seller's tenant
 * on a transaction the caller opened there. Shared with the reviewer's preview
 * (S3-API-53), which reads the same lessons a buyer would.
 */
export async function sellerCourseLessons(client: PoolClient, courseId: string): Promise<SellerLesson[]> {
  const { rows } = await client.query<SellerLesson>(
    `SELECT ci.content_item_id, ci.position, ci.section_title, ci.is_required,
            ci.locked_until_previous_complete, c.title, c.description, c.kind,
            c.duration_seconds, c.media_key, c.media_content_type,
            v.status AS video_status, v.failure_reason AS video_failure_reason, v.playback_id,
            v.width AS video_width, v.height AS video_height
       FROM course_item ci
       JOIN content_item c ON c.id = ci.content_item_id
       LEFT JOIN content_video v ON v.content_item_id = c.id
      WHERE ci.course_id = $1
      ORDER BY ci.position`,
    [courseId],
  );
  return rows;
}

export function hasMedia(lesson: LessonMedia): boolean {
  return Boolean(lesson.video_status) || Boolean(lesson.media_key && lesson.media_content_type);
}

function toProgress(row: ProgressRow): NetworkLessonProgress {
  return {
    contentItemId: row.seller_content_item_id,
    furthestPositionMs: Number(row.furthest_position_ms),
    watchedMs: Number(row.watched_ms),
    firstOpenedAt: row.first_opened_at.toISOString(),
    completedAt: row.completed_at?.toISOString() ?? null,
  };
}

export function toLesson(lesson: SellerLesson, progress: NetworkLessonProgress | undefined): NetworkLesson {
  return {
    contentItemId: lesson.content_item_id,
    position: lesson.position,
    sectionTitle: lesson.section_title,
    title: lesson.title,
    description: lesson.description,
    kind: lesson.kind,
    durationSeconds: lesson.duration_seconds,
    required: lesson.is_required,
    lockedUntilPreviousComplete: lesson.locked_until_previous_complete,
    hasMedia: hasMedia(lesson),
    orientation: orientationOf(lesson.video_width, lesson.video_height),
    progress: progress ?? null,
  };
}

/**
 * How much of a course has been watched, in basis points: what the refund
 * promise (C7) compares against its limit.
 *
 * Measured by time, because "a fifth of the course" means a fifth of its
 * running time - a two-minute intro and a forty-minute lesson are not one
 * lesson each. A timed lesson counts as much of its length as the learner
 * reached or spent, whichever is more, capped at its length; a finished one
 * counts in full. Reached-or-spent rather than either alone, because skipping
 * to the end has seen the end, and replaying the first minute ten times has
 * spent ten minutes: the promise is about how much was used, and the larger
 * honest reading is the one that does not undercount it.
 *
 * A course with no timed lesson at all (notes, question banks) is measured
 * by lessons finished out of lessons. Untimed lessons in a course that has
 * timed ones do not count: a page of notes has no running time to share.
 *
 * Rounded down, so 1999.9 is 1999: under the limit is under it.
 */
export function watchedBasisPoints(
  lessons: { contentItemId: string; durationSeconds: number | null }[],
  progress: Map<string, Pick<NetworkLessonProgress, 'furthestPositionMs' | 'watchedMs' | 'completedAt'>>,
): number {
  const timed = lessons.filter((l) => (l.durationSeconds ?? 0) > 0);
  if (timed.length) {
    let total = 0;
    let reached = 0;
    for (const lesson of timed) {
      const length = lesson.durationSeconds! * 1000;
      total += length;
      const p = progress.get(lesson.contentItemId);
      if (!p) continue;
      reached += p.completedAt ? length : Math.min(length, Math.max(p.furthestPositionMs, p.watchedMs));
    }
    return Math.min(10000, Math.floor((reached * 10000) / total));
  }
  if (!lessons.length) return 0;
  const done = lessons.filter((l) => progress.get(l.contentItemId)?.completedAt).length;
  return Math.floor((done * 10000) / lessons.length);
}
