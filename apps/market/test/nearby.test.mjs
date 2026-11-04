import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Buying near you (S4-PUB-32, ADR-0031): distance, the location cookie, print
 * prices, a shop's own offer, collecting from the shop, and the ceiling on cash.
 */
const geo = await import('../dist-test/geo.js');
const places = await import('../dist-test/places.js');
const print = await import('../dist-test/print.js');
const cart = await import('../dist-test/cart.js');
const api = await import('../dist-test/market-api.js');
const bff = await import('../dist-test/bff.js');
const session = await import('../dist-test/auth/session.js');
const fixtures = await import('../dist-test/fixtures/index.js');
const { demoStore } = await import('../dist-test/demo-store.js');

const NOW = Date.UTC(2026, 10, 4, 6, 30); // Wednesday, noon in India.
const WHITEFIELD = { lat: 12.9698, lng: 77.75, label: 'Whitefield, Bengaluru', pin: '560066', source: 'search' };
const demo = { demo: true, now: NOW };

// ------------------------------------------------------------------- geo

test('distance is right against known cities, and reads the way a buyer says it', () => {
  const chennai = { lat: 13.0827, lng: 80.2707 };
  const bengaluru = { lat: 12.9716, lng: 77.5946 };
  const km = geo.haversineKm(bengaluru, chennai);
  assert.ok(km > 285 && km < 295, `Bengaluru to Chennai was ${km}`);
  assert.equal(geo.haversineKm(bengaluru, bengaluru), 0);
  assert.equal(geo.formatKm(0.44), '450 m');
  assert.equal(geo.formatKm(0.01), '50 m');
  assert.equal(geo.formatKm(2.44), '2.4 km');
  assert.equal(geo.formatKm(38.4), '38 km');
  assert.equal(geo.formatKm(1840), '1,840 km');
});

test('the location cookie is coarse, and a forged or foreign one is ignored', () => {
  const round = geo.decodeLocation(geo.encodeLocation({ lat: 12.969812, lng: 77.750049, label: 'Whitefield', pin: '560066', source: 'gps' }));
  assert.equal(round.lat, 12.97, 'rounded to about 100 m');
  assert.equal(round.lng, 77.75);
  assert.equal(geo.decodeLocation('not-base64-json'), null);
  assert.equal(geo.decodeLocation(undefined), null);
  assert.equal(geo.decodeLocation(geo.encodeLocation({ lat: 51.5, lng: -0.12, label: 'London', pin: null, source: 'gps' })), null);
  const badPin = geo.decodeLocation(Buffer.from(JSON.stringify({ a: 12.97, o: 77.75, l: 'x', p: '<script>', s: 'gps' })).toString('base64url'));
  assert.equal(badPin.pin, null);
});

test('a shop is open by Indian time, whatever timezone the server runs in', () => {
  const hours = { opens: 9 * 60, closes: 21 * 60, closedOn: 0 };
  assert.equal(geo.isOpen(hours, NOW), true);
  assert.equal(geo.isOpen(hours, Date.UTC(2026, 10, 4, 2, 0)), false, '7:30am IST is before opening');
  assert.equal(geo.isOpen(hours, Date.UTC(2026, 10, 8, 6, 30)), false, 'closed on Sunday');
  assert.equal(geo.hoursText(hours, NOW), 'Open till 9pm');
  assert.equal(geo.hoursText(hours, Date.UTC(2026, 10, 4, 2, 0)), 'Opens at 9am');
  assert.equal(geo.hoursText(hours, Date.UTC(2026, 10, 7, 16, 0)), 'Opens Monday at 9am', 'Saturday night, closed Sunday');
});

test('places: a PIN, a name, or nothing; a GPS fix far from anywhere known stays unnamed', () => {
  assert.equal(places.searchPlaces('560066')[0].name, 'Whitefield');
  assert.equal(places.searchPlaces('white')[0].pin, '560066');
  assert.deepEqual(places.searchPlaces('zzzz'), []);
  assert.deepEqual(places.searchPlaces('   '), []);
  assert.equal(places.nearestPlace({ lat: 12.97, lng: 77.75 }).name, 'Whitefield');
  assert.equal(places.nearestPlace({ lat: 24.5, lng: 92.0 }), null);
});

test('setting a location: bad input is refused, a real one sets the cookie, and it can be forgotten', () => {
  assert.equal(bff.setLocation({}).status, 422);
  assert.equal(bff.setLocation({ lat: 'x', lng: 1 }).status, 422);
  assert.equal(bff.setLocation({ lat: 51.5, lng: -0.1 }).body.error, 'outside-india');
  assert.equal(bff.setLocation({ pin: '999999' }).status, 404);
  const set = bff.setLocation({ pin: '560066' });
  assert.equal(set.status, 200);
  assert.equal(set.cookies[0].options.httpOnly, true);
  assert.equal(geo.decodeLocation(set.cookies[0].value).label, 'Whitefield, Bengaluru');
  const gps = bff.setLocation({ lat: 24.5, lng: 92.0 });
  assert.equal(geo.decodeLocation(gps.cookies[0].value).label, 'Your location');
  assert.equal(bff.setLocation({ clear: true }).cookies[0].options.maxAge, 0);
});

