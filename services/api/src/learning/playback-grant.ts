import { createHmac, timingSafeEqual } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { tenantOf } from '../storage/storage.service';

/**
 * A short-lived capability to fetch one video, carried in a URL.
 *
 * WHY THIS EXISTS AT ALL, given that the student photograph is served straight
 * through the API with the permission checked on every request.
 *
 * A photograph is 40 KB inside an `<img>` the console fetches with `fetch`, so
 * it can carry an Authorization header. A lesson video is two hundred megabytes
 * inside a `<video>`, and a video element does not send headers: the browser
 * issues the range requests itself, from its own media stack, with whatever is
 * in the URL and nothing else. There are three ways out of that and only one is
 * honest. A cookie would be a second credential with a second revocation story
 * and would be sent to every route. Putting the access token in the query
 * string would put a fifteen-minute, full-privilege bearer token into every
 * proxy log and browser history entry on the path. A signed URL is a credential
 * that can do exactly one thing, to exactly one object, for ten minutes.
 *
 * So the grant names the single object it may fetch and nothing else. Leaking
 * it leaks that one lesson until it expires, not a session.
 *
 * WHAT IT DELIBERATELY DOES NOT DO.
 *
 * It is not re-checked against `role_permission` when it is redeemed, and that
 * is the trade a signed URL *is*. Revoking somebody's access to the library
 * does not kill a grant already in flight; it stops the next one being issued.
 * The ten minutes is the whole mitigation, which is why the default is ten
 * minutes rather than a day. If that ever becomes unacceptable - a lesson
 * withdrawn mid-period, say - the answer is not a longer payload but a
 * revocation list the redeem path reads, and that is a different item.
 *
 * It also does not prove who is watching. `issuedTo` is in the payload so the
 * audit trail of a *dispute* can say which session minted the link, not so the
 * redeem path can trust it: the holder of the URL is whoever has the URL.
 */
export interface PlaybackClaim {
  /** The school. Every byte served is read under this tenant and no other. */
  readonly tenantId: string;
  /** The library row, for the message when something is wrong. */
  readonly contentItemId: string;
  /** The object key in the file store, tenant-prefixed by `objectKey`. */
  readonly mediaKey: string;
  /** The user this was minted for. Recorded, never trusted; see above. */
  readonly issuedTo: string;
  /** Seconds since the epoch, after which this is refused. */
  readonly expiresAt: number;
}

/**
 * The wire form is short keys, because this ends up in a URL that a browser
 * repeats on every range request of a long video. The names are documented
 * here rather than being guessable from the query string.
 */
interface WireClaim {
  t: string;
  c: string;
  k: string;
  u: string;
  e: number;
}

export const DEFAULT_PLAYBACK_TTL_SECONDS = 600;

/** Ten minutes, or whatever the deployment says. Capped at an hour. */
export function playbackTtlSeconds(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env['LMS_PLAYBACK_TTL_SECONDS'] ?? DEFAULT_PLAYBACK_TTL_SECONDS);
  if (!Number.isFinite(raw) || raw < 1) return DEFAULT_PLAYBACK_TTL_SECONDS;
  return Math.min(Math.trunc(raw), 3600);
}

export class PlaybackNotConfiguredError extends Error {
  constructor() {
    super(
      'LMS_PLAYBACK_SECRET is not set, so a playback URL cannot be signed. It belongs in ' +
        'Secrets Manager, never in the repository, and every instance behind the load ' +
        'balancer must hold the same value - a link signed by one and verified by another ' +
        'is the failure this is most likely to have.',
    );
    this.name = 'PlaybackNotConfiguredError';
  }
}

const DEV_SECRET = 'development-playback-secret-not-for-deployment';
let warned = false;

/**
 * The signing key.
 *
 * Outside production a fixed development value, so that `pnpm dev` and the
 * tests work without configuration. A per-process random secret was the first
 * version and is worse than it looks: links stop working across a restart,
 * which is a reload in development and a steady trickle of 403s behind a load
 * balancer with more than one instance.
 *
 * In production, absent means refuse. A signing key that falls back to a
 * constant published in this file is not a signing key.
 */
export function playbackSecret(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env['LMS_PLAYBACK_SECRET'];
  if (configured) return configured;
  if (env['NODE_ENV'] === 'production') throw new PlaybackNotConfiguredError();

  if (!warned) {
    warned = true;
    new Logger('PlaybackGrant').warn(
      'LMS_PLAYBACK_SECRET is not set; signing playback URLs with the development key.',
    );
  }
  return DEV_SECRET;
}

