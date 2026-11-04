/**
 * The marketplace's session, held in cookies on its own host - the scheme the
 * LMS and the careers portal use (ADR-0020 section 1, ADR-0004), with its own
 * cookie names so the sites never read each other's.
 *
 * The API has no CORS and the browser never holds a token it can read:
 *
 * - `market_rt`, the refresh token: HttpOnly, Secure, SameSite=Lax, path `/`.
 * - `market_at`, the access token. Path `/`, unlike the LMS: the orders pages
 *   read the buyer's own orders on this server as they render.
 * - `market_who`, the buyer's first name and kind (a school or a parent), for
 *   the header and for which checkout to draw. Display only: it decides
 *   nothing; the API checks the token on every action.
 *
 * Writes are POSTs with a JSON body to this site's own route handlers, which
 * refuse anything whose Origin is not this site (and whose Sec-Fetch-Site,
 * where sent, is not same-origin). A JSON body cannot be sent cross-site
 * without a CORS preflight, which this site never answers.
 */
import { randomBytes } from 'node:crypto';

export const COOKIE = { refresh: 'market_rt', access: 'market_at', who: 'market_who' } as const;

export const REFRESH_MAX_AGE = 60 * 24 * 60 * 60;

export type BuyerKind = 'school' | 'parent' | 'shopper';

export interface Who {
  name: string;
  kind: BuyerKind;
}

export interface CookieWrite {
  name: string;
  value: string;
  options: { httpOnly: true; secure: true; sameSite: 'lax'; path: string; maxAge: number };
}

const base = { httpOnly: true, secure: true, sameSite: 'lax' } as const;

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export function sessionCookies(tokens: TokenPair, who: Who): CookieWrite[] {
  const accessAge = Math.max(30, Math.floor(tokens.expiresIn) - 30);
  return [
    { name: COOKIE.refresh, value: tokens.refreshToken, options: { ...base, path: '/', maxAge: REFRESH_MAX_AGE } },
    { name: COOKIE.access, value: tokens.accessToken, options: { ...base, path: '/', maxAge: accessAge } },
    { name: COOKIE.who, value: encodeWho(who), options: { ...base, path: '/', maxAge: REFRESH_MAX_AGE } },
  ];
}

export function clearedCookies(): CookieWrite[] {
  return [
    { name: COOKIE.refresh, value: '', options: { ...base, path: '/', maxAge: 0 } },
    { name: COOKIE.access, value: '', options: { ...base, path: '/', maxAge: 0 } },
    { name: COOKIE.who, value: '', options: { ...base, path: '/', maxAge: 0 } },
  ];
}

/** A demo session's refresh token (MARKET_DEMO=1 only): `demo.<kind>.<random>`. S4-MKT-06 removes it. */
export const newDemoToken = (kind: BuyerKind): string => `demo.${kind}.${randomBytes(18).toString('base64url')}`;

export function demoKindOf(refresh: string | undefined): BuyerKind | null {
  const m = typeof refresh === 'string' ? /^demo\.(school|parent|shopper)\.[A-Za-z0-9_-]{16,64}$/.exec(refresh) : null;
  return m ? (m[1] as BuyerKind) : null;
}

export function encodeWho(who: Who): string {
  return Buffer.from(JSON.stringify({ n: who.name.slice(0, 60), k: who.kind }), 'utf8').toString('base64url');
}

export function decodeWho(value: string | undefined): Who | null {
  if (!value) return null;
  try {
    const raw = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as { n?: unknown; k?: unknown };
    if (typeof raw.n !== 'string' || (raw.k !== 'school' && raw.k !== 'parent' && raw.k !== 'shopper')) return null;
    return { name: raw.n, kind: raw.k };
  } catch {
    return null;
  }
}

export const firstName = (full: string): string => full.trim().split(/\s+/)[0] ?? full.trim();

/** Whether a write came from this site's own page. */
export function sameOrigin(input: { origin: string | null; fetchSite: string | null; contentType: string | null; expectedOrigin: string }): boolean {
  if (input.fetchSite !== null && input.fetchSite !== 'same-origin') return false;
  if (input.origin === null || input.origin !== input.expectedOrigin) return false;
  return (input.contentType ?? '').toLowerCase().startsWith('application/json');
}

/** Where to go after signing in: a path on this site, never another origin. */
export function safeNext(next: string | null | undefined, fallback = '/'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  if (next.startsWith('/api/') || next.startsWith('/sign-in')) return fallback;
  return next.slice(0, 300);
}
