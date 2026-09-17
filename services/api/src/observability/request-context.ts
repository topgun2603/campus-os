import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * The one id that joins a log line, an audit row and a trace.
 *
 * Kept separate from RequestContext in database/tenant-context.ts on purpose,
 * even though that one also carries a requestId. They have different
 * lifetimes: the tenant context exists only once a bearer token has been
 * verified, which excludes sign-in, every failed authentication, every 404 and
 * every unauthenticated health probe - and those are disproportionately the
 * requests somebody is trying to explain afterwards. This one is established
 * before anything else runs and exists for every request without exception.
 *
 * The tenant context reads its requestId from here, so there is still exactly
 * one value; it just no longer depends on the caller having sent a header.
 */
export interface RequestTrace {
  /** Echoed on the response, written to every log line, stored on audit_event. */
  readonly requestId: string;
  /** The OpenTelemetry trace id, when tracing is running. Usually equal to requestId. */
  readonly traceId?: string | undefined;
  readonly method: string;
  /**
   * The path with no query string.
   *
   * Deliberate: `?q=` on the student list is somebody typing a child's name,
   * and a log line is the wrong place for it. What a query string is worth in
   * an access log is not worth the leak.
   */
  readonly path: string;
  /** monotonic-ish start, used only to measure the request's own duration. */
  readonly startedAt: number;
}

const storage = new AsyncLocalStorage<RequestTrace>();

export function runWithRequestTrace<T>(trace: RequestTrace, fn: () => T): T {
  return storage.run(trace, fn);
}

export function currentRequestTrace(): RequestTrace | undefined {
  return storage.getStore();
}

/**
 * The current request's id, or nothing outside a request.
 *
 * Nothing is an ordinary answer here, not an error: a migration, a seed script
 * and a test all run outside any request, and none of them should fail for the
 * want of a correlation id.
 */
export function currentRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}
