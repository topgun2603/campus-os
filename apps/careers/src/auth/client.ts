/**
 * The browser's half: POSTs to this site's own route handlers, with the CSRF
 * header, turned into an outcome a form can draw. Never throws.
 *
 * `offline` is the browser saying it has no network (or the request never
 * left); `unreachable` is our server not reaching the API. The two read
 * differently on screen: one is the visitor's connection, the other is ours.
 */
import type { AuthError } from './bff.ts';

export type ClientError = AuthError | 'offline' | 'csrf';

/** A refusal keeps the rest of its body in `detail` (the studio's field errors, the KYC as it now stands). */
export type Outcome<T> = { ok: true; data: T } | { ok: false; error: ClientError; field?: string; detail?: Record<string, unknown> };

let csrf: Promise<string | null> | null = null;

export function csrfToken(): Promise<string | null> {
  csrf ??= fetch('/api/auth/csrf', { credentials: 'same-origin', cache: 'no-store' })
    .then(async (r) => (r.ok ? ((await r.json()) as { token?: string }).token ?? null : null))
    .catch(() => null)
    .then((t) => {
      if (!t) csrf = null; // try again next time rather than remembering a failure
      return t;
    });
  return csrf;
}

const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

export async function postJson<T>(path: string, body: unknown, retried = false): Promise<Outcome<T>> {
  if (isOffline()) return { ok: false, error: 'offline' };
  const token = await csrfToken();
  if (!token) return { ok: false, error: isOffline() ? 'offline' : 'unreachable' };
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json', 'x-csrf-token': token },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, error: isOffline() ? 'offline' : 'unreachable' };
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    // An HTML error page from a proxy: the status says enough.
  }
  if (response.ok) return { ok: true, data: data as T };
  if (data['error'] === 'csrf' && !retried) {
    // The cookie expired (twelve hours) or was cleared: fetch a fresh one once.
    csrf = null;
    return postJson<T>(path, body, true);
  }
  const error = typeof data['error'] === 'string' ? (data['error'] as ClientError) : response.status === 429 ? 'busy' : 'server';
  return typeof data['field'] === 'string' ? { ok: false, error, field: data['field'], detail: data } : { ok: false, error, detail: data };
}

/** A multipart POST with the CSRF header - a photograph, say. Never throws. */
export async function postForm<T>(path: string, form: FormData): Promise<Outcome<T>> {
  if (isOffline()) return { ok: false, error: 'offline' };
  const token = await csrfToken();
  if (!token) return { ok: false, error: isOffline() ? 'offline' : 'unreachable' };
  let response: Response;
  try {
    response = await fetch(path, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'x-csrf-token': token }, body: form });
  } catch {
    return { ok: false, error: isOffline() ? 'offline' : 'unreachable' };
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    // The status says enough.
  }
  if (response.ok) return { ok: true, data: data as T };
  const error = typeof data['error'] === 'string' ? (data['error'] as ClientError) : response.status === 429 ? 'busy' : 'server';
  return { ok: false, error, detail: data };
}

/**
 * A GET to this site's own route handlers, for the candidate's screens. A
 * 401 or 403 is `expired`/`forbidden` (the no-permission state); offline is
 * the browser's own say. Never throws.
 */
export async function getJson<T>(path: string): Promise<Outcome<T>> {
  if (isOffline()) return { ok: false, error: 'offline' };
  let response: Response;
  try {
    response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } });
  } catch {
    return { ok: false, error: isOffline() ? 'offline' : 'unreachable' };
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    // The status says enough.
  }
  if (response.ok) return { ok: true, data: data as T };
  const error = typeof data['error'] === 'string' ? (data['error'] as ClientError) : response.status === 401 ? 'expired' : response.status === 429 ? 'busy' : 'server';
  return { ok: false, error, detail: data };
}
