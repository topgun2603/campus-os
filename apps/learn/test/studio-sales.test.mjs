import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * The studio's Sales page (S4-PUB-07): sales per course for a period, the
 * commission each course takes now and the rule behind it, and payouts with
 * their settlement dates - through the server code the route handler runs,
 * against a fake API, and the views the page draws.
 *
 * What must hold: a promotion's rate shows when it ends; a period with no
 * sales is the empty state; an API failure is the error state; a learner
 * account is refused before the API is asked; and no buyer is ever drawn.
 */
const bff = await import('../dist-test/studio/sales-bff.js');
const views = await import('../dist-test/studio/sales-views.js');
const { salesStrings } = await import('../dist-test/studio/sales-strings.js');
const studioViews = await import('../dist-test/studio/views.js');
const { studioStrings } = await import('../dist-test/studio/strings.js');

const s = salesStrings();
const html = (el) => renderToString(el);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fresh = () => `${b64({ alg: 'EdDSA' })}.${b64({ name: 'Meera', exp: Math.floor(Date.now() / 1000) + 900 })}.sig`;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const teacher = () => ({ access: fresh(), refresh: 'rt.1', who: { name: 'Meera', kind: 'teacher' } });

function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method ?? 'GET', path: u.pathname, query: Object.fromEntries(u.searchParams) });
    const respond = routes[`${init.method ?? 'GET'} ${u.pathname}`];
    return respond ? respond() : json({ message: 'no route' }, 404);
  };
  return { ctx: { baseUrl: 'http://api.test', fetch }, calls };
}

const line = (over) => ({
  courseId: 'c1',
  title: 'Fractions without fear',
  orderCount: 3,
  refundedCount: 1,
  salesPaise: 149700,
  refundsPaise: 49900,
  commissionPaise: 29940,
  commissionTaxPaise: 5390,
  netPaise: 64470,
  ...over,
});

const apiSales = (courses = [line()]) => ({
  from: '2026-10-01',
  to: '2026-10-29',
  courses,
  total: courses.length ? line({ courseId: '', title: '' }) : line({ courseId: '', title: '', orderCount: 0, refundedCount: 0, salesPaise: 0, refundsPaise: 0, commissionPaise: 0, commissionTaxPaise: 0, netPaise: 0 }),
});

const apiCommission = {
  defaultRateBp: 3000,
  courses: [
    { entryId: 'e1', courseId: 'c1', title: 'Fractions without fear', rateBp: 1500, gstRateBp: 1800, scope: 'category', promoLabel: 'Code week', until: '2026-11-07T18:30:00.000Z' },
    { entryId: 'e2', courseId: 'c2', title: 'Decimals', rateBp: 3000, gstRateBp: 1800, scope: 'default', promoLabel: null, until: null },
  ],
};

const apiPayouts = {
  hasPayoutAccount: true,
  lines: [
    { state: 'failed', settlementRef: null, settledOn: null, orderCount: 1, salesPaise: 49900, commissionPaise: 14970, commissionTaxPaise: 2695, refundsPaise: 0, netPaise: 32235, settledPaise: null },
    { state: 'settled', settlementRef: 'setl_1', settledOn: '2026-10-20', orderCount: 2, salesPaise: 99800, commissionPaise: 14970, commissionTaxPaise: 2695, refundsPaise: 49900, netPaise: 32235, settledPaise: 64470 },
  ],
  settledNetPaise: 32235,
  pendingNetPaise: 0,
};

const happy = (sales = apiSales()) => ({
  'GET /v1/creator/payouts/sales': () => json(sales),
  'GET /v1/creator/commission': () => json(apiCommission),
  'GET /v1/creator/payouts': () => json(apiPayouts),
});

// -------------------------------------------------------------------- BFF

test('a period is days in India, both ends inclusive; the financial year starts in April', () => {
  const now = new Date('2026-10-28T20:00:00.000Z'); // 29 Oct, 01:30 in India
  assert.deepEqual(bff.periodRange('month', now), { from: '2026-10-01', to: '2026-10-29' });
  assert.deepEqual(bff.periodRange('30d', now), { from: '2026-09-30', to: '2026-10-29' });
  assert.deepEqual(bff.periodRange('fy', now), { from: '2026-04-01', to: '2026-10-29' });
  assert.deepEqual(bff.periodRange('fy', new Date('2027-02-10T06:00:00Z')), { from: '2026-04-01', to: '2027-02-10' });
  assert.deepEqual(bff.periodRange('all', now), { from: null, to: null });
});

