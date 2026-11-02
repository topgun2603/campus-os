/**
 * Sign-in and sign-up, from this site's server to the API (ADR-0020 section 1:
 * a backend-for-frontend; the API has no CORS and the browser holds no token).
 *
 * Each function takes what the route handler read from the request and
 * returns what it should answer - a status, a JSON body and the cookies to
 * write - so the tests run the same code with a fake API and no Next runtime.
 *
 * Only adults sign up (ADR-0020 section 4, as amended by META-73): parents,
 * adult learners and teachers. There is no age question and no path for a
 * child; the one required confirmation is checked here, before a code is
 * spent, and again by the API. A parent adds their children afterwards, from
 * their own account (`addChild` below).
 *
 * The errors a page can get back are a closed set (`AuthError`), each with
 * words of the page's own. The API's messages are written for whoever calls
 * it, which is this server, so they are never passed through.
 */
import type { FetchLike } from '../market.ts';
import { apiBase } from '../market.ts';
import { toE164 } from './phone.ts';
import type { AccountKind, CookieWrite, TokenPair, Who } from './session.ts';
import { accessExpired, clearedCookies, firstName, peekClaims, sessionCookies } from './session.ts';

/** The open learning tenant: every learner and parent account lives in it. */
export const OPEN_TENANT_SLUG = 'open-learning';

export type AuthError =
  | 'phone' // not an Indian mobile number
  | 'code' // wrong, expired or used code
  | 'adult' // the 18+ confirmation was not given
  | 'fields' // a name or state is missing or malformed
  | 'busy' // rate limited
  | 'expired' // the session is over; sign in again
  | 'forbidden' // signed in, but this account cannot do that
  | 'conflict' // the consent text changed under the form
  | 'unreachable' // the API did not answer
  | 'server' // the API answered with a failure of its own
  // Google and email sign-in (S4-PUB-26):
  | 'proof' // the Firebase sign-in could not be checked: start it again
  | 'noAccount' // the proved email holds no account: offer sign-up, or a code to add it
  | 'firebaseOff' // this server has not switched Google and email on; the code still works
  | 'disabled'; // the account is closed

export interface BffResult {
  status: number;
  body: Record<string, unknown>;
  cookies: CookieWrite[];
}

export interface BffContext {
  baseUrl?: string;
  fetch?: FetchLike;
  /** The caller's chain, appended to so the API's per-address limits see the visitor, not this server. */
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
      return fail(422, 'fields', cookies);
    case 401:
      return fail(401, 'code', cookies);
    case 403:
      return fail(403, 'forbidden', cookies);
    case 409:
      return fail(409, 'conflict', cookies);
    case 422:
      return fail(422, 'adult', cookies);
    case 429:
      return fail(429, 'busy', cookies);
    default:
      return fail(502, 'server', cookies);
  }
}

/**
 * As `refusal`, but reading the machine reason the API puts beside its words
 * on the Google and email routes (`reason`: firebase_off, firebase_token,
 * no_account, disabled) - never the words themselves.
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
    default:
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

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/\s+/g, ' ');
  return s.length > 0 && s.length <= max ? s : null;
};

const code = (v: unknown): string | null => (typeof v === 'string' && /^[0-9]{6}$/.test(v) ? v : null);

/** A Firebase ID token as the browser hands it over: a JWT, never longer than the API takes. */
const idToken = (v: unknown): string | null =>
  typeof v === 'string' && v.length <= 4096 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v) ? v : null;

// --------------------------------------------------------------- the code

export type CodePurpose = 'sign-in' | 'sign-up' | 'teach';

const CODE_PATH: Record<CodePurpose, string> = {
  'sign-in': '/v1/auth/otp/request',
  'sign-up': '/v1/open/signup/otp',
  teach: '/v1/creator/signup/otp',
};

/** Seconds before the page offers "send again". The API allows three codes a quarter hour. */
export const RESEND_AFTER_SECONDS = 30;

