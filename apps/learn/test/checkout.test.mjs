import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * Checkout (S4-PUB-03): an adult buys for themselves or for a child they
 * added. The route handlers' logic runs here against a fake API; the API is
 * what refuses another family's child, and the page must turn that into the
 * right words without ever opening a payment.
 */
const checkout = await import('../dist-test/checkout/bff.js');
const { CheckoutApp, CheckoutSkeleton } = await import('../dist-test/checkout/app.js');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fresh = () => `${b64({ alg: 'EdDSA' })}.${b64({ name: 'Priya', exp: Math.floor(Date.now() / 1000) + 900 })}.sig`;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method ?? 'GET', path, body });
    const respond = routes[`${init.method ?? 'GET'} ${path}`];
    return respond ? respond(body) : json({ message: 'no route' }, 404);
  };
  return { ctx: { baseUrl: 'http://api.test', fetch }, calls };
}

const parent = () => ({ access: fresh(), refresh: 'rt.1', who: { name: 'Priya', kind: 'learner' } });
const COURSE = '0193f0a1-7c2e-7b1a-9d4e-1a2b3c4d5e6f';
const CHILD = '0193f0a1-7c2e-7b1a-9d4e-aaaaaaaaaaaa';
const PURCHASE = '0193f0a1-7c2e-7b1a-9d4e-bbbbbbbbbbbb';

const order = {
  purchaseId: PURCHASE,
  orderId: 'order_ABC123',
  amountPaise: 58882,
  currency: 'INR',
  keyId: 'rzp_test_key',
  sellerName: 'Meera Iyer',
  refundPolicy: 'Within 7 days if less than 20% watched.',
};

test('buying for yourself sends the state and no learner, and hands back the sheet’s order', async () => {
  const { ctx, calls } = fakeApi({ [`POST /v1/open/courses/${COURSE}/purchases`]: () => json(order, 201) });
  const r = await checkout.startCheckout({ courseId: COURSE, learnerId: null, buyerStateCode: '33' }, parent(), ctx);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.checkout, order);
  assert.deepEqual(calls[0].body, { buyerStateCode: '33' });
});

test('buying for a child sends that child, and the API decides it is theirs', async () => {
  const { ctx, calls } = fakeApi({ [`POST /v1/open/courses/${COURSE}/purchases`]: () => json(order, 201) });
  const r = await checkout.startCheckout({ courseId: COURSE, learnerId: CHILD, buyerStateCode: '29' }, parent(), ctx);
  assert.equal(r.status, 200);
  assert.deepEqual(calls[0].body, { buyerStateCode: '29', learnerId: CHILD });
});

test('a child of another family is refused by the server, and no order is opened', async () => {
  const { ctx } = fakeApi({ [`POST /v1/open/courses/${COURSE}/purchases`]: () => json({ message: 'No such child in this family.' }, 404) });
  const r = await checkout.startCheckout({ courseId: COURSE, learnerId: CHILD, buyerStateCode: '29' }, parent(), ctx);
  assert.equal(r.status, 404);
  assert.equal(r.body.error, 'learner');
  assert.equal(r.body.checkout, undefined);
});

test('the API’s refusals become the page’s words', async () => {
  const cases = [
    [409, 'owned'],
    [422, 'review'],
    [501, 'notConfigured'],
    [502, 'gateway'],
    [503, 'gateway'],
    [429, 'busy'],
    [403, 'forbidden'],
    [500, 'server'],
  ];
  for (const [status, error] of cases) {
    const { ctx } = fakeApi({ [`POST /v1/open/courses/${COURSE}/purchases`]: () => json({}, status) });
    const r = await checkout.startCheckout({ courseId: COURSE, buyerStateCode: '33' }, parent(), ctx);
    assert.equal(r.body.error, error, `${status}`);
  }
  const down = { baseUrl: 'http://api.test', fetch: async () => { throw new Error('down'); } };
  assert.equal((await checkout.startCheckout({ courseId: COURSE, buyerStateCode: '33' }, parent(), down)).body.error, 'unreachable');
});

