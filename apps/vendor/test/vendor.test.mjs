import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * The vendor portal (S4-PUB-27, S4-PUB-28) through the same
 * backend-for-frontend code its route handlers run, against a fake API -
 * including one that is down, one that refuses, and one whose sign-up route
 * is not there yet (S4-API-48).
 */
const bff = await import('../dist-test/auth/bff.js');
const vendor = await import('../dist-test/vendor/bff.js');
const model = await import('../dist-test/vendor/model.js');
const session = await import('../dist-test/auth/session.js');
const { StateView } = await import('../dist-test/ui/states.js');
const { DashboardSkeleton } = await import('../dist-test/portal/dashboard.js');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => `${b64({ alg: 'EdDSA' })}.${b64(claims)}.sig`;
const fresh = (name = 'Ramesh Iyer') => jwt({ name, exp: Math.floor(Date.now() / 1000) + 900 });
const stale = () => jwt({ name: 'Ramesh Iyer', exp: Math.floor(Date.now() / 1000) - 60 });
const pair = () => ({ accessToken: fresh(), refreshToken: `r.${Math.random()}`, expiresIn: 900 });
const json = (body, status = 200) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method ?? 'GET', path, body, headers: init.headers ?? {} });
    const respond = routes[`${init.method ?? 'GET'} ${path}`];
    return respond ? respond(body, init) : json({ message: 'Cannot POST' }, 404);
  };
  return { ctx: { baseUrl: 'http://api.test', fetch }, calls };
}
const down = { baseUrl: 'http://api.test', fetch: async () => { throw new TypeError('fetch failed'); } };
const signedIn = () => ({ access: fresh(), refresh: 'r.1', who: { name: 'Ramesh' } });

const order = (over = {}) => ({
  id: '00000000-0000-4000-8000-000000000001',
  schoolId: 's1',
  schoolName: 'Greenwood Public School',
  status: 'paid',
  shipTo: { name: 'Anitha Krishnan', phone: '+919845012345', address: '14, 3rd Cross, Indiranagar', pincode: '560038' },
  supplyType: 'intra_state',
  placeOfSupplyStateCode: '29',
  taxablePaise: 100000,
  gstPaise: 5000,
  totalPaise: 105000,
  platformLegPaise: 8260,
  vendorLegPaise: 96740,
  escrowState: 'held',
  lines: [{ skuCode: 'SLU-BLZ-32', description: 'Winter blazer, navy, Size 32', hsn: '6203', quantity: 1, unitPricePaise: 100000, taxablePaise: 100000, gstRateBp: 500, gstPaise: 5000, totalPaise: 105000 }],
  paidAt: '2026-10-20T05:00:00.000Z',
  acceptedAt: null,
  shippedAt: null,
  deliveredAt: null,
  ...over,
});

// ------------------------------------------------------------- sign in

test('a phone code signs in to the platform tenant, and the session cookies are HttpOnly and Secure', async () => {
  const { ctx, calls } = fakeApi({
    'POST /v1/auth/otp/request': () => json({ accepted: true, expiresInSeconds: 300 }, 202),
    'POST /v1/auth/otp/verify': () => json(pair()),
  });
  const sent = await bff.requestCode({ purpose: 'sign-in', phone: '98765 43210' }, ctx);
  assert.equal(sent.status, 200);
  assert.deepEqual(calls[0].body, { tenantSlug: 'platform', phone: '+919876543210' });

  const r = await bff.signIn({ phone: '9876543210', code: '123456' }, ctx);
  assert.equal(r.status, 200);
  assert.equal(r.body.name, 'Ramesh');
  for (const c of r.cookies) {
    assert.equal(c.options.httpOnly, true);
    assert.equal(c.options.secure, true);
  }
  assert.equal(r.cookies.find((c) => c.name === session.COOKIE.access).options.path, '/api');
});

test('a wrong code, a bad number and an API that is down are each their own word', async () => {
  const { ctx } = fakeApi({ 'POST /v1/auth/otp/verify': () => json({ message: 'no' }, 401) });
  assert.equal((await bff.signIn({ phone: '9876543210', code: '000000' }, ctx)).body.error, 'code');
  assert.equal((await bff.signIn({ phone: '12345', code: '000000' }, ctx)).body.error, 'phone');
  const unreachable = await bff.signIn({ phone: '9876543210', code: '123456' }, down);
  assert.equal(unreachable.status, 502);
  assert.equal(unreachable.body.error, 'unreachable');
});

test('a Google proof the platform knows no seller for is told so, never "something went wrong"', async () => {
  const { ctx } = fakeApi({ 'POST /v1/auth/firebase': () => json({ message: 'Sign-in failed.' }, 401) });
  const r = await bff.signInWithFirebase({ idToken: 'a.b.c' }, ctx);
  assert.equal(r.body.error, 'noAccount');
  assert.equal((await bff.signInWithFirebase({ idToken: 'not a jwt' }, ctx)).body.error, 'proof');
});

