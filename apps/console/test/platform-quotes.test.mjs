import test from 'node:test';
import assert from 'node:assert/strict';
import { click, failing, h, mount, settle, type } from './platform-harness.mjs';

/**
 * The quote builder (S4-PLT-36): products and their optional modules picked,
 * the price following as you pick with GST beside it, saved for a lead or a
 * school, the saved list with validity, the printed sheet in the quote's own
 * language, and the five states.
 */
const { QuoteBuilderScreen, priceOf, quoteFromDraft } = await import('../dist-test/platform/QuoteBuilderScreen.js');
const { QuotesError } = await import('../dist-test/platform/quotes.source.js');

const mod = (key, product, core, price = null) => ({
  key, name: key, product, core, everyProduct: false, permissionKeys: [], plannedKeys: [], needs: [], neededBy: [], perStudentMonthPaise: price,
});
const product = (key, price) => ({ key, name: key, modules: [], perStudentMonthPaise: price, schools: 0, students: 0, monthlyPaise: 0 });
const quote = (over = {}) => ({
  id: 'q1', number: 'Q-2026-0001', leadId: 'l1', schoolId: null, recipientName: 'Lotus Valley School', students: 400, language: 'hi',
  lines: [{ kind: 'product', key: 'school_erp', perStudentMonthPaise: 10_000 }, { kind: 'module', key: 'library', perStudentMonthPaise: 1_000 }],
  perStudentMonthPaise: 11_000, monthlyPaise: 4_400_000, monthlyGstPaise: 792_000, yearlyPaise: 52_800_000, yearlyGstPaise: 9_504_000,
  validUntil: '2026-12-02', expired: false, note: '', createdBy: 'Ops', createdAt: '2026-11-02T10:00:00.000Z', ...over,
});
const data = (over = {}) => ({
  quotes: { items: [quote(), quote({ id: 'q0', number: 'Q-2026-0000', expired: true, language: 'en' })], gstBasisPoints: 1800 },
  catalogue: {
    items: [
      mod('administrative', 'school_erp', true),
      mod('library', 'school_erp', false, 1_000),
      mod('hostel', 'school_erp', false, 2_000),
      mod('transport', 'transport', true),
    ],
    products: [],
  },
  products: {
    items: [product('school_erp', 10_000), product('lms', null), product('transport', 5_000), product('marketplace', null), product('careers', null)],
    schools: [{ schoolId: 's1', name: 'Greenwood', students: 300, byProducts: true, monthlyPaise: 0, held: [], scheduled: [] }],
    sharedModules: [],
    mrr: { currentPaise: 0, currentAnnualPaise: 0, schoolsWithProducts: 0, basis: '' },
  },
  leads: [{ id: 'l1', schoolName: 'Lotus Valley School', stage: 'demo_done' }, { id: 'l2', schoolName: 'Closed One', stage: 'lost' }],
  ...over,
});

function fake(over = {}) {
  const calls = [];
  return {
    calls,
    source: {
      load: over.load ?? (async () => data()),
      create: async (body) => (calls.push(body), quote({ id: 'q9', number: 'Q-2026-0009', language: body.language })),
    },
  };
}

test('the price: bases and add-ons per student, times students, GST at 18%', () => {
  const priced = priceOf({ products: ['school_erp', 'transport'], modules: ['library'], students: 400 }, data());
  assert.equal(priced.perStudentMonthPaise, 16_000);
  assert.equal(priced.monthlyPaise, 6_400_000);
  assert.equal(priced.monthlyGstPaise, 1_152_000);
  assert.equal(priced.yearlyPaise + priced.yearlyGstPaise, 90_624_000);
});

