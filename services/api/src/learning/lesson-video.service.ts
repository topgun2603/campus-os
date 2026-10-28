import type { IncomingHttpHeaders } from 'node:http';
import {
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
  ConflictException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { AuditRecorder } from '../database/audit';
import { ScopeService } from '../authz/scope.service';
import { FileStore } from '../storage/storage.service';
import { captionLanguageFor } from '../video/mux.provider';
import {
  type VideoEvent,
  VideoNotConfiguredError,
  VideoProvider,
  WebhookSignatureError,
} from '../video/video-provider';
import { translateLearning, videoUnavailable } from './library.service';
import type { ContentVideoUpload } from './learning.dto';

/** What a webhook delivery came to. Answered as `{ status }`, always with a 200. */
export type VideoWebhookOutcome = 'applied' | 'duplicate' | 'ignored' | 'unknown';

interface VideoRow {
  id: string;
  content_item_id: string;
  upload_id: string;
  asset_id: string | null;
  playback_id: string | null;
  status: 'awaiting_upload' | 'processing' | 'ready' | 'errored';
  transcript_track_id: string | null;
  title: string;
  branch_id: string | null;
}

/** Thrown inside the transaction to roll it back and answer with an outcome. */
class Settled extends Error {
  constructor(readonly outcome: VideoWebhookOutcome) {
    super(outcome);
    this.name = 'Settled';
  }
}

/**
 * Lesson video on Mux: the upload a teacher's browser sends straight to Mux,
 * and the webhooks that tell us what became of it. S3-OPS-01, ADR-0013.
 *
 * THE STATE MACHINE.
 *
 *     awaiting_upload --upload.asset_created--> processing --asset.ready--> ready
 *            |                                      |
 *            +--upload.errored/cancelled--+         +--asset.errored--+
 *                                         v                           v
 *                                      errored                     errored
 *
 * asset.ready may also arrive straight from awaiting_upload: Mux does not
 * promise delivery order, and a ready asset is ready however we heard of it.
 * A transcript arrives on a ready asset and replaces any earlier one.
 *
 * Every transition writes audit_event in its own transaction, and every
 * webhook that caused one writes its event id to the ledger in the same
 * transaction - so a retry finds the id and changes nothing.
 */
@Injectable()
export class LessonVideoService {
  private readonly logger = new Logger('LessonVideo');

  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly files: FileStore,
    private readonly video: VideoProvider,
  ) {}

  // ------------------------------------------------------------------ upload

  async createUpload(
    tenantId: string,
    userId: string,
    contentItemId: string,
    corsOrigin: string,
  ): Promise<ContentVideoUpload> {
    // Refused before anything is read, so an unconfigured deployment says so
    // rather than a 404 that sends somebody looking for a missing lesson.
    const missing = this.video.missingConfiguration();
    if (missing.length) throw videoUnavailable(new VideoNotConfiguredError(missing));

    const item = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        kind: string;
        branch_id: string | null;
        language: string;
      }>('SELECT kind, branch_id, language FROM content_item WHERE id = $1', [contentItemId]);
      return rows[0];
    });
    if (!item) throw new NotFoundException('No such library item.');

    /*
     * The campus, as the library listing applies it. A teacher at one campus
     * cannot put a film behind another campus's lesson, and is told the same
     * thing as for a lesson that does not exist.
     */
    if (item.branch_id) {
      const reach = await this.scope.branchReach(tenantId, userId);
      if (!reach.everyone && !reach.branchIds.includes(item.branch_id)) {
        throw new NotFoundException('No such library item.');
      }
    }

    if (item.kind !== 'video') {
      throw new UnprocessableEntityException(
        `A ${item.kind} is not a video, so it is not uploaded to the video service. ` +
          'Attach a file to it instead.',
      );
    }

    const captionLanguage = captionLanguageFor(item.language);

    /*
     * Mux first, then the row.
     *
     * The other order would leave a row naming an upload that does not exist.
     * This order can leave an upload at Mux that no row names, if the write
     * below fails - and an unused direct upload simply times out after an
     * hour, with nothing to clean up and nothing to bill.
     */
    const upload = await this.video
      .createDirectUpload({ corsOrigin, captionLanguage, reference: contentItemId })
      .catch((error: unknown) => {
        throw videoUnavailable(error);
      });

    const previous = await this.db
      .mutate(async (client, audit) => {
        const before = await client.query<{
          title: string;
          branch_id: string | null;
          media_key: string | null;
          school_review_state: string;
          asset_id: string | null;
          had_video: boolean;
        }>(
          `SELECT ci.title, ci.branch_id, ci.media_key, ci.school_review_state,
                  v.asset_id, (v.id IS NOT NULL) AS had_video
             FROM content_item ci
             LEFT JOIN content_video v ON v.content_item_id = ci.id
            WHERE ci.id = $1
            FOR UPDATE OF ci`,
          [contentItemId],
        );
        const was = before.rows[0];
        if (!was) throw new NotFoundException('No such library item.');

        await client.query(
          `INSERT INTO content_video
             (tenant_id, content_item_id, provider, upload_id, caption_language,
              created_by_user_id)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (tenant_id, content_item_id) DO UPDATE
             SET provider = EXCLUDED.provider,
                 upload_id = EXCLUDED.upload_id,
                 asset_id = NULL,
                 playback_id = NULL,
                 status = 'awaiting_upload',
                 failure_reason = NULL,
                 caption_language = EXCLUDED.caption_language,
                 transcript_track_id = NULL,
                 transcript_text = NULL,
                 transcript_stored_at = NULL,
                 created_by_user_id = EXCLUDED.created_by_user_id`,
          [tenantId, contentItemId, this.video.name, upload.uploadId, captionLanguage, userId],
        );

        /*
         * A new film is a new review, for the reason setMedia gives: an
         * approval is somebody saying they watched *this* one. And the file in
         * our own store goes, so a lesson has one source of media - otherwise
         * playback would go on serving the old film from the other place.
         */
        const wasReviewed = was.school_review_state !== 'pending';
        await client.query(
          `UPDATE content_item
              SET media_key = NULL,
                  media_content_type = NULL,
                  school_review_state = CASE WHEN $2 THEN 'pending' ELSE school_review_state END,
                  school_reviewed_by  = CASE WHEN $2 THEN NULL ELSE school_reviewed_by END,
                  school_reviewed_at  = CASE WHEN $2 THEN NULL ELSE school_reviewed_at END,
                  school_review_note  = CASE WHEN $2 THEN NULL ELSE school_review_note END,
                  network_review_state =
                    CASE WHEN $2 THEN 'not_submitted' ELSE network_review_state END,
                  visibility = CASE WHEN $2 AND visibility = 'network' THEN 'school'
                                    ELSE visibility END
            WHERE id = $1`,
          [contentItemId, wasReviewed],
        );

        audit({
          action: 'content.video_upload_created',
          entityType: 'content_item',
          entityId: contentItemId,
          branchId: was.branch_id ?? undefined,
          summary:
            `An upload to the video service was opened for "${was.title}"` +
            (captionLanguage ? `, with ${captionLanguage} captions` : ', with no captions') +
            (wasReviewed ? '; the review was cleared because the film is changing' : ''),
          after: {
            provider: this.video.name,
            captionLanguage,
            replacedHostedVideo: was.had_video,
            replacedFile: Boolean(was.media_key),
            returnedToReview: wasReviewed,
          },
        });

        return { mediaKey: was.media_key, assetId: was.asset_id };
      })
      .catch((error: unknown) => {
        throw translateLearning(error);
      });

    if (previous.mediaKey) await this.files.remove(previous.mediaKey).catch(() => undefined);
    if (previous.assetId) {
      await this.video.deleteAsset(previous.assetId).catch((error: unknown) => {
        this.logger.warn(`Could not remove replaced video asset: ${(error as Error).message}`);
      });
    }

    return {
      contentItemId,
      uploadUrl: upload.uploadUrl,
      expiresAt: upload.expiresAt.toISOString(),
      status: 'awaiting_upload',
      captionLanguage,
    };
  }

  // ----------------------------------------------------------------- webhook

  /**
   * One webhook delivery, verified, resolved and applied at most once.
   *
   * The signature is checked before a byte of the body is believed. The
   * tenant is then found from ids we stored, through app_resolve_video - the
   * payload's own passthrough is never read. And the event id goes into the
   * ledger in the transaction that applies it, so a retry is a no-op.
   */
  async receiveWebhook(raw: Buffer, headers: IncomingHttpHeaders): Promise<VideoWebhookOutcome> {
    const missing = this.video.missingConfiguration();
    // Unconfigured is not "accept anything": without the secret there is no
    // telling Mux from anybody else.
    if (missing.length) throw videoUnavailable(new VideoNotConfiguredError(missing));

    let event: VideoEvent;
    try {
      event = await this.video.readWebhook(raw, headers);
    } catch (error) {
      if (error instanceof WebhookSignatureError) {
        // Logged, not returned: the person debugging the endpoint needs the
        // reason and the person guessing at it does not.
        this.logger.warn(`Video webhook refused: ${error.message}`);
        throw new UnauthorizedException('Bad signature.');
      }
      throw videoUnavailable(error);
    }

    if (event.kind === 'other') return 'ignored';

    const refs = refsOf(event);
    const resolved = await this.db.resolveVideoByRef(this.video.name, refs.uploadId, refs.assetId);
    // Not ours: another environment sharing the Mux account, or a lesson
    // deleted since. A 200, because a retry will not make it ours.
    if (!resolved) return 'unknown';

    const seen = await this.db.withTenant(resolved.tenantId, async (client) => {
      const { rows } = await client.query(
        'SELECT 1 FROM video_webhook_event WHERE provider = $1 AND event_id = $2',
        [this.video.name, event.eventId],
      );
      return rows.length > 0;
    });
    if (seen) return 'duplicate';

    // The transcript is fetched before the transaction, never inside it: a
    // slow response from Mux must not hold a row lock.
    let transcript: string | null = null;
    if (event.kind === 'transcript.ready') {
      const row = await this.db.withTenant(resolved.tenantId, (client) =>
        this.lock(client, resolved.id, false),
      );
      if (!row || row.asset_id !== event.assetId) return 'ignored';
      if (row.status !== 'ready' || !row.playback_id) {
        /*
         * A caption track before the asset is ready. Mux does not promise
         * order, and the text cannot be fetched without the playback id. A
         * non-2xx makes Mux retry, by which time the asset will be ready.
         */
        throw new ConflictException('The asset is not ready yet; retry.');
      }
      transcript = (await this.video.fetchTranscript(row.playback_id, event.trackId)).trim();
    }

    return this.db
      .mutateAsTenant({ tenantId: resolved.tenantId, actorLabel: 'Mux webhook' }, async (client, audit) => {
        const recorded = await client.query(
          `INSERT INTO video_webhook_event
             (tenant_id, provider, event_id, event_type, content_video_id)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (provider, event_id) DO NOTHING
           RETURNING id`,
          [resolved.tenantId, this.video.name, event.eventId, event.type, resolved.id],
        );
        // A concurrent delivery of the same event got there first.
        if (!recorded.rowCount) throw new Settled('duplicate');

        const row = await this.lock(client, resolved.id, true);
        if (!row) throw new Settled('ignored');

        const changed = await this.apply(client, audit, row, event, transcript);
        if (!changed) throw new Settled('ignored');
        return 'applied' as const;
      })
      .catch((error: unknown) => {
        if (error instanceof Settled) return error.outcome;
        throw error;
      });
  }

  private async lock(client: PoolClient, id: string, forUpdate: boolean): Promise<VideoRow | undefined> {
    const { rows } = await client.query<VideoRow>(
      `SELECT v.id, v.content_item_id, v.upload_id, v.asset_id, v.playback_id, v.status,
              v.transcript_track_id, ci.title, ci.branch_id
         FROM content_video v
         JOIN content_item ci ON ci.id = v.content_item_id
        WHERE v.id = $1
        ${forUpdate ? 'FOR UPDATE OF v' : ''}`,
      [id],
    );
    return rows[0];
  }

  /**
   * One transition, or false when the event changes nothing.
   *
   * Every check here is against the row as it stands, locked: whether this
   * event is about the upload this lesson is waiting on, and whether the
   * lesson is in a state the event moves it out of. A late event for a film
   * that has since been replaced matches neither and is ignored.
   */
  private async apply(
    client: PoolClient,
    audit: AuditRecorder,
    row: VideoRow,
    event: Exclude<VideoEvent, { kind: 'other' }>,
    transcript: string | null,
  ): Promise<boolean> {
    const base = {
      entityType: 'content_item',
      entityId: row.content_item_id,
      branchId: row.branch_id ?? undefined,
    } as const;
    const ours = (assetId: string, uploadId: string | null) =>
      row.asset_id ? row.asset_id === assetId : uploadId === row.upload_id;
    const pending = row.status === 'awaiting_upload' || row.status === 'processing';

    switch (event.kind) {
      case 'upload.asset_created': {
        if (event.uploadId !== row.upload_id || row.status !== 'awaiting_upload') return false;
        await client.query(
          "UPDATE content_video SET status = 'processing', asset_id = $2 WHERE id = $1",
          [row.id, event.assetId],
        );
        audit({
          ...base,
          action: 'content.video_processing',
          summary: `The film for "${row.title}" arrived at the video service and is being processed`,
          before: { status: row.status },
          after: { status: 'processing' },
        });
        return true;
      }

      case 'asset.ready': {
        if (!ours(event.assetId, event.uploadId) || !pending) return false;

        if (!event.playbackId) {
          // Every asset is created signed-only. One without a signed id is
          // one we cannot play without making it public, which we will not.
          return this.fail(client, audit, row, base, event.assetId,
            'The video service produced no signed playback id for this film.');
        }

        // The size, when the provider gave it: whether a clip is vertical (ADR-0024).
        await client.query(
          `UPDATE content_video
              SET status = 'ready', asset_id = $2, playback_id = $3, failure_reason = NULL,
                  width = $4, height = $5
            WHERE id = $1`,
          [row.id, event.assetId, event.playbackId, event.width, event.height],
        );

        /*
         * The film's real length replaces the one the browser probed.
         *
         * 0034 needs a video to have a duration from the moment it exists, so
         * the console sends its best reading when it creates the row; Mux's
         * is the measured one. Rounded up, so a 0.4 second clip is one second
         * long rather than refused by the positive-duration CHECK.
         */
        const seconds = event.durationSeconds ? Math.max(1, Math.ceil(event.durationSeconds)) : null;
        if (seconds) {
          await client.query('UPDATE content_item SET duration_seconds = $2 WHERE id = $1', [
            row.content_item_id,
            seconds,
          ]);
        }

        audit({
          ...base,
          action: 'content.video_ready',
          summary: `The film for "${row.title}" is ready to play` +
            (seconds ? ` (${seconds} seconds)` : ''),
          before: { status: row.status },
          after: { status: 'ready', durationSeconds: seconds },
        });
        return true;
      }

      case 'asset.errored': {
        if (!ours(event.assetId, event.uploadId) || !pending) return false;
        return this.fail(client, audit, row, base, event.assetId, event.reason);
      }

      case 'upload.failed': {
        if (event.uploadId !== row.upload_id || row.status !== 'awaiting_upload') return false;
        return this.fail(client, audit, row, base, null, event.reason);
      }

      case 'transcript.ready': {
        if (row.asset_id !== event.assetId || row.status !== 'ready' || !transcript) return false;
        await client.query(
          `UPDATE content_video
              SET transcript_track_id = $2, transcript_text = $3, transcript_stored_at = now()
            WHERE id = $1`,
          [row.id, event.trackId, transcript],
        );
        audit({
          ...base,
          action: 'content.transcript_stored',
          summary:
            `The generated transcript of "${row.title}" was stored for search` +
            (row.transcript_track_id ? ', replacing the previous one' : ''),
          // The size and the language, never the text: the audit trail is read
          // by people the library's own permissions were not written for.
          after: {
            languageCode: event.languageCode,
            characters: transcript.length,
            words: transcript.split(/\s+/).filter(Boolean).length,
            replaced: Boolean(row.transcript_track_id),
          },
        });
        return true;
      }
    }
  }

  private async fail(
    client: PoolClient,
    audit: AuditRecorder,
    row: VideoRow,
    base: { entityType: string; entityId: string; branchId: string | undefined },
    assetId: string | null,
    reason: string,
  ): Promise<true> {
    const why = reason.trim().slice(0, 1000) || 'The video service gave no reason.';
    await client.query(
      `UPDATE content_video
          SET status = 'errored', failure_reason = $2, asset_id = coalesce($3, asset_id)
        WHERE id = $1`,
      [row.id, why, assetId],
    );
    audit({
      ...base,
      action: 'content.video_failed',
      summary: `The film for "${row.title}" could not be processed`,
      reason: why,
      before: { status: row.status },
      after: { status: 'errored' },
    });
    return true;
  }
}

/** The ids a webhook names, which are all the tenant is ever resolved from. */
function refsOf(event: Exclude<VideoEvent, { kind: 'other' }>): {
  uploadId: string | null;
  assetId: string | null;
} {
  switch (event.kind) {
    case 'upload.asset_created':
      // By upload id only: the asset id is the news, not something we hold.
      return { uploadId: event.uploadId, assetId: null };
    case 'asset.ready':
    case 'asset.errored':
      return { uploadId: event.uploadId, assetId: event.assetId };
    case 'upload.failed':
      return { uploadId: event.uploadId, assetId: null };
    case 'transcript.ready':
      return { uploadId: null, assetId: event.assetId };
  }
}