// ------------------------------------------------------------- sign up

test('sign-up says it is not open while the API has no route for it (S4-API-48)', async () => {
  const { ctx, calls } = fakeApi({});
  const body = { businessName: 'Sri Lakshmi Uniforms', fullName: 'Ramesh Iyer', categories: ['uniforms'], acceptTerms: true, phone: '9876543210', code: '123456' };
  const r = await bff.signUp(body, ctx);
  assert.equal(r.status, 404);
  assert.equal(r.body.error, 'signupClosed');
  assert.equal(calls[0].path, '/v1/vendor/sign-up');
  const code = await bff.requestCode({ purpose: 'sign-up', phone: '9876543210' }, ctx);
  assert.equal(code.body.error, 'signupClosed');
});

test('sign-up without the seller terms, a business or a category is refused before the API is asked', async () => {
  const { ctx, calls } = fakeApi({});
  const base = { businessName: 'Sri Lakshmi Uniforms', fullName: 'Ramesh Iyer', categories: ['uniforms'], phone: '9876543210', code: '123456' };
  assert.equal((await bff.signUp({ ...base }, ctx)).body.error, 'terms');
  assert.equal((await bff.signUp({ ...base, acceptTerms: 'yes' }, ctx)).body.error, 'terms');
  assert.equal((await bff.signUp({ ...base, acceptTerms: true, businessName: ' ' }, ctx)).body.field, 'businessName');
  assert.equal((await bff.signUp({ ...base, acceptTerms: true, categories: ['toys'] }, ctx)).body.field, 'categories');
  assert.equal(calls.length, 0);
});

test('once the route ships, a sign-up signs the seller in', async () => {
  const { ctx, calls } = fakeApi({ 'POST /v1/vendor/sign-up': () => json(pair(), 201) });
  const r = await bff.signUp({ businessName: 'Sri Lakshmi Uniforms', fullName: 'Ramesh Iyer', categories: ['uniforms', 'uniforms'], acceptTerms: true, idToken: 'a.b.c' }, ctx);
  assert.equal(r.status, 200);
  assert.equal(r.body.signedUp, true);
  assert.deepEqual(calls[0].body.categories, ['uniforms']);
  assert.equal(calls[0].body.firebaseIdToken, 'a.b.c');
});

// ---------------------------------------------------------- the proxy

test('orders are paged, searched, filtered and dated here, with facet counts', async () => {
  const all = [
    order({ id: '00000000-0000-4000-8000-000000000001', status: 'paid', paidAt: '2026-10-01T05:00:00Z' }),
    order({ id: '00000000-0000-4000-8000-000000000002', status: 'accepted', paidAt: '2026-10-05T05:00:00Z', shipTo: { name: 'Mohammed Irfan', phone: '+919900112233', address: 'x', pincode: '560025' } }),
    order({ id: '00000000-0000-4000-8000-000000000003', status: 'delivered', escrowState: 'settled', paidAt: '2026-10-10T05:00:00Z', totalPaise: 900000 }),
  ];
  const { ctx } = fakeApi({ 'GET /v1/vendor/orders': () => json(all) });
  const page = async (q) => (await vendor.ordersPage(new URLSearchParams(q), signedIn(), ctx)).body;

  const first = await page('page=1&pageSize=2');
  assert.equal(first.total, 3);
  assert.equal(first.items.length, 2);
  assert.equal(first.items[0].status, 'delivered', 'newest first by default');
  assert.equal(first.summary.toAccept, 1);
  assert.equal(first.summary.toShip, 1);

  assert.equal((await page('q=irfan')).total, 1);
  assert.equal((await page('status=paid,accepted')).total, 2);
  assert.equal((await page('status=paid,nonsense')).total, 1, 'an unknown value is dropped, not trusted');
  assert.equal((await page('from=2026-10-04&to=2026-10-31')).total, 2);
  const counts = (await page('status=paid')).counts;
  assert.equal(counts.status.accepted, 1, 'a facet counts what choosing it would leave');
  assert.equal((await page('sort=highest')).items[0].totalPaise, 900000);
  assert.equal((await page('page=99&pageSize=2')).page, 2, 'a page past the end is the last');
});

test('the API refusing is the page’s own word: not a seller, not found, down', async () => {
  const forbidden = fakeApi({ 'GET /v1/vendor/orders': () => json({ message: 'Not holding vendor_portal' }, 403) });
  assert.equal((await vendor.ordersPage(new URLSearchParams(), signedIn(), forbidden.ctx)).body.error, 'forbidden');
  const missing = fakeApi({});
  const moved = await vendor.moveOrder('00000000-0000-4000-8000-000000000009', { to: 'accepted' }, signedIn(), missing.ctx);
  assert.equal(moved.body.error, 'notFound');
  const gone = await vendor.ordersPage(new URLSearchParams(), signedIn(), down);
  assert.equal(gone.status, 502);
  assert.equal(gone.body.error, 'unreachable');
});