test('picking: modules appear for the products picked, the summary follows, and dropping a product drops its modules', async () => {
  const m = await mount(h(QuoteBuilderScreen, { source: fake().source }));
  assert.ok(m.q('[data-part="no-optional"]'));
  await click(m.q('[data-pick-product="school_erp"]'));
  assert.ok(m.q('[data-pick-module="library"]'));
  assert.equal(m.q('[data-pick-module="administrative"]'), null, 'a core module is not picked, it comes with the product');
  await click(m.q('[data-pick-module="library"]'));
  await type(m.q('[data-field="students"]'), '400');
  assert.match(m.q('[data-part="sum-per-student"]').textContent, /₹110/);
  assert.match(m.q('[data-part="sum-month"]').textContent, /₹44,000/);
  assert.match(m.q('[data-part="sum-month-gst"]').textContent, /₹7,920/);
  await click(m.q('[data-pick-product="school_erp"]'));
  assert.equal(m.q('[data-line="library"]'), null);
  await m.unmount();
});

test('saving: refused without a recipient, then sent for a lead and opened to print', async () => {
  const { source, calls } = fake();
  const m = await mount(h(QuoteBuilderScreen, { source }));
  await click(m.q('[data-pick-product="transport"]'));
  await type(m.q('[data-field="students"]'), '120');
  await click(m.q('[data-part="save-quote"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /Pick the lead or school/);
  assert.equal(calls.length, 0);
  assert.deepEqual(quoteFromDraft({ products: ['transport'], modules: [], students: '120', recipient: 'lead', recipientId: 'l1', language: 'hi', validUntil: '', note: '' }).body, {
    products: ['transport'], modules: [], students: 120, language: 'hi', leadId: 'l1',
  });
  assert.deepEqual(quoteFromDraft({ products: [], modules: [], students: '1', recipient: 'school', recipientId: 's1', language: 'en', validUntil: '', note: '' }), { problem: 'products' });
  await m.unmount();
});

test('saved quotes: validity shown, and the sheet prints in the quote’s own language', async () => {
  const m = await mount(h(QuoteBuilderScreen, { source: fake().source }));
  assert.match(m.q('[data-quote="Q-2026-0001"] [data-part="validity"]').textContent, /Valid till/);
  assert.match(m.q('[data-quote="Q-2026-0000"] [data-part="validity"]').textContent, /Expired/);
  assert.match(m.q('[data-part="quote-stats"]').textContent, /Still valid.*1/);
  await click(m.q('[data-quote="Q-2026-0001"] [data-part="print"]'));
  assert.equal(m.container.querySelector('[data-print-sheet]'), null, 'the sheet is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-print-sheet]'), 'the sheet is in a dialog');
  const sheet = m.q('[data-sheet="Q-2026-0001"]');
  assert.equal(sheet.getAttribute('lang'), 'hi');
  assert.match(sheet.textContent, /कोटेशन/);
  assert.match(sheet.textContent, /Lotus Valley School/);
  assert.match(sheet.querySelector('[data-part="sheet-year"]').textContent, /₹6,23,040/);
  await m.unmount();
});

test('the five states: loading mirrors the layout, empty when nothing is priced, error, offline, no permission', async () => {
  const loading = await mount(h(QuoteBuilderScreen, { source: fake({ load: () => new Promise(() => {}) }).source }));
  assert.ok(loading.q('[data-skeleton="quote-builder"]'));
  await loading.unmount();
  const unpriced = data();
  unpriced.products.items = unpriced.products.items.map((p) => ({ ...p, perStudentMonthPaise: null }));
  const empty = await mount(h(QuoteBuilderScreen, { source: fake({ load: async () => unpriced }).source }));
  assert.match(empty.container.textContent, /No product has a price yet/);
  await empty.unmount();
  const broken = await mount(h(QuoteBuilderScreen, { source: fake({ load: failing(QuotesError, 500) }).source }));
  assert.match(broken.container.textContent, /could not load/);
  await broken.unmount();
  const offline = await mount(h(QuoteBuilderScreen, { source: fake({ load: failing(QuotesError, 0) }).source }));
  assert.match(offline.container.textContent, /You are offline/);
  await offline.unmount();
  const refused = await mount(h(QuoteBuilderScreen, { source: fake({ load: failing(QuotesError, 403) }).source }));
  assert.match(refused.container.textContent, /Schools and plans \(platform\)/);
  await refused.unmount();
  await settle();
});
