import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { AuditRecorder } from '../database/audit';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import { ScopeService } from '../authz/scope.service';
import { FileStore, objectKey, tenantOf } from '../storage/storage.service';
import { VideoNotConfiguredError, VideoProvider } from '../video/video-provider';
import { imageRefs, MAX_BODY_CHARS, sanitiseLessonBody } from './text-lesson';
import {
  playbackSecret,
  playbackTtlSeconds,
  signPlaybackGrant,
} from './playback-grant';
import type {
  ContentDetail,
  ContentPage,
  ContentReviewDecision,
  ContentSummary,
  ContentVideoState,
  CreateContentItem,
  LessonTranscript,
  LibraryQuery,
  PlaybackGrant,
  ReplaceTranscript,
  SavedTextLesson,
  TextImageUploaded,
  TextLesson,
  TranscriptCue,
  UpdateContentItem,
} from './learning.dto';

interface ContentRow {
  id: string;
  kind: ContentSummary['kind'];
  title: string;
  description: string | null;
  branch_id: string | null;
  class_id: string | null;
  subject_id: string | null;
  origin: ContentSummary['origin'];
  author_name: string | null;
  language: string;
  visibility: ContentSummary['visibility'];
  school_review_state: ContentSummary['schoolReviewState'];
  network_review_state: ContentSummary['networkReviewState'];
  duration_seconds: number | null;
  has_media: boolean;
  created_at: Date;
  reviewed_by_name: string | null;
  reviewed_at: Date | null;
  review_note: string | null;
  cue_count: string;
  used_in_courses: string;
  video_status: ContentVideoState['status'] | null;
  video_failure_reason: string | null;
  video_caption_language: string | null;
  video_has_transcript: boolean | null;
  body: string | null;
  derived_from_id: string | null;
  total: string;
}

/** What a lesson plays from: a file in our store, or a Mux video row. */
export interface LessonMedia {
  media_key: string | null;
  media_content_type: string | null;
  duration_seconds: number | null;
  video_status: ContentVideoState['status'] | null;
  video_failure_reason: string | null;
  playback_id: string | null;
}

/**
 * How big an object this endpoint will take.
 *
 * The honest number here is set by multer's memory storage, not by the file
 * store: the whole upload is a Buffer in this process before a byte reaches
 * disk, so the cap is really "how much heap are we willing to hand one
 * request". 256 MB is a forty-minute lesson at a sensible bitrate and is
 * already uncomfortable with ten of them in flight.
 *
 * The right answer is a multipart upload straight to the bucket - the client
 * asking for a presigned PUT and this service only recording the key when it
 * completes - and that needs the bucket, which is S1-INF-03. This is the
 * version that works against a local disk today, and the ceiling is where it
 * is so that the failure is a clear 413 rather than an out-of-memory container.
 */
export const MAX_MEDIA_BYTES = Number(process.env['LMS_MAX_MEDIA_BYTES'] ?? 256 * 1024 * 1024);

/** What a film lesson's media may be. */
export const PLAYABLE_MEDIA_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'audio/mpeg', 'audio/mp4'] as const;

/**
 * What a file lesson - notes, a pack - may be (S4-PUB-13): a PDF, slides, a
 * Word document or a picture. Nothing that runs: no HTML, no SVG, no archive.
 */
export const DOCUMENT_MEDIA_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

/** A file lesson is a document, not a film: a smaller ceiling than MAX_MEDIA_BYTES. */
export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;

/** What a lesson's media may be. A page of notes is a document; a lesson is a film. */
export const ALLOWED_MEDIA_TYPES = [...PLAYABLE_MEDIA_TYPES, ...DOCUMENT_MEDIA_TYPES] as const;

/** A picture in a text lesson's body (S4-API-31, 0198). */
export const TEXT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export const MAX_TEXT_IMAGE_BYTES = 5 * 1024 * 1024;

/** The kinds that are a file to read rather than a film to watch. */
const FILE_KINDS = ['notes', 'pack'];

const RANK = { R: 1, W: 2, A: 3 } as const;

/**
 * The library: what is in it, who may see it, and the two gates content passes
 * through before a child is assigned it.
 *
 * THE ONE RULE IN THIS FILE THAT IS NOT OBVIOUS FROM THE SCHEMA.
 *
 * `smart_lms` is one module and the matrix gives a parent R on it. Taken
 * literally that means a parent can list the library - including the model's
 * unreviewed auto-notes sitting at `pending`, which is precisely the content
 * the approval gate exists to keep away from families. The fix cannot be
 * `if (role === 'parent')`; permissions are rows.
 *
 * So the rule is expressed in the levels the rows already carry: everybody with
 * R sees approved content, and seeing anything else - pending, rejected - needs
 * W or better, because reviewing is an authoring act. A parent holds R and sees
 * the library as a library. A teacher holds W and can see their own upload
 * waiting. A principal holds A and has an approval queue. Nothing anywhere
 * names a role.
 */