test('an order move is checked before it is sent, and a refused one says conflict', async () => {
  const { ctx, calls } = fakeApi({ 'POST /v1/vendor/orders/00000000-0000-4000-8000-000000000001/status': () => json({ message: 'An order goes to shipped only from accepted' }, 409) });
  assert.equal((await vendor.moveOrder('not-a-uuid', { to: 'accepted' }, signedIn(), ctx)).body.error, 'fields');
  assert.equal((await vendor.moveOrder('00000000-0000-4000-8000-000000000001', { to: 'cancelled' }, signedIn(), ctx)).body.error, 'fields');
  assert.equal(calls.length, 0);
  const r = await vendor.moveOrder('00000000-0000-4000-8000-000000000001', { to: 'shipped' }, signedIn(), ctx);
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'conflict');
});

test('a session the API no longer honours ends: every cookie cleared, the page told expired', async () => {
  const { ctx } = fakeApi({ 'POST /v1/auth/refresh': () => json({ message: 'reused' }, 401) });
  const r = await vendor.overview({ access: stale(), refresh: 'r.old', who: { name: 'Ramesh' } }, ctx);
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'expired');
  assert.ok(r.cookies.every((c) => c.options.maxAge === 0));
});

test('the dashboard refreshes once for its three reads - a refresh token is single use', async () => {
  let refreshes = 0;
  const { ctx } = fakeApi({
    'POST /v1/auth/refresh': () => {
      refreshes += 1;
      return json(pair());
    },
    'GET /v1/vendor/kyc': () => json({ vendorId: 'v', displayName: 'Sri Lakshmi Uniforms', kycState: 'approved', history: [], categories: ['uniforms'] }),
    'GET /v1/vendor/orders': () => json([order()]),
    'GET /v1/vendor/payouts': () => json({ message: 'boom' }, 500),
  });
  const r = await vendor.overview({ access: stale(), refresh: 'r.old', who: { name: 'Ramesh' } }, ctx);
  assert.equal(refreshes, 1);
  assert.equal(r.status, 200);
  assert.equal(r.body.orders.length, 1);
  assert.equal(r.body.payouts, null, 'payouts failing alone leaves the rest of the dashboard');
  assert.equal(r.body.problems.payouts, 'server');
  assert.ok(r.cookies.some((c) => c.name === session.COOKIE.refresh && c.value !== ''));
});

test('a SKU is checked field by field, and a code never changes', () => {
  const ok = { skuCode: 'SLU-BLZ-32', name: 'Winter blazer', category: 'uniforms', hsn: '6203', gstRateBp: 1200, unitPricePaise: 160000 };
  assert.equal(vendor.skuBody(ok, false).ok, true);
  assert.equal(vendor.skuBody({ ...ok, hsn: '62' }, false).field, 'hsn');
  assert.equal(vendor.skuBody({ ...ok, gstRateBp: 1000 }, false).field, 'gstRateBp');
  assert.equal(vendor.skuBody({ ...ok, unitPricePaise: 0 }, false).field, 'unitPricePaise');
  assert.equal(vendor.skuBody({ skuCode: 'NEW' }, true).field, 'skuCode');
  assert.deepEqual(vendor.skuBody({ state: 'retired' }, true), { ok: true, body: { state: 'retired' } });
});

test('a bank change needs a real IFSC and account before it is proposed', async () => {
  const { ctx, calls } = fakeApi({});
  assert.equal((await vendor.proposeBankChange({ bankAccountHolder: 'X', bankIfsc: 'HDFC1234567', bankAccountNumber: '123456789' }, signedIn(), ctx)).body.field, 'bankIfsc');
  assert.equal((await vendor.proposeBankChange({ bankAccountHolder: 'X', bankIfsc: 'HDFC0001234', bankAccountNumber: '1234' }, signedIn(), ctx)).body.field, 'bankAccountNumber');
  assert.equal(calls.length, 0);
});

// ---------------------------------------------------------------- model

test('rupees in Indian grouping, and the KYC rules a seller is told before sending', () => {
  assert.equal(model.rupees(12345678), '₹1,23,456.78');
  assert.equal(model.rupeesShort(12345600), '₹1.2L');
  assert.equal(model.parseRupees('₹1,600.50'), 160050);
  assert.equal(model.parseRupees('abc'), null);
  assert.equal(model.gstinCarriesPan('29AAKCS4821M1Z3', 'AAKCS4821M'), true);
  assert.equal(model.stateOfGstin('29AAKCS4821M1Z3'), 'Karnataka');
  const d = { legalName: 'X', categories: ['uniforms'], gstin: '29AAKCS4821M1Z3', pan: 'AAKCS4821N', bankAccountHolder: '', bankIfsc: 'HDFC0001234', bankAccountNumber: '123456789', confirmAccountNumber: '123456780' };
  assert.equal(model.checkStep('tax', d, false).pan, 'panMismatch');
  assert.equal(model.checkStep('bank', d, false).confirmAccountNumber, 'accountMismatch');
  assert.equal(model.checkStep('bank', d, false).bankAccountHolder, 'required');
  assert.equal(model.checkStep('bank', { ...d, bankAccountHolder: 'X', bankAccountNumber: '', confirmAccountNumber: '' }, true).bankAccountNumber, undefined, 'an account on file need not be typed again');
});

