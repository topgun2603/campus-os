import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Group benchmarking (S4-GRP-01): the console's half of S4-API-12.
 *
 * Held here: a withheld figure is never drawn as a bar, a zero or a difference
 * from the group, and says why; the metric switch and the period re-read in
 * whole months; a single-campus user sees one campus; and the five states in
 * two languages, with no read at all without the cell.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/group/benchmark',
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
const { BenchmarkScreen, benchmarkStatus, figureText, mayRead } = await import('../dist-test/group/BenchmarkScreen.js');
const { addMonths, deltaText, periodOf, thisMonth, anyData } = await import('../dist-test/group/benchmark.js');
const { BenchmarkError } = await import('../dist-test/group/benchmark.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { ICON_NAMES } = await import('../dist-test/shell/icons.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;
const NOW = new Date('2026-10-15T06:00:00.000Z');

const fig = (percent, withheld = null) => ({ percent, withheld });
const NONE = fig(null, 'no_data');
const branch = (name, over = {}) => ({
  branchId: `b-${name}`,
  code: name.toUpperCase(),
  name,
  status: 'active',
  pupilsEnrolled: 1200,
  attendance: fig(90),
  feeCollection: fig(60),
  marksAverage: fig(70),
  ...over,
});
const BENCH = {
  from: '2026-08',
  to: '2026-10',
  periodStart: '2026-08-01',
  periodEnd: '2026-10-15',
  minimumPupils: 10,
  branches: [
    branch('North', { attendance: fig(94.2) }),
    branch('South', { attendance: fig(84.6), feeCollection: NONE }),
    branch('Tiny', { pupilsEnrolled: 4, attendance: fig(null, 'too_few_pupils'), feeCollection: fig(null, 'too_few_pupils'), marksAverage: NONE }),
  ],
  group: {
    attendance: { percent: 89.4, withheld: null, branchesCounted: 2 },
    feeCollection: { percent: 60, withheld: null, branchesCounted: 1 },
    marksAverage: { percent: 70, withheld: null, branchesCounted: 2 },
  },
};

function fakeSource(over = {}) {
  const calls = [];
  return {
    calls,
    async read(period) {
      calls.push(period);
      if (over.read instanceof Error) throw over.read;
      return over.data ?? BENCH;
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

async function mount(source, { modules, locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(BenchmarkScreen, { source, now: NOW }));
  await act(async () => {
    root.render(
      h(TenantProvider, { value: tenant() }, modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen),
    );
  });
  await settle();
  return {
    $: (sel) => container.querySelector(sel),
    $$: (sel) => [...container.querySelectorAll(sel)],
    text: () => container.textContent,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

const READER = [{ key: 'group_benchmarking', level: 'R' }];
const OTHER = [{ key: 'attendance', level: 'W' }];
const row = (m, name) => m.$(`[data-branch="b-${name}"]`);

// ------------------------------------------------------------- helpers

test('periods are whole months ending this month, at the school', () => {
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.deepEqual(periodOf(3, '2026-10'), { from: '2026-08', to: '2026-10' });
  assert.deepEqual(periodOf(12, '2026-10'), { from: '2025-11', to: '2026-10' });
  // 31 Oct 20:00 UTC is already 1 November in Kolkata.
  assert.equal(thisMonth(new Date('2026-10-31T20:00:00.000Z')), '2026-11');
});

test('a withheld figure has no delta, and says why', () => {
  assert.equal(deltaText(fig(94.2), fig(89.4)), '+4.8');
  assert.equal(deltaText(fig(84.6), fig(89.4)), '-4.8');
  assert.equal(deltaText(fig(null, 'too_few_pupils'), fig(89.4)), null);
  assert.equal(deltaText(fig(90), fig(null, 'no_data')), null);
  assert.equal(figureText(t, fig(null, 'too_few_pupils'), 10), 'Hidden: under 10 pupils');
  assert.equal(figureText(t, NONE, 10), 'No data');
  assert.equal(figureText(t, fig(87.5), 10), '87.5%');
});

test('status: loading, error, no-permission, empty and ready', () => {
  const base = { t, data: null, status: null, offline: false, roles: ['director'], allowed: true, onRetry: noop };
  assert.equal(benchmarkStatus(base).kind, 'loading');
  assert.equal(benchmarkStatus({ ...base, status: 500 }).kind, 'error');
  assert.equal(benchmarkStatus({ ...base, status: 0 }).what, t.groupBenchmark.offline);
  assert.equal(benchmarkStatus({ ...base, status: 400 }).what, t.groupBenchmark.badPeriod);
  assert.equal(benchmarkStatus({ ...base, status: 403 }).kind, 'noPermission');
  assert.equal(benchmarkStatus({ ...base, allowed: false }).kind, 'noPermission');
  assert.equal(benchmarkStatus({ ...base, data: { ...BENCH, branches: [] } }).kind, 'empty');
  assert.equal(benchmarkStatus({ ...base, data: BENCH }).kind, 'ready');
  assert.equal(mayRead(null), false);
  assert.equal(mayRead('R'), true);
  assert.equal(mayRead(undefined), true);
});

test('the rail has a Benchmarking entry in a Group pillar, on group_benchmarking, with an icon and both languages', () => {
  const pillar = NAV.find((g) => g.items.some((i) => i.to === '/group/benchmark'));
  assert.equal(pillar.pillar, 'Group');
  const entry = pillar.items.find((i) => i.to === '/group/benchmark');
  assert.equal(entry.module, 'group_benchmarking', 'a permission row, not a role');
  assert.ok(ICON_NAMES.includes(entry.icon));
  for (const lang of ['en', 'hi']) {
    assert.ok(stringsFor(lang).nav.items[entry.label]);
    assert.ok(stringsFor(lang).nav.pillars.Group);
  }
});

// ------------------------------------------------------------- screen

test('each campus is drawn with its figure, its bar and its distance from the group', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: READER });
  assert.deepEqual(source.calls, [{ from: '2026-08', to: '2026-10' }], 'last three whole months by default');
  assert.match(row(m, 'North').textContent, /94\.2%/);
  assert.equal(row(m, 'North').querySelector('[data-part="delta"]').textContent, '+4.8');
  assert.equal(row(m, 'South').querySelector('[data-part="delta"]').textContent, '-4.8');
  assert.ok(row(m, 'North').querySelector('[data-part="bar"]'));
  assert.match(m.$('[data-part="group-figure"]').textContent, /89\.4%.*2 campuses/);
  await m.unmount();
});

test('a small cell is hidden: no bar, no number, no delta, and the reason', async () => {
  const m = await mount(fakeSource(), { modules: READER });
  const tiny = row(m, 'Tiny');
  assert.equal(tiny.getAttribute('data-withheld'), 'too_few_pupils');
  assert.equal(tiny.querySelector('[data-part="bar"]'), null);
  assert.equal(tiny.querySelector('[data-part="delta"]'), null);
  assert.match(tiny.textContent, /Hidden: under 10 pupils/);
  assert.doesNotMatch(tiny.textContent, /\d+(\.\d)?%/);
  assert.match(m.$('[data-row="b-Tiny"] [data-cell="feeCollection"]').textContent, /Hidden/);
  assert.match(m.$('[data-part="suppression"]').textContent, /fewer than 10 pupils is hidden/);
  await m.unmount();
});

test('the metric switch redraws without another read; a no-data figure says so', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: READER });
  await click(m.$('[data-part="metrics"] [data-option="feeCollection"]'));
  await settle();
  assert.equal(source.calls.length, 1);
  assert.equal(row(m, 'South').getAttribute('data-withheld'), 'no_data');
  assert.match(row(m, 'South').textContent, /No data/);
  assert.match(m.$('[data-part="group-figure"]').textContent, /60%.*campus shown/);
  await m.unmount();
});

