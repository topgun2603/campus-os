import type { IncomingHttpHeaders } from 'node:http';
import { Injectable } from '@nestjs/common';
import Mux from '@mux/mux-node';
import {
  type DirectUpload,
  type DirectUploadRequest,
  type SignedImage,
  type SignedPlayback,
  type VideoEvent,
  VideoNotConfiguredError,
  VideoProvider,
  WebhookSignatureError,
} from './video-provider';

/**
 * Mux, through its official SDK. ADR-0013.
 *
 * Unlike Razorpay, which is three REST calls over `fetch`, this takes the
 * vendor package: signed playback is an RS256 JWT with Mux's own claims, and
 * the webhook signature is Mux's own header format. Both are things the SDK
 * maintains against Mux's changes and we would otherwise re-derive from
 * documentation and get subtly wrong.
 *
 * Credentials are read per call, never at import. The OpenAPI emitter boots
 * the whole application to read its routes, and a module that needed Mux keys
 * to construct would make generating the contract require production secrets.
 */
export interface MuxConfig {
  tokenId: string;
  tokenSecret: string;
  webhookSecret: string;
  signingKeyId: string;
  /** Base64 of the PEM, exactly as the Mux dashboard hands it over. */
  signingKeyPrivate: string;
  /** Only for pointing the tests at a fake. */
  baseUrl: string | undefined;
  streamBaseUrl: string;
  imageBaseUrl: string;
}

export const MUX_ENV = [
  'MUX_TOKEN_ID',
  'MUX_TOKEN_SECRET',
  'MUX_WEBHOOK_SECRET',
  'MUX_SIGNING_KEY_ID',
  'MUX_SIGNING_KEY_PRIVATE',
] as const;

export function missingMuxConfig(env: NodeJS.ProcessEnv = process.env): string[] {
  return MUX_ENV.filter((name) => !env[name]?.trim());
}

export function readMuxConfig(env: NodeJS.ProcessEnv = process.env): MuxConfig | null {
  if (missingMuxConfig(env).length) return null;
  const read = (name: (typeof MUX_ENV)[number]) => (env[name] ?? '').trim();
  return {
    tokenId: read('MUX_TOKEN_ID'),
    tokenSecret: read('MUX_TOKEN_SECRET'),
    webhookSecret: read('MUX_WEBHOOK_SECRET'),
    signingKeyId: read('MUX_SIGNING_KEY_ID'),
    signingKeyPrivate: read('MUX_SIGNING_KEY_PRIVATE'),
    baseUrl: env['MUX_BASE_URL']?.trim() || undefined,
    streamBaseUrl: (env['MUX_STREAM_BASE_URL']?.trim() || 'https://stream.mux.com').replace(
      /\/+$/,
      '',
    ),
    imageBaseUrl: (env['MUX_IMAGE_BASE_URL']?.trim() || 'https://image.mux.com').replace(/\/+$/, ''),
  };
}

/**
 * The languages Mux generates captions in, as its API enumerates them.
 *
 * No Hindi, and that was checked rather than assumed: the SDK's
 * AssetGeneratedSubtitleSettings lists twenty-two languages and 'auto', and
 * Hindi is not among them. 'auto' is not used either, because auto-detection
 * can only choose from this list - a Hindi lesson would come back transcribed
 * as whichever of these it sounded most like, which is a transcript that looks
 * like it worked and matches nothing a child types.
 */
export const MUX_CAPTION_LANGUAGES = [
  'en', 'es', 'it', 'pt', 'de', 'fr', 'pl', 'ru', 'nl', 'ca', 'tr',
  'sv', 'uk', 'no', 'fi', 'sk', 'el', 'cs', 'hr', 'da', 'ro', 'bg',
] as const;

type MuxCaptionLanguage = (typeof MUX_CAPTION_LANGUAGES)[number];

/** The caption language for a lesson in `language`, or null when Mux has none. */
export function captionLanguageFor(language: string): MuxCaptionLanguage | null {
  // 'en-in' is English for this purpose; Mux takes the base tag only.
  const base = language.toLowerCase().split('-')[0] ?? '';
  return (MUX_CAPTION_LANGUAGES as readonly string[]).includes(base)
    ? (base as MuxCaptionLanguage)
    : null;
}

/** How long a direct upload URL accepts a file. Mux's default, stated. */
const UPLOAD_TIMEOUT_SECONDS = 3600;