const b64 = (value: string): string => Buffer.from(value, 'utf8').toString('base64url');

/**
 * Mints a grant.
 *
 * One opaque string rather than a payload and a signature as two parameters: a
 * caller that can hold them separately is a caller that can forget one, and the
 * route that redeems this takes a single path segment because a `<video src>` is
 * a single string.
 */
export function signPlaybackGrant(claim: PlaybackClaim, secret: string): string {
  const wire: WireClaim = {
    t: claim.tenantId,
    c: claim.contentItemId,
    k: claim.mediaKey,
    u: claim.issuedTo,
    e: claim.expiresAt,
  };
  const payload = b64(JSON.stringify(wire));
  return `${payload}.${sign(payload, secret)}`;
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export type GrantRefusal = 'malformed' | 'signature' | 'expired' | 'key';

/**
 * Reads a grant back, or says why it will not.
 *
 * Returns a reason rather than throwing, because the caller is an HTTP handler
 * that has to decide what a stranger is told - and what a stranger is told here
 * is deliberately the same thing in every case. A reply that distinguished "the
 * signature is wrong" from "that lesson does not exist" would be an oracle for
 * walking the library.
 *
 * The order matters: the signature is checked before the expiry is read,
 * because the expiry is inside the payload and an unverified payload is just a
 * string somebody sent us.
 */
export function readPlaybackGrant(
  grant: string,
  secret: string,
  now: Date = new Date(),
): { claim: PlaybackClaim } | { refused: GrantRefusal } {
  const dot = grant.lastIndexOf('.');
  if (dot <= 0 || dot === grant.length - 1) return { refused: 'malformed' };

  const payload = grant.slice(0, dot);
  /*
   * Compared as written, not as decoded (S3-API-07). Unpadded base64url gives
   * a 32-byte HMAC 43 characters, and the last one carries two bits no byte
   * uses - so 'A' and 'B' there decode to the same signature. Decoding first
   * accepted a grant whose last character had been changed.
   */
  const given = Buffer.from(grant.slice(dot + 1), 'utf8');
  const expected = Buffer.from(sign(payload, secret), 'utf8');

  // timingSafeEqual throws on a length mismatch, and a signature of the wrong
  // length is not a signature. Same reasoning as the Razorpay webhook check.
  if (given.length !== expected.length) return { refused: 'signature' };
  if (!timingSafeEqual(given, expected)) return { refused: 'signature' };

  let wire: WireClaim;
  try {
    wire = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as WireClaim;
  } catch {
    // Signed by us and still unreadable: a deploy that changed the payload
    // shape while old links were in flight. Not a forgery, and not servable.
    return { refused: 'malformed' };
  }

  if (
    typeof wire.t !== 'string' ||
    typeof wire.c !== 'string' ||
    typeof wire.k !== 'string' ||
    typeof wire.u !== 'string' ||
    typeof wire.e !== 'number'
  ) {
    return { refused: 'malformed' };
  }

  if (wire.e * 1000 <= now.getTime()) return { refused: 'expired' };

  /*
   * The key has to belong to the school the grant names.
   *
   * Belt and braces over the signature, which already covers both fields - but
   * this is the one invariant whose failure would be a cross-tenant read, and
   * the cost of asserting it is a string split. It catches the case the
   * signature cannot: a bug in *our* minting code that put one school's id
   * beside another school's object and signed the pair quite correctly.
   */
  if (tenantOf(wire.k) !== wire.t) return { refused: 'key' };

  return {
    claim: {
      tenantId: wire.t,
      contentItemId: wire.c,
      mediaKey: wire.k,
      issuedTo: wire.u,
      expiresAt: wire.e,
    },
  };
}

/**
 * The `Range` header, as a half-open pair, or null for "all of it".
 *
 * Only the single-range `bytes=` forms a media element actually sends. A
 * multipart range response is three pages of boundary handling for a case no
 * browser produces while seeking a video, and answering 200 with the whole
 * object is a correct reply to a range we decline to honour.
 */
export function byteRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | null | 'unsatisfiable' {
  if (!header) return null;

  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;

  let start: number;
  let end: number;
  if (!rawStart) {
    // `bytes=-500`: the last 500 bytes. A player asking for the trailing
    // metadata of an MP4 before it will play anything sends exactly this.
    const length = Number(rawEnd);
    if (length <= 0) return 'unsatisfiable';
    start = Math.max(0, size - length);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Number(rawEnd) : size - 1;
  }

  if (start >= size || start > end) return 'unsatisfiable';
  return { start, end: Math.min(end, size - 1) };
}