test('the period switch reads again in whole months', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: READER });
  await click(m.$('[data-part="spans"] [data-option="12"]'));
  await settle();
  assert.deepEqual(source.calls.at(-1), { from: '2025-11', to: '2026-10' });
  await click(m.$('[data-part="spans"] [data-option="1"]'));
  await settle();
  assert.deepEqual(source.calls.at(-1), { from: '2026-10', to: '2026-10' });
  await m.unmount();
});

test('a single-campus user sees their one campus', async () => {
  const one = { ...BENCH, branches: [BENCH.branches[0]], group: { ...BENCH.group, attendance: { percent: 94.2, withheld: null, branchesCounted: 1 } } };
  const m = await mount(fakeSource({ data: one }), { modules: READER });
  assert.equal(m.$$('[data-branch]').length, 1);
  assert.match(m.$('[data-part="group-figure"]').textContent, /campus shown/);
  await m.unmount();
});

test('no data for the period is the empty state', async () => {
  const empty = {
    ...BENCH,
    branches: BENCH.branches.map((b) => ({ ...b, attendance: NONE, feeCollection: NONE, marksAverage: NONE })),
  };
  assert.equal(anyData(empty), false);
  const m = await mount(fakeSource({ data: empty }), { modules: READER });
  assert.match(m.text(), /Nothing was recorded at any of your campuses/);
  assert.equal(m.$('[data-branch]'), null);
  await m.unmount();
});

