import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Claude usage and insights across the schools (owner, 2026-11-01), against
 * a fake usage API that records which window it was asked for.
 *
 * What matters: all five states; the four headline numbers against the span
 * before; the window switch asks again; and the insights say only what the
 * numbers hold - a model that costs more than its share, the work teachers
 * trust least, a school near its cap, a school paying for nothing.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/platform/claude-usage',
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
const { ClaudeUsageScreen, usageInsights, usageStatus } = await import('../dist-test/platform/ClaudeUsageScreen.js');
const { UsageError } = await import('../dist-test/platform/usage.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const hi = stringsFor('hi');
const noop = () => undefined;

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

async function mount(source, { locale } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const element = h(ClaudeUsageScreen, { source });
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

const slice = (key, over = {}) => ({ key, proposals: 0, accepted: 0, rejected: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, ...over });
const school = (over = {}) => ({
  id: 'sch-1',
  name: 'Greenwood Public',
  slug: 'greenwood',
  enabled: true,
  tier: 'auto',
  monthlyCapUsd: 20,
  spentThisMonthUsd: 16,
  capReached: false,
  proposals: 200,
  accepted: 150,
  rejected: 30,
  costUsd: 30,
  lastUsedAt: '2026-10-31T10:00:00.000Z',
  ...over,
});

function usage(over = {}) {
  const daily = Array.from({ length: 30 }, (_, i) => ({
    day: `2026-10-${String(i + 2).padStart(2, '0')}`.replace('2026-10-32', '2026-11-01'),
    proposals: 6,
    accepted: 5,
    rejected: 1,
    costUsd: 1,
    inputTokens: 1000,
    outputTokens: 300,
  }));
  return {
    days: 30,
    from: '2026-10-03',
    to: '2026-11-01',
    totals: {
      proposals: 200,
      accepted: 150,
      rejected: 30,
      pending: 20,
      inputTokens: 1_200_000,
      outputTokens: 300_000,
      costUsd: 30,
      previousProposals: 160,
      previousCostUsd: 20,
      schoolsOn: 2,
      schoolsUsing: 1,
    },
    daily,
    byKind: [
      slice('paper', { proposals: 40, accepted: 25, rejected: 15, costUsd: 18 }),
      slice('ocr', { proposals: 160, accepted: 125, rejected: 15, costUsd: 12 }),
    ],
    byModel: [
      slice('claude-opus-4-1', { proposals: 20, costUsd: 15, inputTokens: 200_000, outputTokens: 100_000 }),
      slice('claude-haiku-4-5', { proposals: 180, costUsd: 15 }),
    ],
    schools: [school(), school({ id: 'sch-2', name: 'Riverdale High', proposals: 0, accepted: 0, rejected: 0, costUsd: 0, spentThisMonthUsd: 0, lastUsedAt: null })],
    ...over,
  };
}

function fake(answer = () => usage()) {
  const asked = [];
  return {
    asked,
    source: {
      async usage(days) {
        asked.push(days);
        return answer(days);
      },
    },
  };
}

test('loading: a skeleton that mirrors the cards', async () => {
  const m = await mount({ usage: () => new Promise(() => {}) });
  assert.ok(m.q('[data-skeleton="claude-usage"]'));
  await m.unmount();
});

test('ready: the four numbers against the span before, every day, and each school', async () => {
  const { source, asked } = fake();
  const m = await mount(source);
  assert.deepEqual(asked, [{ days: 30 }]);
  assert.match(m.q('[data-part="kpi-spend"] [data-part="value"]').textContent, /\$30\.00/);
  assert.match(m.q('[data-part="kpi-spend"] [data-part="delta"]').textContent, /\+50% on the 30 days before/);
  assert.match(m.q('[data-part="kpi-proposals"] [data-part="delta"]').textContent, /\+25%/);
  // 150 of 180 decided.
  assert.match(m.q('[data-part="kpi-accepted"] [data-part="value"]').textContent, /83%/);
  assert.match(m.q('[data-part="kpi-tokens"] [data-part="value"]').textContent, /1\.5M/);
  assert.equal(m.all('[data-day]').length, 30);
  assert.equal(m.all('tr[data-school]').length, 2);
  assert.match(m.q('tr[data-school="sch-2"]').textContent, /Never/);
  assert.match(m.q('[data-kind="paper"]').textContent, /Drafting papers/);
  await m.unmount();
});

test('the window switch asks for that many days', async () => {
  const { source, asked } = fake();
  const m = await mount(source);
  await click(m.q('[data-part="window"] [data-days="7"]'));
  await settle();
  assert.deepEqual(asked, [{ days: 30 }, { days: 7 }]);
  await m.unmount();
});

test('custom starts from the span on screen, with a picker for each end', async () => {
  const { source, asked } = fake();
  const m = await mount(source);
  await click(m.q('[data-part="window"] [data-days="custom"]'));
  await settle();
  assert.ok(m.q('[data-part="custom-range"]'));
  assert.deepEqual(asked.at(-1), { from: '2026-10-03', to: '2026-11-01' });
  await m.unmount();
});

test('insights: only what the numbers hold', () => {
  const said = usageInsights(usage(), t);
  const by = Object.fromEntries(said.map((x) => [x.key, x.text]));
  assert.match(by.trend, /up 50%/);
  // Opus: 10% of proposals, 50% of spend; 200K in and 100K out at Sonnet's $3/$15 is $2.10.
  assert.match(by.opus, /10% of the work but takes 50%/);
  assert.match(by.opus, /\$12\.90 less/);
  assert.match(by.low, /Drafting papers: teachers accept only 63%/);
  assert.match(by.high, /Reading answer sheets: 89% accepted/);
  assert.match(by.pending, /20 proposals are waiting/);
  assert.match(by['cap-sch-1'], /used 80% of its \$20\.00 cap/);
  assert.match(by.idle, /1 school has the add-on on but used nothing in 30 days/);
  assert.ok(by.pace);
});

test('insights: a quiet period says nothing it cannot back', () => {
  const quiet = usage({
    totals: { ...usage().totals, costUsd: 0, previousCostUsd: 0, pending: 0 },
    daily: [],
    byKind: [],
    byModel: [],
    schools: [school({ enabled: false, proposals: 0, monthlyCapUsd: null, spentThisMonthUsd: 0 })],
  });
  assert.deepEqual(usageInsights(quiet, t), []);
});

test('a reached cap is said as reached', () => {
  const said = usageInsights(usage({ schools: [school({ capReached: true })] }), t);
  assert.match(said.find((x) => x.key === 'cap-sch-1').text, /reached its monthly cap/);
});

test('empty, no permission, error and offline', async () => {
  const empty = await mount(fake(() => usage({ schools: [] })).source);
  assert.match(empty.container.textContent, /no schools on this deployment/);
  await empty.unmount();

  const denied = await mount(
    fake(() => {
      throw new UsageError(403);
    }).source,
  );
  assert.match(denied.container.textContent, /platform ai addon/);
  await denied.unmount();

  const off = await mount(
    fake(() => {
      throw new UsageError(0);
    }).source,
  );
  assert.match(off.container.textContent, /You are offline/);
  await off.unmount();

  assert.equal(usageStatus({ t, usage: null, failure: 500, roles: [], onRetry: noop }).kind, 'error');
});

test('Hindi: the page and every insight are translated', async () => {
  const m = await mount(fake().source, { locale: 'hi' });
  assert.match(m.container.textContent, /Claude उपयोग/);
  for (const key of Object.keys(t.claudeUsage)) assert.ok(key in hi.claudeUsage, `hi lacks ${key}`);
  for (const key of Object.keys(t.claudeUsage.insight)) {
    assert.notEqual(String(hi.claudeUsage.insight[key]), String(t.claudeUsage.insight[key]), key);
  }
  await m.unmount();
});
