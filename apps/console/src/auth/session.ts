import { createApiClient } from '@campus-os/api-client';
import type { ApiClient } from '@campus-os/api-client';
import { begin } from '../shell/activity.js';

/**
 * The signed-in session.
 *
 * Two tokens with very different lives. The access token stays in memory and
 * nowhere else: it is a bearer token, it is short, and writing it to
 * localStorage would leave a working credential on a shared staffroom machine
 * long after somebody walked away. The refresh token is stored, because
 * otherwise every reload signs the person out - and it is single use, so a
 * copy that has been used once is worth nothing.
 *
 * That trade is deliberate and it is not free: a stolen refresh token is a
 * session until it is used. The API's reuse detection is what limits it - the
 * first replay of an already-spent token revokes the family - and there is
 * nowhere better to put it while the API answers in JSON rather than setting
 * an httpOnly cookie. If that changes, this file is the whole change.
 */
const REFRESH_KEY = 'ai-school.refresh';
const SLUG_KEY = 'ai-school.slug';

export interface Session {
  accessToken: string;
  /** Seconds from now, as the API gave it. */
  expiresIn: number;
  tenantSlug: string;
}

let current: Session | null = null;
let refreshing: Promise<Session | null> | null = null;

/*
 * When each session's access token stops working, in milliseconds since the
 * epoch (S4-WEB-31).
 *
 * Before this, `ensureSession` refreshed only when it held no token at all and
 * never when the one it held had lapsed - so fifteen minutes after signing in
 * every request came back 401 with a perfectly good refresh token in storage,
 * and each screen said it "could not be loaded". Kept beside the session
 * rather than on it, because `Session` is what callers hand in and they should
 * not have to compute a clock.
 */
const expiry = new WeakMap<Session, number>();

/**
 * Renewed this long before it lapses. A request built at 14:59 and answered at
 * 15:01 is refused, and on a slow school connection that minute is real.
 */
const RENEW_EARLY_MS = 60_000;

function stamp(session: Session): void {
  expiry.set(session, Date.now() + session.expiresIn * 1000);
}

function fresh(session: Session): boolean {
  return (expiry.get(session) ?? 0) - RENEW_EARLY_MS > Date.now();
}

/*
 * The session ended under somebody's hands: a refresh the API refused, or a
 * request it refused with a token attached. main.tsx listens and puts the
 * sign-in in front of them with a sentence saying why, rather than letting
 * every screen behind it report its own "could not be loaded".
 */
const endedListeners = new Set<() => void>();

export function onSessionEnded(listener: () => void): () => void {
  endedListeners.add(listener);
  return () => endedListeners.delete(listener);
}

function sessionEnded(wasSignedIn = current !== null || heldAside !== null): void {
  clearSession();
  if (wasSignedIn) for (const listener of endedListeners) listener();
}

/** A 401 on a request that carried a token, other than the sign-in calls themselves. */
function refusedSession(path: string, hadToken: boolean, status: number): boolean {
  return status === 401 && hadToken && !path.includes('/v1/auth/');
}

/**
 * Where the API is.
 *
 * Empty by default, which means "this origin" - so every request is a relative
 * `/v1/...` and Vite's proxy forwards it. That is what the proxy is for, in
 * its own words: "the console and the API are separate origins in development.
 * Proxying keeps the browser on one, so there is no CORS configuration that
 * exists only to make development work."
 *
 * This returned an absolute `http://localhost:3000` at first, which went
 * straight past the proxy. Every request then left the console's origin, the
 * API has no CORS, and the browser refused it before it was sent - so signing
 * in failed with "we cannot reach Campus OS" while the API was running and
 * healthy. A proxy nothing goes through is not a proxy.
 *
 * `VITE_API_URL` is for a deployment that genuinely serves the two from
 * different origins, and is the place CORS would then have to be configured
 * on purpose rather than by accident.
 *
 * `import.meta.env` is Vite's, and the test compiler does not load Vite's
 * types - it compiles the same sources with node's. Reading it through a local
 * shape rather than a global declaration keeps one definition of the
 * environment instead of two that can disagree.
 */
interface ViteEnv {
  readonly VITE_API_URL?: string;
}

export const baseUrl = (): string =>
  (import.meta as ImportMeta & { env?: ViteEnv }).env?.VITE_API_URL ?? '';

/**
 * One client for the whole application.
 *
 * `getAccessToken` is called per request rather than captured, so a refresh
 * that happens mid-flight is picked up by the next call without anybody
 * rebuilding the client.
 */
export const api: ApiClient = createApiClient({
  baseUrl: baseUrl(),
  getAccessToken: async () => (await ensureSession())?.accessToken ?? null,
});

// Every request counts towards the console's loading bar until it answers or fails.
const ending = new WeakMap<Request, () => void>();

api.use({
  onRequest({ request }) {
    ending.set(request, begin());
    return request;
  },
  onResponse({ request, response }) {
    ending.get(request)?.();
    if (refusedSession(request.url, request.headers.has('Authorization'), response.status)) {
      sessionEnded();
    }
    return response;
  },
  onError({ request }) {
    ending.get(request)?.();
  },
});

export function currentSession(): Session | null {
  return current;
}

/**
 * A fetch that carries the session, for the two things the generated client
 * cannot express: a multipart upload and a binary download.
 *
 * openapi-fetch serialises every body as JSON, which is right for every other
 * call in the console and wrong for a photograph. Rather than teach it about
 * FormData, those two calls use this - the token still comes from
 * `ensureSession`, so a refresh mid-flight is picked up here exactly as it is
 * everywhere else.
 */