export async function requestCode(input: unknown, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const purpose = raw['purpose'];
  if (purpose !== 'sign-in' && purpose !== 'sign-up' && purpose !== 'teach') return fail(422, 'fields');
  const phone = typeof raw['phone'] === 'string' ? toE164(raw['phone']) : null;
  if (!phone) return fail(422, 'phone');

  const body = purpose === 'sign-in' ? { tenantSlug: OPEN_TENANT_SLUG, phone } : { phone };
  const response = await call(ctx, 'POST', CODE_PATH[purpose], body);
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

/**
 * A code for whichever account the phone holds: the learner or parent
 * account in open learning, or the teacher's own creator tenant (S4-PUB-05).
 *
 * The code was asked for in the open learning tenant. The API spends it there
 * and only then looks up the phone's creator tenant, so this site never needs
 * to know - and nobody can ask it - which teacher a number belongs to. A phone
 * that holds both lands in the one the visitor came for (`as: 'teacher'` from
 * the studio or the teach page); a phone that holds one lands in that one
 * whatever it asked. A number with no account gets the same answer as a wrong
 * code, so the page offers sign-up alongside "check the code".
 */
export async function signIn(input: unknown, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const phone = typeof raw['phone'] === 'string' ? toE164(raw['phone']) : null;
  if (!phone) return fail(422, 'phone');
  const otp = code(raw['code']);
  if (!otp) return fail(422, 'code');
  const prefer = raw['as'] === 'teacher' ? 'creator' : 'learner';
  // A Google or email proof that found no account: the code adds its email (S4-PUB-26).
  const link = raw['idToken'] === undefined ? null : idToken(raw['idToken']);
  if (raw['idToken'] !== undefined && !link) return fail(401, 'proof');

  const response = await call(ctx, 'POST', '/v1/creator/signin', { phone, code: otp, prefer, ...(link ? { firebaseIdToken: link } : {}) });
  if (!response || !response.ok) return link ? refusalWithReason(response) : refusal(response);
  const tokens = await tokensFrom(response);
  if (!tokens) return fail(502, 'server');
  const kind: AccountKind = tokens['account'] === 'creator' ? 'teacher' : 'learner';
  const who: Who = { name: firstName(peekClaims(tokens.accessToken)?.name ?? ''), kind };
  return {
    status: 200,
    body: { signedIn: true, name: who.name, kind, ...(link ? { linkedEmail: tokens['linkedEmail'] ?? null } : {}) },
    cookies: sessionCookies(tokens, who),
  };
}

// ------------------------------------------------- Google and email (S4-PUB-26)

/**
 * Signing in with what Firebase proved in the browser - a Google account or
 * an opened email link - to whichever account the email holds, as a code
 * signs in to whichever the phone holds. `strict` (sign-up) counts only the
 * account the visitor came for. An email with no account is told so
 * (`noAccount`), so the page can offer sign-up or a code to add the email.
 */
export async function signInWithFirebase(input: unknown, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const token = idToken(raw['idToken']);
  if (!token) return fail(401, 'proof');
  const prefer = raw['as'] === 'teacher' ? 'creator' : 'learner';
  const response = await call(ctx, 'POST', '/v1/creator/signin/firebase', {
    idToken: token,
    prefer,
    ...(raw['strict'] === true ? { strict: true } : {}),
  });
  if (!response || !response.ok) return refusalWithReason(response);
  const tokens = await tokensFrom(response);
  if (!tokens) return fail(502, 'server');
  const kind: AccountKind = tokens['account'] === 'creator' ? 'teacher' : 'learner';
  const who: Who = { name: firstName(peekClaims(tokens.accessToken)?.name ?? ''), kind };
  return { status: 200, body: { signedIn: true, name: who.name, kind }, cookies: sessionCookies(tokens, who) };
}

export interface SignInMethods {
  google: boolean;
  emailLink: boolean;
}

let methodsCache: { at: number; value: SignInMethods } | null = null;

/**
 * Which ways in the API offers, for the sign-in and sign-up pages to draw
 * only the ones that work. Kept a minute. When the API cannot be asked, the
 * buttons are drawn and a press says what went wrong - the phone code would
 * not work either.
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

/**
 * An adult's sign-up: a learner or parent (open learning), or a teacher (a
 * creator tenant). The 18+ confirmation must be the literal `true`; anything
 * else is refused before the API is asked, so no code is spent on it.
 */
export async function signUp(input: unknown, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  if (raw['adultConfirmed'] !== true) return fail(422, 'adult');
  const kind: AccountKind | null = raw['kind'] === 'learner' ? 'learner' : raw['kind'] === 'teacher' ? 'teacher' : null;
  if (!kind) return fail(422, 'fields');
  // Google or an email link in place of a code (S4-PUB-26). A teacher still
  // verifies a phone - payouts go to it - and the proof adds the email.
  const proof = raw['idToken'] === undefined ? null : idToken(raw['idToken']);
  if (raw['idToken'] !== undefined && !proof) return fail(401, 'proof');
  if (proof && kind === 'learner') {
    const fullName = text(raw['fullName'], 120);
    if (!fullName) return fail(422, 'fields', [], { field: 'fullName' });
    const response = await call(ctx, 'POST', '/v1/open/signup/firebase', { idToken: proof, fullName, adultConfirmed: true });
    if (!response || !response.ok) return refusalWithReason(response);
    const tokens = await tokensFrom(response);
    if (!tokens) return fail(502, 'server');
    const who: Who = { name: firstName(peekClaims(tokens.accessToken)?.name ?? fullName), kind };
    return {
      status: 200,
      body: { signedUp: true, kind, created: tokens['created'] !== false, name: who.name },
      cookies: sessionCookies(tokens, who),
    };
  }
  const phone = typeof raw['phone'] === 'string' ? toE164(raw['phone']) : null;
  if (!phone) return fail(422, 'phone');
  const otp = code(raw['code']);
  if (!otp) return fail(422, 'code');
  const fullName = text(raw['fullName'], 120);
  if (!fullName) return fail(422, 'fields', [], { field: 'fullName' });

  let response: Response | null;
  if (kind === 'learner') {
    response = await call(ctx, 'POST', '/v1/open/signup', { phone, code: otp, fullName, adultConfirmed: true });
  } else {
    const displayName = text(raw['displayName'], 120) ?? fullName;
    const stateCode = typeof raw['stateCode'] === 'string' && /^[0-9]{2}$/.test(raw['stateCode']) ? raw['stateCode'] : null;
    if (!stateCode) return fail(422, 'fields', [], { field: 'stateCode' });
    // The legal name is the one on the PAN; the person's own name is it.
    response = await call(ctx, 'POST', '/v1/creator/signup', {
      phone,
      code: otp,
      displayName,
      legalName: fullName,
      stateCode,
      ...(proof ? { firebaseIdToken: proof } : {}),
    });
  }
  if (!response || !response.ok) return proof ? refusalWithReason(response) : refusal(response);
  const tokens = await tokensFrom(response);
  if (!tokens) return fail(502, 'server');
  const who: Who = { name: firstName(fullName), kind };
  return {
    status: 200,
    body: {
      signedUp: true,
      kind,
      created: tokens['created'] !== false,
      name: who.name,
      ...(proof ? { linkedEmail: tokens['linkedEmail'] ?? null } : {}),
    },
    cookies: sessionCookies(tokens, who),
  };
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
 * one refresh and one retry. A refresh the API refuses - expired, revoked, or
 * reused - ends the session: every cookie is cleared and the page is told
 * `expired`, so it can send the person to sign in again.
 */
export async function withSession(
  session: SessionCookies,
  ctx: BffContext,
  run: (accessToken: string) => Promise<Response | null>,
): Promise<{ response: Response | null; cookies: CookieWrite[] } | BffResult> {
  if (!session.refresh) return fail(401, 'expired', clearedCookies());
  const who: Who = session.who ?? { name: '', kind: 'learner' };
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

// ---------------------------------------------------------------- family

/**
 * A parent adds a child from their own signed-in account (S3-API-10). The
 * parent's consent to the current text version goes with it; the API writes
 * the consent and the child in one transaction, or neither. The idempotency
 * key makes a double tap or a retried request add one child, not two.
 */
export async function addChild(input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const fullName = text(raw['fullName'], 120);
  if (!fullName) return fail(422, 'fields', [], { field: 'fullName' });
  const gradeLabel = raw['gradeLabel'] === undefined || raw['gradeLabel'] === '' ? null : text(raw['gradeLabel'], 40);
  if (raw['gradeLabel'] && !gradeLabel) return fail(422, 'fields', [], { field: 'gradeLabel' });
  if (raw['consent'] !== true) return fail(422, 'fields', [], { field: 'consent' });
  const version = typeof raw['consentVersion'] === 'string' && /^[0-9]{4}-[0-9]{2}-v[0-9]+$/.test(raw['consentVersion']) ? raw['consentVersion'] : null;
  const key = typeof raw['idempotencyKey'] === 'string' && /^[A-Za-z0-9-]{8,100}$/.test(raw['idempotencyKey']) ? raw['idempotencyKey'] : null;
  if (!version || !key) return fail(422, 'fields');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');

  const outcome = await withSession(session, ctx, (token) =>
    call(
      ctx,
      'POST',
      '/v1/open/children',
      { fullName, ...(gradeLabel ? { gradeLabel } : {}), consent: { textVersion: version, accepted: true }, idempotencyKey: key },
      token,
    ),
  );
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response || !response.ok) return refusal(response, cookies);
  try {
    const child = (await response.json()) as { id?: unknown; fullName?: unknown };
    return { status: 200, body: { added: true, id: child.id, fullName: child.fullName ?? fullName }, cookies };
  } catch {
    return { status: 200, body: { added: true, fullName }, cookies };
  }
}

/** The consent wording a parent is shown before adding a child. Public: no session needed. */
export async function consentText(ctx: BffContext): Promise<{ kind: 'ok'; version: string; body: string } | { kind: 'error' }> {
  const response = await call(ctx, 'GET', '/v1/open/consent-texts/child_account');
  if (!response || !response.ok) return { kind: 'error' };
  try {
    const data = (await response.json()) as { version?: unknown; body?: unknown };
    if (typeof data.version !== 'string' || typeof data.body !== 'string') return { kind: 'error' };
    return { kind: 'ok', version: data.version, body: data.body };
  } catch {
    return { kind: 'error' };
  }
}
