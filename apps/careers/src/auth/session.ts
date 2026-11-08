/**
 * The careers portal's session, held in cookies on its own host - the same
 * scheme as the LMS (ADR-0020 section 1, ADR-0004), with its own cookie names
 * so the two sites never read each other's.
 *
 * The API has no CORS and the browser never holds a token it can read. This
 * site's server talks to the API and keeps the result in three HttpOnly
 * cookies:
 *
 * - `careers_rt`, the refresh token: Secure, SameSite=Lax, path `/`, for the
 *   API's sixty days. Single use: every refresh rotates it.
 * - `careers_at`, the access token: the same flags, scoped to `/api` so only
 *   this site's own route handlers ever receive it, and kept a little shorter
 *   than the token's own life so a request never goes out with one about to
 *   lapse.
 * - `careers_who`, the signed-in person's first name and kind, for the header.
 *   Display only: it decides nothing. Every action goes to the API with the
 *   access token, and the API checks that.
 *
 * And a fourth for CSRF: `careers_csrf`, a random token the page reads from
 * `GET /api/auth/csrf` and echoes in an `x-csrf-token` header on every POST.
 * A form on another site can make the browser send the cookie but cannot read
 * the token to put in the header (double submit), and the origin is checked
 * as well.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';

export const COOKIE = {
  refresh: 'careers_rt',
  access: 'careers_at',
  who: 'careers_who',
  csrf: 'careers_csrf',
} as const;

export const CSRF_HEADER = 'x-csrf-token';

/** The API's refresh lifetime (REFRESH_TOKEN_DAYS). */
export const REFRESH_MAX_AGE = 60 * 24 * 60 * 60;

export interface CookieOptions {
  httpOnly: true;
  secure: true;
  sameSite: 'lax' | 'strict';
  path: string;
  maxAge: number;
}

export interface CookieWrite {
  name: string;
  value: string;
  options: CookieOptions;
}

/** Every session cookie gets these, whatever the environment: no "dev mode" downgrade. */
const base = { httpOnly: true, secure: true, sameSite: 'lax' } as const;

/** A candidate is the only kind of account the careers portal signs in. */
export type AccountKind = 'candidate';

export interface Who {
  name: string;
  kind: AccountKind;
  /** The photo's updatedAt, when there is one: the header draws it, and a new photo is a new URL. */
  photo?: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

/** What a sign-in, sign-up or refresh writes. */
export function sessionCookies(tokens: TokenPair, who: Who): CookieWrite[] {
  const accessAge = Math.max(30, Math.floor(tokens.expiresIn) - 30);
  return [
    { name: COOKIE.refresh, value: tokens.refreshToken, options: { ...base, path: '/', maxAge: REFRESH_MAX_AGE } },
    { name: COOKIE.access, value: tokens.accessToken, options: { ...base, path: '/api', maxAge: accessAge } },
    { name: COOKIE.who, value: encodeWho(who), options: { ...base, path: '/', maxAge: REFRESH_MAX_AGE } },
  ];
}

/** Signing out, or a session the API no longer honours: every session cookie, gone. */
export function clearedCookies(): CookieWrite[] {
  return [
    { name: COOKIE.refresh, value: '', options: { ...base, path: '/', maxAge: 0 } },
    { name: COOKIE.access, value: '', options: { ...base, path: '/api', maxAge: 0 } },
    { name: COOKIE.who, value: '', options: { ...base, path: '/', maxAge: 0 } },
  ];
}

export function encodeWho(who: Who): string {
  return Buffer.from(JSON.stringify({ n: who.name.slice(0, 60), k: who.kind, ...(who.photo ? { p: who.photo.slice(0, 40) } : {}) }), 'utf8').toString('base64url');
}

/** The header's "who is signed in". Null for anything that is not a cookie this site wrote. */
export function decodeWho(value: string | undefined): Who | null {
  if (!value) return null;
  try {
    const raw = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as { n?: unknown; k?: unknown; p?: unknown };
    if (typeof raw.n !== 'string' || raw.k !== 'candidate') return null;
    return { name: raw.n, kind: raw.k, ...(typeof raw.p === 'string' && raw.p.length <= 40 ? { photo: raw.p } : {}) };
  } catch {
    return null;
  }
}

/**
 * The claims of an access token, read without checking its signature. Only
 * for two things that need no trust: the name to greet someone by, and
 * whether the token has run out (so this server refreshes before the API has
 * to refuse). The API verifies every token it is handed.
 */
export function peekClaims(token: string | undefined): { name: string | null; exp: number | null } | null {
  const payload = token?.split('.')[1];
  if (!payload) return null;
  try {
    const raw = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { name?: unknown; exp?: unknown };
    return { name: typeof raw.name === 'string' ? raw.name : null, exp: typeof raw.exp === 'number' ? raw.exp : null };
  } catch {
    return null;
  }
}

/** Gone, or within half a minute of going. A token with no expiry is treated as gone. */
export function accessExpired(token: string | undefined, nowMs = Date.now()): boolean {
  const exp = peekClaims(token)?.exp;
  return exp === null || exp === undefined || exp * 1000 - 30_000 <= nowMs;
}

/**
 * What the API calls an account until its owner gives a name. It is in the
 * token's claims, and it is not a name: the header says "Profile" instead.
 */
export const UNNAMED = 'New candidate';

/** "Priya Sharma" -> "Priya". The placeholder -> "". */
export const firstName = (full: string): string => (full.trim() === UNNAMED ? '' : (full.trim().split(/\s+/)[0] ?? full.trim()));

/** Only the who cookie, as sessionCookies writes it: for when the name or photo changes and the tokens do not. */
export function whoCookie(who: Who): CookieWrite {
  return { name: COOKIE.who, value: encodeWho(who), options: { ...base, path: '/', maxAge: REFRESH_MAX_AGE } };
}

// ------------------------------------------------------------------- CSRF

export function newCsrfToken(): string {
  return randomBytes(32).toString('base64url');
}

export function csrfCookie(token: string): CookieWrite {
  // Strict: the token only matters on this site's own requests.
  return { name: COOKIE.csrf, value: token, options: { ...base, sameSite: 'strict', path: '/', maxAge: 60 * 60 * 12 } };
}

/**
 * Whether a POST came from this site's own page. All three must hold: the
 * header echoes the cookie, and the browser's own say on where the request
 * came from (Origin, and Sec-Fetch-Site where sent) is this site.
 */
export function csrfOk(input: {
  cookie: string | undefined;
  header: string | null;
  origin: string | null;
  fetchSite: string | null;
  expectedOrigin: string;
}): boolean {
  const { cookie, header, origin, fetchSite, expectedOrigin } = input;
  if (!cookie || !header || cookie.length < 32) return false;
  const a = Buffer.from(cookie);
  const b = Buffer.from(header);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  if (fetchSite !== null && fetchSite !== 'same-origin') return false;
  // A POST from fetch() always carries Origin in a current browser.
  if (origin === null || origin !== expectedOrigin) return false;
  return true;
}

/** Where to go after signing in: a path on this site, never another origin. */
export function safeNext(next: string | null | undefined, fallback = '/'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  if (next.startsWith('/api/') || next.startsWith('/sign-in') || next.startsWith('/sign-up')) return fallback;
  return next.slice(0, 300);
}