@Injectable()
export class MuxVideoProvider extends VideoProvider {
  readonly name = 'mux' as const;

  private cached: { key: string; client: Mux } | undefined;

  missingConfiguration(): string[] {
    return missingMuxConfig();
  }

  private config(): MuxConfig {
    const config = readMuxConfig();
    if (!config) throw new VideoNotConfiguredError(missingMuxConfig());
    return config;
  }

  /** One client per configuration, rebuilt if the environment changes under it. */
  private client(config: MuxConfig): Mux {
    const key = [config.tokenId, config.signingKeyId, config.baseUrl ?? ''].join('|');
    if (this.cached?.key === key) return this.cached.client;
    const client = new Mux({
      tokenId: config.tokenId,
      tokenSecret: config.tokenSecret,
      webhookSecret: config.webhookSecret,
      jwtSigningKey: config.signingKeyId,
      jwtPrivateKey: config.signingKeyPrivate,
      ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
    });
    this.cached = { key, client };
    return client;
  }

  async createDirectUpload(request: DirectUploadRequest): Promise<DirectUpload> {
    const config = this.config();
    const upload = await this.client(config).video.uploads.create({
      cors_origin: request.corsOrigin,
      timeout: UPLOAD_TIMEOUT_SECONDS,
      new_asset_settings: {
        /*
         * Signed, and only signed.
         *
         * A public playback id is a URL anybody can share forever. Every
         * lesson here is behind a permission and some are paid for, so the
         * asset gets no public id at all - not one we promise not to use.
         */
        playback_policies: ['signed'],
        passthrough: request.reference,
        ...(request.captionLanguage
          ? {
              inputs: [
                {
                  generated_subtitles: [
                    {
                      language_code: request.captionLanguage as MuxCaptionLanguage,
                      name: `${request.captionLanguage} (generated)`,
                    },
                  ],
                },
              ],
            }
          : {}),
      },
    });

    if (!upload.url) {
      throw new Error(`Mux created upload ${upload.id} without a URL to upload to.`);
    }
    return {
      uploadId: upload.id,
      uploadUrl: upload.url,
      expiresAt: new Date(Date.now() + (upload.timeout || UPLOAD_TIMEOUT_SECONDS) * 1000),
    };
  }

  async readWebhook(raw: Buffer, headers: IncomingHttpHeaders): Promise<VideoEvent> {
    const config = this.config();
    const body = raw.toString('utf8');

    try {
      /*
       * The SDK's check: HMAC-SHA256 over `${timestamp}.${body}` with the
       * webhook signing secret, compared in constant time, and refused when
       * the timestamp is more than five minutes old. The age limit is what
       * stops a captured request being replayed next week; a replay inside
       * the window is a duplicate event id, answered from the ledger.
       */
      await this.client(config).webhooks.verifySignature(body, headers, config.webhookSecret);
    } catch (error) {
      throw new WebhookSignatureError((error as Error).message);
    }

    let event: MuxEnvelope;
    try {
      event = JSON.parse(body) as MuxEnvelope;
    } catch {
      // Signed by Mux and not JSON is not something Mux sends; treat it as
      // nothing rather than guessing.
      throw new WebhookSignatureError('The signed body was not JSON.');
    }
    return translate(event);
  }

  async signPlayback(playbackId: string, ttlSeconds: number): Promise<SignedPlayback> {
    const config = this.config();
    const token = await this.client(config).jwt.signPlaybackId(playbackId, {
      type: 'video',
      expiration: `${Math.max(1, Math.trunc(ttlSeconds))}s`,
      keyId: config.signingKeyId,
      keySecret: config.signingKeyPrivate,
    });
    return {
      playbackId,
      token,
      url: `${config.streamBaseUrl}/${encodeURIComponent(playbackId)}.m3u8?token=${token}`,
      contentType: 'application/x-mpegURL',
      expiresAt: new Date(Date.now() + ttlSeconds * 1000),
    };
  }