@Injectable()
export class LibraryService {
  private readonly logger = new Logger('Library');

  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
    private readonly scope: ScopeService,
    private readonly files: FileStore,
    private readonly video: VideoProvider,
  ) {}

  // ----------------------------------------------------------------- reading

  async list(tenantId: string, userId: string, query: LibraryQuery): Promise<ContentPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;
    const unapproved = await this.maySeeUnapproved(tenantId, userId);

    const params: unknown[] = [];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    const where: string[] = ['TRUE'];

    /*
     * Campuses, from live grants rather than from the token.
     *
     * A null branch is school-wide content and belongs to every campus, so it
     * is always in - the group console's "shared across all four branches" is
     * exactly these rows. Without the null arm a class teacher granted one
     * campus would see none of the school's own library, which is most of it.
     */
    const reach = await this.scope.branchReach(tenantId, userId);
    if (!reach.everyone) {
      if (!reach.branchIds.length) {
        // No campus at all. An empty page, not the school.
        where.push('FALSE');
      } else {
        where.push(`(ci.branch_id IS NULL OR ci.branch_id = ANY(${p(reach.branchIds)}::uuid[]))`);
      }
    }

    if (query.branchId) {
      where.push(`(ci.branch_id IS NULL OR ci.branch_id = ${p(query.branchId)})`);
    }
    if (query.kind) where.push(`ci.kind = ${p(query.kind)}`);
    if (query.visibility) where.push(`ci.visibility = ${p(query.visibility)}`);
    if (query.classId) where.push(`ci.class_id = ${p(query.classId)}`);
    if (query.subjectId) where.push(`ci.subject_id = ${p(query.subjectId)}`);
    if (query.q) {
      /*
       * The title, the description, and what was said in the lesson.
       *
       * The third arm is the generated transcript (0045), and it is what the
       * lesson player's empty state promises: "search across the whole
       * subject to look in other teachers' lessons". 'simple' to match the
       * generated column, for the reason content_transcript_cue gives.
       */
      const like = p(`%${query.q}%`);
      const words = p(query.q);
      where.push(
        `(ci.title ILIKE ${like} OR ci.description ILIKE ${like}` +
          ` OR v.transcript_search @@ websearch_to_tsquery('simple', ${words}))`,
      );
    }

    if (!unapproved) {
      /*
       * The narrowing above, applied. A caller asking for the pending queue
       * without the level for it is answered with approved content rather than
       * a 403: the filter is a tab on a screen, and refusing the whole request
       * because a tab was selected tells them the queue exists.
       */
      where.push("ci.school_review_state = 'approved'");
    } else if (query.reviewState) {
      where.push(`ci.school_review_state = ${p(query.reviewState)}`);
    }

    const rows = await this.db.withTenant(tenantId, async (client) =>
      this.select(client, where.join(' AND '), params, {
        order: 'ci.created_at DESC, ci.id DESC',
        limit: pageSize,
        offset: (page - 1) * pageSize,
      }),
    );

    return {
      items: rows.map((row) => this.summary(row)),
      page,
      pageSize,
      total: rows.length ? Number(rows[0]!.total) : 0,
    };
  }

  async get(tenantId: string, userId: string, id: string): Promise<ContentDetail> {
    const row = await this.row(tenantId, userId, id);
    return this.detail(row);
  }

  /**
   * One row, with the visibility rule applied.
   *
   * A pending item is a 404 for a caller who may not see unapproved content,
   * never a 403. Row level security answers the same way for another school's
   * content as for content that does not exist, and so does this: a reply that
   * distinguished them would confirm the row.
   */
  private async row(tenantId: string, userId: string, id: string): Promise<ContentRow> {
    const unapproved = await this.maySeeUnapproved(tenantId, userId);
    const params: unknown[] = [id];
    const where = unapproved
      ? 'ci.id = $1'
      : "ci.id = $1 AND ci.school_review_state = 'approved'";

    const rows = await this.db.withTenant(tenantId, async (client) =>
      this.select(client, where, params, { order: 'ci.id', limit: 1, offset: 0 }),
    );

    const row = rows[0];
    if (!row) throw new NotFoundException('No such library item.');
    return row;
  }

  /**
   * One query shape for the list and the detail.
   *
   * Written once rather than twice so that a column the list withholds cannot
   * become a column the detail hands over - the same reason the student module
   * reads one student as a one-row list.
   */
  private select(
    client: PoolClient,
    where: string,
    params: readonly unknown[],
    shape: { order: string; limit: number; offset: number },
  ): Promise<ContentRow[]> {
    const args = [...params, shape.limit, shape.offset];
    return client
      .query<ContentRow>(
        `SELECT ci.id, ci.kind, ci.title, ci.description, ci.branch_id, ci.class_id,
                ci.subject_id, ci.origin, author.full_name AS author_name, ci.language,
                ci.visibility, ci.school_review_state, ci.network_review_state,
                ci.duration_seconds,
                -- A Mux lesson has no object key; it has media once it can play.
                (ci.media_key IS NOT NULL OR v.status IS NOT DISTINCT FROM 'ready') AS has_media,
                ci.created_at,
                reviewer.full_name AS reviewed_by_name, ci.school_reviewed_at AS reviewed_at,
                ci.school_review_note AS review_note,
                (SELECT count(*) FROM content_transcript_cue c
                  WHERE c.content_item_id = ci.id) AS cue_count,
                (SELECT count(*) FROM course_item cx
                  WHERE cx.content_item_id = ci.id) AS used_in_courses,
                v.status AS video_status, v.failure_reason AS video_failure_reason,
                v.caption_language AS video_caption_language,
                (v.transcript_text IS NOT NULL) AS video_has_transcript,
                ci.body, ci.derived_from_id,
                count(*) OVER () AS total
           FROM content_item ci
           LEFT JOIN content_video v ON v.content_item_id = ci.id
           LEFT JOIN app_user author ON author.id = ci.author_user_id
           LEFT JOIN app_user reviewer ON reviewer.id = ci.school_reviewed_by
          WHERE ${where}
          ORDER BY ${shape.order}
          LIMIT $${args.length - 1} OFFSET $${args.length}`,
        args,
      )
      .then((result) => result.rows);
  }

  // ---------------------------------------------------------------- authoring

  async create(tenantId: string, userId: string, body: CreateContentItem): Promise<ContentDetail> {
    /*
     * A video arrives with its length, and everything else arrives without one.
     *
     * 0034's CHECK is `(kind = 'video') = (duration_seconds IS NOT NULL)` in
     * both directions, so this is not a rule invented here - it is the rule
     * stated where a caller can act on it. It does mean the client probes the
     * file before it creates the row, which is awkward and is called out in the
     * report: the row has to exist before the bytes can be posted to it, and
     * the length is a property of the bytes.
     */
    if (body.kind === 'video' && body.durationSeconds === undefined) {
      throw new UnprocessableEntityException(
        'A video needs durationSeconds: the player draws its progress bar against it and ' +
          'the transcript is checked against it. Read it from the file before uploading.',
      );
    }
    if (body.kind !== 'video' && body.durationSeconds !== undefined) {
      throw new UnprocessableEntityException(
        `A ${body.kind} has no timeline, so it cannot have a durationSeconds. Only a video does.`,
      );
    }

    const id = await this.db
      .mutate(async (client, audit) => {
        const { rows } = await client.query<{ id: string; branch_id: string | null }>(
          `INSERT INTO content_item
             (tenant_id, branch_id, kind, title, description, class_id, subject_id,
              origin, author_user_id, language, duration_seconds)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10, 'en'), $11)
           RETURNING id, branch_id`,
          [
            tenantId,
            body.branchId ?? null,
            body.kind,
            body.title,
            body.description ?? null,
            body.classId ?? null,
            body.subjectId ?? null,
            body.origin ?? 'staff',
            /*
             * The byline is the person who authored it, even when the origin
             * says a model produced the text. Somebody pressed the button, and
             * "AI proposes, a human commits" is not served by a pending row
             * with nobody's name on it - it is served by the approval gate,
             * which this row has not passed.
             */
            userId,
            body.language ?? null,
            body.durationSeconds ?? null,
          ],
        );

        const created = rows[0]!;
        audit({
          action: 'content.created',
          entityType: 'content_item',
          entityId: created.id,
          branchId: created.branch_id ?? undefined,
          summary: `${body.kind} "${body.title}" added to the library, pending review`,
          after: { kind: body.kind, title: body.title, origin: body.origin ?? 'staff' },
        });

        return created.id;
      })
      .catch((error: unknown) => {
        throw translateLearning(error);
      });

    return this.get(tenantId, userId, id);
  }

  /**
   * A model's notes, confirmed by a person, filed as a library item (S4-AI-07).
   *
   * Called by LessonNotesApplier inside the confirm route's transaction, on its
   * client: the proposal is already accepted when this runs, which is what
   * 0178's trigger requires. The row is an ordinary page of notes - origin
   * 'ai', pending the school's own review like any upload, so a family sees it
   * only once somebody with A on smart_lms approved it - with its text in
   * `body`, the lesson it came from, and the proposal that filed it. The
   * byline is the confirmer, for create()'s reason: somebody pressed the button.
   */
  async fileModelNotes(
    client: PoolClient,
    audit: AuditRecorder,
    userId: string,
    notes: { lessonId: string; proposalId: string; title: string; body: string },
  ): Promise<{ id: string; branchId: string | null; title: string }> {
    const { rows } = await client.query<{ id: string; branch_id: string | null; title: string }>(
      `INSERT INTO content_item
         (tenant_id, branch_id, kind, title, description, class_id, subject_id, origin,
          author_user_id, language, body, derived_from_id, ai_proposal_id)
       SELECT l.tenant_id, l.branch_id, 'notes', $2, $3, l.class_id, l.subject_id, 'ai',
              $4, l.language, $5, l.id, $6
         FROM content_item l
        WHERE l.id = $1
       RETURNING id, branch_id, title`,
      [
        notes.lessonId,
        notes.title.slice(0, 300),
        `Notes written by a model from “${notes.title.slice(0, 200)}”, confirmed by a teacher.`,
        userId,
        notes.body,
        notes.proposalId,
      ],
    );
    const filed = rows[0];
    if (!filed) throw new NotFoundException('No such library item.');
    audit({
      action: 'content.created',
      entityType: 'content_item',
      entityId: filed.id,
      branchId: filed.branch_id ?? undefined,
      summary: `notes "${filed.title}" added to the library from a confirmed model draft, pending review`,
      after: {
        kind: 'notes',
        title: filed.title,
        origin: 'ai',
        derivedFromId: notes.lessonId,
        aiProposalId: notes.proposalId,
      },
    });
    return { id: filed.id, branchId: filed.branch_id, title: filed.title };
  }

  async update(
    tenantId: string,
    userId: string,
    id: string,
    body: UpdateContentItem,
  ): Promise<ContentDetail> {
    await this.db
      .mutate(async (client, audit) => {
        const before = await client.query<{
          title: string;
          branch_id: string | null;
          school_review_state: string;
        }>('SELECT title, branch_id, school_review_state FROM content_item WHERE id = $1', [id]);
        const was = before.rows[0];
        if (!was) throw new NotFoundException('No such library item.');

        const { rowCount } = await client.query(
          `UPDATE content_item
              SET title       = coalesce($2, title),
                  description = coalesce($3, description),
                  class_id    = coalesce($4, class_id),
                  subject_id  = coalesce($5, subject_id),
                  language    = coalesce($6, language)
            WHERE id = $1`,
          [
            id,
            body.title ?? null,
            body.description ?? null,
            body.classId ?? null,
            body.subjectId ?? null,
            body.language ?? null,
          ],
        );
        if (!rowCount) throw new NotFoundException('No such library item.');

        audit({
          action: 'content.amended',
          entityType: 'content_item',
          entityId: id,
          branchId: was.branch_id ?? undefined,
          before: { title: was.title },
          after: { ...(body.title ? { title: body.title } : {}) },
          /*
           * Amending approved content does not un-approve it, and that is a
           * judgement rather than an omission. A typo in a title is not a
           * second review, and sending a school's whole library back through
           * the queue every time somebody fixes a description would make the
           * queue useless. What cannot be amended here is the media - that is
           * its own endpoint, and replacing the bytes under an approval is the
           * case that genuinely needs looking at again.
           */
          summary: `Library item "${was.title}" was edited`,
        });
      })
      .catch((error: unknown) => {
        throw translateLearning(error);
      });

    return this.get(tenantId, userId, id);
  }

  /**
   * Stores the media and points the row at it.
   *
   * The old object is removed after the row is updated, never before - the
   * other order leaves a row naming a file that is gone if the UPDATE fails,
   * and a lesson that will not play is a worse failure than an orphaned object
   * a sweep can find later. Same ordering, same reason, as the student
   * photograph.
   */
  async setMedia(
    tenantId: string,
    userId: string,
    id: string,
    body: Buffer,
    contentType: string,
  ): Promise<ContentDetail> {
    /*
     * The file must suit the lesson, asked before a byte is stored: a film
     * lesson takes a film, a file lesson a document (S4-PUB-13). A lesson
     * that is not this tenant's is the NotFound below, as before.
     */
    const kind = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ kind: string }>('SELECT kind FROM content_item WHERE id = $1', [id]);
      return rows[0]?.kind;
    });
    if (kind === 'video' && !(PLAYABLE_MEDIA_TYPES as readonly string[]).includes(contentType)) {
      throw new UnprocessableEntityException('A video lesson takes a video or an audio file.');
    }
    if (kind && FILE_KINDS.includes(kind)) {
      if (!(DOCUMENT_MEDIA_TYPES as readonly string[]).includes(contentType)) {
        throw new UnprocessableEntityException('A file lesson takes a PDF, slides, a Word document or a picture.');
      }
      if (body.length > MAX_DOCUMENT_BYTES) {
        throw new PayloadTooLargeException('A file lesson is at most 50 MB.');
      }
    }

    const key = objectKey(tenantId, 'lms-content', id);
    await this.files.put(key, body, contentType);

    const previous = await this.db
      .mutate(async (client, audit) => {
        const before = await client.query<{
          media_key: string | null;
          kind: string;
          title: string;
          branch_id: string | null;
          school_review_state: string;
        }>(
          `SELECT media_key, kind, title, branch_id, school_review_state
             FROM content_item WHERE id = $1`,
          [id],
        );
        const was = before.rows[0];
        if (!was) throw new NotFoundException('No such library item.');

        /*
         * Replacing the bytes sends a reviewed item back to pending.
         *
         * This is the one amendment that must. An approval is a named human
         * saying "I watched this and it is fit for children"; swapping the film
         * underneath that sentence while keeping it would turn the whole gate
         * into a formality, and it is the exact move somebody would make to get
         * unreviewed material in front of a class. The reviewer's name and note
         * go with it, because they were about the other file.
         *
         * A rejection is cleared for the mirror-image reason, and it is the
         * ordinary case rather than the suspicious one: "audio drops out from
         * 6:10, refilm it" is answered by refilming it, and a reupload that
         * stayed rejected would leave the teacher no way to ask again. 0034's
         * CHECK makes it mandatory anyway - a rejected row must carry a reason,
         * and the reason on file is about a file that is gone.
         *
         * The rest the schema does for free: the review time must be null when
         * the state is pending, and the network state cannot outlive school
         * approval, so clearing those columns is not optional bookkeeping.
         */
        const wasReviewed = was.school_review_state !== 'pending';

        await client.query(
          `UPDATE content_item
              SET media_key = $2,
                  media_content_type = $3,
                  school_review_state = CASE WHEN $4 THEN 'pending' ELSE school_review_state END,
                  school_reviewed_by  = CASE WHEN $4 THEN NULL ELSE school_reviewed_by END,
                  school_reviewed_at  = CASE WHEN $4 THEN NULL ELSE school_reviewed_at END,
                  school_review_note  = CASE WHEN $4 THEN NULL ELSE school_review_note END,
                  network_review_state =
                    CASE WHEN $4 THEN 'not_submitted' ELSE network_review_state END,
                  visibility = CASE WHEN $4 AND visibility = 'network' THEN 'school'
                                    ELSE visibility END
            WHERE id = $1`,
          [id, key, contentType, wasReviewed],
        );

        /*
         * One source of media per lesson. A file in our store replaces a Mux
         * video the same way a Mux upload replaces a file (S3-OPS-01): the
         * video row goes, so playback cannot keep serving the old film from
         * the other place. The Mux asset itself is removed after commit.
         */
        const video = await client.query<{ asset_id: string | null }>(
          'DELETE FROM content_video WHERE content_item_id = $1 RETURNING asset_id',
          [id],
        );
        const replacedVideo = video.rows[0];

        audit({
          action:
            was.media_key || replacedVideo ? 'content.media_replaced' : 'content.media_uploaded',
          entityType: 'content_item',
          entityId: id,
          branchId: was.branch_id ?? undefined,
          summary:
            `${Math.round(body.byteLength / 1024)} KB of ${contentType} uploaded for ` +
            `"${was.title}"` +
            (replacedVideo ? ', replacing its hosted video' : '') +
            (wasReviewed ? '; the review was cleared because the file changed' : ''),
          after: {
            contentType,
            bytes: body.byteLength,
            returnedToReview: wasReviewed,
            replacedHostedVideo: Boolean(replacedVideo),
          },
        });

        return { mediaKey: was.media_key, assetId: replacedVideo?.asset_id ?? null };
      })
      .catch(async (error: unknown) => {
        // The row did not take it, so the object has no owner.
        await this.files.remove(key).catch(() => undefined);
        throw translateLearning(error);
      });

    if (previous.mediaKey) await this.files.remove(previous.mediaKey).catch(() => undefined);
    if (previous.assetId) await this.removeHostedAsset(previous.assetId);
    return this.get(tenantId, userId, id);
  }

  /**
   * The named human act.
   *
   * Everything that makes this safe is in 0034 - approved requires a reviewer,
   * a rejection requires a reason, a review state and a review time cannot
   * disagree. What this adds is the name: `school_reviewed_by` is the caller's
   * own id, taken from the verified token and never from the body, so there is
   * no field a request could set to put somebody else's name on a decision.
   */
  async review(
    tenantId: string,
    userId: string,
    id: string,
    body: ContentReviewDecision,
  ): Promise<ContentDetail> {
    const note = body.note?.trim() || null;
    if (body.decision === 'reject' && !note) {
      throw new UnprocessableEntityException(
        'A rejection says why. The teacher whose video was turned down is the person who ' +
          'has to act on it.',
      );
    }

    await this.db
      .mutate(async (client, audit) => {
        const before = await client.query<{
          title: string;
          kind: string;
          origin: string;
          branch_id: string | null;
          school_review_state: string;
          media_key: string | null;
        }>(
          `SELECT title, kind, origin, branch_id, school_review_state, media_key
             FROM content_item WHERE id = $1`,
          [id],
        );
        const was = before.rows[0];
        if (!was) throw new NotFoundException('No such library item.');

        const wanted = body.decision === 'approve' ? 'approved' : 'rejected';
        if (was.school_review_state === wanted) {
          // A decision met again is a 409, not a silent second approval with a
          // new name on it: the name on an approval is who answers for it, and
          // quietly moving it to whoever pressed the button last would make the
          // record of who looked at this the record of who clicked twice.
          // Changing one's mind the other way IS allowed - a rejection can be
          // approved after a reupload, and an approval withdrawn.
          throw new AlreadyDecided(was.school_review_state);
        }

        const { rowCount } = await client.query(
          `UPDATE content_item
              SET school_review_state = $2,
                  school_reviewed_by  = $3,
                  school_reviewed_at  = now(),
                  school_review_note  = $4
            WHERE id = $1`,
          [id, wanted, userId, note],
        );
        if (!rowCount) throw new NotFoundException('No such library item.');

        audit({
          action: body.decision === 'approve' ? 'content.approved' : 'content.rejected',
          entityType: 'content_item',
          entityId: id,
          branchId: was.branch_id ?? undefined,
          reason: note ?? undefined,
          summary:
            `${was.kind} "${was.title}"` +
            // Worth saying in the summary rather than leaving in a column
            // somebody has to join to. "A principal approved content a model
            // wrote" is the sentence this whole gate exists to make findable.
            (was.origin === 'ai' ? ' (written by a model)' : '') +
            ` was ${wanted} for this school`,
          before: { schoolReviewState: was.school_review_state },
          after: { schoolReviewState: wanted },
        });
      })
      .catch((error: unknown) => {
        throw translateLearning(error);
      });

    return this.get(tenantId, userId, id);
  }

  // --------------------------------------------------------------- transcript

  async transcript(
    tenantId: string,
    userId: string,
    id: string,
    q: string | undefined,
  ): Promise<LessonTranscript> {
    // Through `row`, so a lesson this caller may not see has no transcript
    // either rather than being searchable through the back door.
    await this.row(tenantId, userId, id);
    const phrase = q?.trim() || null;

    const result = await this.db.withTenant(tenantId, async (client) => {
      const cues = await client.query<{
        id: string;
        starts_at_ms: number;
        ends_at_ms: number;
        speaker: string | null;
        body: string;
        source: TranscriptCue['source'];
        confidence: number | null;
      }>(
        `SELECT id, starts_at_ms, ends_at_ms, speaker, body, source, confidence
           FROM content_transcript_cue
          WHERE content_item_id = $1
            -- websearch_to_tsquery, and 'simple' to match the generated
            -- column: a different configuration here would index one way and
            -- query another, which looks like a search that finds nothing.
            AND ($2::text IS NULL OR search @@ websearch_to_tsquery('simple', $2))
          ORDER BY starts_at_ms`,
        [id, phrase],
      );

      const all = await client.query<{ total: string }>(
        'SELECT count(*) AS total FROM content_transcript_cue WHERE content_item_id = $1',
        [id],
      );

      return { cues: cues.rows, total: Number(all.rows[0]!.total) };
    });

    return {
      contentItemId: id,
      query: phrase,
      cues: result.cues.map((cue) => ({
        id: cue.id,
        startsAtMs: cue.starts_at_ms,
        endsAtMs: cue.ends_at_ms,
        speaker: cue.speaker,
        body: cue.body,
        source: cue.source,
        confidence: cue.confidence,
      })),
      totalCues: result.total,
    };
  }

  /**
   * Replaces the transcript wholesale: delete the cues, insert the new ones,
   * one audit event saying it was regenerated and by what.
   *
   * That shape is 0034's, and its long comment says why these rows are mutable
   * where a certificate's are not: a transcript is a machine's best reading of
   * a sound file, and the sound file is the thing of record. A transcript
   * frozen at the quality of whichever model ran first is a search index that
   * gets worse every year while the lesson stays the same.
   *
   * One transaction, so a recognition job that dies halfway cannot leave half
   * the old transcript beside half the new one.
   */
  async replaceTranscript(
    tenantId: string,
    userId: string,
    id: string,
    body: ReplaceTranscript,
  ): Promise<LessonTranscript> {
    // Sorted and checked here rather than relying on the unique index, so a
    // job that generated two cues at the same timecode is told which timecode
    // instead of being handed a constraint name.
    const seen = new Set<number>();
    for (const cue of body.cues) {
      if (seen.has(cue.startsAtMs)) {
        throw new BadRequestException(
          `Two cues start at ${cue.startsAtMs}ms. One cue per timecode per lesson - that is ` +
            'what makes a retried recognition job safe to replay.',
        );
      }
      seen.add(cue.startsAtMs);
      if (cue.endsAtMs <= cue.startsAtMs) {
        throw new BadRequestException(
          `A cue at ${cue.startsAtMs}ms ends at ${cue.endsAtMs}ms. A caption that ends when ` +
            'it starts is one nothing can display and nothing can seek to.',
        );
      }
      if (cue.source === 'asr' && cue.confidence === undefined) {
        throw new UnprocessableEntityException(
          'A machine cue has to say how sure it is. A reader of a model’s output should be ' +
            'able to see how much to trust it.',
        );
      }
    }

    await this.db
      .mutate(async (client, audit) => {
        const before = await client.query<{
          title: string;
          kind: string;
          branch_id: string | null;
          duration_seconds: number | null;
        }>('SELECT title, kind, branch_id, duration_seconds FROM content_item WHERE id = $1', [id]);
        const was = before.rows[0];
        if (!was) throw new NotFoundException('No such library item.');

        const removed = await client.query(
          'DELETE FROM content_transcript_cue WHERE content_item_id = $1',
          [id],
        );

        if (body.cues.length) {
          await client.query(
            `INSERT INTO content_transcript_cue
               (tenant_id, content_item_id, starts_at_ms, ends_at_ms, speaker, body,
                source, confidence)
             SELECT $1, $2, * FROM unnest(
               $3::int[], $4::int[], $5::text[], $6::text[], $7::text[], $8::real[]
             )`,
            [
              tenantId,
              id,
              body.cues.map((c) => c.startsAtMs),
              body.cues.map((c) => c.endsAtMs),
              body.cues.map((c) => c.speaker ?? null),
              body.cues.map((c) => c.body),
              body.cues.map((c) => c.source),
              body.cues.map((c) => c.confidence ?? null),
            ],
          );
        }

        audit({
          action: body.cues.length ? 'content.transcript_replaced' : 'content.transcript_removed',
          entityType: 'content_item',
          entityId: id,
          branchId: was.branch_id ?? undefined,
          summary:
            `The transcript of "${was.title}" was replaced: ${removed.rowCount ?? 0} cues ` +
            `out, ${body.cues.length} in` +
            (body.producedBy ? `, produced by ${body.producedBy}` : ''),
          after: {
            producedBy: body.producedBy ?? null,
            cuesIn: body.cues.length,
            cuesOut: removed.rowCount ?? 0,
            // The counts and the producer, never the text. An audit trail is
            // read by people the library's own permissions were not written
            // for, and a transcript copied into a summary has left the table
            // whose policies cover it.
            humanCues: body.cues.filter((c) => c.source === 'human').length,
          },
        });
      })
      .catch((error: unknown) => {
        throw translateLearning(error);
      });

    return this.transcript(tenantId, userId, id, undefined);
  }

  // ----------------------------------------------------------------- playback

  /**
   * Mints a short-lived URL a `<video>` can load.
   *
   * The permission is checked here, once, when the link is issued - see
   * playback-grant.ts for why that is the trade a signed URL is, and why ten
   * minutes rather than a day.
   */
  async playback(tenantId: string, userId: string, id: string): Promise<PlaybackGrant> {
    const item = await this.row(tenantId, userId, id);
    await this.assertMayPlay(tenantId, userId, item);

    const media = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        media_key: string | null;
        media_content_type: string | null;
        duration_seconds: number | null;
        visibility: ContentSummary['visibility'];
        entitled: boolean;
        video_status: ContentVideoState['status'] | null;
        video_failure_reason: string | null;
        playback_id: string | null;
      }>(
        `SELECT ci.media_key, ci.media_content_type, ci.duration_seconds, ci.visibility,
                course_content_entitled(ci.id, $2) AS entitled,
                v.status AS video_status, v.failure_reason AS video_failure_reason,
                v.playback_id
           FROM content_item ci
           LEFT JOIN content_video v ON v.content_item_id = ci.id
          WHERE ci.id = $1`,
        [id, userId],
      );
      return rows[0];
    });

    // A Mux lesson has no object key; it has a video row (S3-OPS-01).
    const hosted = Boolean(media?.video_status);
    if (!media || (!hosted && (!media.media_key || !media.media_content_type))) {
      throw new NotFoundException('That library item has no media to play.');
    }

    /*
     * Premium content plays only for somebody who holds it (S3-API-11).
     *
     * "Holds" is a live entitlement to a course this lesson is in - their own,
     * or a child's they are guardian of - and course_content_entitled answers
     * it under row level security, so another school's purchase cannot. A
     * refunded or never-paid order has no live entitlement and plays nothing.
     *
     * Authors and reviewers (W or better, the level that sees unapproved
     * content) are not asked: they make and approve what is sold, and cannot
     * review a lesson they are not allowed to watch. That is a level on
     * role_permission, not a role.
     *
     * 402, not 403 or 404. The lesson is in the library for everybody to see
     * the card of; what is missing is a purchase, and a player that can tell
     * "buy this" from "you may not" can show the right screen.
     */
    if (
      media.visibility === 'premium' &&
      !media.entitled &&
      !(await this.maySeeUnapproved(tenantId, userId))
    ) {
      throw new HttpException(
        'That lesson is part of a paid course. Buy the course to play it.',
        HttpStatus.PAYMENT_REQUIRED,
      );
    }

    return this.mintGrant(tenantId, id, userId, media);
  }

  /**
   * The grant itself, for a lesson somebody has already been allowed to play.
   *
   * Shared by the library's own playback and by a network buyer's
   * (S3-API-52), who plays a seller's lesson under the seller's tenant id: the
   * permission is the caller's to decide, and this only turns a media row into
   * a short-lived link. `issuedTo` is recorded in a file grant, never trusted.
   */
  async mintGrant(
    tenantId: string,
    id: string,
    issuedTo: string,
    media: LessonMedia,
  ): Promise<PlaybackGrant> {
    if (media.video_status) return this.hostedPlayback(id, media);
    if (!media.media_key || !media.media_content_type) {
      throw new NotFoundException('That library item has no media to play.');
    }

    // The row came from this tenant's own view, so a key naming another school
    // means something upstream is wrong and the right answer is nothing at all.
    if (tenantOf(media.media_key) !== tenantId) {
      throw new NotFoundException('That library item has no media to play.');
    }

    const ttl = playbackTtlSeconds();
    const expiresAt = Math.floor(Date.now() / 1000) + ttl;
    const grant = signPlaybackGrant(
      { tenantId, contentItemId: id, mediaKey: media.media_key, issuedTo, expiresAt },
      playbackSecret(),
    );

    return {
      contentItemId: id,
      url: `/v1/learning/media/${grant}`,
      expiresAt: new Date(expiresAt * 1000).toISOString(),
      expiresInSeconds: ttl,
      contentType: media.media_content_type,
      durationSeconds: media.duration_seconds,
      provider: 'file',
      playbackId: null,
      playbackToken: null,
    };
  }

  /**
   * A Mux signed playback token, for a lesson hosted there (S3-OPS-01).
   *
   * Same trade as our own grant and the same ten minutes: the permission is
   * checked here, when the token is minted, and the token is what Mux checks.
   * The asset has no public playback id at all, so there is no URL for a
   * Premium lesson that works without one of these.
   */
  private async hostedPlayback(
    id: string,
    media: {
      duration_seconds: number | null;
      video_status: ContentVideoState['status'] | null;
      video_failure_reason: string | null;
      playback_id: string | null;
    },
  ): Promise<PlaybackGrant> {
    if (media.video_status !== 'ready' || !media.playback_id) {
      // 409 rather than 404: the lesson exists and the caller may watch it,
      // it just cannot be played yet - and a player should say "processing",
      // not "not found".
      throw new ConflictException(
        media.video_status === 'errored'
          ? `That lesson's video could not be processed: ${media.video_failure_reason ?? 'no reason given'}`
          : 'That lesson is still being processed. Try again in a few minutes.',
      );
    }

    const ttl = playbackTtlSeconds();
    try {
      const signed = await this.video.signPlayback(media.playback_id, ttl);
      return {
        contentItemId: id,
        url: signed.url,
        expiresAt: signed.expiresAt.toISOString(),
        expiresInSeconds: ttl,
        contentType: signed.contentType,
        durationSeconds: media.duration_seconds,
        provider: 'mux',
        playbackId: signed.playbackId,
        playbackToken: signed.token,
      };
    } catch (error) {
      throw videoUnavailable(error);
    }
  }

  /**
   * Who may play a lesson, beyond who may see it in the library: the campus.
   *
   * A lesson filmed at one campus is listed only to people who work there
   * (`list` narrows by branchReach), and minting a link to it for somebody the
   * list hides it from would make the listing decorative. The same 404 as a
   * lesson that does not exist.
   *
   * Premium is not asked here. Whether somebody holds a paid lesson is
   * playback's own check, on a live course entitlement (S3-API-11), and it
   * applies to a Mux-hosted lesson exactly as to a file.
   */
  private async assertMayPlay(tenantId: string, userId: string, item: ContentRow): Promise<void> {
    if (!item.branch_id) return;
    const reach = await this.scope.branchReach(tenantId, userId);
    if (!reach.everyone && !reach.branchIds.includes(item.branch_id)) {
      throw new NotFoundException('No such library item.');
    }
  }

  /**
   * The playback gate, for a lesson of another kind's own service (a quiz,
   * S4-API-32): the item must be visible to the caller and in their reach,
   * and a premium one held - unless the caller is an author or reviewer (W
   * or better), which the answer says, so the service can show them more.
   */
  async mayOpen(tenantId: string, userId: string, id: string, kind: string): Promise<{ author: boolean; title: string; branchId: string | null }> {
    const item = await this.row(tenantId, userId, id);
    await this.assertMayPlay(tenantId, userId, item);
    if (item.kind !== kind) throw new NotFoundException(`That lesson is not a ${kind} lesson.`);
    const author = await this.maySeeUnapproved(tenantId, userId);
    if (item.visibility === 'premium' && !author) {
      const entitled = await this.db.withTenant(tenantId, async (client) => {
        const { rows } = await client.query<{ ok: boolean }>('SELECT course_content_entitled($1, $2) AS ok', [id, userId]);
        return rows[0]?.ok === true;
      });
      if (!entitled) throw new HttpException('That lesson is part of a paid course. Buy the course to open it.', HttpStatus.PAYMENT_REQUIRED);
    }
    return { author, title: item.title, branchId: item.branch_id };
  }

  // ------------------------------------------------------------ text lessons

  /**
   * A text lesson's body, for anybody who may play the lesson (S4-API-31):
   * its author and reviewers, a learner of the school's own course, a buyer
   * of a premium one. The same gate as playback, the same 402.
   */
  async lessonText(tenantId: string, userId: string, id: string): Promise<TextLesson> {
    const item = await this.row(tenantId, userId, id);
    await this.assertMayPlay(tenantId, userId, item);
    if (item.kind !== 'text') throw new NotFoundException('That lesson is not a text lesson.');
    if (item.visibility === 'premium' && !(await this.maySeeUnapproved(tenantId, userId))) {
      const entitled = await this.db.withTenant(tenantId, async (client) => {
        const { rows } = await client.query<{ ok: boolean }>('SELECT course_content_entitled($1, $2) AS ok', [id, userId]);
        return rows[0]?.ok === true;
      });
      if (!entitled) {
        throw new HttpException('That lesson is part of a paid course. Buy the course to read it.', HttpStatus.PAYMENT_REQUIRED);
      }
    }
    return this.textOf(tenantId, id, userId);
  }

  /**
   * The body with a short-lived link for each picture it names, for a reader
   * already allowed to read it - the school's own (above) or a network
   * buyer's, under the seller's tenant id (S3-API-52). `issuedTo` is recorded
   * in each link, never trusted.
   */
  async textOf(tenantId: string, id: string, issuedTo: string): Promise<TextLesson> {
    const { text, images } = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ body: string; version: number; word_count: number; updated_at: Date }>(
        'SELECT body, version, word_count, updated_at FROM content_text WHERE content_item_id = $1',
        [id],
      );
      const { rows: images } = await client.query<{ id: string; media_key: string; content_type: string }>(
        'SELECT id, media_key, content_type FROM content_text_image WHERE content_item_id = $1',
        [id],
      );
      return { text: rows[0], images };
    });
    const named = new Set(imageRefs(text?.body ?? ''));
    return {
      contentItemId: id,
      body: text?.body ?? '',
      version: text?.version ?? 0,
      wordCount: text?.word_count ?? 0,
      updatedAt: text?.updated_at.toISOString() ?? null,
      images: images
        .filter((img) => named.has(img.id) && tenantOf(img.media_key) === tenantId)
        .map((img) => ({ id: img.id, url: this.signedUrl(tenantId, id, img.media_key, issuedTo) })),
    };
  }

  /**
   * Saves a text lesson's body, sanitised, as a new version. Like a new film
   * behind a reviewed lesson, a changed body sends a reviewed lesson back to
   * pending: the approval was of the words that were there.
   */
  async setText(tenantId: string, userId: string, id: string, raw: string): Promise<SavedTextLesson> {
    // The same words again - an autosave, a double tap - change nothing and
    // write nothing, so they are answered before a transaction opens.
    const unchanged = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ body: string | null; images: string[] }>(
        `SELECT t.body, ARRAY(SELECT i.id::text FROM content_text_image i WHERE i.content_item_id = ci.id) AS images
           FROM content_item ci LEFT JOIN content_text t ON t.content_item_id = ci.id
          WHERE ci.id = $1 AND ci.kind = 'text'`,
        [id],
      );
      const row = rows[0];
      if (!row?.body) return null;
      const clean = sanitiseLessonBody(raw, new Set(row.images));
      return clean.body === row.body ? clean.removed : null;
    });
    if (unchanged) return { ...(await this.textOf(tenantId, id, userId)), removed: unchanged };

    const saved = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ kind: string; title: string; branch_id: string | null; school_review_state: string }>(
        'SELECT kind, title, branch_id, school_review_state FROM content_item WHERE id = $1 FOR UPDATE',
        [id],
      );
      const item = rows[0];
      if (!item) throw new NotFoundException('No such library item.');
      if (item.kind !== 'text') throw new UnprocessableEntityException('Only a text lesson has a written body.');

      const { rows: own } = await client.query<{ id: string }>('SELECT id FROM content_text_image WHERE content_item_id = $1', [id]);
      const clean = sanitiseLessonBody(raw, new Set(own.map((r) => r.id)));
      if (!clean.body) throw new UnprocessableEntityException('A text lesson needs some words.');
      if (clean.body.length > MAX_BODY_CHARS) throw new PayloadTooLargeException('A text lesson is at most 100,000 characters.');

      const { rows: before } = await client.query<{ body: string; version: number }>(
        'SELECT body, version FROM content_text WHERE content_item_id = $1 FOR UPDATE',
        [id],
      );
      const was = before[0];
      if (was && was.body === clean.body) {
        // Raced with an identical save: nothing changes, and the transaction says so.
        audit({ action: 'content.text_unchanged', entityType: 'content_item', entityId: id, summary: `"${item.title}" saved with no change` });
        return { version: was.version, removed: clean.removed, changed: false };
      }

      const { rows: after } = await client.query<{ version: number }>(
        `INSERT INTO content_text (tenant_id, content_item_id, body, word_count, updated_by_user_id)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4)
         ON CONFLICT (tenant_id, content_item_id) DO UPDATE
            SET body = excluded.body, word_count = excluded.word_count,
                updated_by_user_id = excluded.updated_by_user_id, version = content_text.version + 1
         RETURNING version`,
        [id, clean.body, clean.wordCount, userId],
      );
      const version = after[0]?.version ?? 1;

      const wasReviewed = item.school_review_state !== 'pending';
      if (wasReviewed) {
        await client.query(
          `UPDATE content_item
              SET school_review_state = 'pending', school_reviewed_by = NULL, school_reviewed_at = NULL,
                  school_review_note = NULL, network_review_state = 'not_submitted',
                  visibility = CASE WHEN visibility = 'network' THEN 'school' ELSE visibility END
            WHERE id = $1`,
          [id],
        );
      }
      audit({
        action: was ? 'content.text_edited' : 'content.text_written',
        entityType: 'content_item',
        entityId: id,
        branchId: item.branch_id ?? undefined,
        summary: `"${item.title}", version ${version}: ${clean.wordCount} words`,
        before: was ? { version: was.version } : undefined,
        after: { version, wordCount: clean.wordCount, removed: clean.removed, backToReview: wasReviewed },
      });
      return { version, removed: clean.removed, changed: true };
    });
    return { ...(await this.textOf(tenantId, id, userId)), removed: saved.removed };
  }

  /** A picture for a text lesson's body: stored under the lesson, named in the body as image:<id>. */
  async addTextImage(tenantId: string, userId: string, id: string, body: Buffer, contentType: string): Promise<TextImageUploaded> {
    const kind = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ kind: string }>('SELECT kind FROM content_item WHERE id = $1', [id]);
      return rows[0]?.kind;
    });
    if (!kind) throw new NotFoundException('No such library item.');
    if (kind !== 'text') throw new UnprocessableEntityException('Only a text lesson takes pictures in its body.');
    if (!(TEXT_IMAGE_TYPES as readonly string[]).includes(contentType)) {
      throw new UnprocessableEntityException('A picture is a PNG, JPEG, WebP or GIF.');
    }
    if (body.length > MAX_TEXT_IMAGE_BYTES) throw new PayloadTooLargeException('A picture is at most 5 MB.');

    const key = objectKey(tenantId, 'lms-text', id);
    await this.files.put(key, body, contentType);
    const imageId = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO content_text_image (tenant_id, content_item_id, media_key, content_type, byte_size, created_by_user_id)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)
         RETURNING id`,
        [id, key, contentType, body.length, userId],
      );
      const created = rows[0]?.id;
      audit({
        action: 'content.text_image_added',
        entityType: 'content_item',
        entityId: id,
        summary: `A ${Math.max(1, Math.round(body.length / 1024))} KB picture for a text lesson`,
        after: { imageId: created, contentType, bytes: body.length },
      });
      return created as string;
    });
    return { id: imageId, url: this.signedUrl(tenantId, id, key, userId), markdown: `![](image:${imageId})` };
  }

  private signedUrl(tenantId: string, contentItemId: string, mediaKey: string, issuedTo: string): string {
    const expiresAt = Math.floor(Date.now() / 1000) + playbackTtlSeconds();
    return `/v1/learning/media/${signPlaybackGrant({ tenantId, contentItemId, mediaKey, issuedTo, expiresAt }, playbackSecret())}`;
  }

  /** Best effort: an asset nobody points at costs storage, not correctness. */
  private async removeHostedAsset(assetId: string): Promise<void> {
    if (this.video.missingConfiguration().length) return;
    await this.video.deleteAsset(assetId).catch((error: unknown) => {
      this.logger.warn(`Could not remove replaced video asset: ${(error as Error).message}`);
    });
  }

  // ------------------------------------------------------------------ helpers

  /**
   * Whether this caller may see content that has not been approved.
   *
   * W or better on `smart_lms`. Not a role test - the level is a row on
   * role_permission, and a school that authors a librarian role with W gets
   * this for free without anybody editing this file.
   */
  private async maySeeUnapproved(tenantId: string, userId: string): Promise<boolean> {
    const access = await this.permissions.accessTo({ tenantId, userId, module: 'smart_lms' });
    // The guard has already refused anybody with nothing, so null here means
    // a grant that expired between the guard and this query. Treat it as the
    // narrowest answer rather than as an error.
    if (!access) throw new ForbiddenException('No access to the content library.');
    return RANK[access.level] >= RANK.W;
  }

  private summary(row: ContentRow): ContentSummary {
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      description: row.description,
      branchId: row.branch_id,
      classId: row.class_id,
      subjectId: row.subject_id,
      origin: row.origin,
      authorName: row.author_name,
      language: row.language,
      visibility: row.visibility,
      schoolReviewState: row.school_review_state,
      networkReviewState: row.network_review_state,
      durationSeconds: row.duration_seconds,
      hasMedia: row.has_media,
      createdAt: row.created_at.toISOString(),
    };
  }

  private detail(row: ContentRow): ContentDetail {
    return {
      ...this.summary(row),
      video: row.video_status
        ? {
            provider: 'mux',
            status: row.video_status,
            failureReason: row.video_failure_reason,
            captionLanguage: row.video_caption_language,
            hasTranscript: row.video_has_transcript ?? false,
          }
        : null,
      reviewedByName: row.reviewed_by_name,
      reviewedAt: row.reviewed_at?.toISOString() ?? null,
      reviewNote: row.review_note,
      cueCount: Number(row.cue_count),
      usedInCourses: Number(row.used_in_courses),
      body: row.body,
      derivedFromId: row.derived_from_id,
    };
  }
}

/**
 * The video service's credentials are missing: a 503 that names which.
 *
 * 503 rather than 500 because nothing is broken - the deployment has not been
 * given its Mux keys yet - and the rest of the API keeps working without them.
 */
export function videoUnavailable(error: unknown): unknown {
  if (error instanceof VideoNotConfiguredError) {
    return new ServiceUnavailableException(error.message);
  }
  return error;
}

/** A decision met again. Thrown inside the transaction so it rolls back with it. */
export class AlreadyDecided extends Error {
  constructor(readonly state: string) {
    super(`already ${state}`);
    this.name = 'AlreadyDecided';
  }
}

/**
 * The database's refusals, in words a screen can act on.
 *
 * The invariants are 0034's and are not re-implemented here. Anything
 * unrecognised is rethrown rather than flattened into a 400, because a 400 on
 * an unknown fault sends somebody looking at their own request for a bug that
 * is ours.
 */
export function translateLearning(error: unknown): unknown {
  const code = (error as { code?: string }).code;
  const constraint = (error as { constraint?: string }).constraint;
  const message = (error as { message?: string }).message ?? '';

  if (error instanceof AlreadyDecided) {
    return new ConflictException(
      `That library item is already ${error.state}. An approval names the person who gave ` +
        'it, so a second one is a new decision rather than a repeat of this one.',
    );
  }

  if (/cannot be put in a course/.test(message)) {
    return new UnprocessableEntityException(
      'That content has not been approved by this school, so it cannot go in a playlist. ' +
        'A school administrator approves library content before children are assigned it.',
    );
  }
  if (/has no timeline to put a transcript cue on/.test(message)) {
    return new UnprocessableEntityException(
      'Only timed media carries a transcript. A page of notes has nothing to seek to.',
    );
  }
  if (/past the end of a .* media file/.test(message)) {
    return new UnprocessableEntityException(
      'The transcript runs past the end of the media, so the two disagree about the same ' +
        'lesson. A search hit would seek the player to a point that does not exist.',
    );
  }

  if (code === '23505') {
    if (constraint === 'course_title_unique_per_class') {
      return new ConflictException(
        'A course with that title already exists for that class and year. The duplicate is ' +
          'the one a teacher finds by enrolling half a class in the wrong course.',
      );
    }
    if (constraint === 'course_item_content_once') {
      return new ConflictException(
        'That lesson is in the playlist twice. The same lesson twice is a mistake, not a ' +
          'repetition.',
      );
    }
    if (constraint === 'content_transcript_cue_one_per_timecode') {
      return new ConflictException('Two cues share a timecode in this lesson.');
    }
    return new ConflictException('That already exists at this school.');
  }

  if (code === '23503') {
    if (constraint?.includes('branch')) {
      return new UnprocessableEntityException('No such campus at this school.');
    }
    if (constraint?.includes('class')) {
      return new UnprocessableEntityException('No such class at this school.');
    }
    if (constraint?.includes('subject')) {
      return new UnprocessableEntityException('No such subject at this school.');
    }
    if (constraint?.includes('student')) {
      return new UnprocessableEntityException('No such child at this school.');
    }
    if (constraint?.includes('content')) {
      return new UnprocessableEntityException('No such library item at this school.');
    }
    if (constraint?.includes('course')) {
      return new UnprocessableEntityException('No such course at this school.');
    }
    return new UnprocessableEntityException('That refers to something this school does not have.');
  }

  if (code === '23514') {
    if (constraint === 'content_item_approval_names_a_human') {
      // The constraint that encodes "AI proposes, a human commits". Reaching
      // it means a handler tried to approve without a reviewer, which is a bug
      // here rather than a bad request - but it must never become a 500 that
      // somebody silences by dropping the constraint.
      return new UnprocessableEntityException(
        'An approval names the human who gave it. Nothing can approve library content ' +
          'without an account answering for it.',
      );
    }
    if (constraint === 'content_item_duration_is_for_timed_media') {
      return new UnprocessableEntityException(
        'Only a video has a length in seconds, and every video has one.',
      );
    }
    if (constraint === 'content_item_rejection_has_a_reason') {
      return new UnprocessableEntityException('A rejection says why.');
    }
    if (constraint === 'content_item_network_needs_school_approval') {
      return new UnprocessableEntityException(
        'A school cannot push to the network what it has not approved itself.',
      );
    }
    if (constraint === 'content_item_language_shape') {
      return new UnprocessableEntityException(
        'That is not a language tag. Lower-case BCP 47, such as en or hi.',
      );
    }
    return new UnprocessableEntityException('That is not a value this record may hold.');
  }

  return error;
}
