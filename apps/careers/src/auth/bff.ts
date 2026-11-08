/**
 * Candidate sign-in, from this site's server to the API (a
 * backend-for-frontend, as the LMS does it: the API has no CORS and the
 * browser holds no token).
 *
 * One flow signs in and signs up: a phone code, a Google account or an email
 * link proves who someone is, and the API finds or makes the candidate. A
 * teacher who already has an LMS creator account is the same person here -
 * the API matches the phone or the email (META-90).
 *
 * Each function takes what the route handler read and returns a status, a
 * JSON body and the cookies to write, so the tests run the same code with a
 * fake API and no Next runtime. The errors are a closed set; the API's own
 * words are never passed through.
 *
 * Only adults sign up (ADR-0020): every way in carries the candidate's own
 * `adultConfirmed: true`, and anything else is refused here before the API is
 * asked.
 */
import type { FetchLike } from '../careers-api.ts';
import { apiBase } from '../careers-api.ts';
import { toE164 } from './phone.ts';
import type { CookieWrite, TokenPair, Who } from './session.ts';
import { accessExpired, clearedCookies, firstName, peekClaims, sessionCookies } from './session.ts';

export type AuthError =
  | 'phone' // not an Indian mobile number
  | 'code' // wrong, expired or used code
  | 'fields' // something is missing or malformed, or the 18+ confirmation is not true
  | 'profileIncomplete' // applying before a name is saved: finish the profile first
  | 'busy' // rate limited
  | 'expired' // the session is over; sign in again
  | 'forbidden' // signed in, but this account cannot do that
  | 'conflict' // already applied, or the job closed under the form
  | 'notFound' // the job or application is gone
  | 'unreachable' // the API did not answer
  | 'server' // the API answered with a failure of its own
  | 'proof' // the Firebase sign-in could not be checked: start again
  | 'firebaseOff' // Google and email are not switched on; the code still works
  | 'disabled'; // the account is closed

export interface BffResult {
  status: number;
  body: Record<string, unknown>;
  cookies: CookieWrite[];
}

export interface BffContext {
  baseUrl?: string;
  fetch?: FetchLike;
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
  extra?: Record<string, string>,
): Promise<Response | null> {
  const doFetch: FetchLike = ctx.fetch ?? ((input, init) => fetch(input, init));
  const headers: Record<string, string> = { accept: 'application/json', ...extra };
  if (body !== undefined && !(body instanceof FormData)) headers['content-type'] = 'application/json';
  if (bearer) headers['authorization'] = `Bearer ${bearer}`;
  if (ctx.forwardedFor) headers['x-forwarded-for'] = ctx.forwardedFor;
  if (ctx.userAgent) headers['user-agent'] = ctx.userAgent.slice(0, 300);
  try {
    return await doFetch(`${ctx.baseUrl ?? apiBase()}${path}`, {
      method,
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(ctx.timeoutMs ?? 8000),
      ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }),
    });
  } catch {
    return null;
  }
}

/** The API's refusals, in the page's terms. */
export function refusal(response: Response | null, cookies: CookieWrite[] = []): BffResult {
  if (!response) return fail(502, 'unreachable', cookies);
  switch (response.status) {
    // 413 and 415: an upload the API would not take, too big or not what it says it is.
    case 400:
    case 422:
    case 413:
    case 415:
      return fail(422, 'fields', cookies);
    case 401:
      return fail(401, 'code', cookies);
    case 403:
      return fail(403, 'forbidden', cookies);
    case 404:
      return fail(404, 'notFound', cookies);
    case 409:
      return fail(409, 'conflict', cookies);
    case 429:
      return fail(429, 'busy', cookies);
    default:
      return fail(502, 'server', cookies);
  }
}

/** The `reason` an API refusal carries, if its body has one. */
export async function reasonOf(response: Response): Promise<unknown> {
  try {
    return ((await response.clone().json()) as { reason?: unknown }).reason;
  } catch {
    return undefined; // No body: the status says enough.
  }
}

async function refusalWithReason(response: Response | null): Promise<BffResult> {
  if (!response) return fail(502, 'unreachable');
  const reason = await reasonOf(response);
  if (reason === 'firebase_off') return fail(503, 'firebaseOff');
  if (reason === 'firebase_token') return fail(401, 'proof');
  if (reason === 'disabled') return fail(403, 'disabled');
  return refusal(response);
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

const code = (v: unknown): string | null => (typeof v === 'string' && /^[0-9]{6}$/.test(v) ? v : null);

const idToken = (v: unknown): string | null =>
  typeof v === 'string' && v.length <= 4096 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v) ? v : null;

