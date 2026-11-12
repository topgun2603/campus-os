import test from 'node:test';
import assert from 'node:assert/strict';
import { mount, click, type, settle, h } from './platform-harness.mjs';

/**
 * One school's products on its own page (S4-PLT-50), against fake APIs that
 * record what they were asked.
 *
 * What matters: the five products show as cards with what each is worth for
 * this school; adding or ending one is checked first as a dry run that lists
 * what it opens and closes; a module holding data must be ticked before the
 * confirm button works, and the ticks are what is sent; a refusal says why and
 * records nothing; the history is a searchable, filtered, date-ranged table;
 * the panel has its loading, error, offline and no-permission states; Hindi
 * has every string.
 */
const { SchoolProductsPanel } = await import('../dist-test/platform/ProductsPanel.js');
const { ProductsError } = await import('../dist-test/platform/products.source.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const hi = stringsFor('hi');
const SCHOOL = '11111111-1111-4111-8111-111111111111';

const product = (key, modules, price, schools = 0, students = 0) => ({
  key,
  name: key,
  modules,
  perStudentMonthPaise: price,
  schools,
  students,
  monthlyPaise: students * (price ?? 0),
});

function overview({ held = [{ key: 'transport', since: '2026-10-01T00:00:00.000Z' }], scheduled = [] } = {}) {
  return {
    items: [
      product('school_erp', ['attendance', 'library'], 10_000),
      product('lms', ['smart_lms'], null),
      product('transport', ['transport'], 6_000, 1, 120),
      product('marketplace', ['school_store'], null),
      product('careers', [], null),
    ],
    schools: [
      { schoolId: SCHOOL, name: 'Greenwood', held, scheduled, byProducts: held.length > 0, students: 120, monthlyPaise: 720_000 },
    ],
    sharedModules: ['student_records', 'roles_audit', 'support'],
    mrr: { currentPaise: 720_000, currentAnnualPaise: 8_640_000, schoolsWithProducts: 1, basis: 'not billing' },
  };
}

const HISTORY = [
  {
    id: 'c2',
    productKey: 'transport',
    held: true,
    effectiveFrom: '2026-10-01T00:00:00.000Z',
    reason: 'Signed the bus contract',
    acknowledgedModules: ['library'],
    byLabel: 'Gowtham (platform)',
    createdAt: '2026-10-01T00:00:00.000Z',
  },
  {
    id: 'c1',
    productKey: 'lms',
    held: false,
    effectiveFrom: '2026-09-01T00:00:00.000Z',
    reason: 'Trial over',
    acknowledgedModules: [],
    byLabel: 'Reena (platform)',
    createdAt: '2026-09-01T00:00:00.000Z',
  },
];

function fakeSource(overrides = {}) {
  const calls = [];
  return {
    calls,
    source: {
      products: async () => overview(),
      history: async () => ({ schoolId: SCHOOL, items: HISTORY }),
      setPrice: async () => {
        throw new Error('not here');
      },
      change: async (schoolId, body) => {
        calls.push({ schoolId, body });
        return {
          id: body.dryRun ? null : 'made',
          dryRun: body.dryRun === true,
          schoolId,
          productKey: body.productKey,
          held: body.held,
          effectiveFrom: '2026-11-02T10:00:00.000Z',
          openedModules: body.held ? ['attendance', 'library'] : [],
          closedModules: body.held ? [] : ['transport', 'student_records'],
          closedModulesWithData: body.held ? [] : ['student_records'],
        };
      },
      ...overrides,
    },
  };
}

test('the five products show as tinted cards with what each is worth to this school', async () => {
  const { source } = fakeSource();
  const page = await mount(h(SchoolProductsPanel, { schoolId: SCHOOL, source }));
  const cards = page.all('[data-product]');
  assert.deepEqual(cards.map((c) => c.getAttribute('data-product')), ['school_erp', 'lms', 'transport', 'marketplace', 'careers']);
  const transport = page.q('[data-product="transport"]');
  assert.equal(transport.getAttribute('data-held'), 'yes');
  assert.match(transport.textContent, /₹60 per student a month/);
  assert.match(transport.querySelector('[data-part="product-month"]').textContent, /₹7,200 a month/);
  assert.match(transport.textContent, /₹86,400 a year/);
  assert.ok(transport.querySelector('[data-part="end-product"]'));
  assert.match(page.q('[data-product="school_erp"] [data-part="product-month"]').textContent, /₹0 a month/);
  assert.ok(page.q('[data-product="school_erp"] [data-part="add-product"]'));
  assert.match(page.q('[data-product="lms"]').textContent, /No price set yet/);
  assert.ok(page.q('[data-product="careers"] [data-part="not-on-sale"]'));
  assert.equal(page.q('[data-product="careers"] button'), null, 'Careers has no module: nothing to sell');
  assert.match(page.q('[data-part="month-total"]').textContent, /₹7,200/);
  assert.match(page.q('[data-part="year-total"]').textContent, /₹86,400/);
  assert.match(page.q('[data-part="sold-by"]').textContent, /Decided by its products/);
  assert.match(page.q('[data-part="shared-modules"]').textContent, /shared roster/);
  await page.unmount();
});

test('ending a product from the school page: a dry run lists what closes, every data module ticked, then sent', async () => {
  let changed = 0;
  const { source, calls } = fakeSource();
  const page = await mount(h(SchoolProductsPanel, { schoolId: SCHOOL, source, onChanged: () => (changed += 1) }));
  await click(page.q('[data-product="transport"] [data-part="end-product"]'));
  assert.ok(page.q('[data-form="change-product"]'));
  assert.equal(page.container.querySelector('[data-form="change-product"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="change-product"]'), 'the form is in a dialog');
  await click(page.q('[data-part="submit-change"]'));
  assert.match(page.q('[data-part="refused"]').textContent, /Say why/);
  assert.equal(calls.length, 0);

  await type(page.q('[data-field="reason"]'), 'Contract ended in October');
  await click(page.q('[data-part="submit-change"]'));
  await settle();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body, { productKey: 'transport', held: false, reason: 'Contract ended in October', dryRun: true });
  assert.ok(page.q('[data-part="closes"] [data-module="transport"]'));
  assert.match(page.q('[data-part="closes"] [data-module="student_records"]').textContent, /holds data/);
  assert.match(page.q('[data-part="opens"]').textContent, /Opens nothing new/);
  assert.equal(page.q('[data-part="confirm-change"]').disabled, true);
  await click(page.q('[data-ack="student_records"] button'));
  await click(page.q('[data-part="confirm-change"]'));
  await settle();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].body.acknowledgeClosedModules, ['student_records']);
  assert.equal(calls[1].body.dryRun, undefined);
  assert.match(page.q('[data-part="products-message"]').textContent, /Transport ended for Greenwood/);
  assert.equal(changed, 1, 'the page is told, so the plan card re-reads');
  await page.unmount();
});

