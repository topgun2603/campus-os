import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Checkout and the routes behind it (S4-PUB-30): what a school and a parent
 * must give, placing an order in a demo (idempotent, priced on the server,
 * stock and audience enforced), forwarding to the API otherwise, and signing
 * in. Every failure path, not just the one that works.
 */
const { parseCheckout } = await import('../dist-test/checkout.js');
const bff = await import('../dist-test/bff.js');
const { fixtureBuyer } = await import('../dist-test/fixtures/index.js');
const { demoStore } = await import('../dist-test/demo-store.js');
const session = await import('../dist-test/auth/session.js');

const NOW = Date.parse('2026-11-03T06:00:00.000Z');
const school = fixtureBuyer('school');
const parent = fixtureBuyer('parent');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const schoolBody = (over = {}) => ({
  campusId: 'cmp_main',
  contactName: 'Anita Rao',
  contactPhone: '98450 12345',
  poNumber: 'GPS/PO/26-27/0142',
  gstin: '29AABTG4821K1Z3',
  notes: '',
  payment: 'escrow-online',
  asQuote: false,
  lines: [{ slug: 'microscope', variantId: 'microscope-1', qty: 2 }],
  idempotencyKey: 'key-0000000000000001',
  ...over,
});
const parentBody = (over = {}) => ({
  childId: 'stu_aarav',
  deliverTo: 'school',
  contactName: 'Rahul Menon',
  contactPhone: '+91 98450 12345',
  address: '',
  pincode: '',
  payment: 'upi',
  lines: [{ slug: 'blazer', variantId: 'blazer-5', qty: 1 }],
  idempotencyKey: 'key-0000000000000002',
  ...over,
});

const demoSession = (kind) => {
  const t = session.newDemoToken(kind);
  return { refresh: t, access: t };
};

// ------------------------------------------------------------------ checks

test('a school must give a campus of its own, a PO number and a valid GSTIN', () => {
  assert.equal(parseCheckout(schoolBody(), school).ok, true);
  const bad = parseCheckout(schoolBody({ campusId: 'someone-elses', poNumber: '', gstin: '29AABTG4821K1Z', contactPhone: '12345', payment: 'cash' }), school);
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['campusId', 'contactPhone', 'gstin', 'payment', 'poNumber']);
  assert.ok(parseCheckout(schoolBody({ gstin: '29aabtg4821k1z3' }), school).ok, 'a GSTIN in lower case is accepted, upper-cased');
});

test('a school account without the purchase permission cannot place an order', () => {
  const r = parseCheckout(schoolBody(), { ...school, canPurchase: false });
  assert.equal(r.ok, false);
  assert.ok(r.errors.permission);
});

test('a parent must pick one of their own children, and give an address for home delivery', () => {
  assert.equal(parseCheckout(parentBody(), parent).ok, true);
  assert.deepEqual(Object.keys(parseCheckout(parentBody({ childId: 'stu_someone' }), parent).errors), ['childId']);
  const home = parseCheckout(parentBody({ deliverTo: 'home', address: 'x', pincode: '12' }), parent);
  assert.deepEqual(Object.keys(home.errors).sort(), ['address', 'pincode']);
  assert.ok(parseCheckout(parentBody({ deliverTo: 'home', address: '12 MG Road, Indiranagar, Bengaluru', pincode: '560038' }), parent).ok);
});

test('lines are checked: none, too many, or a malformed one is refused', () => {
  assert.ok(parseCheckout(schoolBody({ lines: [] }), school).errors.lines);
  assert.ok(parseCheckout(schoolBody({ lines: Array.from({ length: 61 }, () => ({ slug: 'a', variantId: 'b', qty: 1 })) }), school).errors.lines);
  assert.ok(parseCheckout(schoolBody({ lines: [{ slug: 'microscope', variantId: 'microscope-1', qty: 0 }] }), school).errors.lines);
  assert.ok(parseCheckout(schoolBody({ lines: [{ slug: '<x>', variantId: 'microscope-1', qty: 1 }] }), school).errors.lines);
  assert.ok(parseCheckout(schoolBody({ idempotencyKey: 'short' }), school).errors.idempotencyKey);
  assert.ok(parseCheckout(null, school).errors.lines);
});

// ------------------------------------------------------------------ orders

test('a signed-out visitor cannot place an order', async () => {
  const r = await bff.placeOrder(schoolBody(), { refresh: undefined, access: undefined }, { demo: true, now: NOW });
  assert.equal(r.status, 401);
});

