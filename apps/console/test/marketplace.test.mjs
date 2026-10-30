import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The platform's marketplace numbers (S4-WEB-16).
 *
 * Against a fake source that records what it was asked. What matters: a range
 * or a period asks the API again; a withheld count reads "Hidden", never a
 * zero, and the screen says why; money is drawn as rupees; and the five
 * screen states hold, with a quiet range as the empty state.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: "http://localhost/platform/marketplace",
  pretendToBeVisual: true,
});
const { window } = dom;
const install = (name, value) =>
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
});
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { MarketplaceScreen, marketplaceStatus, rupees, daysBefore } = await import('../dist-test/platform/MarketplaceScreen.js');
const { MarketplaceError } = await import('../dist-test/platform/marketplace.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const hi = stringsFor('hi');
const noop = () => undefined;

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });


const t = stringsFor('en');

async function mount(element, { locale } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = locale ? h(LanguageProvider, { locale, setLocale: noop }, element) : element;
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'op', name: 'Ops', roles: ['platform_operator'] } }) }, screen));
  });
  await settle();
  return {
    container,
    q: (sel) => container.querySelector(sel),
    all: (sel) => [...container.querySelectorAll(sel)],
    unmount: () => act(async () => root.unmount()),
  };
}

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

const zeroSeries = (n) => Array.from({ length: n }, (_, i) => ({ bucket: daysBefore('2026-10-30', n - 1 - i), orders: 0, grossPaise: 0, refundsPaise: 0, commissionPaise: 0 }));

function analytics(over = {}) {
  const series = zeroSeries(30);
  series[29] = { ...series[29], orders: 6, grossPaise: 70800, commissionPaise: 18000 };
  return {
    from: '2026-10-01',
    to: '2026-10-30',
    period: 'day',
    suppressBelow: 5,
    totals: {
      orders: 6,
      grossPaise: 70800,
      refundsPaise: 11800,
      refundCount: 1,
      netPaise: 59000,
      commissionPaise: 15000,
      commissionTaxPaise: 2700,
      school: { orders: 1, grossPaise: 11800 },
      creator: { orders: 5, grossPaise: 59000 },
    },
    series,
    signups: {
      adults: 12,
      children: null,
      creators: 0,
      series: series.map((p) => ({ bucket: p.bucket, adults: 0, children: 0, creators: 0 })),
    },
    topBySales: [{ entryId: 'e1', title: 'Quadratics made easy', sellerName: 'Maths with Meera', sellerKind: 'creator', orders: 5, grossPaise: 59000, completionBp: 6000 }],
    topByCompletion: [{ entryId: 'e1', title: 'Quadratics made easy', sellerName: 'Maths with Meera', sellerKind: 'creator', orders: 5, grossPaise: 59000, completionBp: 6000 }],
    completion: { learners: 5, rateBp: 6000 },
    refunds: { policy: { count: 1, paise: 11800 }, dispute: { count: 0, paise: 0 }, open: 0, declined: 0 },
    creators: [{ sellerTenantId: 't1', name: 'Maths with Meera', orders: 5, grossPaise: 59000, commissionPaise: 15000 }],
    ...over,
  };
}

function fakeSource({ data = analytics(), fail = null } = {}) {
  const calls = [];
  return {
    calls,
    read: async (from, to, period) => {
      calls.push({ from, to, period });
      if (fail !== null) throw new MarketplaceError(fail);
      return typeof data === 'function' ? data(period) : data;
    },
  };
}

const today = '2026-10-30';

test('the numbers lead in rupees: what learners paid, the commission, refunds and orders', async () => {
  const source = fakeSource();
  const ui = await mount(h(MarketplaceScreen, { source, today }));
  const values = ui.all('[data-part="stat-value"]').map((e) => e.textContent);
  assert.deepEqual(values, ['₹708.00', '₹150.00', '₹118.00', '6']);
  assert.match(ui.container.textContent, /₹590.00 after refunds/);
  assert.match(ui.container.textContent, /1 from schools · 5 from creators/);
  assert.ok(ui.q('[data-part="sales"] [data-part="bar-chart"]'), 'sales by period is drawn');
  assert.match(ui.q('[data-part="seller-money"]').textContent, /₹118.00.*₹590.00/);
  assert.match(ui.q('[data-part="top-sales"]').textContent, /Quadratics made easy/);
  assert.match(ui.q('[data-part="top-completion"]').textContent, /60% finished/);
  assert.match(ui.q('[data-part="refunds"]').textContent, /1 · ₹118.00/);
  assert.match(ui.q('[data-part="creators"]').textContent, /Maths with Meera/);
  assert.deepEqual(source.calls[0], { from: '2026-10-01', to: today, period: 'day' });
  await ui.unmount();
});

