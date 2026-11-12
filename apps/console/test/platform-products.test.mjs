import test from 'node:test';
import assert from 'node:assert/strict';
import { click, failing, h, mount, settle, type } from './platform-harness.mjs';

/**
 * Selling products to a school (S4-PLT-07): the five products as cards with
 * their price, the MRR split by product, each school's products as chips, a
 * product added or ended from a date with a reason, ending one that closes
 * modules with data asks again naming them, and the five states.
 */
const { ProductSalesPanel, changeFromDraft } = await import('../dist-test/platform/ProductSales.js');
const { ProductsError } = await import('../dist-test/platform/products.source.js');

const product = (key, name, over = {}) => ({
  key, name, modules: [], perStudentMonthPaise: null, schools: 0, students: 0, monthlyPaise: 0, ...over,
});
const overview = (over = {}) => ({
  items: [
    product('school_erp', 'School ERP', { perStudentMonthPaise: 10_000, schools: 1, students: 400, monthlyPaise: 4_000_000 }),
    product('lms', 'LMS'),
    product('transport', 'Transport', { perStudentMonthPaise: 5_000, schools: 1, students: 400, monthlyPaise: 2_000_000 }),
    product('marketplace', 'Marketplace'),
    product('careers', 'Careers'),
  ],
  schools: [
    {
      schoolId: 'gw', name: 'Greenwood Public', students: 400, byProducts: true, monthlyPaise: 6_000_000,
      held: [{ key: 'school_erp', since: '2026-10-01T00:00:00.000Z' }, { key: 'transport', since: '2026-10-01T00:00:00.000Z' }],
      scheduled: [{ key: 'lms', held: true, effectiveFrom: '2026-12-01T00:00:00.000Z' }],
    },
    { schoolId: 'rd', name: 'Riverdale High', students: 120, byProducts: false, monthlyPaise: 0, held: [], scheduled: [] },
  ],
  sharedModules: ['student_records', 'roles_audit', 'support'],
  mrr: { currentPaise: 6_000_000, currentAnnualPaise: 72_000_000, schoolsWithProducts: 1, basis: 'Product list prices. It is not billing.' },
  ...over,
});

function fake(over = {}) {
  const calls = { price: [], change: [] };
  return {
    calls,
    source: {
      products: over.products ?? (async () => overview()),
      setPrice: async (key, paise) => (calls.price.push([key, paise]), product(key, key, { perStudentMonthPaise: paise })),
      change: async (id, body) => {
        calls.change.push([id, body]);
        if (over.change) return over.change(body);
        return { id: 'c1', schoolId: id, productKey: body.productKey, held: body.held, effectiveFrom: '2026-11-02T00:00:00.000Z', openedModules: [], closedModules: [], closedModulesWithData: [] };
      },
    },
  };
}

test('ready: five product cards with their price, the MRR by product, and each school with its products', async () => {
  const m = await mount(h(ProductSalesPanel, { source: fake().source }));
  assert.equal(m.all('[data-product]').length, 5);
  assert.match(m.q('[data-product="school_erp"] [data-part="product-price"]').textContent, /₹100.*per student a month/);
  assert.match(m.q('[data-product="lms"] [data-part="product-price"]').textContent, /Not priced yet/);
  assert.match(m.q('[data-product="transport"] [data-part="product-monthly"]').textContent, /₹20,000/);
  assert.match(m.q('[data-part="product-mrr-now"]').textContent, /₹60,000/);
  assert.match(m.q('[data-part="product-arr"]').textContent, /₹7,20,000/);
  assert.match(m.q('[data-part="product-basis"]').textContent, /not billing/);
  assert.equal(m.all('[data-product-row]').length, 5);

  const gw = m.q('[data-school="gw"]');
  assert.equal(gw.querySelector('[data-chip="school_erp"]').dataset.held, 'yes');
  assert.equal(gw.querySelector('[data-chip="lms"]').dataset.held, 'no');
  assert.match(gw.querySelector('[data-chip="lms"]').textContent, /starts/);
  assert.match(gw.textContent, /400 students.*₹60,000 a month/);
  assert.ok(m.q('[data-school="rd"] [data-part="on-plan"]'), 'a school on a plan says so');
  await m.unmount();
});

