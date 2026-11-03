import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * The basket's arithmetic (S4-PUB-30): GST per line rounded half up to the
 * paisa (ADR-0015), bulk tiers, the quote threshold, delivery per seller, and
 * a stored basket that is not trusted.
 */
const cart = await import('../dist-test/cart.js');

const TIERS = [
  { minQty: 25, unitPricePaise: 90_00 },
  { minQty: 1, unitPricePaise: 100_00 },
  { minQty: 10, unitPricePaise: 95_00 },
];
const item = { tiers: TIERS, gstRateBp: 1800, quoteAboveQty: 40 };

const line = (over = {}) => ({
  slug: 'microscope',
  variantId: 'microscope-1',
  variantLabel: null,
  name: 'Microscope',
  image: { src: '/demo/microscope.jpg', alt: '' },
  sellerSlug: 'vigyan-scientific',
  sellerName: 'Vigyan Scientific',
  tiers: TIERS,
  gstRateBp: 1800,
  quoteAboveQty: 40,
  minOrderQty: 1,
  maxQty: 100,
  ...over,
});

test('GST rounds half up to the paisa, and nothing on zero', () => {
  assert.equal(cart.gstOf(10_000, 1800), 1_800);
  // 18% of 25 paise is 4.5: half rounds up.
  assert.equal(cart.gstOf(25, 1800), 5);
  // 18% of 24 paise is 4.32: down.
  assert.equal(cart.gstOf(24, 1800), 4);
  assert.equal(cart.gstOf(0, 1800), 0);
  assert.equal(cart.gstOf(10_000, 0), 0);
  assert.equal(cart.gstOf(-100, 1800), 0);
  assert.equal(cart.withGst(12_627, 1800), 14_900);
});

test('a quantity falls in the largest tier it reaches, whatever order the tiers come in', () => {
  assert.equal(cart.tierFor(TIERS, 1).unitPricePaise, 100_00);
  assert.equal(cart.tierFor(TIERS, 9).unitPricePaise, 100_00);
  assert.equal(cart.tierFor(TIERS, 10).unitPricePaise, 95_00);
  assert.equal(cart.tierFor(TIERS, 24).unitPricePaise, 95_00);
  assert.equal(cart.tierFor(TIERS, 25).unitPricePaise, 90_00);
  assert.equal(cart.tierFor(TIERS, 5000).unitPricePaise, 90_00);
  assert.throws(() => cart.tierFor([], 1), /no price tier/);
});

test('the next tier says how many more units reach it, and nothing at the top', () => {
  assert.deepEqual(cart.nextTier(TIERS, 7), { tier: { minQty: 10, unitPricePaise: 95_00 }, more: 3 });
  assert.equal(cart.nextTier(TIERS, 25), null);
  assert.equal(cart.tierSavingPct(TIERS, { minQty: 25, unitPricePaise: 90_00 }), 10);
  assert.equal(cart.tierSavingPct(TIERS, { minQty: 1, unitPricePaise: 100_00 }), 0);
});

test('a line is priced at its tier with GST on the line, and shows what bulk saved', () => {
  const m = cart.lineMoney(item, 12);
  assert.equal(m.unitPricePaise, 95_00);
  assert.equal(m.taxablePaise, 1_140_00);
  assert.equal(m.gstPaise, 205_20);
  assert.equal(m.totalPaise, 1_345_20);
  // At the single-unit price: 1200 + 216 GST = 1416.
  assert.equal(m.savedPaise, 1_416_00 - 1_345_20);
  assert.equal(m.tierMinQty, 10);
  assert.equal(m.needsQuote, false);
});

test('over the quote threshold a line needs a quote; at it, it does not', () => {
  assert.equal(cart.lineMoney(item, 40).needsQuote, false);
  assert.equal(cart.lineMoney(item, 41).needsQuote, true);
  assert.equal(cart.lineMoney({ ...item, quoteAboveQty: null }, 10_000).needsQuote, false);
});

test('a quantity must be a whole number of at least one', () => {
  assert.throws(() => cart.lineMoney(item, 0), RangeError);
  assert.throws(() => cart.lineMoney(item, 1.5), RangeError);
  assert.throws(() => cart.lineMoney(item, Number.NaN), RangeError);
});

test('adding the same variant twice adds to its line; quantities stay within the minimum and the stock', () => {
  let c = cart.addLine([], line(), 3);
  c = cart.addLine(c, line(), 2);
  assert.equal(c.length, 1);
  assert.equal(c[0].qty, 5);
  c = cart.addLine(c, line({ variantId: 'microscope-2' }), 1);
  assert.equal(c.length, 2);
  assert.equal(c[0].variantId, 'microscope-2', 'a new line goes to the top');
  c = cart.setQty(c, 'microscope:microscope-1', 1_000);
  assert.equal(c.find((l) => l.variantId === 'microscope-1').qty, 100, 'clamped to stock');
  c = cart.setQty(c, 'microscope:microscope-1', -4);
  assert.equal(c.find((l) => l.variantId === 'microscope-1').qty, 1, 'clamped to the minimum');
  assert.equal(cart.clampQty(Number.NaN, { minOrderQty: 6, maxQty: 50 }), 6);
  c = cart.removeLine(c, 'microscope:microscope-2');
  assert.equal(c.length, 1);
  assert.equal(cart.itemCount(c), 1);
});

