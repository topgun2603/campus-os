import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * How far the API believes X-Forwarded-For.
 *
 * `req.ip` is the audit trail's `ip` column and the enquiry throttle's
 * key, so this is the difference between a trail that records who did
 * something and one that records a load balancer - or, if the number is
 * too high, one that records whatever an attacker typed.
 *
 * Tested against a real Express application rather than against the
 * parser, because the thing that matters is what `req.ip` ends up being,
 * and that is Express's arithmetic and not ours.
 */
const { readHops, hopsAreValid } = await import('../dist/observability/trust-proxy.js');

// ------------------------------------------------------------ the reading

test('nothing configured trusts nothing, which is what the API always did', () => {
  // This file exists to make the behaviour configurable, not to change it
  // under any deployment that has not opted in.
  assert.equal(readHops({}), 0);
  assert.equal(readHops({ TRUST_PROXY_HOPS: '' }), 0);
  assert.equal(readHops({ TRUST_PROXY_HOPS: '   ' }), 0);
});

test('a hop count is a hop count', () => {
  // ALB straight to Fargate is 1. CloudFront in front of that ALB is 2.
  assert.equal(readHops({ TRUST_PROXY_HOPS: '1' }), 1);
  assert.equal(readHops({ TRUST_PROXY_HOPS: '2' }), 2);
  assert.equal(readHops({ TRUST_PROXY_HOPS: '0' }), 0);
});

test('a malformed value trusts nothing rather than taking the API down', () => {
  /*
   * Refusing to start would be defensible, but this is read at boot in
   * every environment - including the OpenAPI emitter - and a typo in a
   * task definition should degrade to today's behaviour rather than
   * stop the deploy. It is not silent: hopsAreValid says so and the
   * factory logs it.
   */
  for (const raw of ['true', 'yes', '-1', '1.5', 'nine', '99']) {
    assert.equal(readHops({ TRUST_PROXY_HOPS: raw }), 0, raw);
    assert.equal(hopsAreValid({ TRUST_PROXY_HOPS: raw }), false, raw);
  }
  assert.equal(hopsAreValid({ TRUST_PROXY_HOPS: '2' }), true);
  assert.equal(hopsAreValid({}), true);
});

test('"true" is refused specifically, because Express accepts it', () => {
  /*
   * Express's `trust proxy: true` trusts the leftmost entry of a header
   * the client writes, so any caller could claim any address. Somebody
   * setting TRUST_PROXY_HOPS=true means well and would get the worst
   * outcome available: a trail that records whatever an attacker typed,
   * which looks right in a way that a constant load balancer address
   * never does.
   */
  assert.equal(readHops({ TRUST_PROXY_HOPS: 'true' }), 0);
  assert.equal(hopsAreValid({ TRUST_PROXY_HOPS: 'true' }), false);
});

// ------------------------------------------------------- what Express does

/** One request through a real Express app, reporting what req.ip became. */
async function ipSeenBy(hops, forwardedFor) {
  const { default: express } = await import('express');
  const app = express();
  app.set('trust proxy', hops);
  app.get('/', (request, response) => response.json({ ip: request.ip }));

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${port}/`, {
      headers: forwardedFor ? { 'x-forwarded-for': forwardedFor } : {},
    });
    return (await response.json()).ip;
  } finally {
    server.close();
  }
}

test('with no proxies trusted, a forwarded header is ignored entirely', async () => {
  /*
   * The default, and the security property that matters: a client cannot
   * put an address into the audit trail by sending a header. What it
   * costs is that behind a load balancer the trail records the load
   * balancer - obviously wrong rather than convincingly wrong.
   */
  const ip = await ipSeenBy(0, '203.0.113.9');
  assert.match(ip, /127\.0\.0\.1$/);
});

test('with one proxy trusted, the address it forwarded is the caller', async () => {
  // ALB straight to Fargate. The ALB appends the real client and is
  // itself the socket peer, so one hop back is the family's address.
  const ip = await ipSeenBy(1, '203.0.113.9');
  assert.equal(ip, '203.0.113.9');
});

test('and a client cannot claim an extra hop it does not have', async () => {
  /*
   * The attack the count exists to stop. A caller sending two addresses
   * is trying to be believed about the leftmost one; with one hop
   * trusted, Express skips exactly one from the right and takes what is
   * next - the one the proxy actually saw, not the one the client wrote
   * first.
   */
  const ip = await ipSeenBy(1, '198.51.100.7, 203.0.113.9');
  assert.equal(ip, '203.0.113.9', 'a spoofed leading address was believed');
});
