/**
 * Sign-in and sign-up, from this site's server to the API (a
 * backend-for-frontend, as apps/learn: the API has no CORS and the browser
 * holds no token).
 *
 * A vendor's people are users of the platform tenant holding vendor_portal,
 * linked to their vendor by vendor_user (S4-MKT-02). So signing in is the
 * platform tenant's own sign-in - a phone code, or Google or an email link
 * proved by Firebase (ADR-0030) - and whether the account can open the portal
 * is the API's to say when the portal first reads.
 *
 * Sign-up is the seller's own (S4-API-48): a business and a person, proved
 * the same three ways. Until that endpoint ships the API answers 404, and the
 * page says sign-up is not open yet rather than "something went wrong".
 *
 * Each function returns what the route handler should answer - a status, a
 * JSON body and the cookies to write - so the tests run the same code with a
 * fake API and no Next runtime. The errors a page can get back are a closed
 * set; the API's own words are never passed through.
 */
import type { FetchLike } from '../site.ts';
import { apiBase, vendorTenantSlug } from '../site.ts';
import { toE164 } from './phone.ts';
import type { CookieWrite, TokenPair, Who } from './session.ts';
import { accessExpired, clearedCookies, firstName, peekClaims, sessionCookies } from './session.ts';
import { CATEGORIES, type Category } from '../vendor/model.ts';

export type AuthError =
  | 'phone' // not an Indian mobile number
  | 'code' // wrong, expired or used code
  | 'fields' // a name, business or consent is missing or malformed
  | 'terms' // the seller terms were not accepted
  | 'busy' // rate limited
  | 'expired' // the session is over; sign in again
  | 'forbidden' // signed in, but this account cannot do that
  | 'conflict' // already a seller, or the thing changed under the form
  | 'unreachable' // the API did not answer
  | 'server' // the API answered with a failure of its own
  | 'proof' // the Firebase sign-in could not be checked: start it again
  | 'noAccount' // the proved email or phone holds no seller account
  | 'firebaseOff' // Google and email are not switched on; the phone code still works
  | 'disabled' // the account is closed
  | 'signupClosed' // an API behind this site, with no sign-up route to ask
  | 'paymentsOff'; // no payment keys on this deployment, so nothing can be charged yet

export interface BffResult {
  status: number;
  body: Record<string, unknown>;
  cookies: CookieWrite[];
}

export interface BffContext {
  baseUrl?: string;
  fetch?: FetchLike;
  /** The caller's chain, so the API's per-address limits see the visitor, not this server. */
  forwardedFor?: string | null;
  userAgent?: string | null;
  timeoutMs?: number;
}

export const fail = (status: number, error: AuthError, cookies: CookieWrite[] = [], extra: Record<string, unknown> = {}): BffResult => ({
  status,
  body: { error, ...extra },
  cookies,
});

/** A request to the API that never throws: null when it could not be reached. */
export async function call(
  ctx: BffContext,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  bearer?: string,
): Promise<Response | null> {
  const doFetch: FetchLike = ctx.fetch ?? ((input, init) => fetch(input, init));
  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (bearer) headers['authorization'] = `Bearer ${bearer}`;
  if (ctx.forwardedFor) headers['x-forwarded-for'] = ctx.forwardedFor;
  if (ctx.userAgent) headers['user-agent'] = ctx.userAgent.slice(0, 300);
  try {
    return await doFetch(`${ctx.baseUrl ?? apiBase()}${path}`, {
      method,
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(ctx.timeoutMs ?? 8000),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    return null;
  }
}

/** The API's refusals, in the page's terms. */
export function refusal(response: Response | null, cookies: CookieWrite[] = []): BffResult {
  if (!response) return fail(502, 'unreachable', cookies);
  switch (response.status) {
    case 400:
    case 422:
      return fail(422, 'fields', cookies);
    case 401:
      return fail(401, 'code', cookies);
    case 403:
      return fail(403, 'forbidden', cookies);
    case 409:
      return fail(409, 'conflict', cookies);
    case 429:
      return fail(429, 'busy', cookies);
    default:
      return fail(502, 'server', cookies);
  }
}

/**
 * As `refusal`, reading the machine reason the API puts beside its words on
 * the Firebase routes (`reason`: firebase_off, firebase_token, no_account,
 * disabled) - never the words themselves. A bare 401 from the platform's
 * Firebase sign-in means the proof was good and no account matched it.
 */
export async function refusalWithReason(response: Response | null, cookies: CookieWrite[] = []): Promise<BffResult> {
  if (!response) return fail(502, 'unreachable', cookies);
  let reason: unknown;
  try {
    reason = ((await response.clone().json()) as { reason?: unknown }).reason;
  } catch {
    // No body: the status says enough.
  }
  switch (reason) {
    case 'firebase_off':
      return fail(503, 'firebaseOff', cookies);
    case 'firebase_token':
      return fail(401, 'proof', cookies);
    case 'no_account':
      return fail(404, 'noAccount', cookies);
    case 'disabled':
      return fail(403, 'disabled', cookies);
    case 'account_taken':
      return fail(409, 'conflict', cookies);
    default:
      if (response.status === 401) return fail(404, 'noAccount', cookies);
      if (response.status === 503) return fail(503, 'firebaseOff', cookies);
      return refusal(response, cookies);
  }
}

async function tokensFrom(response: Response): Promise<(TokenPair & Record<string, unknown>) | null> {
  try {
    const data = (await response.json()) as Record<string, unknown>;
    if (typeof data['accessToken'] !== 'string' || typeof data['refreshToken'] !== 'string') return null;
    return { ...data, accessToken: data['accessToken'], refreshToken: data['refreshToken'], expiresIn: Number(data['expiresIn'] ?? 900) };
  } catch {
    return null;
  }
}

export const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/\s+/g, ' ');
  return s.length > 0 && s.length <= max ? s : null;
};

