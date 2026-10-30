/**
 * The studio's GET from the browser to this site's own route handlers. The
 * POSTs go through src/auth/client.ts's postJson, which carries the CSRF
 * token. Never throws.
 */
import type { Outcome } from '../auth/client.ts';
import type { StudioError } from './bff.ts';
import type { CourseError } from './courses-bff.ts';

export type StudioOutcome<T> = { ok: true; data: T } | { ok: false; error: StudioError | CourseError | 'offline' | 'csrf' };

const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

export async function getJson<T>(path: string): Promise<StudioOutcome<T>> {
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
    // A proxy's HTML error page: the status says enough.
  }
  if (response.ok) return { ok: true, data: data as T };
  const error = typeof data['error'] === 'string' ? (data['error'] as StudioError | CourseError) : response.status === 429 ? 'busy' : 'server';
  return { ok: false, error };
}

/** postJson's outcome, with the studio's extra errors and the body's extras kept. */
export type StudioPost<T> = Outcome<T>;
