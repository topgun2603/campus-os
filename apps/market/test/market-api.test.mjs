import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * The storefront's data layer (S4-PUB-30): the query a URL makes, the reads
 * against the API and every way they fail, the demo fixture's search, who
 * may see what, and the fixture itself (every photograph on disk).
 */
const api = await import('../dist-test/market-api.js');
const { fixtureProducts, fixtureSellers, fixtureOrders, taxableFor } = await import('../dist-test/fixtures/index.js');
const { PHOTOS, EDITORIAL } = await import('../dist-test/fixtures/photos.js');
const { withGst } = await import('../dist-test/cart.js');
const { estimateDelivery, estimateText } = await import('../dist-test/delivery.js');

const NOW = Date.parse('2026-11-03T06:00:00.000Z');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function fakeApi(respond) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return respond(new URL(url));
  };
  return { opts: { baseUrl: 'http://api.test', fetch, demo: false }, calls };
}
const demo = { demo: true, now: NOW };

// ------------------------------------------------------------------ query

test('a URL becomes a safe query: unknown values dropped, never sent', () => {
  const q = api.parseProductQuery({ q: '  cricket   <script>bat ', category: 'weapons', seller: '../etc', price: 'free', sort: 'cheapest', page: '-3', stock: '1', bulk: 'yes' });
  assert.equal(q.q, 'cricket script bat');
  assert.equal(q.category, null);
  assert.equal(q.seller, null);
  assert.equal(q.price, null);
  assert.equal(q.sort, 'featured');
  assert.equal(q.page, 1);
  assert.equal(q.inStock, true);
  assert.equal(q.bulk, false);
  const r = api.parseProductQuery({ category: 'lab', seller: 'vigyan-scientific', price: '2000-10000', sort: 'price-asc', page: '2' });
  assert.deepEqual([r.category, r.seller, r.price, r.sort, r.page], ['lab', 'vigyan-scientific', '2000-10000', 'price-asc', 2]);
  assert.equal(api.parseProductQuery({ category: 'lab' }, 'sports').category, 'sports', 'a category path wins');
});

test('links keep a category on its own path, and any filter change goes back to page one', () => {
  const q = { ...api.EMPTY_QUERY, category: 'sports', page: 3 };
  assert.equal(api.listingHref(q), '/c/sports');
  assert.equal(api.listingHref(q, { price: 'under-500' }), '/c/sports?price=under-500');
  assert.equal(api.listingHref(q, { page: 2 }), '/c/sports?page=2');
  assert.equal(api.listingHref({ ...api.EMPTY_QUERY, q: 'bat' }, { category: 'sports' }), '/search?q=bat&category=sports');
  assert.equal(api.listingHref(api.EMPTY_QUERY), '/search');
  const p = api.apiProductParams({ ...api.EMPTY_QUERY, category: 'lab' }, 'parent');
  assert.equal(p.get('audience'), 'parent');
  assert.equal(p.get('limit'), String(api.PAGE_SIZE));
});

// ------------------------------------------------------------------ reads

test('every HTTP status is a screen state', () => {
  assert.deepEqual(api.stateOf(404), { kind: 'notFound' });
  assert.deepEqual(api.stateOf(401), { kind: 'noPermission' });
  assert.deepEqual(api.stateOf(403), { kind: 'noPermission' });
  assert.deepEqual(api.stateOf(429), { kind: 'error', reason: 'busy' });
  assert.deepEqual(api.stateOf(422), { kind: 'error', reason: 'invalid' });
  assert.deepEqual(api.stateOf(503), { kind: 'error', reason: 'server' });
  assert.equal(api.stateOf(200), null);
});