test('the page reads three answers, asks for the period, and passes no buyer through', async () => {
  const api = fakeApi(happy());
  const r = await bff.studioSales('30d', teacher(), api.ctx, new Date('2026-10-28T20:00:00Z'));
  assert.equal(r.status, 200);
  const sales = api.calls.find((c) => c.path === '/v1/creator/payouts/sales');
  assert.deepEqual(sales.query, { from: '2026-09-30', to: '2026-10-29' });
  assert.equal(r.body.period, '30d');
  assert.equal(r.body.courses[0].netPaise, 64470);
  assert.equal(r.body.commission.courses[0].promoLabel, 'Code week');
  assert.equal(r.body.payouts.lines.length, 2);
  assert.doesNotMatch(JSON.stringify(r.body), /buyer|phone|alias/i);

  const all = fakeApi(happy());
  await bff.studioSales('all', teacher(), all.ctx);
  assert.deepEqual(all.calls.find((c) => c.path === '/v1/creator/payouts/sales').query, {}, 'all time asks for no dates');
  const odd = fakeApi(happy());
  const fallback = await bff.studioSales('forever', teacher(), odd.ctx);
  assert.equal(fallback.body.period, 'month', 'an unknown period is this month');
});

test('a learner account is refused before the API is asked; an API failure is the error state', async () => {
  const api = fakeApi(happy());
  const learner = await bff.studioSales('month', { ...teacher(), who: { name: 'Priya', kind: 'learner' } }, api.ctx);
  assert.equal(learner.status, 403);
  assert.equal(learner.body.error, 'forbidden');
  assert.equal(api.calls.length, 0);

  const broken = fakeApi({ ...happy(), 'GET /v1/creator/commission': () => json({ message: 'boom' }, 500) });
  const failed = await bff.studioSales('month', teacher(), broken.ctx);
  assert.equal(failed.status, 502);
  assert.equal(failed.body.error, 'server');
});

// ------------------------------------------------------------------ views

const data = (sales = apiSales()) => bff.readStudioSales('month', sales, apiCommission, apiPayouts);

test('totals, each course, the commission now and payouts with their dates', () => {
  const out = html(createElement(views.SalesView, { s, data: data() }));
  assert.match(out, /data-view="sales"/);
  assert.match(out, /data-period="month"[^>]*aria-checked="true"|aria-checked="true"[^>]*data-period="month"/);
  assert.match(out, /₹1,497/, 'sales');
  assert.match(out, /₹644\.70/, 'net');
  assert.match(out, /data-course="c1"/);
  assert.match(out, /Fractions without fear/);
  assert.match(out, /30% of a course’s price/);
  assert.match(out, /data-payout="settled"/);
  assert.match(out, /Paid on 20 Oct 2026/);
  assert.match(out, /Bank received ₹644\.70/);
  assert.match(out, /data-payout="failed"/);
  assert.match(out, /Transfer failed/);
});

test('a promotion’s rate shows its name and when it ends; the standard rate shows no end', () => {
  const out = html(createElement(views.SalesView, { s, data: data() }));
  assert.match(out, /data-scope="category"/);
  assert.match(out, /15%/);
  assert.match(out, /Code week, until 8 Nov 2026/, 'the end, as a date in India');
  assert.match(out, /data-until="2026-11-07T18:30:00.000Z"/);
  assert.match(out, /Set for its category/);
  assert.match(out, /Standard rate/);
  assert.equal((out.match(/data-until=/g) ?? []).length, 1, 'only the promotion has an end');
});

test('a period with no sales is the empty state, with the rates and payouts still shown', () => {
  const out = html(createElement(views.SalesView, { s, data: data(apiSales([])) }));
  assert.match(out, /data-state="empty"/);
  assert.match(out, /No sales in this period/);
  assert.doesNotMatch(out, /data-course=/);
  assert.match(out, /data-part="commission"/);
  assert.match(out, /data-part="payouts"/);
});

test('no bank account says so, and points to KYC', () => {
  const d = bff.readStudioSales('month', apiSales(), apiCommission, { hasPayoutAccount: false, lines: [], settledNetPaise: 0, pendingNetPaise: 0 });
  const out = html(createElement(views.SalesView, { s, data: d }));
  assert.match(out, /No bank account on file yet/);
  assert.match(out, /href="\/studio\/kyc"/);
  assert.match(out, /No payouts yet/);
});

test('loading mirrors the page; offline, error and no-permission are the studio’s states', () => {
  const loading = html(createElement(views.SalesSkeleton, { s, period: 'fy' }));
  assert.match(loading, /data-state="loading"/);
  assert.match(loading, /aria-checked="true"[^>]*>This financial year|This financial year/);
  const t = studioStrings('en');
  for (const [kind, state] of [
    ['error', 'error'],
    ['offline', 'offline'],
    ['learner', 'noPermission'],
  ]) {
    const out = html(createElement(studioViews.StudioState, { s: t, kind, onRetry: () => {} }));
    assert.match(out, new RegExp(`data-state="${state}"`));
  }
});