// ----------------------------------------------------------------- print

const RATES = { bwPaise: 100, colourPaise: 800, bwDoublePaise: 75, colourDoublePaise: 700, legalExtraPct: 25, a3ExtraPct: 100, staplePaise: 500, spiralPaise: 3000, softPaise: 6000, readyMinutes: 20 };
const JOB = { pages: 24, colour: 'bw', sides: 'double', paper: 'a4', binding: 'spiral' };

test('a print job is priced from the shop’s rates, per copy, in whole rupees', () => {
  const q = print.printQuote(JOB, RATES);
  assert.equal(q.sheets, 12);
  assert.equal(q.perCopyPaise, 24 * 75 + 3000);
  assert.equal(print.printQuote({ ...JOB, binding: 'none', sides: 'single' }, RATES).perCopyPaise, 2400);
  assert.equal(print.printQuote({ ...JOB, binding: 'none', sides: 'single', paper: 'a3' }, RATES).perCopyPaise, 4800);
  assert.equal(print.printQuote({ ...JOB, pages: 3, binding: 'none', sides: 'double' }, RATES).perCopyPaise, 300, '₹2.25 rounds up to the rupee');
  assert.equal(print.printQuote({ ...JOB, pages: 3, sides: 'double' }, RATES).sheets, 2);
});

const DOC = { kind: 'document', pages: 10, colour: 'bw', sides: 'single', paper: 'a4', binding: 'none' };
const IMG = { kind: 'image', size: 'passport', widthMm: 35, heightMm: 45, colour: 'colour', finish: 'plain', fit: 'fill' };
const IMAGE_RATES = { ...RATES, imagePaise: { passport: 1000, r4x6: 2000, r5x7: 3500, a5: 4000, a4: 6000, a3: 12000 }, imageBwPct: 50, glossyExtraPct: 50 };

test('a list of pages is read as a person writes it, and written back the same way', () => {
  assert.deepEqual(print.parsePageRange('1-3, 8,11 - 12', 24), { ok: true, pages: [1, 2, 3, 8, 11, 12] });
  assert.deepEqual(print.parsePageRange('5, 3, 3, 1–2').pages, [1, 2, 3, 5], 'sorted, once each, and an en dash counts');
  assert.equal(print.formatPageRange([8, 1, 2, 3, 3, 11, 12]), '1-3, 8, 11-12');
  assert.equal(print.formatPageRange([]), '');
  for (const bad of ['', ' , ', 'abc', '0', '5-2', '1-', '-3', '1-2-3', '1.5']) assert.equal(print.parsePageRange(bad, 24).ok, false, bad);
  assert.match(print.parsePageRange('20-30', 24).reason, /24 pages, so 30 is past the end/);
  assert.equal(print.parsePageRange('1-99999').ok, false, 'never expands past the most a job can hold');
  assert.equal(print.parsePageRange('1,'.repeat(300)).ok, false);
});

test('a job’s page count must be the count of the pages it names', () => {
  const six = { ...DOC, pages: 6, pageRange: '1-5, 8', totalPages: 24 };
  assert.equal(print.validPrintOptions(six), true);
  assert.equal(print.validPrintOptions({ ...six, pages: 1 }), false);
  assert.equal(print.validPrintOptions({ ...six, pageRange: 'abc' }), false);
  assert.equal(print.validPrintOptions({ ...six, pageRange: 8 }), false);
  assert.equal(print.validPrintOptions({ ...six, totalPages: 7 }), false, 'page 8 of a 7 page file');
  assert.equal(print.validPrintOptions({ ...DOC, pages: 3, totalPages: 24 }), false, 'all of a 24 page file is not 3 pages');
  assert.equal(print.validPrintOptions({ ...DOC, pages: 24, totalPages: 24 }), true);
  assert.equal(print.validPrintOptions({ ...DOC, kind: 'parcel' }), false);
  assert.equal(print.printLabel(six), 'Pages 1-5, 8 · 6 pages · Black & white · One side · A4');
});