test('the KYC timeline ends in the rejection and its reason', () => {
  const kyc = {
    kycState: 'rejected',
    stateReason: 'The GSTIN is cancelled on the GST portal.',
    history: [
      { from: null, to: 'draft', reason: null, byLabel: 'Ramesh Iyer', at: '2026-10-01T05:00:00Z' },
      { from: 'draft', to: 'submitted', reason: null, byLabel: 'Ramesh Iyer', at: '2026-10-02T05:00:00Z' },
      { from: 'submitted', to: 'under_review', reason: null, byLabel: 'Ops', at: '2026-10-03T05:00:00Z' },
      { from: 'under_review', to: 'rejected', reason: 'The GSTIN is cancelled on the GST portal.', byLabel: 'Ops', at: '2026-10-04T05:00:00Z' },
    ],
  };
  const t = model.timeline(kyc);
  assert.deepEqual(t.map((s) => s.state), ['done', 'done', 'done', 'failed']);
  assert.equal(t[3].reason, 'The GSTIN is cancelled on the GST portal.');
  assert.equal(t[3].outcome, 'rejected');
  const draft = model.timeline({ kycState: 'draft', stateReason: null, history: kyc.history.slice(0, 1) });
  assert.deepEqual(draft.map((s) => s.state), ['current', 'upcoming', 'upcoming', 'upcoming']);
});

test('the dashboard sums what waits now and what was sold in the period', () => {
  const orders = [order({ status: 'paid', paidAt: '2026-10-20T05:00:00Z' }), order({ status: 'accepted', paidAt: '2026-09-01T05:00:00Z' }), order({ status: 'refunded', paidAt: '2026-10-21T05:00:00Z' })];
  const s = model.dashboardStats(orders, { from: '2026-10-01', to: '2026-10-31' }, null);
  assert.equal(s.toAct, 2, 'waiting is now, whatever the period');
  assert.equal(s.orders, 1, 'a refunded order is not a sale');
  const series = model.salesSeries(orders, { from: '2026-10-01', to: '2026-10-31' });
  assert.equal(series.length, 31, 'every day present, a quiet day a zero');
  assert.equal(model.salesSeries(orders, { from: '2026-08-01', to: '2026-10-31' }).length, 14, 'a quarter is summed by week');
});

// ---------------------------------------------------------------- screens

test('every state draws its own words; no-permission is marked as such', () => {
  for (const kind of ['empty', 'offline', 'error', 'forbidden', 'expired']) {
    const html = renderToString(createElement(StateView, { kind }));
    assert.match(html, new RegExp(`data-state="${kind === 'forbidden' ? 'no-permission' : kind}"`));
  }
  assert.match(renderToString(createElement(StateView, { kind: 'forbidden' })), /not a seller account/);
  assert.match(renderToString(createElement(DashboardSkeleton)), /data-state="loading"/);
});

test('a POST from another site, or without the token, is refused', () => {
  const token = session.newCsrfToken();
  const ok = { cookie: token, header: token, origin: 'http://localhost:3300', fetchSite: 'same-origin', expectedOrigin: 'http://localhost:3300' };
  assert.equal(session.csrfOk(ok), true);
  assert.equal(session.csrfOk({ ...ok, header: null }), false);
  assert.equal(session.csrfOk({ ...ok, origin: 'https://evil.example' }), false);
  assert.equal(session.csrfOk({ ...ok, fetchSite: 'cross-site' }), false);
  assert.equal(session.safeNext('//evil.example'), '/dashboard');
  assert.equal(session.safeNext('/orders?status=paid'), '/orders?status=paid');
});

// ---------------------------------------------------------- a product's detail

const SKU_ID = '00000000-0000-4000-8000-0000000000aa';
const OTHER_ID = '00000000-0000-4000-8000-0000000000bb';
const skuBff = await import('../dist-test/vendor/sku-bff.js');

test('every category the API holds can be chosen, and no other', async () => {
  assert.deepEqual(new Set(model.CATEGORIES), new Set(['lab_science', 'sports', 'furniture', 'stationery', 'uniforms', 'books', 'tech', 'housekeeping']));
  const { ctx, calls } = fakeApi({ 'POST /v1/vendor/sign-up': () => json(pair(), 201) });
  const base = { businessName: 'Sri Lakshmi Lab Supplies', fullName: 'Ramesh Iyer', acceptTerms: true, idToken: 'a.b.c' };
  assert.equal((await bff.signUp({ ...base, categories: ['lab_science'] }, ctx)).status, 200);
  assert.deepEqual(calls[0].body.categories, ['lab_science']);
});