test('a demo order is priced on the server, whatever the browser claims', async () => {
  demoStore().clear();
  const s = demoSession('school');
  const r = await bff.placeOrder({ ...schoolBody(), lines: [{ slug: 'microscope', variantId: 'microscope-1', qty: 2, unitPricePaise: 1 }], totalPaise: 1 }, s, { demo: true, now: NOW });
  assert.equal(r.status, 201);
  const order = demoStore().get(s.refresh, r.body.id);
  // Goods, plus the buyer's 5% and 18% GST on that (ADR-0032).
  assert.equal(order.totalPaise, 2 * 14_900_00 + 149000 + 26820);
  assert.equal(order.poNumber, 'GPS/PO/26-27/0142');
  assert.equal(order.parts[0].escrowState, 'held');
  assert.equal(order.parts[0].supplyType, 'inter_state', 'Haryana to Karnataka is IGST');
});

test('placing twice with the same key places one order', async () => {
  demoStore().clear();
  const s = demoSession('parent');
  const a = await bff.placeOrder(parentBody(), s, { demo: true, now: NOW });
  const b = await bff.placeOrder(parentBody(), s, { demo: true, now: NOW });
  assert.equal(a.status, 201);
  assert.equal(b.status, 200);
  assert.equal(b.body.replay, true);
  assert.equal(a.body.id, b.body.id);
  assert.equal(demoStore().list(s.refresh).length, 1);
  assert.equal(demoStore().list(demoSession('parent').refresh).length, 0, 'another browser sees none of it');
});

test('NEFT against the invoice waits for the money; a quote charges nothing', async () => {
  demoStore().clear();
  const s = demoSession('school');
  const neft = await bff.placeOrder(schoolBody({ payment: 'escrow-neft', idempotencyKey: 'key-neft-00000000001' }), s, { demo: true, now: NOW });
  const o = demoStore().get(s.refresh, neft.body.id);
  assert.equal(o.status, 'pending_payment');
  assert.equal(o.parts[0].escrowState, 'awaiting_payment');
  const quote = await bff.placeOrder(schoolBody({ asQuote: true, lines: [{ slug: 'microscope', variantId: 'microscope-1', qty: 500 }], idempotencyKey: 'key-quote-0000000001' }), s, { demo: true, now: NOW });
  const q = demoStore().get(s.refresh, quote.body.id);
  assert.equal(q.status, 'quote_requested');
  assert.equal(q.isQuote, true);
});

test('more than is in stock is refused; a parent cannot buy what their store does not sell', async () => {
  const s = demoSession('school');
  const stock = await bff.placeOrder(schoolBody({ lines: [{ slug: 'microscope', variantId: 'microscope-1', qty: 5000 }], idempotencyKey: 'key-stock-0000000001' }), s, { demo: true, now: NOW });
  assert.equal(stock.status, 409);
  const p = demoSession('parent');
  const lab = await bff.placeOrder(parentBody({ lines: [{ slug: 'microscope', variantId: 'microscope-1', qty: 1 }], idempotencyKey: 'key-store-0000000001' }), p, { demo: true, now: NOW });
  assert.equal(lab.status, 403);
  const ghost = await bff.placeOrder(parentBody({ lines: [{ slug: 'blazer', variantId: 'blazer-999', qty: 1 }], idempotencyKey: 'key-ghost-0000000001' }), p, { demo: true, now: NOW });
  assert.equal(ghost.status, 422);
});

test('without the demo, an order goes to the API with the buyer’s token, and its failures are mapped', async () => {
  const calls = [];
  const opts = (respond) => ({
    demo: false,
    baseUrl: 'http://api.test',
    fetch: async (url, init) => {
      calls.push({ url, init });
      return respond(url);
    },
  });
  const s = { refresh: 'rt', access: 'at' };
  const ok = await bff.placeOrder(schoolBody(), s, opts((url) => (url.endsWith('/v1/market/me') ? json(school) : json({ id: 'ord_1' }, 201))));
  assert.equal(ok.status, 201);
  assert.equal(ok.body.id, 'ord_1');
  const post = calls.find((c) => c.url.endsWith('/v1/market/orders'));
  assert.equal(post.init.headers.authorization, 'Bearer at');
  const quote = await bff.placeOrder(schoolBody({ asQuote: true }), s, opts((url) => (url.endsWith('/v1/market/me') ? json(school) : json({ id: 'q_1' }, 201))));
  assert.equal(quote.status, 201);
  assert.ok(calls.some((c) => c.url.endsWith('/v1/market/quotes')));
  const down = await bff.placeOrder(schoolBody(), s, opts((url) => (url.endsWith('/v1/market/me') ? json(school) : Promise.reject(new TypeError('down')))));
  assert.equal(down.status, 503);
  const broken = await bff.placeOrder(schoolBody(), s, opts((url) => (url.endsWith('/v1/market/me') ? json(school) : json({}, 500))));
  assert.equal(broken.status, 502);
  const expired = await bff.placeOrder(schoolBody(), s, opts(() => json({}, 401)));
  assert.equal(expired.status, 401, 'no buyer: signed out');
});