test('one side and colour are priced per side, at the shop’s own rates', () => {
  assert.equal(print.printQuote({ ...DOC, sides: 'single' }, RATES).perCopyPaise, 1000);
  assert.equal(print.printQuote({ ...DOC, sides: 'single' }, RATES).sheets, 10);
  assert.equal(print.printQuote({ ...DOC, colour: 'colour' }, RATES).perCopyPaise, 8000);
  assert.equal(print.quoteJob({ ...DOC, colour: 'colour' }, { ...RATES, noColour: true }), null, 'never quietly printed in black');
  assert.equal(print.cannotPrint({ ...DOC, colour: 'colour' }, { ...RATES, noColour: true }), 'No colour printing');
  assert.equal(print.quoteJob(DOC, { ...RATES, noColour: true }).perCopyPaise, 1000);
});

test('a picture is priced by its size, in whole rupees, and its own size by the next size up', () => {
  assert.equal(print.quoteJob(IMG, IMAGE_RATES).perCopyPaise, 1000);
  assert.equal(print.quoteJob({ ...IMG, colour: 'bw' }, IMAGE_RATES).perCopyPaise, 500);
  assert.equal(print.quoteJob({ ...IMG, finish: 'glossy' }, IMAGE_RATES).perCopyPaise, 1500);
  assert.equal(print.quoteJob({ ...IMG, finish: 'glossy' }, { ...IMAGE_RATES, imagePaise: { ...IMAGE_RATES.imagePaise, passport: 1050 } }).perCopyPaise, 1600, '₹15.75 rounds up');
  assert.equal(print.imageBand(35, 45), 'passport');
  assert.equal(print.imageBand(45, 35), 'passport', 'either way round');
  assert.equal(print.imageBand(36, 45), 'r4x6', 'a millimetre over goes to the next size');
  assert.equal(print.imageBand(297, 420), 'a3');
  assert.equal(print.imageBand(298, 420), null);
  const own = { ...IMG, size: null, widthMm: 120, heightMm: 170 };
  assert.equal(print.validPrintOptions(own), true);
  assert.equal(print.quoteJob(own, IMAGE_RATES).perCopyPaise, 3500);
  assert.equal(print.quoteJob({ ...IMG, finish: 'glossy' }, { ...IMAGE_RATES, glossyExtraPct: null }), null);
  assert.equal(print.quoteJob(IMG, RATES), null, 'a shop with no picture rates');
  assert.equal(print.printLabel(IMG), 'Passport · 3.5 × 4.5 cm · Colour · Plain paper · Fill');
});

test('a picture’s size is checked: a name means that size, and a print fits on A3', () => {
  assert.equal(print.validPrintOptions({ ...IMG, widthMm: 45, heightMm: 35 }), true, 'turned sideways');
  assert.equal(print.validPrintOptions({ ...IMG, widthMm: 297, heightMm: 420 }), false, 'A3 priced as a passport photo');
  assert.equal(print.validPrintOptions({ ...IMG, size: 'poster' }), false);
  for (const [w, h] of [[19, 50], [300, 300], [297, 421], [0, 100], [50.5, 100], ['50', 100]]) assert.equal(print.validPrintOptions({ ...IMG, size: null, widthMm: w, heightMm: h }), false, `${w} x ${h}`);
  assert.equal(print.validPrintOptions({ ...IMG, finish: 'canvas' }), false);
  assert.equal(print.validPrintOptions({ ...IMG, fit: 'stretch' }), false);
});

test('how sharp a picture prints, whichever way round', () => {
  assert.equal(print.imageDpi(1200, 1800, 102, 152), 299);
  assert.equal(print.imageDpi(1800, 1200, 102, 152), 299);
  assert.ok(print.imageDpi(600, 800, 210, 297) < print.SOFT_DPI);
});

test('print options and file names are checked, and a PDF’s pages are counted without trusting them', () => {
  assert.equal(print.validPrintOptions(JOB), true);
  for (const bad of [null, {}, { ...JOB, pages: 0 }, { ...JOB, pages: 1.5 }, { ...JOB, pages: 2001 }, { ...JOB, colour: 'gold' }, { ...JOB, binding: '' }]) assert.equal(print.validPrintOptions(bad), false);
  assert.equal(print.safeFileName('C:\\Users\\me\\notes <b>1</b>.pdf').includes('<'), false);
  assert.equal(print.safeFileName('../../etc/passwd'), 'passwd');
  assert.equal(print.safeFileName(42), '');
  assert.equal(print.countPdfPages('<</Type /Pages>> <</Type /Page>> <</Type/Page>>'), 2);
  assert.equal(print.countPdfPages('compressed, no visible objects'), 0);
});

test('a counter price holds to the paisa, and its GST is carved from inside it', () => {
  const line = { tiers: [{ minQty: 1, unitPricePaise: 4068 }], gstRateBp: 1800, quoteAboveQty: null, inclUnitPaise: 4800 };
  const m = cart.lineMoney(line, 3);
  assert.equal(m.totalPaise, 14400);
  assert.equal(m.taxablePaise + m.gstPaise, 14400);
  assert.equal(m.savedPaise, 0);
});