test('a bad detail is refused here and names its field, before the API is asked', async () => {
  const { ctx, calls } = fakeApi({});
  const cases = [
    [{ action: 'nonsense' }, 'action'],
    [{ action: 'details' }, 'description'],
    [{ action: 'details', description: 'x'.repeat(5001) }, 'description'],
    [{ action: 'details', specifications: [{ name: '', value: 'x' }] }, 'specifications'],
    [{ action: 'details', specifications: 'no' }, 'specifications'],
    [{ action: 'addVariant', stock: 1 }, 'size'],
    [{ action: 'addVariant', size: '32', stock: -1 }, 'stock'],
    [{ action: 'addVariant', size: '32', stock: 1, unitPricePaise: 0 }, 'unitPricePaise'],
    [{ action: 'updateVariant', variantId: 'not-a-uuid', size: '32', stock: 1 }, 'variantId'],
    [{ action: 'stock', change: 0 }, 'change'],
    [{ action: 'stock', change: 1.5 }, 'change'],
    [{ action: 'tiers', tiers: [{ minQuantity: 1, unitPricePaise: 100 }] }, 'tiers'],
    [{ action: 'tiers', tiers: [{ minQuantity: 10, unitPricePaise: 100 }, { minQuantity: 10, unitPricePaise: 90 }] }, 'tiers'],
    [{ action: 'tiers', tiers: Array.from({ length: 7 }, (_, i) => ({ minQuantity: i + 2, unitPricePaise: 100 })) }, 'tiers'],
    [{ action: 'altText', imageId: OTHER_ID, altText: '   ' }, 'altText'],
    [{ action: 'orderImages', imageIds: ['not-a-uuid'] }, 'imageIds'],
    [{ action: 'removeImage', imageId: '../../kyc' }, 'imageId'],
  ];
  for (const [input, field] of cases) {
    const r = await skuBff.skuAction(SKU_ID, input, signedIn(), ctx);
    assert.equal(r.status, 422, JSON.stringify(input));
    assert.equal(r.body.field, field, JSON.stringify(input));
  }
  assert.equal(calls.length, 0);
});

test('a path can never be steered: an id that is not a uuid never reaches the API', async () => {
  const { ctx, calls } = fakeApi({});
  assert.equal((await skuBff.getSku('../kyc', signedIn(), ctx)).status, 404);
  assert.equal((await skuBff.skuAction('../kyc', { action: 'stock', change: 1 }, signedIn(), ctx)).status, 404);
  assert.equal(calls.length, 0);
});

test('each action reaches its route, and the page gets back the whole product', async () => {
  const sku = { id: SKU_ID, name: 'Blazer', images: [], variants: [], tiers: [] };
  const base = `/v1/vendor/skus/${SKU_ID}`;
  const { ctx, calls } = fakeApi({
    [`PATCH ${base}`]: () => json(sku),
    [`POST ${base}/variants`]: () => json(sku, 201),
    [`PATCH ${base}/variants/${OTHER_ID}`]: () => json(sku),
    [`DELETE ${base}/variants/${OTHER_ID}`]: () => json(sku),
    [`POST ${base}/stock`]: () => json(sku),
    [`PUT ${base}/tiers`]: () => json(sku),
    [`PATCH ${base}/images/${OTHER_ID}`]: () => json(sku),
    [`PUT ${base}/images/order`]: () => json(sku),
    [`DELETE ${base}/images/${OTHER_ID}`]: () => json(sku),
  });
  for (const input of [
    { action: 'details', description: ' Navy ', specifications: [{ name: ' Material ', value: ' Wool ' }] },
    { action: 'addVariant', size: '32', colour: '', stock: 4 },
    { action: 'updateVariant', variantId: OTHER_ID, size: '34', stock: 4, unitPricePaise: 5000 },
    { action: 'removeVariant', variantId: OTHER_ID },
    { action: 'stock', change: -3, variantId: OTHER_ID },
    { action: 'tiers', tiers: [{ minQuantity: 50, unitPricePaise: 145000, extra: 'dropped' }] },
    { action: 'tiers', tiers: [] },
    { action: 'cover', imageId: OTHER_ID },
    { action: 'altText', imageId: OTHER_ID, altText: ' Front ' },
    { action: 'orderImages', imageIds: [OTHER_ID] },
    { action: 'removeImage', imageId: OTHER_ID },
  ]) {
    const r = await skuBff.skuAction(SKU_ID, input, signedIn(), ctx);
    assert.equal(r.status, 200, JSON.stringify(input));
    assert.equal(r.body.name, 'Blazer');
  }
  assert.deepEqual(calls[0].body, { description: 'Navy', specifications: [{ name: 'Material', value: 'Wool' }] });
  assert.deepEqual(calls[1].body, { size: '32', colour: null, stock: 4, unitPricePaise: null });
  assert.deepEqual(calls[5].body, { tiers: [{ minQuantity: 50, unitPricePaise: 145000 }] });
  assert.deepEqual(calls[6].body, { tiers: [] });
});