  async signThumbnail(playbackId: string, timeSeconds: number, ttlSeconds: number): Promise<SignedImage> {
    const config = this.config();
    // Mux renders the frame; the time is a claim in the token, not a query a viewer can change.
    const token = await this.client(config).jwt.signPlaybackId(playbackId, {
      type: 'thumbnail',
      expiration: `${Math.max(1, Math.trunc(ttlSeconds))}s`,
      keyId: config.signingKeyId,
      keySecret: config.signingKeyPrivate,
      params: { time: String(Math.max(0, timeSeconds)), width: '720' },
    });
    return {
      url: `${config.imageBaseUrl}/${encodeURIComponent(playbackId)}/thumbnail.jpg?token=${token}`,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000),
    };
  }

  async fetchTranscript(playbackId: string, trackId: string): Promise<string> {
    const config = this.config();
    /*
     * A signed playback id's text tracks take the same video token as the
     * stream. Short-lived, because it is used once, here, and never leaves
     * this process.
     */
    const { token } = await this.signPlayback(playbackId, 60);
    const url =
      `${config.streamBaseUrl}/${encodeURIComponent(playbackId)}/text/` +
      `${encodeURIComponent(trackId)}.txt?token=${token}`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Mux answered ${response.status} for the transcript of track ${trackId}.`);
    }
    return response.text();
  }

  async deleteAsset(assetId: string): Promise<void> {
    const config = this.config();
    await this.client(config).video.assets.delete(assetId);
  }
}

/** The parts of a Mux webhook this service reads. Everything else is ignored. */
export interface MuxEnvelope {
  id?: string;
  type?: string;
  data?: {
    id?: string;
    asset_id?: string;
    upload_id?: string;
    status?: string;
    duration?: number;
    tracks?: { type?: string; max_width?: number; max_height?: number }[];
    playback_ids?: { id?: string; policy?: string }[];
    errors?: { type?: string; messages?: string[] };
    error?: { type?: string; message?: string };
    type?: string;
    language_code?: string;
  };
}

/**
 * The video track's size. Mux reports it per track as max_width and
 * max_height - the stored rendition, already rotated, so a phone's portrait
 * clip reads taller than wide here whatever its metadata said.
 */
function videoSize(tracks: { type?: string; max_width?: number; max_height?: number }[] | undefined): {
  width: number | null;
  height: number | null;
} {
  const video = tracks?.find((t) => t.type === 'video');
  const ok = (n: number | undefined): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0;
  return video && ok(video.max_width) && ok(video.max_height)
    ? { width: video.max_width, height: video.max_height }
    : { width: null, height: null };
}

/** Mux's event, in our vocabulary. Exported for the tests. */
export function translate(event: MuxEnvelope): VideoEvent {
  const eventId = String(event.id ?? '');
  const type = String(event.type ?? '');
  const data = event.data ?? {};
  if (!eventId) throw new WebhookSignatureError('A signed event with no id.');

  switch (type) {
    case 'video.upload.asset_created':
      if (data.id && data.asset_id) {
        return { kind: 'upload.asset_created', eventId, type, uploadId: data.id, assetId: data.asset_id };
      }
      break;

    case 'video.asset.ready':
      if (data.id) {
        const signed = data.playback_ids?.find((p) => p.policy === 'signed' && p.id);
        return {
          kind: 'asset.ready',
          eventId,
          type,
          assetId: data.id,
          uploadId: data.upload_id ?? null,
          // A public id is ignored even if one exists: playing a lesson from
          // one would be a link that never expires.
          playbackId: signed?.id ?? null,
          durationSeconds:
            typeof data.duration === 'number' && data.duration > 0 ? data.duration : null,
          ...videoSize(data.tracks),
        };
      }
      break;

    case 'video.asset.errored':
      if (data.id) {
        const messages = data.errors?.messages?.filter(Boolean) ?? [];
        return {
          kind: 'asset.errored',
          eventId,
          type,
          assetId: data.id,
          uploadId: data.upload_id ?? null,
          reason:
            [data.errors?.type, ...messages].filter(Boolean).join(': ') ||
            'Mux could not process this file.',
        };
      }
      break;

    case 'video.upload.errored':
    case 'video.upload.cancelled':
      if (data.id) {
        return {
          kind: 'upload.failed',
          eventId,
          type,
          uploadId: data.id,
          reason:
            type === 'video.upload.cancelled'
              ? 'The upload was cancelled before a file arrived.'
              : [data.error?.type, data.error?.message].filter(Boolean).join(': ') ||
                'The upload failed.',
        };
      }
      break;

    case 'video.asset.track.ready':
      if (data.id && data.asset_id && data.type === 'text') {
        return {
          kind: 'transcript.ready',
          eventId,
          type,
          assetId: data.asset_id,
          trackId: data.id,
          languageCode: data.language_code ?? null,
        };
      }
      break;
  }

  return { kind: 'other', eventId, type };
}
