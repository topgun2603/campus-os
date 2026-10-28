import type { IncomingHttpHeaders } from 'node:http';

/**
 * The video service, as the rest of the API sees it.
 *
 * ADR-0013 chose Mux, and this is the seam that keeps that a decision rather
 * than an entanglement: the learning module asks for an upload URL, a signed
 * playback token and a transcript, and hears back about uploads and assets
 * in its own vocabulary. Nothing outside src/video names Mux, so switching
 * provider is a second implementation of this class and one line in
 * VideoModule.
 *
 * An abstract class rather than an interface because Nest injects by class:
 * the class is the token, the same way FileStore is.
 */
export abstract class VideoProvider {
  /** Recorded on content_video.provider. */
  abstract readonly name: 'mux';

  /**
   * The configuration names that are missing, empty when there are none.
   *
   * Names only, never values. A 503 that says which variable is unset is the
   * reply that gets a deployment fixed; one that echoed a value would put a
   * secret in a response body.
   */
  abstract missingConfiguration(): string[];

  /**
   * A one-time URL the teacher's browser PUTs the file to.
   *
   * The bytes go from the browser to the provider and never through this
   * service - which is the whole point, since a lesson is hundreds of
   * megabytes and this process has a heap.
   */
  abstract createDirectUpload(request: DirectUploadRequest): Promise<DirectUpload>;

  /**
   * Verifies a webhook's signature over its exact bytes and translates it.
   *
   * Throws WebhookSignatureError for anything unsigned, mis-signed or stale.
   * It never returns an event it did not verify, so a caller cannot forget to
   * check.
   */
  abstract readWebhook(raw: Buffer, headers: IncomingHttpHeaders): Promise<VideoEvent>;

  /** A short-lived signed token for one playback id. */
  abstract signPlayback(playbackId: string, ttlSeconds: number): Promise<SignedPlayback>;

  /**
   * A short-lived signed URL for one still frame of a signed playback id, at
   * `timeSeconds` into the video. The parameters are inside the token, so the
   * URL cannot be edited to take a different frame.
   */
  abstract signThumbnail(playbackId: string, timeSeconds: number, ttlSeconds: number): Promise<SignedImage>;

  /** The plain text of one generated caption track. */
  abstract fetchTranscript(playbackId: string, trackId: string): Promise<string>;

  /** Removes an asset nobody points at any more. Best effort; callers swallow failures. */
  abstract deleteAsset(assetId: string): Promise<void>;
}

export interface DirectUploadRequest {
  /** The console's origin, so the provider answers the browser's CORS preflight. */
  readonly corsOrigin: string;
  /** Language to generate captions in, or null for none. */
  readonly captionLanguage: string | null;
  /**
   * Our content item id, for finding the asset in the provider's dashboard.
   * Never read back: the tenant is resolved from ids we stored, not from this.
   */
  readonly reference: string;
}

export interface DirectUpload {
  readonly uploadId: string;
  readonly uploadUrl: string;
  /** When the URL stops accepting a file. */
  readonly expiresAt: Date;
}

export interface SignedPlayback {
  readonly playbackId: string;
  readonly token: string;
  /** An HLS URL with the token in it, for a player that takes one string. */
  readonly url: string;
  readonly contentType: string;
  readonly expiresAt: Date;
}

/** A signed still image: one frame of a video, its URL carrying the token. */
export interface SignedImage {
  readonly url: string;
  readonly expiresAt: Date;
}

/**
 * What happened, in our words.
 *
 * Every variant carries the provider's event id - what makes a retry
 * recognisable - and the ids the tenant is resolved from. Nothing carries a
 * tenant, because nothing the provider sends is allowed to name one.
 */
export type VideoEvent =
  | {
      readonly kind: 'upload.asset_created';
      readonly eventId: string;
      readonly type: string;
      readonly uploadId: string;
      readonly assetId: string;
    }
  | {
      readonly kind: 'asset.ready';
      readonly eventId: string;
      readonly type: string;
      readonly assetId: string;
      readonly uploadId: string | null;
      /** The signed playback id, or null when the asset has none. */
      readonly playbackId: string | null;
      readonly durationSeconds: number | null;
      /** The video track's size in pixels, or null when the provider did not say. */
      readonly width: number | null;
      readonly height: number | null;
    }
  | {
      readonly kind: 'asset.errored';
      readonly eventId: string;
      readonly type: string;
      readonly assetId: string;
      readonly uploadId: string | null;
      readonly reason: string;
    }
  | {
      readonly kind: 'upload.failed';
      readonly eventId: string;
      readonly type: string;
      readonly uploadId: string;
      readonly reason: string;
    }
  | {
      readonly kind: 'transcript.ready';
      readonly eventId: string;
      readonly type: string;
      readonly assetId: string;
      readonly trackId: string;
      readonly languageCode: string | null;
    }
  | {
      /** Signed and genuine, and nothing this service acts on. */
      readonly kind: 'other';
      readonly eventId: string;
      readonly type: string;
    };

/** Unsigned, mis-signed, or signed too long ago to be anything but a replay. */
export class WebhookSignatureError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = 'WebhookSignatureError';
  }
}

/** The provider's credentials are not in the environment. */
export class VideoNotConfiguredError extends Error {
  constructor(readonly missing: readonly string[]) {
    super(
      `Video is not configured: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} ` +
        'not set. They belong in Secrets Manager or the local .env, never in the repository.',
    );
    this.name = 'VideoNotConfiguredError';
  }
}