test('another seller\u2019s product reads as not found, and a dead API says so', async () => {
  const { ctx } = fakeApi({ [`GET /v1/vendor/skus/${SKU_ID}`]: () => json({ message: 'nope' }, 404) });
  const r = await skuBff.getSku(SKU_ID, signedIn(), ctx);
  assert.equal(r.status, 404);
  assert.equal(r.body.error, 'notFound');
  const gone = await skuBff.getSku(SKU_ID, signedIn(), down);
  assert.equal(gone.body.error, 'unreachable');
});

test('a photograph is checked before it travels, and the API\u2019s refusals keep their meaning', async () => {
  const photo = (bytes = 10, alt = 'Front') => {
    const f = new FormData();
    f.set('image', new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }));
    if (alt !== null) f.set('altText', alt);
    return f;
  };
  const refused = (status) => ({
    baseUrl: 'http://api.test',
    fetch: async () => new Response(JSON.stringify({ message: 'no' }), { status }),
  });
  const { ctx, calls } = fakeApi({});
  assert.equal((await skuBff.uploadSkuImage(SKU_ID, photo(0), signedIn(), ctx)).body.field, 'image');
  assert.equal((await skuBff.uploadSkuImage(SKU_ID, photo(10, null), signedIn(), ctx)).body.field, 'altText');
  assert.equal((await skuBff.uploadSkuImage(SKU_ID, photo(5 * 1024 * 1024 + 1), signedIn(), ctx)).body.error, 'tooLarge');
  assert.equal(calls.length, 0);
  assert.equal((await skuBff.uploadSkuImage(SKU_ID, photo(), signedIn(), refused(415))).body.error, 'notAPicture');
  assert.equal((await skuBff.uploadSkuImage(SKU_ID, photo(), signedIn(), refused(409))).body.error, 'tooMany');
  assert.equal((await skuBff.uploadSkuImage(SKU_ID, photo(), signedIn(), down)).body.error, 'unreachable');
});

// ---------------------------------------------------------- collection, cash and the shop (S4-PUB-33)

test('the next move follows how the order reaches the buyer', () => {
  const next = (status, fulfilment) => model.nextMove({ status, fulfilment });
  assert.equal(next('paid'), 'accepted');
  assert.equal(next('placed', 'pickup'), 'accepted', 'a cash order starts placed');
  assert.equal(next('accepted', 'delivery'), 'shipped');
  assert.equal(next('accepted'), 'shipped', 'an order from before collection delivers');
  assert.equal(next('accepted', 'pickup'), 'ready_for_pickup');
  assert.equal(next('shipped', 'delivery'), 'delivered');
  assert.equal(next('ready_for_pickup', 'pickup'), 'collected');
  for (const end of ['delivered', 'collected', 'cancelled', 'refunded', 'pending_payment']) assert.equal(next(end, 'pickup'), null, end);
});

test('only a cash order not yet handed over can be called off', () => {
  for (const status of ['placed', 'accepted', 'shipped', 'ready_for_pickup']) assert.equal(model.canCallOff({ status, cash: true }), true, status);
  for (const status of ['delivered', 'collected', 'cancelled']) assert.equal(model.canCallOff({ status, cash: true }), false, status);
  assert.equal(model.canCallOff({ status: 'accepted', cash: false }), false, 'paid online is a refund');
});

test('a cash order counts from when it was placed, and waits on the seller until it is ready', () => {
  assert.equal(model.soldAt({ paidAt: 'a', placedAt: 'b' }), 'a');
  assert.equal(model.soldAt({ paidAt: null, placedAt: 'b' }), 'b');
  const o = order({ status: 'placed', paidAt: null, placedAt: '2026-10-20T05:00:00Z', cash: true, fulfilment: 'pickup', collectPaise: 110000 });
  assert.equal(model.needsAction(o), true);
  assert.equal(model.needsAction({ ...o, status: 'ready_for_pickup' }), false, 'that waits on the buyer');
  const stats = model.dashboardStats([o], { from: '2026-10-01', to: '2026-10-31' }, null);
  assert.equal(stats.orders, 1, 'cash sales are sales');
  assert.equal(stats.toAccept, 1);
});

test('the counter holds orders being collected, oldest first, and nothing being delivered', () => {
  const at = (id, status, fulfilment, day) => order({ id, status, fulfilment, paidAt: `2026-10-${day}T05:00:00Z` });
  const list = model.counterOrders([at('a', 'ready_for_pickup', 'pickup', '20'), at('b', 'paid', 'pickup', '10'), at('c', 'accepted', 'delivery', '01'), at('d', 'collected', 'pickup', '02')]);
  assert.deepEqual(list.map((o) => o.id), ['b', 'a']);
});