test('a malformed form never reaches the API; a teacher account does not buy', async () => {
  const { ctx, calls } = fakeApi({});
  for (const bad of [
    {},
    { courseId: 'not-a-uuid', buyerStateCode: '33' },
    { courseId: COURSE, buyerStateCode: '99' },
    { courseId: COURSE, buyerStateCode: '33', learnerId: 'x' },
  ]) {
    assert.equal((await checkout.startCheckout(bad, parent(), ctx)).body.error, 'fields');
  }
  const teacher = { ...parent(), who: { name: 'Meera', kind: 'teacher' } };
  assert.equal((await checkout.startCheckout({ courseId: COURSE, buyerStateCode: '33' }, teacher, ctx)).body.error, 'forbidden');
  assert.equal(calls.length, 0);
});

test('a signed-out buyer is told the session ended, not charged', async () => {
  const { ctx, calls } = fakeApi({});
  const r = await checkout.startCheckout({ courseId: COURSE, buyerStateCode: '33' }, { access: undefined, refresh: undefined, who: null }, ctx);
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'expired');
  assert.equal(calls.length, 0);
});

test('the purchase status is read back until paid; failed and pending say so', async () => {
  let status = 'pending';
  const { ctx } = fakeApi({
    'GET /v1/open/purchases': () =>
      json([
        { id: 'other', status: 'paid', access: true },
        { id: PURCHASE, status, access: status === 'paid', invoiceNumber: status === 'paid' ? 'MEE/2026-27/0007' : null },
      ]),
  });
  let r = await checkout.purchaseStatus(PURCHASE, parent(), ctx);
  assert.deepEqual(r.body.purchase, { id: PURCHASE, status: 'pending', access: false, invoiceNumber: null });
  status = 'paid';
  r = await checkout.purchaseStatus(PURCHASE, parent(), ctx);
  assert.deepEqual(r.body.purchase, { id: PURCHASE, status: 'paid', access: true, invoiceNumber: 'MEE/2026-27/0007' });
  status = 'failed';
  r = await checkout.purchaseStatus(PURCHASE, parent(), ctx);
  assert.equal(r.body.purchase.status, 'failed');
  // Somebody else's purchase id is simply not in this family's list.
  assert.equal((await checkout.purchaseStatus('0193f0a1-7c2e-7b1a-9d4e-cccccccccccc', parent(), ctx)).status, 404);
  assert.equal((await checkout.purchaseStatus('nope', parent(), ctx)).body.error, 'fields');
});

const course = {
  id: COURSE,
  slug: 'motion-force-and-energy',
  title: 'Physics for Class 9: motion, force and energy',
  summary: null,
  classLabel: 'Class 9',
  subjectLabel: 'Physics',
  categorySlug: 'school-subjects',
  language: 'en',
  lessonCount: 24,
  pricePaise: 49900,
  gstRateBp: 1800,
  taxPaise: 8982,
  totalPaise: 58882,
  seller: { name: 'Meera Iyer', slug: 'meera-iyer' },
  listedAt: '2026-10-20T10:00:00.000Z',
};

test('the form draws loading first, with the price, GST and total beside it', () => {
  const out = renderToString(createElement(CheckoutApp, { course, buyerName: 'Priya' }));
  assert.match(out, /Who is this course for\?/);
  assert.match(out, /data-state="loading"/);
  assert.match(out, /Billing state/);
  assert.match(out, /₹499/);
  assert.match(out, /GST \(18%\)/);
  assert.match(out, /₹588\.82/);
  assert.match(out, /Pay ₹588\.82/);
  // Nothing can be paid before the family and the state are known.
  assert.match(out, /data-action="pay"[^>]*disabled|disabled[^>]*data-action="pay"/);
  assert.match(renderToString(createElement(CheckoutSkeleton)), /data-state="loading"/);
});

test('a course with no GST says so instead of showing 0%', () => {
  const out = renderToString(createElement(CheckoutApp, { course: { ...course, gstRateBp: 0, taxPaise: 0, totalPaise: 49900 }, buyerName: 'Priya' }));
  assert.match(out, /below the GST threshold/);
  assert.match(out, /Pay ₹499/);
});