test('no campus within the grant is the empty state', async () => {
  const m = await mount(fakeSource({ data: { ...BENCH, branches: [] } }), { modules: READER });
  assert.match(m.text(), /No campus is within your role/);
  await m.unmount();
});

test('loading draws a skeleton before the figures arrive', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const m = await mount({ read: () => gate }, { modules: READER });
  assert.ok(m.$('[role="status"]'));
  assert.equal(m.$('[data-branch]'), null);
  await act(async () => release(BENCH));
  await settle();
  assert.ok(row(m, 'North'));
  await m.unmount();
});

test('error offers a retry and says nothing changed', async () => {
  const source = fakeSource({ read: new BenchmarkError(500) });
  const m = await mount(source, { modules: READER });
  assert.match(m.text(), /Nothing has been changed/);
  assert.equal(m.$('[data-branch]'), null);
  await m.unmount();
});

test('offline says so', async () => {
  const m = await mount(fakeSource({ read: new BenchmarkError(0) }), { modules: READER });
  assert.match(m.text(), /You are offline/);
  await m.unmount();
});

test('without the cell: the no-permission state, and the API is never asked', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: OTHER });
  assert.equal(source.calls.length, 0);
  assert.equal(m.$('[data-branch]'), null);
  assert.equal(m.$('[data-part="metrics"]'), null);
  await m.unmount();
});

test('a 403 from the API is the no-permission state', async () => {
  const m = await mount(fakeSource({ read: new BenchmarkError(403) }), { modules: READER });
  assert.equal(m.$('[data-branch]'), null);
  assert.doesNotMatch(m.text(), /Nothing has been changed/);
  await m.unmount();
});

test('the whole screen reads in Hindi, and every string has a Hindi twin', async () => {
  const hi = stringsFor('hi');
  const m = await mount(fakeSource(), { modules: READER, locale: 'hi' });
  assert.match(m.text(), new RegExp(hi.groupBenchmark.title));
  assert.match(row(m, 'Tiny').textContent, /छिपाया गया/);
  await m.unmount();
  for (const key of Object.keys(t.groupBenchmark)) {
    assert.ok(key in hi.groupBenchmark, key);
    if (typeof t.groupBenchmark[key] === 'string') assert.notEqual(hi.groupBenchmark[key], t.groupBenchmark[key], key);
  }
});