test('opening hours read and write as a time input does', () => {
  assert.equal(model.minutesToClock(540), '09:00');
  assert.equal(model.minutesToClock(1439), '23:59');
  assert.equal(model.clockToMinutes('21:30'), 1290);
  for (const bad of ['', '24:00', '9:00', '12:60', 'x']) assert.equal(model.clockToMinutes(bad), null, bad);
  assert.equal(model.clockToMinutes(model.minutesToClock(615)), 615);
});

test('a shop is checked before it is saved, in words for its owner', () => {
  const good = { kind: 'xerox', address: '12, Main Road', area: 'Whitefield', city: 'Bengaluru', pin: '560066', lat: 12.97, lng: 77.75, opensMin: 540, closesMin: 1260, closedOn: null, readyMinutes: 30, offersDelivery: true, offersPickup: true, offersCod: true };
  assert.deepEqual(model.checkShop(good), {});
  assert.ok(model.checkShop({ ...good, kind: null }).kind);
  assert.ok(model.checkShop({ ...good, address: '12' }).address);
  assert.ok(model.checkShop({ ...good, pin: '012345' }).pin);
  assert.match(model.checkShop({ ...good, lat: null, lng: null }).place, /Put the pin/);
  assert.match(model.checkShop({ ...good, lat: 51.5, lng: -0.1 }).place, /not in India/);
  assert.ok(model.checkShop({ ...good, opensMin: 600, closesMin: 600 }).closesMin);
});

// ---------------------------------------------------------- what a seller pays (S4-MKT-09)

test('where the month stands, in words, on each side of the line', () => {
  const plan = { thresholdPaise: 1000000, subscriptionPaise: 49900, rateBp: 500 };
  const under = model.planStanding({ ...plan, salesThisMonthPaise: 250000 });
  assert.equal(under.over, false);
  assert.equal(under.percent, 25);
  assert.match(under.words, /more this month before 5% commission replaces the ₹499 subscription/);
  assert.equal(model.planStanding({ ...plan, salesThisMonthPaise: 1000000 }).over, false, 'at the line is still the subscription');
  const over = model.planStanding({ ...plan, salesThisMonthPaise: 1000001 });
  assert.equal(over.over, true);
  assert.equal(over.percent, 100, 'the bar stops at full');
  assert.match(over.words, /5% commission and no subscription/);
  assert.equal(model.planStanding({ ...plan, thresholdPaise: 0, salesThisMonthPaise: 0 }).percent, 100);
});

test('a charge says what it is for', () => {
  assert.equal(model.chargeLabel({ kind: 'subscription', cashFeePaise: 0 }), 'Monthly subscription');
  assert.equal(model.chargeLabel({ kind: 'commission', cashFeePaise: 0 }), 'Commission');
  assert.match(model.chargeLabel({ kind: 'waived', cashFeePaise: 590 }), /waived, and platform fees you collected in cash/);
  assert.equal(model.monthLabel('2026-11-01'), 'November 2026');
});

// ------------------------------------------------------------- print jobs (S4-PUB-36)
const rates = await import('../dist-test/vendor/print-rates.js');

test('the print rules are the storefront’s, word for word', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
  assert.equal(read('vendor/src/vendor/print-job.ts'), read('market/src/print.ts'));
});

test('a rate card names every box that is wrong, and sends paise', () => {
  const blank = rates.formOf(null, 45);
  assert.equal(blank.readyMinutes, 45, 'starts from the shop’s own time');
  const refused = rates.checkRates(blank);
  assert.equal(refused.ok, false);
  for (const box of ['bw', 'bwDouble', 'colour', 'colourDouble', 'legalPct', 'a3Pct', 'staple', 'spiral', 'soft']) assert.ok(refused.problems[box], box);
  const filled = { ...blank, bw: '1.50', bwDouble: '2.5', colour: '10', colourDouble: '18', legalPct: '20', a3Pct: '100', staple: '0', spiral: '40', soft: '60' };
  const ok = rates.checkRates(filled);
  assert.equal(ok.ok, true);
  assert.equal(ok.rates.bwPaise, 150);
  assert.equal(ok.rates.bwDoublePaise, 250);
  assert.equal(ok.rates.staplePaise, 0, 'binding can be free; a page cannot');
  assert.equal(ok.rates.imagePaise, undefined, 'no photos unless it says so');
  assert.ok(rates.checkRates({ ...filled, bw: '0' }).problems.bw);
  assert.ok(rates.checkRates({ ...filled, bw: '1.555' }).problems.bw, 'no fractions of a paisa');
  assert.ok(rates.checkRates({ ...filled, bw: '20000' }).problems.bw, 'over the API’s limit');
  assert.ok(rates.checkRates({ ...filled, a3Pct: '501' }).problems.a3Pct);
  const mono = rates.checkRates({ ...filled, noColour: true, colour: '', colourDouble: '' });
  assert.equal(mono.ok, true);
  assert.equal(mono.rates.colourPaise, 0);
  const photos = rates.checkRates({ ...filled, photos: true });
  assert.ok(photos.problems['image.a4'], 'each size needs a price');
  const image = { passport: '10', r4x6: '20', r5x7: '30', a5: '40', a4: '80', a3: '150' };
  const card = rates.checkRates({ ...filled, photos: true, image, imageBwPct: '60', glossy: true, glossyPct: '25' });
  assert.equal(card.rates.imagePaise.a3, 15000);
  assert.equal(card.rates.glossyExtraPct, 25);
  assert.equal(rates.checkRates({ ...filled, photos: true, image, imageBwPct: '60' }).rates.glossyExtraPct, null);
  const back = rates.formOf(card.rates, 45);
  assert.equal(back.bw, '1.5');
  assert.equal(back.image.a3, '150');
  assert.equal(back.glossyPct, '25');
  assert.equal(back.photos, true);
});