test('a withheld count reads Hidden, never zero, and the screen says why once', async () => {
  const ui = await mount(h(MarketplaceScreen, { source: fakeSource(), today }));
  assert.match(ui.q('[data-signup="children"]').textContent, /Hidden/);
  assert.match(ui.q('[data-signup="creators"]').textContent, /0/, 'nothing is shown as nothing');
  assert.match(ui.q('[data-part="withheld"]').textContent, /Counts from 1 to 4 are hidden/);
  await ui.unmount();
  const few = await mount(h(MarketplaceScreen, { source: fakeSource({ data: analytics({ completion: { learners: null, rateBp: null } }) }), today }));
  assert.match(few.q('[data-part="completion"]').textContent, /Too few learners/);
  await few.unmount();
});

test('a range or a period asks the API again; a long range starts by week or month', async () => {
  const source = fakeSource();
  const ui = await mount(h(MarketplaceScreen, { source, today }));
  await click(ui.q('[data-part="range"] [data-value="d7"]'));
  await settle();
  assert.deepEqual(source.calls.at(-1), { from: '2026-10-24', to: today, period: 'day' });
  await click(ui.q('[data-part="range"] [data-value="d90"]'));
  await settle();
  assert.equal(source.calls.at(-1).period, 'week');
  await click(ui.q('[data-part="range"] [data-value="year"]'));
  await settle();
  assert.deepEqual(source.calls.at(-1), { from: '2025-10-31', to: today, period: 'month' });
  await click(ui.q('[data-part="period"] [data-value="week"]'));
  await settle();
  assert.equal(source.calls.at(-1).period, 'week');
  await ui.unmount();
});

test('the five states: loading, a quiet range is empty, error, offline and no permission', async () => {
  const pending = await mount(h(MarketplaceScreen, { source: { read: () => new Promise(() => {}) }, today }));
  assert.ok(pending.q('[data-skeleton="marketplace"]'));
  await pending.unmount();

  const quiet = analytics({
    totals: { ...analytics().totals, orders: 0, refundCount: 0, grossPaise: 0, netPaise: 0, refundsPaise: 0, commissionPaise: 0, commissionTaxPaise: 0 },
    signups: { adults: 0, children: 0, creators: 0, series: [] },
  });
  const empty = await mount(h(MarketplaceScreen, { source: fakeSource({ data: quiet }), today }));
  assert.match(empty.container.textContent, /No marketplace activity in this range/);
  assert.ok(empty.q('[data-part="range"]'), 'the range stays, so a longer one can be chosen');
  await empty.unmount();

  const refused = await mount(h(MarketplaceScreen, { source: fakeSource({ fail: 403 }), today }));
  assert.equal(refused.all('[data-part="stat-card"]').length, 0);
  assert.equal(refused.q('[data-part="range"]'), null);
  await refused.unmount();
  const broken = await mount(h(MarketplaceScreen, { source: fakeSource({ fail: 500 }), today }));
  assert.match(broken.container.textContent, /could not be loaded/);
  await broken.unmount();
  const offline = await mount(h(MarketplaceScreen, { source: fakeSource({ fail: 0 }), today }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
  assert.equal(marketplaceStatus({ t, data: null, failure: null, roles: [], onRetry: noop }).kind, 'loading');
});

test('rupees: paise below a thousand rupees, whole rupees above, Indian grouping', () => {
  assert.equal(rupees(58882), '₹588.82');
  assert.equal(rupees(12345600), '₹1,23,456');
  assert.equal(rupees(0), '₹0.00');
});

test('the screen reads in Hindi', async () => {
  const ui = await mount(h(MarketplaceScreen, { source: fakeSource(), today }), { locale: 'hi' });
  assert.match(ui.container.textContent, new RegExp(hi.marketplace.title));
  await ui.unmount();
});
