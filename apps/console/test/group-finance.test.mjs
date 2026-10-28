import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Consolidated finance (S4-GRP-02): the console's half of /v1/group/finance.
 *
 * Held here: a line the school keeps no record of says "Not recorded" and is
 * never drawn as ₹0.00; money is in rupees with Indian digit grouping;
 * donations sit apart; the scope switch shows one campus or the group without
 * another read; CSV export; and the five states in two languages, with no
 * read at all without the cell.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/group/finance',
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
const { GroupFinanceScreen, groupFinanceStatus, amountText, mayRead } = await import('../dist-test/group/GroupFinanceScreen.js');
const { inr, anyRecorded, statementFor, share } = await import('../dist-test/group/finance.js');
const { GroupFinanceError } = await import('../dist-test/group/finance.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { ICON_NAMES } = await import('../dist-test/shell/icons.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;
const NOW = new Date('2026-10-15T06:00:00.000Z');

const KEYS = [
  ['fees_collected', 'income'],
  ['course_sales', 'income'],
  ['other_income', 'income'],
  ['payroll', 'expense'],
  ['platform_commission', 'expense'],
  ['other_expenses', 'expense'],
  ['donations_campaign', 'restricted_funds'],
  ['donations_general', 'restricted_funds'],
];
/** A statement from a { key: paise|null } map; unnamed lines are not recorded. */
function totals(values) {
  const lines = KEYS.map(([key, section]) => ({
    key,
    section,
    paise: key in values ? values[key] : null,
    branchesRecorded: key in values && values[key] !== null ? 1 : 0,
  }));
  const sum = (s) => lines.filter((l) => l.section === s).reduce((n, l) => n + (l.paise ?? 0), 0);
  return { lines, incomePaise: sum('income'), expensesPaise: sum('expense'), netPaise: sum('income') - sum('expense') };
}
const ageing = (over = {}) => ({
  asOf: '2026-10-15',
  notDuePaise: 8000000,
  days1To30Paise: 5000000,
  days31To60Paise: 0,
  days61To90Paise: 0,
  over90Paise: 4000000,
  totalPaise: 17000000,
  ...over,
});
const campus = (name, months, total, receivables = ageing()) => ({
  branchId: `b-${name}`,
  code: name.toUpperCase(),
  name,
  status: 'active',
  months,
  total,
  receivables,
});
const north = campus(
  'North',
  [
    { month: '2026-08', ...totals({ fees_collected: 0, payroll: 0, donations_campaign: 0, donations_general: 0 }) },
    { month: '2026-09', ...totals({ fees_collected: 123456789, payroll: 6000000, donations_campaign: 50000000, donations_general: 0 }) },
    { month: '2026-10', ...totals({ fees_collected: 1000000, payroll: 6000000, donations_campaign: 0, donations_general: 0 }) },
  ],
  totals({ fees_collected: 124456789, payroll: 12000000, donations_campaign: 50000000, donations_general: 0 }),
);
const south = campus(
  'South',
  [
    { month: '2026-08', ...totals({}) },
    { month: '2026-09', ...totals({ fees_collected: 0, payroll: 7000000 }) },
    { month: '2026-10', ...totals({ fees_collected: 0, payroll: 7000000 }) },
  ],
  totals({ fees_collected: 0, payroll: 14000000 }),
  null,
);
const DATA = {
  from: '2026-08',
  to: '2026-10',
  periodStart: '2026-08-01',
  periodEnd: '2026-10-15',
  months: ['2026-08', '2026-09', '2026-10'],
  branches: [north, south],
  consolidated: {
    months: north.months.map((m, i) => ({ month: m.month, ...totals({ fees_collected: [0, 123456789, 1000000][i], payroll: [0, 13000000, 13000000][i], donations_campaign: [0, 50000000, 0][i], donations_general: 0 }) })),
    total: totals({ fees_collected: 124456789, payroll: 26000000, donations_campaign: 50000000, donations_general: 0 }),
    receivables: ageing(),
  },
  eliminations: { recorded: false, method: 'none', entries: [] },
};

function fakeSource(over = {}) {
  const calls = [];
  const csvCalls = [];
  return {
    calls,
    csvCalls,
    async read(period) {
      calls.push(period);
      if (over.read instanceof Error) throw over.read;
      return over.data ?? DATA;
    },
    async csv(period) {
      csvCalls.push(period);
      if (over.csv instanceof Error) throw over.csv;
      return 'scope,campus_code\r\n';
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

async function mount(source, { modules, locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(GroupFinanceScreen, { source, now: NOW }));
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

const READER = [{ key: 'group_finance', level: 'R' }];
const OTHER = [{ key: 'group_benchmarking', level: 'R' }];
const cell = (m, line, column) => m.$(`[data-part="pnl"] [data-line="${line}"] [data-cell="${column}"]`);

// ------------------------------------------------------------- helpers

test('rupees, from paise, with Indian digit grouping', () => {
  assert.equal(inr(0), '₹0.00');
  assert.equal(inr(5), '₹0.05');
  assert.equal(inr(100000), '₹1,000.00');
  assert.equal(inr(123456789), '₹12,34,567.89');
  assert.equal(inr(1234567890), '₹1,23,45,678.90');
  assert.equal(inr(-7000000), '−₹70,000.00');
  assert.equal(amountText(t, null), 'Not recorded');
  assert.equal(amountText(t, 0), '₹0.00', 'a recorded zero is a zero');
  assert.equal(share(5, 0), 0);
  assert.equal(share(50, 200), 25);
});

test('statementFor: one campus, or the group', () => {
  assert.equal(statementFor(DATA, 'b-North').total, north.total);
  assert.equal(statementFor(DATA, 'group'), DATA.consolidated);
  assert.equal(statementFor(DATA, 'b-Gone'), DATA.consolidated);
  assert.equal(anyRecorded(DATA), true);
});

test('status: loading, error, no-permission, empty and ready', () => {
  const base = { t, data: null, status: null, offline: false, roles: ['director'], allowed: true, onRetry: noop };
  assert.equal(groupFinanceStatus(base).kind, 'loading');
  assert.equal(groupFinanceStatus({ ...base, status: 500 }).kind, 'error');
  assert.equal(groupFinanceStatus({ ...base, status: 0 }).what, t.groupFinance.offline);
  assert.equal(groupFinanceStatus({ ...base, status: 400 }).what, t.groupFinance.badPeriod);
  assert.equal(groupFinanceStatus({ ...base, status: 403 }).kind, 'noPermission');
  assert.equal(groupFinanceStatus({ ...base, allowed: false }).kind, 'noPermission');
  assert.equal(groupFinanceStatus({ ...base, data: { ...DATA, branches: [] } }).kind, 'empty');
  assert.equal(groupFinanceStatus({ ...base, data: DATA }).kind, 'ready');
  assert.equal(mayRead(null), false);
  assert.equal(mayRead('R'), true);
});

test('the rail has Consolidated finance in the Group pillar, on group_finance, with an icon and both languages', () => {
  const pillar = NAV.find((g) => g.items.some((i) => i.to === '/group/finance'));
  assert.equal(pillar.pillar, 'Group');
  const entry = pillar.items.find((i) => i.to === '/group/finance');
  assert.equal(entry.module, 'group_finance', 'a permission row, not a role');
  assert.ok(ICON_NAMES.includes(entry.icon));
  for (const lang of ['en', 'hi']) assert.ok(stringsFor(lang).nav.items[entry.label]);
});

// ------------------------------------------------------------- screen

test('the group P&L: months and the period, in rupees, with income, expenses and net', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: READER });
  assert.deepEqual(source.calls, [{ from: '2026-08', to: '2026-10' }], 'last three whole months by default');
  assert.equal(cell(m, 'fees_collected', '2026-09').textContent, '₹12,34,567.89');
  assert.equal(cell(m, 'payroll', '2026-09').textContent, '₹1,30,000.00');
  assert.equal(cell(m, 'net', 'total').textContent, inr(124456789 - 26000000));
  assert.match(m.$('[data-kpi="owed"]').textContent, /₹1,70,000\.00/);
  assert.equal(m.$$('[data-part="campuses"] [data-branch]').length, 2);
  await m.unmount();
});

test('a category with no source says "Not recorded", never ₹0.00', async () => {
  const m = await mount(fakeSource(), { modules: READER });
  for (const column of ['2026-08', '2026-09', 'total']) {
    assert.equal(cell(m, 'other_income', column).textContent, 'Not recorded');
    assert.equal(cell(m, 'other_expenses', column).textContent, 'Not recorded');
    assert.ok(cell(m, 'other_income', column).querySelector('[data-part="not-recorded"]'));
  }
  assert.match(m.$('[data-part="notes"]').textContent, /never counted as zero/);
  await m.unmount();
});

test('an empty month is a zero where it was recorded, and "Not recorded" where it was not', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: READER });
  assert.equal(cell(m, 'fees_collected', '2026-08').textContent, '₹0.00');
  const select = m.$('[data-part="scope"]');
  await act(async () => {
    select.value = 'b-South';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await settle();
  assert.equal(source.calls.length, 1, 'switching scope is not another read');
  assert.equal(m.$('[data-scope]').getAttribute('data-scope'), 'b-South');
  assert.equal(cell(m, 'fees_collected', '2026-08').textContent, 'Not recorded');
  assert.equal(cell(m, 'fees_collected', '2026-09').textContent, '₹0.00');
  assert.equal(cell(m, 'net', '2026-09').textContent, '−₹70,000.00');
  // South had issued no bill: its receivables are not recorded, not nothing owed.
  assert.ok(m.$('[data-part="ageing-not-recorded"]'));
  assert.match(m.$('[data-kpi="owed"]').textContent, /Not recorded/);
  assert.equal(m.$('[data-part="campuses"]'), null, 'the campus table is the group view');
  await m.unmount();
});

test('donations sit apart as restricted funds, and are not in net', async () => {
  const m = await mount(fakeSource(), { modules: READER });
  const restricted = m.$('[data-section="restricted_funds"]');
  assert.match(restricted.textContent, /Restricted funds \(not in net\)/);
  assert.equal(cell(m, 'donations_campaign', '2026-09').textContent, '₹5,00,000.00');
  assert.equal(cell(m, 'total-income', '2026-09').textContent, '₹12,34,567.89');
  await m.unmount();
});

test('receivables by age, with a bar for each bucket', async () => {
  const m = await mount(fakeSource(), { modules: READER });
  const ageingCard = m.$('[data-part="ageing"]');
  assert.equal(ageingCard.querySelectorAll('[data-bucket]').length, 6);
  assert.match(ageingCard.querySelector('[data-bucket="over90Paise"]').textContent, /₹40,000\.00/);
  assert.match(ageingCard.textContent, /as of 2026-10-15/);
  await m.unmount();
});

test('no inter-campus transfers recorded: the note says nothing was eliminated', async () => {
  const m = await mount(fakeSource(), { modules: READER });
  assert.match(m.$('[data-part="eliminations"]').textContent, /nothing is eliminated/);
  await m.unmount();
});

test('the period switch reads again in whole months', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: READER });
  await click(m.$('[data-part="spans"] [data-option="12"]'));
  await settle();
  assert.deepEqual(source.calls.at(-1), { from: '2025-11', to: '2026-10' });
  await m.unmount();
});