test('totals split by seller, each with its own delivery until it reaches the free threshold', () => {
  const small = line({ sellerSlug: 'kagaz', sellerName: 'Kagaz', tiers: [{ minQty: 1, unitPricePaise: 100_00 }], gstRateBp: 1200, quoteAboveQty: null, qty: 2, key: 'a:1' });
  const big = { ...line(), qty: 12, key: 'microscope:microscope-1' };
  const t = cart.cartTotals([small, big]);
  assert.equal(t.shares.length, 2);
  const kagaz = t.shares.find((s) => s.sellerSlug === 'kagaz');
  const vigyan = t.shares.find((s) => s.sellerSlug === 'vigyan-scientific');
  // 2 x 100 + 12% = 224, under 999: delivery 149.
  assert.equal(kagaz.deliveryPaise, 149_00);
  assert.equal(kagaz.totalPaise, 224_00 + 149_00);
  // 1345.20 is over 999: free.
  assert.equal(vigyan.deliveryPaise, 0);
  assert.equal(t.totalPaise, 224_00 + 149_00 + 1_345_20);
  assert.equal(t.gstPaise, 24_00 + 205_20);
  assert.equal(t.items, 14);
  assert.equal(t.needsQuote, false);
  assert.equal(cart.cartTotals([{ ...big, qty: 41 }]).needsQuote, true);
  assert.equal(cart.cartTotals([]).totalPaise, 0);
});

test('a stored basket is parsed, and anything this site did not write is dropped', () => {
  const good = { ...line(), key: 'microscope:microscope-1', qty: 2 };
  assert.deepEqual(cart.parseStoredCart(JSON.stringify([good])), [good]);
  assert.deepEqual(cart.parseStoredCart(null), []);
  assert.deepEqual(cart.parseStoredCart('not json'), []);
  assert.deepEqual(cart.parseStoredCart('{"a":1}'), []);
  assert.deepEqual(cart.parseStoredCart(JSON.stringify([{ ...good, qty: -1 }])), []);
  assert.deepEqual(cart.parseStoredCart(JSON.stringify([{ ...good, tiers: [] }])), []);
  assert.deepEqual(cart.parseStoredCart(JSON.stringify([{ ...good, tiers: [{ minQty: 1, unitPricePaise: 'free' }] }])), []);
});

test('rupees read the Indian way: lakh grouping, paise only when there are any', () => {
  assert.equal(cart.formatINR(1_79_560_10), '₹1,79,560.10');
  assert.equal(cart.formatINR(14_900_00), '₹14,900');
  assert.equal(cart.formatINR(Number.NaN), '—');
  assert.equal(cart.gstLabel(1800), '18%');
});

// ---------------------------------------------- the buyer-facing price rules

const { fixtureProducts } = await import('../dist-test/fixtures/index.js');
const NOW = Date.parse('2026-11-03T06:00:00.000Z');

test('twelve microscopes at the ₹13,900 tier are exactly ₹1,66,800: the shown unit price times the quantity', () => {
  const microscope = fixtureProducts(NOW).find((p) => p.slug === 'microscope');
  const m = cart.lineMoney({ ...microscope, quoteAboveQty: microscope.quoteAboveQty }, 12);
  assert.equal(cart.withGst(m.unitPricePaise, microscope.gstRateBp), 13_900_00);
  assert.equal(m.totalPaise, 1_66_800_00);
  assert.equal(cart.formatINR(m.totalPaise), '₹1,66,800');
  assert.equal(m.taxablePaise + m.gstPaise, m.totalPaise);
  // Bulk savings: (₹14,900 − ₹13,900) × 12.
  assert.equal(m.savedPaise, 12_000_00);
});

test('for every product, tier and quantity, taxable + GST is exactly the line total, and the total is unit × quantity', () => {
  for (const p of fixtureProducts(NOW)) {
    for (const qty of [1, 2, 3, 7, 10, 12, 25, 40, 99, 100, 101, 250, 999]) {
      if (qty < p.minOrderQty) continue;
      const m = cart.lineMoney(p, qty);
      const unitIncl = cart.withGst(m.unitPricePaise, p.gstRateBp);
      assert.equal(m.totalPaise, unitIncl * qty, `${p.slug} × ${qty}`);
      assert.equal(m.taxablePaise + m.gstPaise, m.totalPaise, `${p.slug} × ${qty} adds up`);
      assert.ok(m.gstPaise >= 0 && m.taxablePaise >= 0);
      assert.equal(m.totalPaise % 100, 0, `${p.slug} × ${qty} is whole rupees`);
    }
  }
});

test('an inclusive total splits into taxable and GST that add back to it, half up', () => {
  assert.deepEqual(cart.splitInclusive(1_66_800_00, 1800), { taxablePaise: 1_41_355_93, gstPaise: 25_444_07 });
  assert.deepEqual(cart.splitInclusive(11_800, 1800), { taxablePaise: 10_000, gstPaise: 1_800 });
  assert.deepEqual(cart.splitInclusive(5_000, 0), { taxablePaise: 5_000, gstPaise: 0 });
  for (const t of [1, 99, 12_345, 7_08_006]) for (const r of [0, 500, 1200, 1800, 2800]) {
    const s = cart.splitInclusive(t, r);
    assert.equal(s.taxablePaise + s.gstPaise, t);
  }
});