test('without the demo switch, reads go to the API and never throw', async () => {
  const ok = fakeApi(() => json({ items: [], total: 0, page: 1, pages: 1, facets: { category: [], seller: [], price: { min: 0, max: 0 } } }));
  const r = await api.listProducts({ ...api.EMPTY_QUERY, category: 'lab' }, { ...ok.opts, audience: 'parent' });
  assert.equal(r.kind, 'ok');
  assert.match(ok.calls[0].url, /^http:\/\/api\.test\/v1\/market\/products\?category=lab&limit=12&audience=parent$/);

  const down = fakeApi(() => {
    throw new TypeError('fetch failed');
  });
  assert.deepEqual(await api.getProduct('microscope', down.opts), { kind: 'error', reason: 'unreachable' });

  const broken = fakeApi(() => new Response('<html>oops</html>', { status: 200 }));
  assert.deepEqual(await api.getSeller('kagaz-and-co', broken.opts), { kind: 'error', reason: 'server' });

  const gone = fakeApi(() => json({}, 404));
  assert.deepEqual(await api.getProduct('microscope', gone.opts), { kind: 'notFound' });

  const refused = fakeApi(() => json({}, 401));
  assert.deepEqual(await api.listOrders('tok', refused.opts), { kind: 'noPermission' });
  assert.equal(refused.calls[0].init.headers.authorization, 'Bearer tok');
  assert.equal(refused.calls[0].init.cache, 'no-store', 'a buyer’s own reads are never cached');
});

test('a slug that could not exist is not found without asking anyone', async () => {
  const spy = fakeApi(() => json({}));
  assert.deepEqual(await api.getProduct('../../etc/passwd', spy.opts), { kind: 'notFound' });
  assert.deepEqual(await api.getSeller('A B', spy.opts), { kind: 'notFound' });
  assert.equal(spy.calls.length, 0);
});

// ------------------------------------------------------------ who sees what

test('a parent sees only their school’s store; a school-only product is refused, not shown', async () => {
  const parent = await api.listProducts({ ...api.EMPTY_QUERY }, { ...demo, audience: 'parent' });
  const all = await api.listProducts({ ...api.EMPTY_QUERY }, demo);
  assert.ok(parent.kind === 'ok' && all.kind === 'ok');
  assert.ok(parent.data.total < all.data.total);
  assert.ok(parent.data.items.every((p) => p.audiences.includes('parent')));
  assert.deepEqual(await api.getProduct('microscope', { ...demo, audience: 'parent' }), { kind: 'noPermission' });
  assert.equal((await api.getProduct('blazer', { ...demo, audience: 'parent' })).kind, 'ok');
  const lab = await api.listProducts({ ...api.EMPTY_QUERY, category: 'furniture' }, { ...demo, audience: 'parent' });
  assert.equal(lab.kind === 'ok' && lab.data.total, 0, 'no furniture in a parent’s store');
});

test('the fixture search filters, sorts, counts facets and pages', async () => {
  const r = await api.listProducts({ ...api.EMPTY_QUERY, category: 'sports', sort: 'price-asc' }, demo);
  assert.equal(r.kind, 'ok');
  const prices = r.data.items.map((p) => p.pricePaise);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  assert.ok(r.data.items.every((p) => p.category === 'sports'));
  assert.equal(r.data.facets.seller.reduce((n, f) => n + f.count, 0), r.data.total);

  const words = await api.listProducts({ ...api.EMPTY_QUERY, q: 'cricket' }, demo);
  assert.ok(words.kind === 'ok' && words.data.items.length >= 2 && words.data.items.every((p) => /cricket/i.test(p.name)));

  const none = await api.listProducts({ ...api.EMPTY_QUERY, q: 'submarine' }, demo);
  assert.equal(none.kind === 'ok' && none.data.total, 0);

  const page2 = await api.listProducts({ ...api.EMPTY_QUERY, page: 2 }, demo);
  assert.ok(page2.kind === 'ok' && page2.data.page === 2 && page2.data.items.length === api.PAGE_SIZE);
  const tooFar = await api.listProducts({ ...api.EMPTY_QUERY, page: 99 }, demo);
  assert.equal(tooFar.kind === 'ok' && tooFar.data.page, tooFar.kind === 'ok' && tooFar.data.pages, 'a page past the end shows the last');

  const cheap = await api.listProducts({ ...api.EMPTY_QUERY, price: 'under-500' }, demo);
  assert.ok(cheap.kind === 'ok' && cheap.data.items.every((p) => withGst(p.pricePaise, p.gstRateBp) < 500_00));

  const stocked = await api.listProducts({ ...api.EMPTY_QUERY, inStock: true, category: 'lab' }, demo);
  assert.ok(stocked.kind === 'ok' && stocked.data.items.every((p) => p.stock !== 'out'));
});