// ------------------------------------------------------------------ cart

const line = (over = {}) => ({ slug: 'a', variantId: 'v', variantLabel: null, name: 'A', image: { src: '', alt: '' }, sellerSlug: 's1', sellerName: 'S1', tiers: [{ minQty: 1, unitPricePaise: 10000 }], gstRateBp: 1800, quoteAboveQty: null, minOrderQty: 1, maxQty: 50, ...over });

test('the same product from two shops is two lines; collecting drops the delivery charge', () => {
  let c = cart.addLine([], line({ fromShop: true }), 1);
  c = cart.addLine(c, line({ fromShop: true, sellerSlug: 's2', sellerName: 'S2' }), 1);
  c = cart.addLine(c, line({ fromShop: true }), 1);
  assert.equal(c.length, 2);
  assert.equal(c.find((l) => l.sellerSlug === 's1').qty, 2);
  const delivered = cart.cartTotals(c);
  const collected = cart.cartTotals(c, { s1: 'pickup', s2: 'pickup' });
  assert.ok(delivered.deliveryPaise > 0);
  assert.equal(collected.deliveryPaise, 0);
  assert.equal(cart.cartTotals(c, { s1: 'pickup' }).shares.find((s) => s.sellerSlug === 's2').deliveryPaise > 0, true, 'one seller’s choice is not another’s');
});

test('the buyer’s fee: floored, on goods with GST and before delivery, GST on top', () => {
  const terms = { rateBp: 500, gstRateBp: 1800 };
  assert.deepEqual(cart.feeOf(100000, terms), { feePaise: 5000, feeGstPaise: 900 }, '₹1,000 of goods costs ₹1,059');
  assert.deepEqual(cart.feeOf(1999, terms), { feePaise: 99, feeGstPaise: 18 }, 'floored, then half up');
  assert.deepEqual(cart.feeOf(100000, null), { feePaise: 0, feeGstPaise: 0 });
  assert.equal(cart.feeLabel({ rateBp: 250 }), '2.5%');
});

test('the cart adds the fee per seller, leaves delivery out of it, and counts it towards the cash limit', () => {
  const terms = { rateBp: 500, gstRateBp: 1800 };
  const line = (seller, unit, qty = 1) => ({ key: `${seller}-${unit}`, slug: 'a', variantId: `${seller}-${unit}`, name: 'A', image: { src: '', alt: '' }, sellerSlug: seller, sellerName: seller, tiers: [{ minQty: 1, unitPricePaise: unit }], gstRateBp: 0, quoteAboveQty: null, minOrderQty: 1, maxQty: 99, qty });
  const free = cart.cartTotals([line('s1', 1999), line('s2', 1999)], { s1: 'pickup', s2: 'pickup' });
  const fee = cart.cartTotals([line('s1', 1999), line('s2', 1999)], { s1: 'pickup', s2: 'pickup' }, terms);
  assert.equal(fee.feePaise, 99 * 2, 'each seller’s part floored on its own');
  assert.equal(fee.feeGstPaise, 18 * 2);
  assert.equal(fee.totalPaise, free.totalPaise + 234);
  const delivered = cart.cartTotals([line('s1', 1999)], {}, terms);
  assert.ok(delivered.deliveryPaise > 0 || cart.LIVE_ORDERS);
  assert.equal(delivered.feePaise, 99, 'delivery is not in the base');
  const limit = cart.COD_LIMIT_PAISE;
  const share = (goods) => ({ shares: [{ taxablePaise: goods, gstPaise: 0, totalPaise: goods }] });
  assert.equal(cart.cashAllowed(share(limit), null), true);
  assert.equal(cart.cashAllowed(share(limit), terms), false, 'at the limit before the fee is over it with the fee');
  assert.equal(cart.cashAllowed(share(limit - 300000), terms), true);
});

test('cash has a ceiling per seller, at the limit and just over it', () => {
  assert.ok(cart.COD_LIMIT_PAISE < 2_00_000_00, 'always under the ₹2 lakh the law bars');
  assert.equal(cart.cashAllowed({ shares: [{ totalPaise: cart.COD_LIMIT_PAISE }] }), true);
  assert.equal(cart.cashAllowed({ shares: [{ totalPaise: cart.COD_LIMIT_PAISE + 1 }, { totalPaise: 1 }] }), false);
});

// ----------------------------------------------------------------- shops