test('adding a product: refused without a reason, checked as a dry run, then sent with it (S4-PLT-50)', async () => {
  const { source, calls } = fake();
  const m = await mount(h(ProductSalesPanel, { source }));
  await click(m.q('[data-school="rd"] [data-chip="transport"] [data-part="add-product"]'));
  assert.match(m.q('[data-form="change-product"]').textContent, /Add Transport to Riverdale High/);
  assert.equal(m.container.querySelector('[data-form="change-product"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="change-product"]'), 'it is in a dialog');
  await click(m.q('[data-part="submit-change"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /Say why/);
  assert.equal(calls.change.length, 0);

  await type(m.q('[data-field="reason"]'), 'Signed for buses.');
  await click(m.q('[data-part="submit-change"]'));
  await settle();
  assert.deepEqual(calls.change, [['rd', { productKey: 'transport', held: true, reason: 'Signed for buses.', dryRun: true }]]);
  assert.match(m.q('[data-part="closes"]').textContent, /Closes nothing/);
  await click(m.q('[data-part="confirm-change"]'));
  await settle();
  assert.deepEqual(calls.change[1], ['rd', { productKey: 'transport', held: true, reason: 'Signed for buses.' }]);
  assert.match(m.q('[data-part="products-message"]').textContent, /Transport added to Riverdale High/);
  await m.unmount();
});

test('ending a product: the dry run lists what closes, and every module with data is ticked before it is sent (S4-PLT-50)', async () => {
  const { source, calls } = fake({
    change: (body) => ({
      id: body.dryRun ? null : 'c2',
      dryRun: body.dryRun === true,
      schoolId: 'gw',
      productKey: body.productKey,
      held: false,
      effectiveFrom: 'x',
      openedModules: [],
      closedModules: ['attendance', 'student_records', 'library'],
      closedModulesWithData: ['student_records', 'library'],
    }),
  });
  const m = await mount(h(ProductSalesPanel, { source }));
  await click(m.q('[data-school="gw"] [data-chip="school_erp"] [data-part="end-product"]'));
  await type(m.q('[data-field="reason"]'), 'Contract ended.');
  await click(m.q('[data-part="submit-change"]'));
  await settle();
  assert.equal(calls.change[0][1].dryRun, true);
  assert.equal(m.q('[data-part="closes"]').querySelectorAll('[data-module]').length, 3);
  assert.equal(m.q('[data-part="confirm-change"]').disabled, true, 'not until both are ticked');
  await click(m.q('[data-ack="student_records"] button'));
  assert.equal(m.q('[data-part="confirm-change"]').disabled, true);
  await click(m.q('[data-ack="library"] button'));
  await click(m.q('[data-part="confirm-change"]'));
  await settle();
  assert.equal(calls.change.length, 2);
  assert.equal(calls.change[1][1].dryRun, undefined);
  assert.deepEqual(calls.change[1][1].acknowledgeClosedModules, ['student_records', 'library']);
  assert.match(m.q('[data-part="products-message"]').textContent, /School ERP ended for Greenwood Public/);
  await m.unmount();
});

test('editing the reason after the check asks again; a 409 after the check names what closes now', async () => {
  let real = 0;
  const { source, calls } = fake({
    change: (body) => {
      if (!body.dryRun && !body.acknowledgeClosedModules?.includes('library') && ++real === 1) {
        throw new ProductsError(409, 'closes', 'closes_modules_with_data', ['library']);
      }
      return { id: body.dryRun ? null : 'c3', schoolId: 'gw', productKey: body.productKey, held: false, effectiveFrom: 'x', openedModules: [], closedModules: [], closedModulesWithData: [] };
    },
  });
  const m = await mount(h(ProductSalesPanel, { source }));
  await click(m.q('[data-school="gw"] [data-chip="transport"] [data-part="end-product"]'));
  await type(m.q('[data-field="reason"]'), 'Buses stop.');
  await click(m.q('[data-part="submit-change"]'));
  await settle();
  assert.ok(m.q('[data-part="confirm-change"]'));
  await type(m.q('[data-field="reason"]'), 'Buses stop in March.');
  assert.equal(m.q('[data-part="confirm-change"]'), null, 'a stale check is never confirmed');
  await click(m.q('[data-part="submit-change"]'));
  await settle();
  await click(m.q('[data-part="confirm-change"]'));
  await settle();
  assert.ok(m.q('[data-part="closes-modules"] [data-module="library"]'), 'what closes now is named');
  await click(m.q('[data-part="confirm-close"]'));
  await settle();
  assert.deepEqual(calls.change.at(-1)[1].acknowledgeClosedModules, ['library']);
  await m.unmount();
});

test('setting a price: rupees in, paise out; nonsense refused', async () => {
  const { source, calls } = fake();
  const m = await mount(h(ProductSalesPanel, { source }));
  await click(m.q('[data-product="lms"] [data-part="set-price"]'));
  assert.equal(m.container.querySelector('[data-form="product-price"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="product-price"]'), 'it is in a dialog');
  await type(m.q('[data-product="lms"] [data-field="price"]'), 'abc');
  await click(m.q('[data-product="lms"] [data-part="save-price"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /Enter a price/);
  await type(m.q('[data-product="lms"] [data-field="price"]'), '35.5');
  await click(m.q('[data-product="lms"] [data-part="save-price"]'));
  await settle();
  assert.deepEqual(calls.price, [['lms', 3550]]);
  assert.match(m.q('[data-part="products-message"]').textContent, /LMS's price is saved/);
  await m.unmount();
});

test('a change in the past is refused before it is sent', () => {
  const past = new Date(Date.now() - 86_400_000).toISOString();
  assert.deepEqual(changeFromDraft('lms', true, { effectiveFrom: past, reason: 'Late.' }), { problem: 'start' });
  assert.deepEqual(changeFromDraft('lms', false, { effectiveFrom: '', reason: 'ok!' }).body, { productKey: 'lms', held: false, reason: 'ok!' });
});

test('the five states: loading mirrors the layout, empty, error, offline and no permission', async () => {
  const loading = await mount(h(ProductSalesPanel, { source: fake({ products: () => new Promise(() => {}) }).source }));
  assert.ok(loading.q('[data-skeleton="product-sales"]'));
  await loading.unmount();

  const empty = await mount(h(ProductSalesPanel, { source: fake({ products: async () => overview({ schools: [] }) }).source }));
  assert.match(empty.container.textContent, /No schools yet/);
  await empty.unmount();

  const broken = await mount(h(ProductSalesPanel, { source: fake({ products: failing(ProductsError, 500) }).source }));
  assert.match(broken.container.textContent, /could not be loaded/);
  await broken.unmount();

  const offline = await mount(h(ProductSalesPanel, { source: fake({ products: failing(ProductsError, 0) }).source }));
  assert.match(offline.container.textContent, /You are offline/);
  await offline.unmount();

  const refused = await mount(h(ProductSalesPanel, { source: fake({ products: failing(ProductsError, 403) }).source }));
  assert.match(refused.container.textContent, /Schools and plans \(platform\)/);
  await refused.unmount();
});
