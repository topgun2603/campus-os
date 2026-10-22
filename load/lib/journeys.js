import http from 'k6/http';
import crypto from 'k6/crypto';
import exec from 'k6/execution';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import { BASE_URL, PAYMENTS, WEBHOOK_SECRET } from './config.js';

/**
 * What people do, as sequences of API calls with the pauses between them.
 *
 * Each request carries a `name` tag naming the route rather than the URL,
 * so that a child's id does not make every results request its own series
 * and the thresholds in model.js can be written per route.
 */

export const sessionsLost = new Counter('sessions_lost');
const journeysSkipped = new Counter('journeys_skipped');
const paymentsCaptured = new Counter('payments_captured');

const JSON_HEADERS = { 'content-type': 'application/json' };

/** Under the API's fifteen minutes, so a token is never used in its last moments. */
const ACCESS_TOKEN_MS = 13 * 60 * 1000;

const between = (low, high) => low + Math.random() * (high - low);
const pick = (items) => items[Math.floor(Math.random() * items.length)];
const pause = (low, high) => sleep(between(low, high));

/** A response's JSON, or null - a 502 from a load balancer is not JSON. */
const body = (res) => {
  try {
    return res.json();
  } catch {
    return null;
  }
};

/**
 * One phone's (or one clerk's browser's) session, rotated for the whole run.
 *
 * `cold` is an app opened after a gap longer than the access token lives:
 * the first thing it does is refresh. Which fraction of opens are cold is
 * the model's COLD_START, decided by the caller per journey.
 */
export class Session {
  constructor(slot) {
    this.refreshToken = slot.refreshToken;
    this.school = slot.school;
    this.accessToken = null;
    this.issuedAt = 0;
    this.lost = false;
  }

  ready(cold) {
    if (this.lost) {
      journeysSkipped.add(1);
      return false;
    }
    if (this.accessToken && !cold && Date.now() - this.issuedAt < ACCESS_TOKEN_MS) return true;

    const res = http.post(
      `${BASE_URL}/v1/auth/refresh`,
      JSON.stringify({ refreshToken: this.refreshToken }),
      { headers: JSON_HEADERS, tags: { name: 'POST /v1/auth/refresh' } },
    );
    const pair = res.status === 200 ? body(res) : null;
    check(res, { 'refresh: 200 with a new pair': () => Boolean(pair?.accessToken && pair?.refreshToken) });

    if (pair?.accessToken) {
      this.refreshToken = pair.refreshToken;
      this.accessToken = pair.accessToken;
      this.issuedAt = Date.now();
      return true;
    }
    if (res.status === 401) {
      // Spent, revoked, or reuse detected. A real phone would be back at the
      // sign-in screen, and this VU cannot follow it there (an SMS code).
      this.lost = true;
      sessionsLost.add(1);
    }
    // A 5xx or a timeout: counted by http_req_failed. The server may have
    // rotated the token anyway; if so the next refresh says so with a 401.
    return false;
  }

  get(path, name, extra = {}) {
    return http.get(`${BASE_URL}/v1/${path}`, {
      headers: { authorization: `Bearer ${this.accessToken}` },
      tags: { name },
      ...extra,
    });
  }

  post(path, name, payload, extra = {}) {
    return http.post(`${BASE_URL}/v1/${path}`, JSON.stringify(payload), {
      headers: { ...JSON_HEADERS, authorization: `Bearer ${this.accessToken}` },
      tags: { name },
      ...extra,
    });
  }
}

// ------------------------------------------------------------------- parents

function children(session) {
  const res = session.get('me/children', 'GET /v1/me/children');
  const list = res.status === 200 ? body(res) : null;
  check(res, { 'children: 200 with at least one child': () => Array.isArray(list) && list.length > 0 });
  return Array.isArray(list) ? list : [];
}

function results(session, child) {
  const res = session.get(`exams/results?studentId=${child.id}`, 'GET /v1/exams/results');
  const rows = res.status === 200 ? body(res) : null;
  // Published results exist for every seeded child; an empty list under load
  // would be a wrong answer served fast.
  check(res, { 'results: 200 with published marks': () => Array.isArray(rows) && rows.length > 0 });
}

/**
 * Opening the parent app on an ordinary day: refresh, the child switcher's
 * list, and now and then a look at a child's results.
 *
 * This is also the whole of the parent half of the fee-deadline model,
 * because there is no parent route to read fees yet - see the README.
 */
