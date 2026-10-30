/**
 * The browser's half of My learning and the player: GETs to this site's own
 * route handlers, the progress POST (through the auth client, which carries
 * the CSRF token), and what this device remembers. Never throws.
 */
import { postJson } from '../auth/client.ts';
import type { LearnError } from './bff.ts';
import type { ProgressPacket, ProgressResult, ProgressStore, Recent, SyncOutcome } from './model.ts';

export type LoadError = LearnError | 'offline';

export type Loaded<T> = { ok: true; data: T } | { ok: false; error: LoadError };

const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

export async function getJson<T>(path: string): Promise<Loaded<T>> {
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
  const error = typeof data['error'] === 'string' ? (data['error'] as LearnError) : response.status === 429 ? 'busy' : 'server';
  return { ok: false, error };
}

/**
 * The progress write, in the queue's terms: a status the queue can tell a
 * refusal (drop) from a failure (keep and retry) by.
 */
export async function syncProgress(purchaseId: string, packets: ProgressPacket[]): Promise<SyncOutcome> {
  const r = await postJson<ProgressResult>(`/api/learning/purchases/${purchaseId}/progress`, { packets });
  if (r.ok) return { ok: true, result: r.data };
  // The route answers in the learning set (LearnError), which postJson passes through as it is.
  const error: string = r.error;
  switch (error) {
    case 'notOwned':
    case 'forbidden':
      return { ok: false, status: 403 };
    case 'fields':
      return { ok: false, status: 422 };
    case 'expired':
      return { ok: false, status: 401 };
    case 'busy':
      return { ok: false, status: 429 };
    default:
      return { ok: false, status: 0 };
  }
}

// ------------------------------------------------- what this device keeps

/** Local storage that may be missing, full or blocked: every touch is guarded. */
function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private window or full storage: the page still works, it just forgets.
  }
}

const RECENT_KEY = 'learn:recent';
const LEARNER_KEY = 'learn:learner';

export const recentCourses = (): Recent => read<Recent>(RECENT_KEY, {});

export function rememberOpened(purchaseId: string, lessonId: string): void {
  const all = recentCourses();
  all[purchaseId] = { lessonId, at: Date.now() };
  // Fifty courses is more than anyone has open at once.
  const kept = Object.entries(all)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, 50);
  write(RECENT_KEY, Object.fromEntries(kept));
}

export const rememberedLearner = (): string | null => read<string | null>(LEARNER_KEY, null);
export const rememberLearner = (id: string): void => write(LEARNER_KEY, id);

/** A course's unsent progress, kept so a reload or a lost connection loses none of it. */
export function progressStore(purchaseId: string): ProgressStore {
  const key = `learn:progress:${purchaseId}`;
  return {
    load: () => {
      const held = read<unknown>(key, []);
      return Array.isArray(held) ? (held as ProgressPacket[]) : [];
    },
    save: (packets) => {
      if (packets.length === 0) {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // as above
        }
      } else write(key, packets);
    },
  };
}