test('with no location there are no distances; with one, shops come nearest first', async () => {
  const none = await api.listShops(api.EMPTY_SHOP_QUERY, demo);
  assert.ok(none.data.items.every((s) => s.km === null));
  const near = await api.listShops(api.EMPTY_SHOP_QUERY, { ...demo, near: WHITEFIELD });
  const kms = near.data.pins.map((s) => s.km);
  assert.deepEqual(kms, [...kms].sort((a, b) => a - b));
  assert.ok(kms[0] < 3, `the nearest was ${kms[0]} km`);
  assert.ok(near.data.pages > 1, 'the list pages');
  assert.equal(near.data.items.length, api.SHOP_PAGE_SIZE);
});

test('shop filters: type, radius, a name; a radius without a location finds nothing rather than guessing', async () => {
  const xerox = await api.listShops({ ...api.EMPTY_SHOP_QUERY, kind: 'xerox', within: 5 }, { ...demo, near: WHITEFIELD });
  assert.ok(xerox.data.total > 0);
  assert.ok(xerox.data.pins.every((s) => s.kind === 'xerox' && s.km <= 5 && s.print));
  const blind = await api.listShops({ ...api.EMPTY_SHOP_QUERY, within: 5 }, demo);
  assert.equal(blind.data.total, 0);
  const named = await api.listShops({ ...api.EMPTY_SHOP_QUERY, q: 'whitefield' }, demo);
  assert.ok(named.data.pins.every((s) => s.area === 'Whitefield' || s.name.toLowerCase().includes('whitefield')));
  assert.equal(api.parseShopQuery({ type: 'casino', within: '3', page: '-1' }).kind, null);
  assert.equal(api.parseShopQuery({ within: '3' }).within, null);
  assert.equal(api.shopsHref(api.EMPTY_SHOP_QUERY, { kind: 'xerox', within: 5 }), '/nearby?type=xerox&within=5');
});

test('every seller has delivery, collection and cash, and a place on the map', () => {
  for (const s of fixtures.fixtureSellers()) {
    assert.deepEqual(s.services, { delivery: true, pickup: true, cod: true }, s.slug);
    assert.ok(geo.inIndia(s), `${s.slug} is off the map`);
  }
  const slugs = fixtures.fixtureSellers().map((s) => s.slug);
  assert.equal(new Set(slugs).size, slugs.length, 'seller slugs are unique');
});

test('a product shows the nearest shop keeping it; the filter and the sort use it', async () => {
  const near = await api.listProducts({ ...api.EMPTY_QUERY, category: 'stationery', sort: 'nearest' }, { ...demo, near: WHITEFIELD });
  assert.ok(near.data.items[0].nearest, 'a stationer near Whitefield keeps something');
  const none = await api.listProducts({ ...api.EMPTY_QUERY, category: 'stationery' }, demo);
  assert.ok(none.data.items.every((p) => p.nearest === null), 'no location, no distance');
  const within = await api.listProducts({ ...api.EMPTY_QUERY, within: 2 }, { ...demo, near: WHITEFIELD });
  assert.ok(within.data.items.every((p) => p.nearest && p.nearest.km <= 2));
  const lab = await api.getProduct('microscope', { ...demo, near: WHITEFIELD });
  assert.equal(lab.data.shopCount, 0, 'a stationer does not stock a school-only microscope');
});

// ---------------------------------------------------------------- orders

const shopper = async () => {
  const r = bff.demoSignIn({ as: 'shopper' }, { demo: true });
  const refresh = r.cookies.find((c) => c.name === session.COOKIE.refresh).value;
  return { refresh, access: refresh };
};
const key = () => `k${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`.slice(0, 24);
const base = () => ({ contactName: 'Priya Nair', contactPhone: '9886045678', address: '', pincode: '', payment: 'cod', methods: {}, idempotencyKey: key() });

async function orderOf(res, s) {
  const list = await demoStore().get(s.refresh, res.body.id);
  return list;
}

test('anyone can order without a school; collecting needs no address, delivering does', async () => {
  const s = await shopper();
  const shop = (await api.listProducts({ ...api.EMPTY_QUERY, category: 'stationery', within: 25 }, { ...demo, near: WHITEFIELD })).data.items.find((p) => p.quick && p.nearest);
  const lines = [{ slug: shop.slug, variantId: shop.quick.variantId, qty: 1, sellerSlug: shop.nearest.sellerSlug }];
  const delivered = await bff.placeOrder({ ...base(), lines }, s, demo);
  assert.equal(delivered.status, 422);
  assert.ok(delivered.body.fields.address);

  const r = await bff.placeOrder({ ...base(), payment: 'upi', lines, methods: { [shop.nearest.sellerSlug]: 'pickup' } }, s, demo);
  assert.equal(r.status, 201);
  const o = await orderOf(r, s);
  const part = o.parts[0];
  assert.equal(part.fulfilment, 'pickup');
  assert.equal(part.deliveryPaise, 0);
  assert.match(part.pickup.code, /^[0-9]{6}$/);
  assert.equal(part.seller.slug, shop.nearest.sellerSlug);
  assert.equal(part.lines[0].totalPaise, cart.withGst(shop.nearest.pricePaise, shop.gstRateBp), 'the shop’s own price, not the maker’s');
});