test('a refusal on the check says why and offers nothing to confirm', async () => {
  for (const [status, code, said, expect] of [
    [403, null, '', /read products but not change them/],
    [0, null, '', /offline/],
    [409, null, 'Greenwood already holds School ERP at that moment.', /already holds/],
    [422, null, 'A product change starts within a year.', /within a year/],
  ]) {
    const { source } = fakeSource({
      change: async () => {
        throw new ProductsError(status, said, code, []);
      },
    });
    const page = await mount(h(SchoolProductsPanel, { schoolId: SCHOOL, source }));
    await click(page.q('[data-product="school_erp"] [data-part="add-product"]'));
    await type(page.q('[data-field="reason"]'), 'A reason that is long enough');
    await click(page.q('[data-part="submit-change"]'));
    await settle();
    assert.match(page.q('[data-part="refused"]').textContent, expect, `status ${status}`);
    assert.equal(page.q('[data-part="confirm-change"]'), null);
    await page.unmount();
  }
});

test('a scheduled change shows on its card', async () => {
  const later = new Date(Date.now() + 5 * 86_400_000).toISOString();
  const { source } = fakeSource({ products: async () => overview({ scheduled: [{ key: 'lms', held: true, effectiveFrom: later }] }) });
  const page = await mount(h(SchoolProductsPanel, { schoolId: SCHOOL, source }));
  assert.match(page.q('[data-product="lms"] [data-part="scheduled"]').textContent, /Starts/);
  await page.unmount();
});

test('the history is a table: searchable, filtered by kind, and says when nothing matches or nothing exists', async () => {
  const { source } = fakeSource();
  const page = await mount(h(SchoolProductsPanel, { schoolId: SCHOOL, source }));
  assert.equal(page.all('[data-change]').length, 2);
  assert.match(page.q('[data-change="c2"]').textContent, /Acknowledged closing: /);
  assert.ok(page.q('[data-part="history-range"]'), 'a From/To day filter');
  await type(page.q('[data-part="product-history"] [data-part="search"]'), 'reena');
  assert.deepEqual(page.all('[data-change]').map((r) => r.getAttribute('data-change')), ['c1']);
  await type(page.q('[data-part="product-history"] [data-part="search"]'), '');
  await click(page.q('[data-part="product-history"] [data-filter="added"]'));
  assert.deepEqual(page.all('[data-change]').map((r) => r.getAttribute('data-change')), ['c2']);
  await type(page.q('[data-part="product-history"] [data-part="search"]'), 'nobody at all');
  assert.ok(page.q('[data-part="history-no-match"]'));
  await page.unmount();

  const empty = fakeSource({ history: async () => ({ schoolId: SCHOOL, items: [] }) });
  const none = await mount(h(SchoolProductsPanel, { schoolId: SCHOOL, source: empty.source }));
  assert.match(none.q('[data-part="history-empty"]').textContent, /No product has been added/);
  await none.unmount();
});

test('the panel has its loading, error, offline and no-permission states', async () => {
  let release;
  const slow = fakeSource({ products: () => new Promise((r) => (release = () => r(overview()))) });
  const loading = await mount(h(SchoolProductsPanel, { schoolId: SCHOOL, source: slow.source }));
  assert.ok(loading.q('[data-skeleton="school-products"]'));
  release();
  await settle();
  assert.ok(loading.q('[data-product="transport"]'));
  await loading.unmount();

  for (const [status, expect] of [
    [403, /permission|not allowed|Schools and plans/i],
    [500, /could not be loaded/],
    [0, /offline/],
  ]) {
    const broken = fakeSource({
      history: async () => {
        throw new ProductsError(status);
      },
    });
    const page = await mount(h(SchoolProductsPanel, { schoolId: SCHOOL, source: broken.source }));
    assert.match(page.container.textContent, expect, `status ${status}`);
    assert.equal(page.q('[data-product]'), null);
    await page.unmount();
  }
});

test('every products string has a Hindi translation, and the functions answer', () => {
  const walk = (en, other, path) => {
    for (const key of Object.keys(en)) {
      assert.ok(key in other, `${path}.${key} is missing in Hindi`);
      if (typeof en[key] === 'object') walk(en[key], other[key], `${path}.${key}`);
    }
  };
  walk(t.platformProducts, hi.platformProducts, 'platformProducts');
  assert.notEqual(hi.platformProducts.title, t.platformProducts.title);
  assert.match(hi.platformProducts.students(3), /3/);
  assert.equal(typeof hi.platformProducts.acknowledge('पुस्तकालय'), 'string');
});
