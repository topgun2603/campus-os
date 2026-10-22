import type { Server } from 'node:http';

/**
 * How long the load balancer in front of the API keeps an idle connection
 * open: `idle_timeout` on `aws_lb.api` in infra/production/load-balancer.tf.
 *
 * A literal there, so a literal here - with a test that reads the Terraform
 * and fails if the two drift apart.
 */
export const LOAD_BALANCER_IDLE_TIMEOUT_MS = 120_000;

/**
 * Node's default is 5 seconds, and that is the bug this exists to prevent
 * (S3-OPS-03).
 *
 * The load balancer keeps a connection to a task open for up to two minutes
 * and reuses it for the next request. If the API closes it first - after five
 * idle seconds - the balancer can send a request down a socket the API has
 * just closed, and the caller gets a 502 that no log on our side explains.
 * The fix is for the side that does not choose when to reuse a connection to
 * hold it longest: the API's keep-alive must outlast the balancer's, so it is
 * always the balancer that closes an idle connection, never the API.
 *
 * Five seconds of margin covers the two clocks starting at slightly different
 * moments.
 */
export const KEEP_ALIVE_TIMEOUT_MS = LOAD_BALANCER_IDLE_TIMEOUT_MS + 5_000;

/**
 * Above the keep-alive. On the Node versions behind nodejs/node#27363 the
 * headers timer runs on a kept-alive connection while it waits for the next
 * request, so a headers timeout shorter than the keep-alive closes the socket
 * early anyway - the same 502 by another route. Ordering them costs nothing on
 * versions where it no longer matters.
 *
 * It must also stay at or below `requestTimeout` (Node's default, 300 s),
 * which Node only checks when the values are passed to the constructor.
 */
export const HEADERS_TIMEOUT_MS = KEEP_ALIVE_TIMEOUT_MS + 1_000;

/** Applied to the listening server in main.ts, before it listens. */
export function applyServerTimeouts(server: Server): void {
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
  server.headersTimeout = HEADERS_TIMEOUT_MS;
}
