/**
 * How many proxies in front of this API are ours.
 *
 * Express works out `req.ip` by walking `X-Forwarded-For` from the right,
 * skipping exactly this many entries, and taking the next one. Everything
 * to the left of that is whatever the client chose to send, and Express
 * ignores it.
 *
 * The default is 0: trust nothing, and `req.ip` is the socket peer. That
 * is the behaviour the API has always had, so no environment changes
 * because this file exists - a deployment opts in by saying how many hops
 * it actually has.
 *
 * Getting the number wrong is worse in one direction than the other, and
 * the asymmetry is the whole reason this is configuration rather than a
 * constant:
 *
 *   Too low, and every audit row records a load balancer. Obviously
 *   wrong, because the column holds the same private address forever.
 *
 *   Too high, and a client can put any address it likes in
 *   `X-Forwarded-For` and have the API believe it. The audit trail then
 *   records whatever an attacker typed, and the enquiry throttle is
 *   defeated by a header. Confidently wrong, which is far harder to
 *   notice than constantly wrong.
 *
 * So: the count of hops that are genuinely ours. ALB straight to Fargate
 * is 1. CloudFront in front of that ALB is 2. Nothing in front at all -
 * a laptop, a test - is 0.
 */
export const TRUST_PROXY_HOPS = readHops(process.env);

export function readHops(env: Record<string, string | undefined>): number {
  const raw = env['TRUST_PROXY_HOPS'];
  if (raw === undefined || raw.trim() === '') return 0;

  const hops = Number(raw);
  /*
   * A malformed value trusts nothing rather than throwing.
   *
   * Refusing to start would be defensible, but this is read at boot in
   * every environment including the OpenAPI emitter and the tests, and a
   * typo in a task definition should degrade to today's behaviour rather
   * than take the API down. It is not silent - the caller logs it.
   */
  if (!Number.isInteger(hops) || hops < 0 || hops > 8) return 0;
  return hops;
}

/** Whether the value given was usable, so a bad one can be said out loud. */
export function hopsAreValid(env: Record<string, string | undefined>): boolean {
  const raw = env['TRUST_PROXY_HOPS'];
  if (raw === undefined || raw.trim() === '') return true;
  const hops = Number(raw);
  return Number.isInteger(hops) && hops >= 0 && hops <= 8;
}