test('the studio’s nav opens Sales & payouts', () => {
  const out = html(createElement(studioViews.StudioShell, { s: studioStrings('en'), page: 'sales', name: 'Meera', children: 'x' }));
  assert.match(out, /href="\/studio\/sales" aria-current="page"/);
  assert.match(out, /Sales &amp; payouts/);
});

test('a custom range: two real days, in order; it is what the API is asked for', async () => {
  assert.deepEqual(bff.dayRange('2026-10-01', '2026-10-15'), { from: '2026-10-01', to: '2026-10-15' });
  assert.deepEqual(bff.dayRange('2026-10-05', '2026-10-05'), { from: '2026-10-05', to: '2026-10-05' }, 'one day is a range');
  assert.equal(bff.dayRange('2026-10-15', '2026-10-01'), null, 'backwards');
  assert.equal(bff.dayRange('2026-02-30', '2026-03-01'), null, 'no such day');
  assert.equal(bff.dayRange('yesterday', '2026-03-01'), null);
  assert.equal(bff.dayRange(null, null), null);

  const api = fakeApi(happy());
  const r = await bff.studioSales('custom', teacher(), api.ctx, new Date(), { from: '2026-10-01', to: '2026-10-15' });
  assert.equal(r.status, 200);
  assert.equal(r.body.period, 'custom');
  assert.deepEqual(api.calls.find((c) => c.path === '/v1/creator/payouts/sales').query, { from: '2026-10-01', to: '2026-10-15' });

  const none = fakeApi(happy());
  const refused = await bff.studioSales('custom', teacher(), none.ctx, new Date(), null);
  assert.equal(refused.status, 422, 'a custom period with no range is refused, not widened');
  assert.equal(none.calls.length, 0);
});

test('the custom chip names the range in force, and is the one checked', () => {
  const d = bff.readStudioSales('custom', { ...apiSales(), from: '2026-10-01', to: '2026-10-15' }, apiCommission, apiPayouts);
  const out = html(createElement(views.SalesView, { s, data: d }));
  assert.match(out, /data-period="custom"/);
  assert.match(out, /aria-checked="true"[^>]*data-period="custom"|data-period="custom"[^>]*aria-checked="true"/);
  assert.match(out, /1 Oct 2026 – 15 Oct 2026/);
  const preset = html(createElement(views.SalesView, { s, data: data() }));
  assert.match(preset, /Custom dates/);
});

// ------------------------------------------------ the tables (S4-PUB-23)

test('the sales and payout tables ask the API only in known, checked keys, and pass on only what they draw', async () => {
  assert.equal(
    bff.salesCoursesQuery(new URLSearchParams('page=2&pageSize=10&sort=net_desc&q=%20frac%20&from=2026-10-01&to=bad&evil=1')).toString(),
    'page=2&pageSize=10&sort=net_desc&q=frac&from=2026-10-01',
  );
  assert.equal(bff.payoutLinesQuery(new URLSearchParams('states=pending,failed&sort=oldest&from=2026-10-01')).toString(), 'sort=oldest&states=pending%2Cfailed&from=2026-10-01');
  assert.equal(bff.payoutLinesQuery(new URLSearchParams('states=lost&sort=buyers')).toString(), '');

  const api = fakeApi({
    'GET /v1/creator/payouts/sales/courses': () => json({ items: [line()], total: 7, page: 1, pageSize: 10, buyerPhone: '+919800000000' }),
    'GET /v1/creator/payouts/lines': () =>
      json({ items: [{ state: 'pending', settlementRef: null, settledOn: null, orderCount: 2, salesPaise: 100, commissionPaise: 10, commissionTaxPaise: 2, refundsPaise: 0, netPaise: 88, settledPaise: null }], total: 1, page: 1, pageSize: 10, facets: { state: { pending: 1, settled: 4, failed: 0, reversed: 0 } } }),
  });
  const courses = await bff.salesCourses(new URLSearchParams(), teacher(), api.ctx);
  assert.equal(courses.status, 200);
  assert.equal(courses.body.total, 7);
  assert.doesNotMatch(JSON.stringify(courses.body), /9800000000/);
  const lines = await bff.payoutLines(new URLSearchParams(), teacher(), api.ctx);
  assert.deepEqual(lines.body.facets.state, { pending: 1, settled: 4, failed: 0, reversed: 0 });
  assert.equal(lines.body.items[0].netPaise, 88);
});