const code = (v: unknown): string | null => (typeof v === 'string' && /^[0-9]{6}$/.test(v) ? v : null);

/** A Firebase ID token as the browser hands it over: a JWT, never longer than the API takes. */
const idToken = (v: unknown): string | null =>
  typeof v === 'string' && v.length <= 4096 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v) ? v : null;

const signedIn = (tokens: TokenPair, fallbackName = ''): BffResult => {
  const who: Who = { name: firstName(peekClaims(tokens.accessToken)?.name ?? fallbackName) };
  return { status: 200, body: { signedIn: true, name: who.name }, cookies: sessionCookies(tokens, who) };
};

// --------------------------------------------------------------- the code

export type CodePurpose = 'sign-in' | 'sign-up';

/** Seconds before the page offers "send again". The API allows three codes a quarter hour. */
export const RESEND_AFTER_SECONDS = 30;

/**
 * Send a one-time code. Sign-in asks the platform tenant, which answers the
 * same whether or not the number holds an account. Sign-up asks the seller
 * sign-up's own route (S4-API-48).
 */
export async function requestCode(input: unknown, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const purpose = raw['purpose'];
  if (purpose !== 'sign-in' && purpose !== 'sign-up') return fail(422, 'fields');
  const phone = typeof raw['phone'] === 'string' ? toE164(raw['phone']) : null;
  if (!phone) return fail(422, 'phone');

  const response =
    purpose === 'sign-in'
      ? await call(ctx, 'POST', '/v1/auth/otp/request', { tenantSlug: vendorTenantSlug(), phone })
      : await call(ctx, 'POST', '/v1/vendor/sign-up/otp', { phone });
  if (purpose === 'sign-up' && (response?.status === 404 || response?.status === 405)) return fail(404, 'signupClosed');
  if (!response || !response.ok) return refusal(response);
  let expiresInSeconds = 300;
  try {
    const data = (await response.json()) as { expiresInSeconds?: unknown };
    if (typeof data.expiresInSeconds === 'number') expiresInSeconds = data.expiresInSeconds;
  } catch {
    // The code was sent; the lifetime is only for the page's words.
  }
  return { status: 200, body: { sent: true, phone, expiresInSeconds, resendInSeconds: RESEND_AFTER_SECONDS }, cookies: [] };
}

// ---------------------------------------------------------------- sign in

/** A phone and its code, for the platform account the number holds. */
export async function signIn(input: unknown, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const phone = typeof raw['phone'] === 'string' ? toE164(raw['phone']) : null;
  if (!phone) return fail(422, 'phone');
  const otp = code(raw['code']);
  if (!otp) return fail(422, 'code');
  const response = await call(ctx, 'POST', '/v1/auth/otp/verify', { tenantSlug: vendorTenantSlug(), phone, code: otp });
  if (!response || !response.ok) return refusal(response);
  const tokens = await tokensFrom(response);
  if (!tokens) return fail(502, 'server');
  return signedIn(tokens);
}

/** What Firebase proved in the browser - a Google account or an opened email link (ADR-0030). */
export async function signInWithFirebase(input: unknown, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const token = idToken(raw['idToken']);
  if (!token) return fail(401, 'proof');
  const response = await call(ctx, 'POST', '/v1/auth/firebase', { tenantSlug: vendorTenantSlug(), idToken: token });
  if (!response || !response.ok) return refusalWithReason(response);
  const tokens = await tokensFrom(response);
  if (!tokens) return fail(502, 'server');
  return signedIn(tokens);
}

export interface SignInMethods {
  google: boolean;
  emailLink: boolean;
}

let methodsCache: { at: number; value: SignInMethods } | null = null;

/**
 * Which ways in the API offers, so the pages draw only the ones that work.
 * Kept a minute. When the API cannot be asked, the buttons are drawn and a
 * press says what went wrong - the phone code would not work either.
 */