test('the queue holds only orders with a file, and a search finds a file by its name', async () => {
  const line = (over = {}) => ({ skuCode: 'print', description: 'Print: notes.pdf', hsn: '998912', quantity: 1, unitPricePaise: 1800, taxablePaise: 1525, gstRateBp: 1800, gstPaise: 275, totalPaise: 1800, ...over });
  const job = { fileId: 'f1', fileName: 'notes.pdf', filePages: 12, label: '12 pages · Black & white', job: { kind: 'document' } };
  const { ctx } = fakeApi({
    'GET /v1/vendor/orders': () =>
      json([
        order({ id: '00000000-0000-4000-8000-00000000000a', status: 'paid', lines: [line({ print: job })] }),
        order({ id: '00000000-0000-4000-8000-00000000000b', status: 'accepted', lines: [line({ print: { ...job, fileName: 'maths.pdf' } })] }),
        order({ id: '00000000-0000-4000-8000-00000000000c', status: 'paid' }),
      ]),
  });
  const all = await vendor.printJobsPage(new URLSearchParams(), signedIn(), ctx);
  assert.equal(all.status, 200);
  assert.equal(all.body.total, 2, 'a plain order is not a print job');
  assert.deepEqual(all.body.summary, { toAccept: 1, toPrint: 1, toCollect: 0 });
  const found = await vendor.printJobsPage(new URLSearchParams('q=maths'), signedIn(), ctx);
  assert.equal(found.body.total, 1);
  const filtered = await vendor.printJobsPage(new URLSearchParams('status=accepted'), signedIn(), ctx);
  assert.equal(filtered.body.items[0].status, 'accepted');
  assert.equal((await vendor.printJobsPage(new URLSearchParams(), signedIn(), down)).status, 502);
});

test('saving rates sends only the card, and the API’s refusal is the page’s word', async () => {
  const seen = [];
  const { ctx } = fakeApi({ 'PUT /v1/vendor/shop/print-rates': (body) => { seen.push(body); return body.rates?.bwPaise === 1 ? json({ message: 'no' }, 422) : json({ printRates: body.rates }); } });
  assert.equal((await vendor.savePrintRates({}, signedIn(), ctx)).body.error, 'fields');
  assert.equal((await vendor.savePrintRates({ rates: 'cheap' }, signedIn(), ctx)).body.error, 'fields');
  assert.equal((await vendor.savePrintRates({ rates: [] }, signedIn(), ctx)).body.error, 'fields');
  assert.equal((await vendor.savePrintRates({ rates: null, other: 1 }, signedIn(), ctx)).status, 200, 'null stops jobs');
  assert.deepEqual(seen[0], { rates: null });
  const refused = await vendor.savePrintRates({ rates: { bwPaise: 1 } }, signedIn(), ctx);
  assert.equal(refused.status, 422);
  assert.equal(refused.body.error, 'invalid');
  assert.equal(refused.body.message, undefined, 'never the API’s own words');
});

test('a file comes through as the API’s bytes; any refusal is the same not found', async () => {
  const o = '00000000-0000-4000-8000-00000000000a';
  const f = '00000000-0000-4000-8000-0000000000f1';
  const path = `/v1/vendor/orders/${o}/print-files/${f}`;
  const { ctx, calls } = fakeApi({ [`GET ${path}`]: () => new Response('%PDF-bytes', { status: 200, headers: { 'content-type': 'application/pdf' } }) });
  const opened = await vendor.openPrintFile(o, f, signedIn(), ctx);
  assert.equal(await opened.response.text(), '%PDF-bytes');
  assert.ok(calls[0].headers.authorization.startsWith('Bearer '));
  assert.equal((await vendor.openPrintFile('nope', f, signedIn(), ctx)).status, 404, 'not sent on');
  const { ctx: unpaid } = fakeApi({ [`GET ${path}`]: () => json({ message: 'No such file.' }, 404) });
  const refused = await vendor.openPrintFile(o, f, signedIn(), unpaid);
  assert.equal(refused.status, 404);
  assert.equal(refused.body.error, 'notFound');
  assert.equal((await vendor.openPrintFile(o, f, signedIn(), down)).status, 502);
  assert.equal((await vendor.openPrintFile(o, f, {}, ctx)).status, 401, 'signed out');
});