export function parentAppOpen(session, { cold, glance = 0.1 }) {
  if (!session.ready(Math.random() < cold)) return;
  const kids = children(session);
  if (kids.length && Math.random() < glance) {
    pause(1, 3);
    results(session, pick(kids));
  }
  pause(1, 3);
}

/**
 * Results day: the push lands, the app opens, and each child's results are
 * read in turn. Some families come back a minute later to look again.
 */
export function parentResults(session, { cold, recheck = 0.3 }) {
  if (!session.ready(Math.random() < cold)) return;
  const kids = children(session);
  for (const kid of kids) {
    results(session, kid);
    pause(8, 20);
  }
  if (kids.length && Math.random() < recheck) {
    pause(30, 90);
    if (!session.ready(false)) return;
    results(session, pick(kids));
  }
}

// --------------------------------------------------------------------- staff

const outstandingPage = (session, maxPage) =>
  session.get(
    `finance/outstanding?sort=amount&pageSize=20&page=${1 + Math.floor(Math.random() * maxPage)}`,
    'GET /v1/finance/outstanding',
  );

/** An accounts clerk or the principal watching collection come in. */
export function staffFinanceView(session, { cold }) {
  if (!session.ready(Math.random() < cold)) return;
  const summary = session.get('finance/collection', 'GET /v1/finance/collection');
  check(summary, { 'collection: 200': (r) => r.status === 200 });
  pause(2, 5);
  const page = outstandingPage(session, 3);
  check(page, { 'outstanding: 200': (r) => r.status === 200 });
  pause(5, 15);
}

/**
 * Opening a payment against an invoice, at the volume families will.
 *
 * Driven by accounts sessions because a parent cannot open one today: the
 * shipped parent preset is R on invoicing_payments and the route wants W.
 * The server's work per request is the same whoever asks, except for the
 * permission lookup. When parents can pay, this moves onto parent sessions.
 */
export function paymentStart(session, invoices, { cold }) {
  if (!session.ready(Math.random() < cold)) return;
  check(outstandingPage(session, 10), { 'outstanding: 200': (r) => r.status === 200 });
  pause(3, 10);

  const invoiceId = pick(invoices);
  const expected =
    PAYMENTS === 'unconfigured'
      ? http.expectedStatuses(501)
      : // 409: that invoice was paid in an earlier stub run. A family who has
        // already paid turning up at the counter is real, and harmless.
        http.expectedStatuses(201, 409);
  const res = session.post('payments/orders', 'POST /v1/payments/orders', { invoiceId }, {
    responseCallback: expected,
  });
  const order = res.status === 201 ? body(res) : null;

  if (PAYMENTS === 'unconfigured') {
    check(res, { 'order: 501, no aggregator configured': (r) => r.status === 501 });
    return;
  }

  if (order?.keyId && !String(order.keyId).startsWith('rzp_test_')) {
    // The one stop condition that is about safety rather than speed.
    exec.test.abort(`The target answered a payment order with key ${order.keyId}. Not a test key; stopping.`);
  }
  check(res, { 'order: 201 with a test key, or 409 already paid': (r) => Boolean(order?.orderId) || r.status === 409 });
  if (!order?.paymentId) return;

  // The family is at the aggregator's checkout.
  pause(15, 45);

  if (PAYMENTS === 'stub') {
    // There is no aggregator, so this plays it: the capture webhook, signed
    // as Razorpay signs it, for the order the API just made.
    const event = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_load${exec.vu.idInTest}x${exec.vu.iterationInScenario}`,
            order_id: order.orderId,
            amount: order.amountPaise,
            currency: 'INR',
            status: 'captured',
            method: 'upi',
          },
        },
      },
    });
    const hook = http.post(`${BASE_URL}/v1/public/payments/razorpay/webhook`, event, {
      headers: {
        ...JSON_HEADERS,
        'x-razorpay-signature': crypto.hmac('sha256', WEBHOOK_SECRET, event, 'hex'),
      },
      tags: { name: 'POST /v1/public/payments/razorpay/webhook' },
    });
    const outcome = hook.status === 200 ? body(hook) : null;
    if (check(hook, { 'webhook: applied': () => outcome?.status === 'applied' })) paymentsCaptured.add(1);
  }

  // The status a parent's confirmation screen polls.
  const status = session.get(`payments/${order.paymentId}`, 'GET /v1/payments/:id');
  check(status, { 'payment: 200': (r) => r.status === 200 });
}