test('a pick-up cannot be paid in cash, alone or in a basket with a delivery, whatever the page sent', async () => {
  const s = await shopper();
  const p = (await api.listProducts({ ...api.EMPTY_QUERY, category: 'stationery', within: 25 }, { ...demo, near: WHITEFIELD })).data.items.find((x) => x.quick && x.nearest);
  const seller = p.nearest.sellerSlug;
  const lines = [{ slug: p.slug, variantId: p.quick.variantId, qty: 1, sellerSlug: seller }];
  const alone = await bff.placeOrder({ ...base(), methods: { [seller]: 'pickup' }, lines }, s, demo);
  assert.equal(alone.status, 422);
  assert.equal(alone.body.fields.payment, cart.PICKUP_ONLINE_ONLY);
  const mixed = await bff.placeOrder({ ...base(), address: '42 Long Enough Street, Whitefield', pincode: '560066', methods: { [seller]: 'pickup' }, lines: [...lines, { slug: 'microscope', variantId: 'microscope-1', qty: 1 }] }, s, demo);
  assert.equal(mixed.status, 422);
  assert.equal(mixed.body.fields.payment, cart.PICKUP_ONLINE_ONLY);
  const delivered = await bff.placeOrder({ ...base(), address: '42 Long Enough Street, Whitefield', pincode: '560066', lines }, s, demo);
  assert.equal(delivered.status, 201, 'cash on delivery still works');
  const part = (await orderOf(delivered, s)).parts[0];
  assert.equal(part.cash, true);
  assert.equal(part.escrowState, 'cash', 'nothing is held for cash, and no page may say it is');
});

test('paid online and collected, the money is held; a shop cannot be named for what it does not keep', async () => {
  const s = await shopper();
  const p = (await api.listProducts({ ...api.EMPTY_QUERY, category: 'stationery', within: 25 }, { ...demo, near: WHITEFIELD })).data.items.find((x) => x.quick && x.nearest);
  const seller = p.nearest.sellerSlug;
  const paid = await bff.placeOrder({ ...base(), payment: 'upi', methods: { [seller]: 'pickup' }, lines: [{ slug: p.slug, variantId: p.quick.variantId, qty: 1, sellerSlug: seller }] }, s, demo);
  const o = await orderOf(paid, s);
  assert.equal(o.parts[0].escrowState, 'held');
  assert.equal(o.parts[0].cash, false);

  const shops = fixtures.fixtureSellers().filter((x) => x.kind === 'sports');
  const wrong = await bff.placeOrder({ ...base(), payment: 'upi', methods: { [shops[0].slug]: 'pickup' }, lines: [{ slug: 'microscope', variantId: 'microscope-1', qty: 1, sellerSlug: shops[0].slug }] }, s, demo);
  assert.equal(wrong.status, 403);
  const unknown = await bff.placeOrder({ ...base(), payment: 'upi', methods: { nobody: 'pickup' }, lines: [{ slug: 'microscope', variantId: 'microscope-1', qty: 1, sellerSlug: 'nobody' }] }, s, demo);
  assert.equal(unknown.status, 403);
});

test('cash over the ceiling is refused by the server, whatever the page sent', async () => {
  const s = await shopper();
  const r = await bff.placeOrder({ ...base(), address: '42 Long Enough Street, Whitefield', pincode: '560066', lines: [{ slug: 'microscope', variantId: 'microscope-1', qty: 5 }] }, s, demo);
  assert.equal(r.status, 422);
  assert.match(r.body.fields.payment, /Cash is available up to/);
  assert.equal(demoStore().byKey(s.refresh, 'none'), null);
});

test('a print job’s price comes from the server’s rates, not the cart, and needs a shop that prints', async () => {
  const s = await shopper();
  const shop = fixtures.fixtureSellers().find((x) => x.kind === 'xerox');
  const line2 = { slug: 'print', variantId: 'job-1', qty: 2, sellerSlug: shop.slug, print: JOB, fileName: '../notes<b>.pdf', unitPricePaise: 1 };
  const r = await bff.placeOrder({ ...base(), payment: 'upi', methods: { [shop.slug]: 'pickup' }, lines: [line2] }, s, demo);
  assert.equal(r.status, 201);
  const o = await orderOf(r, s);
  assert.equal(o.parts[0].lines[0].totalPaise, print.printQuote(JOB, shop.print).perCopyPaise * 2);
  assert.equal(o.parts[0].lines[0].description.includes('<'), false);
  assert.equal(o.parts[0].lines[0].taxablePaise + o.parts[0].lines[0].gstPaise, o.parts[0].lines[0].totalPaise);

  const uniforms = fixtures.fixtureSellers().find((x) => x.kind === 'uniforms');
  const refused = await bff.placeOrder({ ...base(), payment: 'upi', methods: { [uniforms.slug]: 'pickup' }, lines: [{ ...line2, sellerSlug: uniforms.slug }] }, s, demo);
  assert.equal(refused.status, 403);
  const bad = await bff.placeOrder({ ...base(), payment: 'upi', methods: { [shop.slug]: 'pickup' }, lines: [{ ...line2, print: { ...JOB, pages: 0 } }] }, s, demo);
  assert.equal(bad.status, 422);
});