export async function signInMethods(ctx: BffContext, now = Date.now()): Promise<SignInMethods> {
  if (methodsCache && now - methodsCache.at < 60_000 && !ctx.fetch) return methodsCache.value;
  const response = await call(ctx, 'GET', '/v1/creator/sign-in-methods');
  if (!response || !response.ok) return { google: true, emailLink: true };
  try {
    const data = (await response.json()) as Record<string, unknown>;
    const value = { google: data['google'] === true, emailLink: data['emailLink'] === true };
    if (!ctx.fetch) methodsCache = { at: now, value };
    return value;
  } catch {
    return { google: true, emailLink: true };
  }
}

// ---------------------------------------------------------------- sign up

export { CATEGORIES };
export type { Category };

/**
 * A seller's own sign-up (S4-API-48): the business, the person, what they
 * sell, and a proof - Google or an email link, or a phone and its code. The
 * seller terms must be the literal `true`; anything else is refused before
 * the API is asked. The vendor starts in KYC draft: nothing sells until the
 * platform approves it.
 */
export async function signUp(input: unknown, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  if (raw['acceptTerms'] !== true) return fail(422, 'terms');
  const businessName = text(raw['businessName'], 120);
  if (!businessName) return fail(422, 'fields', [], { field: 'businessName' });
  const fullName = text(raw['fullName'], 120);
  if (!fullName) return fail(422, 'fields', [], { field: 'fullName' });
  const categories = Array.isArray(raw['categories'])
    ? [...new Set(raw['categories'].filter((c): c is Category => (CATEGORIES as readonly unknown[]).includes(c)))]
    : [];
  if (categories.length === 0) return fail(422, 'fields', [], { field: 'categories' });

  const proof = raw['idToken'] === undefined ? null : idToken(raw['idToken']);
  if (raw['idToken'] !== undefined && !proof) return fail(401, 'proof');
  let body: Record<string, unknown>;
  if (proof) {
    body = { businessName, fullName, categories, firebaseIdToken: proof, acceptTerms: true };
  } else {
    const phone = typeof raw['phone'] === 'string' ? toE164(raw['phone']) : null;
    if (!phone) return fail(422, 'phone');
    const otp = code(raw['code']);
    if (!otp) return fail(422, 'code');
    body = { businessName, fullName, categories, phone, code: otp, acceptTerms: true };
  }
  const response = await call(ctx, 'POST', '/v1/vendor/sign-up', body);
  if (response?.status === 404 || response?.status === 405) return fail(404, 'signupClosed');
  if (!response || !response.ok) return proof ? refusalWithReason(response) : refusal(response);
  const tokens = await tokensFrom(response);
  if (!tokens) return fail(502, 'server');
  const result = signedIn(tokens, fullName);
  return { ...result, body: { ...result.body, signedUp: true } };
}

// --------------------------------------------------------------- sessions

export interface SessionCookies {
  access?: string | undefined;
  refresh?: string | undefined;
  who?: Who | null;
}

/**
 * Runs an API call as the signed-in person. An access token that has run out
 * is refreshed first (and the new pair written back); a 401 from the API gets
 * one refresh and one retry. A refresh the API refuses ends the session:
 * every cookie is cleared and the page is told `expired`.
 */
export async function withSession(
  session: SessionCookies,
  ctx: BffContext,
  run: (accessToken: string) => Promise<Response | null>,
): Promise<{ response: Response | null; cookies: CookieWrite[] } | BffResult> {
  if (!session.refresh) return fail(401, 'expired', clearedCookies());
  const who: Who = session.who ?? { name: '' };
  const writes: CookieWrite[] = [];
  let access = session.access;
  let refreshed = false;

  const refresh = async (): Promise<BffResult | null> => {
    const r = await call(ctx, 'POST', '/v1/auth/refresh', { refreshToken: session.refresh });
    if (!r) return fail(502, 'unreachable');
    if (r.status === 401 || r.status === 400) return fail(401, 'expired', clearedCookies());
    if (!r.ok) return refusal(r);
    const tokens = await tokensFrom(r);
    if (!tokens) return fail(502, 'server');
    access = tokens.accessToken;
    session.refresh = tokens.refreshToken;
    refreshed = true;
    writes.splice(0, writes.length, ...sessionCookies(tokens, who));
    return null;
  };

  if (!access || accessExpired(access)) {
    const failed = await refresh();
    if (failed) return failed;
  }
  let response = await run(access as string);
  if (response?.status === 401 && !refreshed) {
    const failed = await refresh();
    if (failed) return failed;
    response = await run(access as string);
  }
  if (response?.status === 401) return fail(401, 'expired', clearedCookies());
  return { response, cookies: writes };
}

export const isResult = (v: unknown): v is BffResult => typeof v === 'object' && v !== null && 'status' in v && 'body' in v;

/** Signing out: the API revokes the session, and the cookies go whatever it says. */
export async function signOut(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (session.refresh) {
    // Best effort: a session the API already ended is as signed out as one it ends now.
    await withSession(session, ctx, (token) => call(ctx, 'POST', '/v1/auth/logout', undefined, token));
  }
  return { status: 200, body: { signedOut: true }, cookies: clearedCookies() };
}
