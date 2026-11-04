import assert from 'node:assert/strict';
import { test } from 'node:test';

/** The browser's side of a live order (S4-MKT-06): real refusals keep their words, and nothing is claimed. */
process.env.MARKET_DEMO = '';
const bff = await import('../dist-test/bff.js');

const ID = '01a1a6f6-2b97-748f-83db-014b99290cdb';
const session = { access: 'token', refresh: 'r' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const api = (respond) => {
  const calls = [];
  return {
    calls,
    opts: {
      baseUrl: 'http://api.test',
      demo: false,
      fetch: async (url, init = {}) => {
        calls.push({ url: String(url), method: init.method, auth: init.headers?.authorization });
        return respond(String(url));
      },
    },
  };
};

test('paying with no keys says so; it is not an error and nothing is charged', async () => {
  const { opts } = api(() => json({ message: 'Razorpay is not configured.' }, 501));
  const r = await bff.payOrder(ID, session, opts);
  assert.equal(r.status, 501);
  assert.equal(r.body.error, 'not-set-up');
});

test('paying hands back what the checkout window needs, and only that', async () => {
  const { opts, calls } = api(() => json({ orderId: 'order_1', amountPaise: 100, currency: 'INR', keyId: 'rzp_test' }));
  const r = await bff.payOrder(ID, session, opts);
  assert.equal(r.status, 200);
  assert.equal(r.body.keyId, 'rzp_test');
  assert.equal(calls[0].auth, 'Bearer token');
  assert.ok(calls[0].url.endsWith(`/v1/market/orders/${ID}/pay`));
});

test('an id that is not an order never reaches the API, and signed-out stays signed out', async () => {
  const { opts, calls } = api(() => json({}));
  assert.equal((await bff.payOrder('../../auth', session, opts)).status, 404);
  assert.equal((await bff.cancelOrder('../../auth', session, opts)).status, 404);
  assert.equal(calls.length, 0);
  assert.equal((await bff.payOrder(ID, { refresh: 'r' }, opts)).status, 401);
  assert.equal((await bff.cancelOrder(ID, { refresh: 'r' }, opts)).status, 401);
});

test('a dead API and a changed order are told apart', async () => {
  const down = { baseUrl: 'http://api.test', demo: false, fetch: async () => { throw new TypeError('fetch failed'); } };
  assert.equal((await bff.payOrder(ID, session, down)).body.error, 'unreachable');
  assert.equal((await bff.cancelOrder(ID, session, api(() => json({}, 409)).opts)).status, 409);
  assert.equal((await bff.cancelOrder(ID, session, api(() => json({}, 404)).opts)).status, 404);
});