test('a print job cannot be paid in cash, because the shop opens the file only once it is paid', async () => {
  const s = await shopper();
  const shop = fixtures.fixtureSellers().find((x) => x.kind === 'xerox');
  const line = { slug: 'print', variantId: 'job-cash', qty: 1, sellerSlug: shop.slug, print: JOB, fileName: 'notes.pdf' };
  const r = await bff.placeOrder({ ...base(), methods: { [shop.slug]: 'pickup' }, lines: [line] }, s, demo);
  assert.equal(r.status, 422);
  assert.match(r.body.fields.payment, /paid online/);
  assert.equal(demoStore().byKey(s.refresh, 'none'), null);
});

test('the server prices the pages named, and refuses a count that does not match them', async () => {
  const s = await shopper();
  const shop = fixtures.fixtureSellers().find((x) => x.kind === 'xerox');
  const place = (job) => bff.placeOrder({ ...base(), payment: 'upi', methods: { [shop.slug]: 'pickup' }, lines: [{ slug: 'print', variantId: `job-${key()}`, qty: 1, sellerSlug: shop.slug, print: job, fileName: 'notes.pdf' }] }, s, demo);
  const six = { ...DOC, pages: 6, pageRange: '1-5, 8', totalPages: 24 };
  const ok = await place(six);
  assert.equal(ok.status, 201);
  const o = await orderOf(ok, s);
  assert.equal(o.parts[0].lines[0].totalPaise, print.printQuote(six, shop.print).perCopyPaise);
  assert.match(o.parts[0].lines[0].variantLabel, /Pages 1-5, 8/);
  assert.equal((await place({ ...six, pages: 1 })).status, 422, 'one page charged, six printed');
  assert.equal((await place({ ...six, pageRange: '1-30', pages: 30 })).status, 422, 'past the end of the file');
});

test('a colour job or glossy print is refused by a shop that cannot do it, whatever the page sent', async () => {
  const s = await shopper();
  const noColour = fixtures.fixtureSellers().find((x) => x.print?.noColour);
  const noGloss = fixtures.fixtureSellers().find((x) => x.print && x.print.glossyExtraPct === null);
  assert.ok(noColour && noGloss, 'the sample shops include both');
  const place = (shop, job) => bff.placeOrder({ ...base(), payment: 'upi', methods: { [shop.slug]: 'pickup' }, lines: [{ slug: 'print', variantId: `job-${key()}`, qty: 1, sellerSlug: shop.slug, print: job, fileName: 'x' }] }, s, demo);
  assert.equal((await place(noColour, { ...DOC, colour: 'colour' })).status, 403);
  assert.equal((await place(noColour, DOC)).status, 201, 'the same job in black and white is fine');
  assert.equal((await place(noGloss, { ...IMG, colour: 'bw', finish: 'glossy' })).status, 403);
});

test('an order carries the fee, a cash order says what each shop collects, and a changed fee asks again', async () => {
  const s = await shopper();
  const shop = (await api.listProducts({ ...api.EMPTY_QUERY, category: 'stationery', within: 25 }, { ...demo, near: WHITEFIELD })).data.items.find((p) => p.quick && p.nearest);
  const lines = [{ slug: shop.slug, variantId: shop.quick.variantId, qty: 1, sellerSlug: shop.nearest.sellerSlug }];
  const to = { address: '42 Long Enough Street, Whitefield', pincode: '560066' };
  const r = await bff.placeOrder({ ...base(), ...to, lines }, s, demo);
  assert.equal(r.status, 201);
  const o = await orderOf(r, s);
  const part = o.parts[0];
  assert.equal(part.cash, true);
  assert.equal(o.feeRateBp, 500);
  assert.deepEqual({ feePaise: part.feePaise, feeGstPaise: part.feeGstPaise }, cart.feeOf(part.taxablePaise + part.gstPaise, cart.DEMO_FEE));
  assert.equal(o.totalPaise, part.totalPaise + part.feePaise + part.feeGstPaise);

  const stale = await bff.placeOrder({ ...base(), ...to, expectedFeeBp: 150, lines }, s, demo);
  assert.equal(stale.status, 422);
  assert.match(stale.body.fields.fee, /platform fee is now 5%/);
  assert.equal((await bff.placeOrder({ ...base(), ...to, expectedFeeBp: 500, lines }, s, demo)).status, 201);
});