export const RESEND_AFTER_SECONDS = 30;

export const AUTH_PATHS = {
  code: '/v1/careers/auth/otp',
  signIn: '/v1/careers/auth/signin',
  firebase: '/v1/careers/auth/signin/firebase',
  methods: '/v1/careers/auth/methods',
  refresh: '/v1/auth/refresh',
  logout: '/v1/auth/logout',
} as const;

function signedIn(tokens: TokenPair & Record<string, unknown>): BffResult {
  const who: Who = { name: firstName(peekClaims(tokens.accessToken)?.name ?? ''), kind: 'candidate' };
  return { status: 200, body: { signedIn: true, name: who.name, created: tokens['created'] === true }, cookies: sessionCookies(tokens, who) };
}

export async function requestCode(input: unknown, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const phone = typeof raw['phone'] === 'string' ? toE164(raw['phone']) : null;
  if (!phone) return fail(422, 'phone');
  const response = await call(ctx, 'POST', AUTH_PATHS.code, { phone });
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

/** A phone and its code: signs in, or makes the candidate the first time. */
export async function signIn(input: unknown, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const phone = typeof raw['phone'] === 'string' ? toE164(raw['phone']) : null;
  if (!phone) return fail(422, 'phone');
  const otp = code(raw['code']);
  if (!otp) return fail(422, 'code');
  if (raw['adultConfirmed'] !== true) return fail(422, 'fields', [], { field: 'adultConfirmed' });
  const response = await call(ctx, 'POST', AUTH_PATHS.signIn, { phone, code: otp, adultConfirmed: true });
  if (!response || !response.ok) return refusal(response);
  const tokens = await tokensFrom(response);
  return tokens ? signedIn(tokens) : fail(502, 'server');
}

/** A Google or email-link proof from the browser (Firebase), as the LMS takes it. */
export async function signInWithFirebase(input: unknown, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const token = idToken(raw['idToken']);
  if (!token) return fail(401, 'proof');
  if (raw['adultConfirmed'] !== true) return fail(422, 'fields', [], { field: 'adultConfirmed' });
  const response = await call(ctx, 'POST', AUTH_PATHS.firebase, { idToken: token, adultConfirmed: true });
  if (!response || !response.ok) return refusalWithReason(response);
  const tokens = await tokensFrom(response);
  return tokens ? signedIn(tokens) : fail(502, 'server');
}

export interface SignInMethods {
  google: boolean;
  password: boolean;
}

/** Which ways in the API offers. Unknown: draw them all, and a press says what went wrong. */
export async function signInMethods(ctx: BffContext): Promise<SignInMethods> {
  const response = await call(ctx, 'GET', AUTH_PATHS.methods);
  if (!response || !response.ok) return { google: true, password: true };
  try {
    const data = (await response.json()) as Record<string, unknown>;
    return { google: data['google'] === true, password: data['password'] === true };
  } catch {
    return { google: true, password: true };
  }
}

// --------------------------------------------------------------- sessions

export interface SessionCookies {
  access?: string | undefined;
  refresh?: string | undefined;
  who?: Who | null;
}

/**
 * Runs an API call as the signed-in candidate. An access token that has run
 * out is refreshed first; a 401 gets one refresh and one retry. A refresh the
 * API refuses ends the session: every cookie cleared, the page told
 * `expired`.
 */
export async function withSession(
  session: SessionCookies,
  ctx: BffContext,
  run: (accessToken: string) => Promise<Response | null>,
): Promise<{ response: Response | null; cookies: CookieWrite[] } | BffResult> {
  if (!session.refresh) return fail(401, 'expired', clearedCookies());
  const who: Who = session.who ?? { name: '', kind: 'candidate' };
  const writes: CookieWrite[] = [];
  let access = session.access;
  let refreshed = false;

  const refresh = async (): Promise<BffResult | null> => {
    const r = await call(ctx, 'POST', AUTH_PATHS.refresh, { refreshToken: session.refresh });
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
    await withSession(session, ctx, (token) => call(ctx, 'POST', AUTH_PATHS.logout, undefined, token));
  }
  return { status: 200, body: { signedOut: true }, cookies: clearedCookies() };
}