test('CSV export asks for the same period, and says so when it fails', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: READER });
  await click(m.$('[data-part="export"]'));
  await settle();
  assert.deepEqual(source.csvCalls, [{ from: '2026-08', to: '2026-10' }]);
  assert.equal(m.$('[data-part="export-failed"]'), null);
  await m.unmount();

  const failing = await mount(fakeSource({ csv: new GroupFinanceError(500) }), { modules: READER });
  await click(failing.$('[data-part="export"]'));
  await settle();
  assert.match(failing.$('[data-part="export-failed"]').textContent, /could not be exported/);
  await failing.unmount();
});

test('a single-campus user sees their one campus', async () => {
  const one = { ...DATA, branches: [north] };
  const m = await mount(fakeSource({ data: one }), { modules: READER });
  assert.equal(m.$$('[data-part="campuses"] [data-branch]').length, 1);
  assert.match(m.$('[data-part="period"]').textContent, /consolidated over 1 campus/);
  await m.unmount();
});

test('nothing recorded in the period is the empty state', async () => {
  const empty = {
    ...DATA,
    branches: DATA.branches.map((b) => ({ ...b, receivables: null, months: b.months.map((x) => ({ ...x, ...totals({}) })) })),
  };
  assert.equal(anyRecorded(empty), false);
  const m = await mount(fakeSource({ data: empty }), { modules: READER });
  assert.match(m.text(), /Nothing was recorded at any of your campuses/);
  assert.equal(m.$('[data-part="pnl"]'), null);
  await m.unmount();
});