test('a parent still shops only their school’s store, and a shopper token only reads as a shopper', () => {
  assert.equal(session.demoKindOf(session.newDemoToken('shopper')), 'shopper');
  assert.equal(session.demoKindOf('demo.admin.aaaaaaaaaaaaaaaaaaaaaaaa'), null);
  assert.deepEqual(session.decodeWho(session.encodeWho({ name: 'P', kind: 'shopper' })), { name: 'P', kind: 'shopper' });
});

test('a shopper signs in with a real phone, a code, a name and their word that they are an adult', async () => {
  const called = [];
  const fetch = async (url, init) => { called.push([String(url), JSON.parse(init.body)]); return new Response(JSON.stringify({ accessToken: 'a', refreshToken: 'r', expiresIn: 900 }), { status: 200 }); };
  const opts = { fetch, baseUrl: 'http://api.test' };
  assert.equal((await bff.requestShopperCode({ phone: '12345' }, opts)).status, 422);
  assert.equal(called.length, 0, 'a bad number never reaches the API');
  const sent = await bff.requestShopperCode({ phone: '98450 12345' }, opts);
  assert.equal(sent.status, 200);
  assert.equal(sent.body.phone, '+919845012345');
  const good = { phone: '+919845012345', code: '123456', name: 'Priya Nair', adult: true };
  called.length = 0;
  const child = await bff.verifyShopperCode({ ...good, adult: false }, opts);
  assert.equal(child.status, 422);
  assert.equal(child.body.error, 'adult');
  for (const bad of [{ code: '12' }, { name: 'P' }, { phone: 'x' }]) assert.equal((await bff.verifyShopperCode({ ...good, ...bad }, opts)).status, 422);
  assert.equal(called.length, 0, 'nothing is spent on a refusal');
  const r = await bff.verifyShopperCode(good, opts);
  assert.equal(r.status, 200);
  assert.deepEqual(called[0][1], { phone: '+919845012345', code: '123456', fullName: 'Priya Nair', adultConfirmed: true });
});

test('a size with its own price is what the basket shows, as the checkout charges it', () => {
  const tiers = [{ minQty: 1, unitPricePaise: 50000 }, { minQty: 10, unitPricePaise: 45000 }, { minQty: 50, unitPricePaise: 40000 }];
  assert.deepEqual(cart.tiersForVariant(tiers, null), tiers, 'no price of its own: the product’s');
  const dearer = cart.tiersForVariant(tiers, 60000);
  assert.equal(dearer[0].unitPricePaise, 60000, 'from the first unit');
  assert.equal(dearer[1].unitPricePaise, 45000, 'a bulk tier still applies');
  const cheaper = cart.tiersForVariant(tiers, 42000);
  assert.deepEqual(cheaper.map((t) => t.unitPricePaise), [42000, 42000, 40000], 'a tier dearer than its own price never applies');
  const line = { tiers: dearer, gstRateBp: 500, quoteAboveQty: null };
  assert.equal(cart.lineMoney(line, 1).totalPaise, 63000);
});

test('a file goes on to the API with the buyer’s token, and a refusal comes back in its own words', async () => {
  const form = new FormData();
  form.append('file', new File(['%PDF-1.4'], 'notes.pdf'));
  const session = { access: 'tok', refresh: 'r' };
  assert.equal((await bff.uploadPrintFile(form, {}, {})).status, 401, 'signed out');
  assert.equal((await bff.uploadPrintFile(new FormData(), session, {})).status, 422, 'no file');
  let seen;
  const ok = await bff.uploadPrintFile(form, session, { baseUrl: 'http://api.test', fetch: async (url, init) => { seen = [url, init]; return new Response(JSON.stringify({ id: 'f1', pages: 3 }), { status: 201 }); } });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.pages, 3);
  assert.equal(seen[0], 'http://api.test/v1/market/print-files');
  assert.equal(seen[1].headers.authorization, 'Bearer tok');
  const said = await bff.uploadPrintFile(form, session, { fetch: async () => new Response(JSON.stringify({ message: 'That PDF could not be opened.' }), { status: 422 }) });
  assert.equal(said.body.message, 'That PDF could not be opened.');
  assert.match((await bff.uploadPrintFile(form, session, { fetch: async () => new Response('', { status: 413 }) })).body.message, /over 50 MB/);
  assert.equal((await bff.uploadPrintFile(form, session, { fetch: async () => { throw new Error('down'); } })).status, 503);
});