// ------------------------------------------------------------------ sign in

test('signing in: a demo buyer only in a demo, a school with its console account', async () => {
  assert.equal(bff.demoSignIn({ as: 'school' }, { demo: false }).status, 404);
  assert.equal(bff.demoSignIn({ as: 'teacher' }, { demo: true }).status, 422);
  const d = bff.demoSignIn({ as: 'parent' }, { demo: true });
  assert.equal(d.status, 200);
  assert.equal(session.demoKindOf(d.cookies.find((c) => c.name === session.COOKIE.refresh).value), 'parent');
  assert.ok(d.cookies.every((c) => c.options.httpOnly && c.options.secure));

  const invalid = await bff.signInSchool({ school: 'Green Field', email: 'nope', password: 'short' }, { demo: false });
  assert.equal(invalid.status, 422);
  assert.deepEqual(Object.keys(invalid.body.fields).sort(), ['email', 'password', 'school']);

  const fetch = async (url, init) => (JSON.parse(init.body).password === 'correct horse battery' ? json({ accessToken: 'a.b.c', refreshToken: 'r', expiresIn: 900 }) : json({}, 401));
  const wrong = await bff.signInSchool({ school: 'greenfield', email: 'a@b.in', password: 'wrong password!' }, { fetch, baseUrl: 'http://api.test' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error, 'wrong-credentials');
  const right = await bff.signInSchool({ school: 'greenfield', email: 'purchase@b.in', password: 'correct horse battery' }, { fetch, baseUrl: 'http://api.test' });
  assert.equal(right.status, 200);
  assert.equal(session.decodeWho(right.cookies.find((c) => c.name === session.COOKIE.who).value).kind, 'school');
});

test('a write from another site is refused; a next link never leaves the site', () => {
  const base = { origin: 'http://localhost:3500', fetchSite: 'same-origin', contentType: 'application/json', expectedOrigin: 'http://localhost:3500' };
  assert.equal(session.sameOrigin(base), true);
  assert.equal(session.sameOrigin({ ...base, origin: 'https://evil.example' }), false);
  assert.equal(session.sameOrigin({ ...base, fetchSite: 'cross-site' }), false);
  assert.equal(session.sameOrigin({ ...base, origin: null }), false);
  assert.equal(session.sameOrigin({ ...base, contentType: 'application/x-www-form-urlencoded' }), false);
  assert.equal(session.safeNext('//evil.example'), '/');
  assert.equal(session.safeNext('/api/orders'), '/');
  assert.equal(session.safeNext('/checkout'), '/checkout');
  assert.equal(session.decodeWho('not-base64-json'), null);
  assert.equal(session.demoKindOf('demo.admin.aaaaaaaaaaaaaaaaaaaa'), null);
});

test('a placed order’s lines are the shown price times the quantity, and every line adds up', async () => {
  demoStore().clear();
  const s = demoSession('school');
  const r = await bff.placeOrder(
    schoolBody({
      lines: [
        { slug: 'microscope', variantId: 'microscope-1', qty: 12 },
        { slug: 'beakers', variantId: 'beakers-1', qty: 12 },
        { slug: 'safety-goggles', variantId: 'safety-goggles-1', qty: 40 },
      ],
      idempotencyKey: 'key-round-0000000001',
    }),
    s,
    { demo: true, now: NOW },
  );
  assert.equal(r.status, 201);
  const o = demoStore().get(s.refresh, r.body.id);
  const lines = o.parts.flatMap((p) => p.lines);
  assert.equal(lines.find((l) => l.slug === 'microscope').totalPaise, 1_66_800_00);
  for (const l of lines) {
    assert.equal(l.taxablePaise + l.gstPaise, l.totalPaise, l.slug);
    assert.equal(l.totalPaise % 100, 0, `${l.slug} has no stray paise`);
  }
  for (const p of o.parts) assert.equal(p.taxablePaise + p.gstPaise + p.deliveryPaise, p.totalPaise);
});