test('no campus within the grant is the empty state', async () => {
  const m = await mount(fakeSource({ data: { ...DATA, branches: [] } }), { modules: READER });
  assert.match(m.text(), /No campus is within your role/);
  await m.unmount();
});

test('loading draws a skeleton before the figures arrive', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const m = await mount({ read: () => gate, csv: async () => '' }, { modules: READER });
  assert.ok(m.$('[role="status"]'));
  assert.equal(m.$('[data-part="pnl"]'), null);
  await act(async () => release(DATA));
  await settle();
  assert.ok(m.$('[data-part="pnl"]'));
  await m.unmount();
});

test('error offers a retry and says nothing changed', async () => {
  const m = await mount(fakeSource({ read: new GroupFinanceError(500) }), { modules: READER });
  assert.match(m.text(), /Nothing has been changed/);
  assert.equal(m.$('[data-part="pnl"]'), null);
  await m.unmount();
});

test('offline says so', async () => {
  const m = await mount(fakeSource({ read: new GroupFinanceError(0) }), { modules: READER });
  assert.match(m.text(), /You are offline/);
  await m.unmount();
});

test('without the cell: the no-permission state, and the API is never asked', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: OTHER });
  assert.equal(source.calls.length, 0);
  assert.equal(m.$('[data-part="pnl"]'), null);
  assert.equal(m.$('[data-part="spans"]'), null);
  await m.unmount();
});

test('a 403 from the API is the no-permission state', async () => {
  const m = await mount(fakeSource({ read: new GroupFinanceError(403) }), { modules: READER });
  assert.equal(m.$('[data-part="pnl"]'), null);
  assert.doesNotMatch(m.text(), /Nothing has been changed/);
  await m.unmount();
});

test('the whole screen reads in Hindi, and every string has a Hindi twin', async () => {
  const hi = stringsFor('hi');
  const m = await mount(fakeSource(), { modules: READER, locale: 'hi' });
  assert.match(m.text(), new RegExp(hi.groupFinance.title));
  assert.equal(cell(m, 'other_income', 'total').textContent, 'दर्ज नहीं');
  assert.equal(cell(m, 'fees_collected', '2026-09').textContent, '₹12,34,567.89', 'the same digits in Hindi');
  await m.unmount();
  const walk = (en, other, path) => {
    for (const key of Object.keys(en)) {
      assert.ok(key in other, `${path}.${key}`);
      if (typeof en[key] === 'string') assert.notEqual(other[key], en[key], `${path}.${key}`);
      else if (typeof en[key] === 'object') walk(en[key], other[key], `${path}.${key}`);
    }
  };
  walk(t.groupFinance, hi.groupFinance, 'groupFinance');
});
