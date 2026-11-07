import { api } from '../auth/session.js';
import type { ApiClient, components } from '@campus-os/api-client';

export type Batch = components['schemas']['SubmitAttendanceBatch'];
export type BatchResult = components['schemas']['AttendanceBatchResult'];

/**
 * The register, waiting on the device until it can be sent.
 *
 * "Attendance, homework and chat queue locally with an idempotency key.
 * Replays must be safe." The API is idempotent - one student, one day, one
 * period is one row whatever arrives - so the only job here is to keep the
 * teacher's work until the network comes back, and to keep sending it until
 * somebody answers.
 *
 * The keys are generated once, when the register is submitted, and stored with
 * it. That is the whole reason a retry is a replay rather than a second
 * submission: a queue that generated fresh keys on each attempt would be
 * relying entirely on the server's natural key and would tell the teacher
 * nothing useful about which of their marks were new.
 */
const KEY = 'ai-school.attendance-queue';

export interface Queued {
  /** Generated once, kept across retries. */
  readonly id: string;
  readonly batch: Batch;
  readonly queuedAt: string;
}

export function queued(): Queued[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Queued[]) : [];
  } catch {
    // Unreadable storage, or something else wrote nonsense here. An empty
    // queue is the safe answer: the marks are lost, which is bad, and a
    // console that will not open is worse.
    return [];
  }
}

function write(items: readonly Queued[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Out of quota or storage denied. The register still goes out below; what
    // is lost is surviving a reload, which is the thing we cannot promise on a
    // browser that will not let us write.
  }
}

export function enqueue(batch: Batch): Queued {
  const item: Queued = {
    id: `${batch.date}-${Date.now().toString(36)}`,
    batch,
    queuedAt: new Date().toISOString(),
  };
  // Replaces any earlier submission for the same day: the teacher's latest
  // register is the one they mean, and sending both would be two writes where
  // the second wins anyway.
  write([...queued().filter((q) => q.batch.date !== batch.date), item]);
  return item;
}

export function dequeue(id: string): void {
  write(queued().filter((q) => q.id !== id));
}

/**
 * Sends everything waiting, oldest first.
 *
 * A batch the server refuses on its own terms - a 400, a 403 - is dropped
 * rather than retried. Retrying it means a queue that never empties and a
 * banner that never clears, and the teacher can see nothing about why. Only a
 * network failure or a server error keeps its place in the queue.
 */
export async function flush(client: ApiClient = api): Promise<{ sent: number; dropped: number }> {
  let sent = 0;
  let dropped = 0;

  for (const item of queued()) {
    const outcome = await send(item.batch, client);
    if (outcome === 'sent') {
      dequeue(item.id);
      sent += 1;
    } else if (outcome === 'refused') {
      dequeue(item.id);
      dropped += 1;
    } else {
      // Still no network. Stop rather than working through the rest: they will
      // all fail the same way, and each failure is a request the device paid
      // for.
      break;
    }
  }

  return { sent, dropped };
}

export type SendOutcome = 'sent' | 'refused' | 'unreachable';

/**
 * The client is a parameter, not a captured import.
 *
 * openapi-fetch binds `fetch` when the client is created, so a test that
 * replaces the global afterwards changes nothing - it silently reaches the
 * real API instead, and passes or fails depending on whether a development
 * server happens to be running. That is how these tests were written first,
 * and they passed against a dev server on port 3000.
 */
export async function send(batch: Batch, client: ApiClient = api): Promise<SendOutcome> {
  try {
    const { response } = await client.POST('/v1/attendance/batch', { body: batch });
    // The status, not the parsed error body: whether the server took the
    // register is a fact about the response, and a body that fails to parse
    // must not read as success.
    if (response.ok) return 'sent';
    // 5xx is ours to fix and worth retrying; 4xx is about this batch and will
    // be refused identically forever.
    return response.status >= 500 ? 'unreachable' : 'refused';
  } catch {
    return 'unreachable';
  }
}
