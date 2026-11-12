import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Creator payouts (S4-WEB-17), against a fake API that records what it was
 * asked. What matters: failed and short settlements are drawn as needing
 * follow-up, a creator's name opens their statement (the API is asked for that
 * creator alone), a flag needs a note before anything is sent, a line flagged
 * by someone else (409) is stale, and a person without creator_payouts is told so.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/platform/payouts',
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
const { CreatorPayoutsScreen, needsFollowUp } = await import('../dist-test/platform/CreatorPayoutsScreen.js');
const { PayoutsError } = await import('../dist-test/platform/payouts.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const hi = stringsFor('hi');
const noop = () => undefined;

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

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
    // A form opens in a dialog, which is a portal: look in the page first, then in the dialog (S4-PLT-65).
    q: (sel) => container.querySelector(sel) ?? window.document.querySelector(`[role="dialog"] ${sel}`),
    all: (sel) => {
      const own = [...container.querySelectorAll(sel)];
      return own.length ? own : [...window.document.querySelectorAll(`[role="dialog"] ${sel}`)];
    },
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

async function type(el, value) {
  const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

function line(over = {}) {
  return {
    id: 'p1',
    sellerTenantId: 'c1',
    sellerName: 'Meera Iyer',
    state: 'settled',
    settlementRef: 'setl_123',
    settledOn: '2026-10-20',
    orderCount: 4,
    salesPaise: 400000,
    commissionPaise: 60000,
    commissionTaxPaise: 10800,
    refundsPaise: 0,
    netPaise: 329200,
    settledPaise: 329200,
    flaggedAt: null,
    flaggedBy: null,
    flagNote: null,
    syncedAt: '2026-10-20T00:00:00.000Z',
    ...over,
  };
}

const LINES = [
  line({ id: 'p1', state: 'failed', settledPaise: null, settlementRef: null, settledOn: null }),
  line({ id: 'p2', sellerTenantId: 'c2', sellerName: 'Arun Das', state: 'settled', settledPaise: 300000 }),
  line({ id: 'p3', state: 'pending', settledPaise: null, settlementRef: null, settledOn: null, netPaise: 100000 }),
  line({ id: 'p4', sellerTenantId: 'c2', sellerName: 'Arun Das', flaggedAt: '2026-10-21T00:00:00.000Z', flaggedBy: 'Asha', flagNote: 'Check the bank.' }),
];

function fakeSource({ rows = LINES, fail = null, flagFail = null } = {}) {
  const calls = [];
  return {
    calls,
    list: async (filter) => {
      calls.push(['list', filter]);
      if (fail !== null) throw new PayoutsError(fail);
      return rows.filter((p) => (!filter.state || p.state === filter.state) && (!filter.sellerTenantId || p.sellerTenantId === filter.sellerTenantId));
    },
    flag: async (id, note) => {
      calls.push(['flag', id, note]);
      if (flagFail !== null) throw new PayoutsError(flagFail);
      return { ...rows.find((p) => p.id === id), flaggedAt: '2026-10-31T00:00:00.000Z', flaggedBy: 'Ops', flagNote: note };
    },
  };
}

const rowOf = (ui, name) => ui.all('tr').filter((tr) => tr.textContent.includes(name));

test('failed, reversed and short settlements need follow-up; a full settlement does not', () => {
  assert.equal(needsFollowUp(LINES[0]), true);
  assert.equal(needsFollowUp(LINES[1]), true);
  assert.equal(needsFollowUp(line({ state: 'reversed' })), true);
  assert.equal(needsFollowUp(LINES[3]), false);
  assert.equal(needsFollowUp(LINES[2]), false);
});

test('every line shows with its money, and the headline counts what needs follow-up', async () => {
  const ui = await mount(h(CreatorPayoutsScreen, { source: fakeSource() }));
  assert.equal(ui.all('[data-part="stat-card"]').length, 4);
  assert.equal(ui.all('[data-part="state"]').length, 4);
  assert.match(ui.container.textContent, /Meera Iyer/);
  assert.match(ui.container.textContent, /Failed/);
  assert.ok(ui.q('[data-part="short"]'), 'the settlement short of net is called out');
  assert.match(ui.q('[data-part="flagged"]').textContent, /Flagged by Asha/);
  const statValues = ui.all('[data-part="stat-card"]').map((c) => c.textContent);
  assert.ok(statValues[0].includes('2'), `two lines need follow-up: ${statValues[0]}`);
  await ui.unmount();
});

test('a tab asks the API for that state alone', async () => {
  const source = fakeSource();
  const ui = await mount(h(CreatorPayoutsScreen, { source }));
  await click(ui.q('[data-tab="failed"]'));
  await settle();
  assert.ok(source.calls.some((c) => c[0] === 'list' && c[1].state === 'failed'));
  assert.equal(ui.all('[data-part="state"]').length, 1);
  await ui.unmount();
});

test('a creator’s name opens their statement, and back returns to everyone', async () => {
  const source = fakeSource();
  const ui = await mount(h(CreatorPayoutsScreen, { source }));
  await click(rowOf(ui, 'Arun Das')[0].querySelector('[data-part="open-statement"]'));
  await settle();
  assert.ok(source.calls.some((c) => c[0] === 'list' && c[1].sellerTenantId === 'c2'));
  assert.match(ui.q('[data-part="statement"]').textContent, /Statement: Arun Das/);
  assert.equal(rowOf(ui, 'Meera Iyer').length, 0);
  await click(ui.q('[data-part="statement-back"]'));
  await settle();
  assert.equal(ui.q('[data-part="statement"]'), null);
  assert.ok(rowOf(ui, 'Meera Iyer').length > 0);
  await ui.unmount();
});

test('a flag needs a note before anything is sent, then sends it', async () => {
  const source = fakeSource();
  const ui = await mount(h(CreatorPayoutsScreen, { source }));
  await click(ui.q('[data-part="flag"]'));
  assert.equal(ui.container.querySelector('[data-form="flag"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="flag"]'), 'it is in a dialog');
  await settle();
  await click(ui.q('[data-form="flag"] [data-part="confirm"]'));
  assert.match(ui.q('[data-part="refused"]').textContent, /at least 3/);
  assert.equal(source.calls.filter((c) => c[0] === 'flag').length, 0);
  await type(ui.q('[data-field="note"]'), 'Bank account closed; ask for a new one.');
  await click(ui.q('[data-form="flag"] [data-part="confirm"]'));
  await settle();
  assert.deepEqual(source.calls.find((c) => c[0] === 'flag'), ['flag', 'p1', 'Bank account closed; ask for a new one.']);
  assert.match(ui.q('[data-part="payouts-message"]').textContent, /Flagged for follow-up/);
  await ui.unmount();
});

test('a line flagged by someone else (409) is shown as stale, not retried', async () => {
  const source = fakeSource({ flagFail: 409 });
  const ui = await mount(h(CreatorPayoutsScreen, { source }));
  await click(ui.q('[data-part="flag"]'));
  await settle();
  await type(ui.q('[data-field="note"]'), 'Failed twice.');
  await click(ui.q('[data-form="flag"] [data-part="confirm"]'));
  await settle();
  assert.equal(source.calls.filter((c) => c[0] === 'flag').length, 1);
  assert.match(ui.q('[data-part="payouts-message"]').textContent, /Someone else flagged/);
  await ui.unmount();
});

test('a failed flag says nothing was flagged and keeps the form', async () => {
  const ui = await mount(h(CreatorPayoutsScreen, { source: fakeSource({ flagFail: 500 }) }));
  await click(ui.q('[data-part="flag"]'));
  await settle();
  await type(ui.q('[data-field="note"]'), 'Failed twice.');
  await click(ui.q('[data-form="flag"] [data-part="confirm"]'));
  await settle();
  assert.match(ui.q('[data-part="refused"]').textContent, /Nothing was flagged/);
  await ui.unmount();
});

test('the five states: loading, empty, error, offline and no permission', async () => {
  const empty = await mount(h(CreatorPayoutsScreen, { source: fakeSource({ rows: [] }) }));
  assert.match(empty.container.textContent, /No payout lines yet/);
  await empty.unmount();
  const refused = await mount(h(CreatorPayoutsScreen, { source: fakeSource({ fail: 403 }) }));
  assert.equal(refused.all('[data-part="stat-card"]').length, 0);
  assert.match(refused.container.textContent, /Creator payouts/);
  await refused.unmount();
  const broken = await mount(h(CreatorPayoutsScreen, { source: fakeSource({ fail: 500 }) }));
  assert.match(broken.container.textContent, /could not be loaded/);
  await broken.unmount();
  const offline = await mount(h(CreatorPayoutsScreen, { source: fakeSource({ fail: 0 }) }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
  const loading = await mount(h(CreatorPayoutsScreen, { source: { list: () => new Promise(() => {}), flag: async () => ({}) } }));
  assert.equal(loading.all('[data-part="state"]').length, 0);
  await loading.unmount();
});

test('the screen reads in Hindi', async () => {
  const ui = await mount(h(CreatorPayoutsScreen, { source: fakeSource() }), { locale: 'hi' });
  assert.match(ui.container.textContent, new RegExp(hi.payouts.title));
  await ui.unmount();
});