test('the home feed has three collections, best sellers and top sellers', async () => {
  const h = await api.getHome(demo);
  assert.equal(h.kind, 'ok');
  assert.equal(h.data.collections.length, 3);
  assert.equal(h.data.bestSellers.length, 8);
  assert.ok(h.data.topSellers.length >= 3);
  assert.equal(Object.values(h.data.categoryCounts).reduce((a, b) => a + b, 0), 60);
});

// ------------------------------------------------------------------ fixture

test('sixty products from ten sellers across eight categories, each with a real photograph on disk', () => {
  const products = fixtureProducts(NOW);
  assert.equal(products.length, 60);
  assert.equal(fixtureSellers().filter((s) => s.kind === 'maker').length, 10);
  assert.equal(new Set(products.map((p) => p.category)).size, 8);
  assert.equal(new Set(products.map((p) => p.slug)).size, 60, 'slugs are unique');
  const pub = fileURLToPath(new URL('../public', import.meta.url));
  for (const p of products) {
    assert.ok(p.images.length >= 1, `${p.slug} has a photograph`);
    for (const i of p.images) assert.ok(existsSync(`${pub}${i.src}`), `${i.src} exists`);
    assert.ok(p.variants.length >= 1 && p.tiers.length >= 1, `${p.slug} has variants and tiers`);
    assert.ok(fixtureSellers().some((s) => s.slug === p.seller.slug));
  }
  for (const e of Object.values(EDITORIAL)) assert.ok(existsSync(`${pub}${e.src}`), `${e.src} exists`);
  let bytes = 0;
  for (const list of Object.values(PHOTOS)) for (const ph of list) bytes += statSync(`${pub}${ph.src}`).size;
  assert.ok(bytes < 15 * 1024 * 1024, 'photographs stay under 15 MB');
});

test('fixture prices land on whole rupees once GST is added', () => {
  for (const p of fixtureProducts(NOW)) {
    for (const t of p.tiers) assert.equal(withGst(t.unitPricePaise, p.gstRateBp) % 100, 0, `${p.slug} at ${t.minQty}`);
  }
  assert.equal(withGst(taxableFor(14_900_00, 1800), 1800), 14_900_00);
});

test('demo orders are priced by the same arithmetic as the basket', () => {
  for (const kind of ['school', 'parent']) {
    const orders = fixtureOrders(kind, NOW);
    assert.equal(orders.length, 2);
    for (const o of orders) {
      assert.equal(o.totalPaise, o.parts.reduce((n, p) => n + p.totalPaise, 0) + o.feePaise + o.feeGstPaise);
      for (const part of o.parts) assert.equal(part.totalPaise, part.taxablePaise + part.gstPaise + part.deliveryPaise);
    }
  }
});

// ----------------------------------------------------------------- delivery

test('delivery is estimated from how much of the PIN two places share', () => {
  const near = estimateDelivery('560058', '560066', 2, NOW);
  const region = estimateDelivery('560058', '570026', 2, NOW);
  const far = estimateDelivery('133001', '560066', 2, NOW);
  assert.equal(near.kind === 'ok' && near.zone, 'local');
  assert.equal(region.kind === 'ok' && region.zone, 'regional');
  assert.equal(far.kind === 'ok' && far.zone, 'national');
  assert.ok(far.kind === 'ok' && near.kind === 'ok' && far.maxDays > near.maxDays);
  assert.deepEqual(estimateDelivery('560058', '012345', 2, NOW), { kind: 'invalid' });
  assert.deepEqual(estimateDelivery('560058', '5600', 2, NOW), { kind: 'invalid' });
  assert.equal(estimateText({ kind: 'invalid' }), 'Enter a six-digit PIN code');
});