export async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const session = await ensureSession();
  const headers = new Headers(init.headers);
  if (session) headers.set('authorization', `Bearer ${session.accessToken}`);
  // Deliberately no content-type: the browser sets it for FormData, including
  // the multipart boundary, and setting it by hand produces a body the server
  // cannot parse.
  const response = await fetch(`${baseUrl()}${path}`, { ...init, headers });
  if (refusedSession(path, session !== null, response.status)) sessionEnded();
  return response;
}

export function storedSlug(): string {
  return read(SLUG_KEY) ?? '';
}

/** Remember me unticked (Campus OS sign-in): the school is not kept on this machine. */
export function forgetSchool(): void {
  write(SLUG_KEY, null);
}

export function setSession(session: Session, refreshToken: string): void {
  stamp(session);
  current = session;
  write(REFRESH_KEY, refreshToken);
  // Remembered so the next sign-in does not ask a teacher to type their
  // school's subdomain again. It is not a secret; it is on the address bar.
  write(SLUG_KEY, session.tenantSlug);
}

/**
 * Support: the operator's session, held aside while they are inside a
 * school.
 *
 * In memory only, and the stored refresh token stays the operator's.
 * That is deliberate on both counts. A support token written to
 * storage would survive a reload into a school the person did not
 * mean to re-enter, and a refresh token for a school the operator has
 * no account in does not exist - there is no `auth_session` row for
 * them there, because they are not a member.
 *
 * The consequence, stated rather than discovered: when a support
 * access token expires the console falls back to the operator's own
 * session at the next refresh, and the ops screen offers the school
 * again. The grant is still live for the hour, so re-entering is one
 * press and the school still sees one session.
 */
let heldAside: Session | null = null;

export function enterSupport(session: Session): void {
  stamp(session);
  heldAside ??= current;
  current = session;
}

export function leaveSupport(): void {
  current = heldAside;
  heldAside = null;
}

/**
 * Ends an operator's session inside a school (S4-PLT-03): signing out with
 * the school token ends its grant at the API, in the school's audit, and
 * the operator's own session comes back. Local first, as `signOut` is: the
 * console leaves the school even if the request never arrives - the grant
 * still runs out on its own.
 */
export async function endInsideSchool(): Promise<void> {
  const inside = current;
  leaveSupport();
  if (!inside) return;
  await fetch(`${baseUrl()}/v1/auth/logout`, {
    method: 'POST',
    headers: { authorization: `Bearer ${inside.accessToken}` },
  }).catch(() => undefined);
}

export function inSupport(): boolean {
  return heldAside !== null;
}

export function clearSession(): void {
  heldAside = null;
  current = null;
  write(REFRESH_KEY, null);
}

/** Whether a reload could plausibly be resumed, without doing it yet. */
export function couldResume(): boolean {
  return read(REFRESH_KEY) !== null;
}

/**
 * The session, refreshing it once if it is missing or about to lapse.
 *
 * Concurrent callers share one refresh. Without that, a screen that fires four
 * requests on mount would spend four refresh tokens against a rotation that
 * revokes each previous one - and three of them would come back as reuse,
 * which the API is right to treat as theft.
 */
export async function ensureSession(): Promise<Session | null> {
  if (current && fresh(current)) return current;
  const lapsed = current !== null;
  // A support token that has lapsed cannot be refreshed - there is no refresh
  // token for a school the operator is not a member of - so the operator's own
  // session is what comes back, as the note on `heldAside` promises.
  if (heldAside) {
    current = null;
    heldAside = null;
  }
  refreshing ??= refresh(lapsed).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** `lapsed`: a session was in hand and ran out, so ending it is news. */
async function refresh(lapsed: boolean): Promise<Session | null> {
  const refreshToken = read(REFRESH_KEY);
  if (!refreshToken) {
    sessionEnded(lapsed);
    return null;
  }

  const response = await fetch(`${baseUrl()}/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  }).catch(() => null);

  if (!response?.ok) {
    // Spent, revoked, or the API is unreachable. Dropping the token in the
    // last case costs a sign-in; keeping a token the server has revoked costs
    // a loop of failed refreshes on every request. Somebody who was signed in
    // is told why the sign-in is back; somebody resuming a reload is not,
    // because nothing ended under their hands.
    sessionEnded(lapsed);
    return null;
  }

  const pair = (await response.json()) as {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
  };
  const session: Session = {
    accessToken: pair.accessToken,
    expiresIn: pair.expiresIn,
    tenantSlug: storedSlug(),
  };
  setSession(session, pair.refreshToken);
  return session;
}

/**
 * Ends the session here and at the API.
 *
 * The local half happens whatever the network says. A person pressing sign out
 * on a shared machine has to end up signed out on that machine even if the
 * request never leaves it.
 */
export async function signOut(): Promise<void> {
  const refreshToken = read(REFRESH_KEY);
  clearSession();
  if (!refreshToken) return;
  await fetch(`${baseUrl()}/v1/auth/logout`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  }).catch(() => undefined);
}

/*
 * Storage that cannot throw.
 *
 * localStorage is unavailable in a private window on some browsers and behind
 * a blocked-cookies setting on others, and it throws rather than returning
 * null. A sign-in screen that crashes for those people is worse than one that
 * asks them to sign in again after every reload.
 */
function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Nothing to do and nothing worth saying: the session simply lasts until
    // the tab closes.
  }
}
