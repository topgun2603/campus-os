import * as Sentry from '@sentry/node';
import type { ErrorEvent, EventHint } from '@sentry/node';
import { currentContext } from '../database/tenant-context';
import { currentRequestTrace } from './request-context';

/**
 * Error reporting, and the reason most of Sentry is switched off.
 *
 * Sentry's defaults are built for a consumer product where the fastest route
 * to a fix is the most context possible: request headers, cookies, the request
 * body, the values of local variables in every stack frame, a breadcrumb for
 * every outbound call. In this service each of those is a list of children.
 * A stack frame in students.service.ts holds a row of names and dates of
 * birth; a request body on the attendance endpoint is a class register; a
 * breadcrumb URL is `?q=` with a parent's search in it.
 *
 * Sending any of that to a third-party processor is a DPDP problem regardless
 * of intent, and "we only look at it when debugging" is not a lawful basis. So
 * what leaves this process is the shape of the failure - the exception type,
 * the message, the stack, the route, and the ids needed to find the rest in
 * our own database - and nothing that identifies a person.
 *
 * Without SENTRY_DSN none of this runs at all. There is no account yet; a
 * client pointed at nothing would queue events it can never deliver.
 */

/**
 * Integrations removed rather than configured.
 *
 * RequestData is the one that attaches headers, cookies and the request body.
 * LocalVariables walks each stack frame and serialises what was in scope,
 * which for a service whose stack frames hold database rows is the single
 * largest leak available. Neither has a setting that makes it safe here, and
 * both are on by default.
 */
const REMOVED = new Set(['RequestData', 'LocalVariables']);

/** Headers worth keeping. Everything else is either a credential or a fingerprint. */
const KEPT_HEADERS = new Set(['x-request-id', 'user-agent']);

let enabled = false;

export function startSentry(): boolean {
  const dsn = process.env['SENTRY_DSN'];
  if (!dsn) return false;

  Sentry.init({
    dsn,
    environment: process.env['NODE_ENV'] ?? 'development',
    release: process.env['APP_VERSION'] ?? 'dev',

    /*
     * OpenTelemetry owns tracing. Sentry v8 and later will set up its own OTel
     * SDK unless told not to, and two SDKs racing to register a global tracer
     * provider produces whichever one won, silently. telemetry.ts starts
     * first, so Sentry is told to keep its hands off - it still reads the
     * active trace id for correlation, it just does not create the plumbing.
     */
    skipOpenTelemetrySetup: true,
    tracesSampleRate: 0,

    // The single switch that decides whether IP addresses, cookies and user
    // identifiers are attached automatically. Off, and the scrubbing below
    // exists because "off" has never covered everything.
    sendDefaultPii: false,

    /*
     * No breadcrumbs, at all.
     *
     * Breadcrumbs are the trail of what happened before the error: console
     * output, outgoing HTTP calls with their full URLs, database queries.
     * Individually each would need its own scrubbing rule; collectively they
     * are the part of an event that grows a new leak every time a dependency
     * adds an integration. The trail already exists in our own logs, joined by
     * requestId, where it is subject to our retention rather than theirs.
     */
    beforeBreadcrumb: () => null,

    // A long string in an event is usually something that got interpolated
    // into a message, which is usually data.
    maxValueLength: 2048,
    normalizeDepth: 3,

    integrations: (defaults) => defaults.filter((integration) => !REMOVED.has(integration.name)),

    beforeSend: scrub,
  });

  enabled = true;
  return true;
}

export function sentryEnabled(): boolean {
  return enabled;
}

/**
 * The last gate before an event leaves the process.
 *
 * Written as a pure function and exported so it can be tested directly: the
 * only way to be confident about what Sentry sends is to hand this a
 * realistically dirty event and assert on what comes back.
 */
export function scrub(event: ErrorEvent, _hint?: EventHint): ErrorEvent | null {
  const trace = currentRequestTrace();
  const tenant = currentContext();

  /*
   * The request, reduced to the route.
   *
   * Sentry's request object carries data (the body), cookies, headers,
   * query_string and a full URL. Rebuilding it from scratch rather than
   * deleting fields is the difference between a rule that holds and one that
   * holds until the SDK adds a field: anything new arrives outside this object
   * and is dropped by construction.
   */
  if (event.request) {
    const headers = event.request.headers ?? {};
    event.request = {
      method: event.request.method,
      // The path only. A URL here would carry the query string, and the query
      // string on the student list is a child's name.
      url: pathOf(event.request.url),
      headers: Object.fromEntries(
        Object.entries(headers).filter(([name]) => KEPT_HEADERS.has(name.toLowerCase())),
      ),
    };
  }

  /*
   * The user is an id, never a person.
   *
   * Sentry's user object has fields for email, username and ip_address, and
   * populating them is the normal thing to do. Here the id is enough: it is
   * the primary key of app_user, and anyone entitled to know whose account it
   * is can look it up in a system that records that they did.
   */
  event.user = tenant?.userId ? { id: tenant.userId } : undefined;

  // Set by us rather than by an integration, so they cannot carry anything
  // that was not deliberately put there.
  event.tags = {
    ...event.tags,
    ...(trace?.requestId ? { request_id: trace.requestId } : {}),
    ...(trace?.traceId ? { trace_id: trace.traceId } : {}),
    ...(tenant?.tenantId ? { tenant_id: tenant.tenantId } : {}),
    ...(trace?.path ? { route: trace.path } : {}),
  };

  /*
   * Extras are dropped wholesale.
   *
   * Nothing in this service sets them, so anything present arrived from a
   * library that decided it would be helpful. An unreviewed bag of arbitrary
   * values is exactly the thing this function exists to prevent.
   */
  delete event.extra;

  return event;
}

function pathOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const cut = url.indexOf('?');
  return cut === -1 ? url : url.slice(0, cut);
}

/**
 * Reports an error, or does nothing.
 *
 * A no-op without a DSN rather than a queued event, so that development and
 * the test suite behave as though Sentry does not exist - which, until someone
 * creates the account, it does not.
 */
export function reportError(error: unknown): void {
  if (!enabled) return;
  Sentry.captureException(error);
}
