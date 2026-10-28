import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Fee-default risk (S4-WEB-10): the console's half of S4-AI-06.
 *
 * Held here: every score is drawn with the reasons that make it up, a confirm
 * says nothing is sent until then, a reject without a reason is blocked, a
 * guardian who opted out of every channel is shown as unreachable rather than
 * given a channel, 409 and 410 say what happened, and the five states in two
 * languages with no controls for a reader.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/fee-risk',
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
const { FeeRiskScreen, feeRiskStatus, failure } = await import('../dist-test/fee-risk/FeeRiskScreen.js');
const { pointsOf, unreachable, expired } = await import('../dist-test/fee-risk/fee-risk.js');
const { FeeRiskError } = await import('../dist-test/fee-risk/fee-risk.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { ICON_NAMES } = await import('../dist-test/shell/icons.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;

const FUTURE = '2099-01-01T00:00:00.000Z';
const item = (over = {}) => ({
  proposalId: 'p-1',
  invoiceId: 'i-1',
  invoiceNumber: 'INV/2026-27/000123',
  studentId: 's-1',
  studentName: 'Asha Menon',
  dueOn: '2026-09-28',
  score: 41,
  band: 'medium',
  confidence: 0.9,
  reasons: [
    { signal: 'days_overdue', detail: 'This bill is 30 day(s) past its due date.', weight: 11.7 },
    { signal: 'part_payments', detail: 'Two part payments were made and a balance remains.', weight: 29.3 },
  ],
  recipients: [
    { userId: 'u-1', name: 'Meera Menon', channel: 'whatsapp', why: '3 of 4 earlier whatsapp reminder(s) were followed by a payment.' },
    { userId: 'u-2', name: 'Ravi Menon', channel: null, why: 'Has opted out of every channel.' },
  ],
  sendAfter: '2026-10-29T04:30:00.000Z',
  model: 'baseline/fee-default-1',
  proposedAt: '2026-10-28T03:00:00.000Z',
  expiresAt: FUTURE,
  ...over,
});
const NOBODY = item({
  proposalId: 'p-2',
  studentName: 'Rohan Verma',
  score: 72,
  band: 'high',
  reasons: [{ signal: 'days_overdue', detail: 'This bill is 80 day(s) past its due date.', weight: 72 }],
  recipients: [{ userId: 'u-3', name: 'Sunita Verma', channel: null, why: 'Has opted out of every channel.' }],
  sendAfter: null,
});

function fakeSource(over = {}) {
  const calls = { list: 0, run: 0, confirm: [], reject: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    async list() {
      calls.list += 1;
      fail('list');
      return over.list ?? { items: [item(), NOBODY] };
    },
    async run() {
      calls.run += 1;
      fail('run');
      return { asked: 12, proposed: 10, replayed: 2, limit: 50 };
    },
    async confirm(id) {
      calls.confirm.push(id);
      fail('confirm');
      return { id, status: 'accepted', replayed: false };
    },
    async reject(id, reason) {
      calls.reject.push([id, reason]);
      fail('reject');
      return { id, status: 'rejected', replayed: false };
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 300))));

async function mount(source, { modules, locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(FeeRiskScreen, { source }));
  await act(async () => {
    root.render(
      h(
        TenantProvider,
        { value: tenant() },
        modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen,
      ),
    );
  });
  await settle();
  return {
    container,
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

async function type(el, value) {
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

const WRITER = [{ key: 'invoicing_payments', level: 'W' }];
const READER = [{ key: 'invoicing_payments', level: 'R' }];
const card = (m, id) => m.$(`[data-nudge="${id}"]`);

// ------------------------------------------------------------- helpers

test('points, reachability and expiry', () => {
  assert.equal(pointsOf(11.7), '11.7');
  assert.equal(pointsOf(12), '12');
  assert.equal(pointsOf(null), '0');
  assert.equal(unreachable(item()), false, 'one channel is enough');
  assert.equal(unreachable(NOBODY), true);
  assert.equal(unreachable({ recipients: [] }), true);
  assert.equal(expired({ expiresAt: '2020-01-01T00:00:00.000Z' }), true);
  assert.equal(expired({ expiresAt: FUTURE }), false);
});

test('status: loading, error, no-permission, empty and ready', () => {
  const base = { t, list: null, status: null, offline: false, roles: ['accountant'], allowed: true, onRetry: noop };
  assert.equal(feeRiskStatus(base).kind, 'loading');
  assert.equal(feeRiskStatus({ ...base, status: 500 }).kind, 'error');
  assert.equal(feeRiskStatus({ ...base, status: 403 }).kind, 'noPermission');
  assert.equal(feeRiskStatus({ ...base, allowed: false }).kind, 'noPermission');
  assert.equal(feeRiskStatus({ ...base, list: { items: [] } }).kind, 'empty');
  assert.equal(feeRiskStatus({ ...base, list: { items: [item()] } }).kind, 'ready');
});

test('failure names 409, 410, 422 and offline', () => {
  assert.equal(failure(t, new FeeRiskError(409)).kind, 'stale');
  assert.equal(failure(t, new FeeRiskError(410)).kind, 'expired');
  assert.equal(failure(t, new FeeRiskError(422, 'No reachable guardian')).kind, 'unreachable');
  assert.equal(failure(t, new FeeRiskError(0)).heading, t.feeRisk.offlineWrite);
  assert.equal(failure(t, new Error('x')).heading, t.feeRisk.actionFailed);
});

test('the rail has a Fee risk entry on invoicing_payments, with an icon and both languages', () => {
  const entry = NAV.flatMap((g) => g.items).find((i) => i.to === '/fee-risk');
  assert.ok(entry);
  assert.equal(entry.module, 'invoicing_payments');
  assert.ok(ICON_NAMES.includes(entry.icon));
  assert.equal(stringsFor('en').nav.items[entry.label], 'Fee risk');
  assert.ok(stringsFor('hi').nav.items[entry.label]);
});

// ------------------------------------------------------------- screen

test('a score is drawn with every reason and its points, the channel and the time', async () => {
  const m = await mount(fakeSource(), { modules: WRITER });
  const c = card(m, 'p-1');
  assert.ok(c);
  assert.match(c.textContent, /41 of 100/);
  assert.match(c.textContent, /Medium risk/);
  const reasons = [...c.querySelectorAll('[data-reason]')];
  assert.equal(reasons.length, 2);
  assert.match(reasons[0].textContent, /\+11\.7 points/);
  assert.match(reasons[0].textContent, /30 day\(s\) past its due date/);
  assert.match(reasons[1].textContent, /\+29\.3 points/);
  assert.match(c.querySelector('[data-part="reasons-total"]').textContent, /\+41 points/, 'the reasons add up to the score');
  assert.match(c.querySelector('[data-channel="whatsapp"]').textContent, /WhatsApp/);
  assert.ok(c.querySelector('[data-part="send-after"]'));
  assert.doesNotMatch(c.textContent, /religion|caste|gender|income/i, 'no protected attribute is drawn');
  await m.unmount();
});

test('a score with no reasons is never drawn as a bare number', async () => {
  const m = await mount(fakeSource({ list: { items: [item({ reasons: [] })] } }), { modules: WRITER });
  const c = card(m, 'p-1');
  assert.ok(c.querySelector('[data-part="no-reasons"]'));
  await m.unmount();
});

test('confirm says nothing is sent until then, then queues one proposal and removes it', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  assert.match(card(m, 'p-1').querySelector('[data-part="nothing-sent"]').textContent, /Nothing is sent until you confirm/);
  await click(card(m, 'p-1').querySelector('[data-action="confirm"]'));
  await settleMotion();
  assert.deepEqual(source.calls.confirm, ['p-1']);
  assert.equal(card(m, 'p-1'), null);
  assert.ok(card(m, 'p-2'), 'the other proposal is untouched');
  assert.match(m.$('[data-part="notice"]').textContent, /Asha Menon/);
  await m.unmount();
});

test('there is no bulk confirm', async () => {
  const m = await mount(fakeSource(), { modules: WRITER });
  assert.equal(m.$$('[data-action="confirm"]').length, 1, 'one per reachable proposal, none for all');
  assert.equal(m.$('[data-action="confirm-all"]'), null);
  await m.unmount();
});

test('reject without a reason is blocked, then goes with the reason', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  await click(card(m, 'p-1').querySelector('[data-action="reject"]'));
  await click(card(m, 'p-1').querySelector('[data-action="reject-send"]'));
  assert.equal(source.calls.reject.length, 0, 'nothing was sent');
  assert.ok(card(m, 'p-1').querySelector('[data-part="reason-required"]'));
  await type(card(m, 'p-1').querySelector('textarea'), '   ');
  await click(card(m, 'p-1').querySelector('[data-action="reject-send"]'));
  assert.equal(source.calls.reject.length, 0, 'blank is still no reason');
  await type(card(m, 'p-1').querySelector('textarea'), 'Parent paid in cash this morning');
  await click(card(m, 'p-1').querySelector('[data-action="reject-send"]'));
  await settleMotion();
  assert.deepEqual(source.calls.reject, [['p-1', 'Parent paid in cash this morning']]);
  assert.equal(card(m, 'p-1'), null);
  await m.unmount();
});

test('a guardian who opted out of every channel is shown as unreachable, with no channel and no confirm', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  const c = card(m, 'p-2');
  assert.ok(c.querySelector('[data-part="unreachable"]'));
  assert.match(c.textContent, /Telephone the family/);
  assert.match(c.querySelector('[data-recipient="u-3"]').textContent, /opted out of every channel/);
  assert.equal(c.querySelector('[data-channel="whatsapp"], [data-channel="sms"], [data-channel="push"]'), null);
  assert.equal(c.querySelector('[data-action="confirm"]'), null);
  assert.ok(c.querySelector('[data-action="reject"]'), 'it can still be rejected');
  assert.equal(c.querySelector('[data-part="send-after"]'), null);
  await m.unmount();
});

test('409 says it was already decided and offers a refresh; the card stays', async () => {
  const source = fakeSource({ confirm: new FeeRiskError(409) });
  const m = await mount(source, { modules: WRITER });
  await click(card(m, 'p-1').querySelector('[data-action="confirm"]'));
  const p = card(m, 'p-1').querySelector('[data-part="problem"]');
  assert.equal(p.getAttribute('data-kind'), 'stale');
  assert.match(p.textContent, /already decided/);
  const before = source.calls.list;
  await click(card(m, 'p-1').querySelector('[data-action="refresh"]'));
  await settle();
  assert.equal(source.calls.list, before + 1);
  await m.unmount();
});

test('410 says it expired and leaves reject as the only choice', async () => {
  const source = fakeSource({ confirm: new FeeRiskError(410) });
  const m = await mount(source, { modules: WRITER });
  await click(card(m, 'p-1').querySelector('[data-action="confirm"]'));
  const c = card(m, 'p-1');
  assert.equal(c.querySelector('[data-part="problem"]').getAttribute('data-kind'), 'expired');
  assert.match(c.textContent, /expired/);
  assert.equal(c.querySelector('[data-action="confirm"]'), null);
  assert.ok(c.querySelector('[data-action="reject"]'));
  await m.unmount();
});

test('an already-expired proposal offers only reject', async () => {
  const m = await mount(fakeSource({ list: { items: [item({ expiresAt: '2020-01-01T00:00:00.000Z' })] } }), { modules: WRITER });
  assert.equal(card(m, 'p-1').querySelector('[data-action="confirm"]'), null);
  assert.ok(card(m, 'p-1').querySelector('[data-action="reject"]'));
  await m.unmount();
});

test('running a pass reports what it did and reloads the list', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: WRITER });
  await click(m.$('[data-action="run"]'));
  await settle();
  assert.equal(source.calls.run, 1);
  assert.equal(source.calls.list, 2);
  assert.match(m.$('[data-part="run-result"]').textContent, /12 overdue/);
  await m.unmount();
});

test('a failed run says so and changes nothing', async () => {
  const m = await mount(fakeSource({ run: new FeeRiskError(503) }), { modules: WRITER });
  await click(m.$('[data-action="run"]'));
  await settle();
  assert.match(m.$('[data-part="run-problem"]').textContent, /not available/);
  await m.unmount();
});

test('loading draws a skeleton before the list arrives', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const source = { ...fakeSource(), list: () => gate };
  const m = await mount(source, { modules: WRITER });
  assert.ok(m.$('[role="status"]'));
  assert.equal(m.$('[data-nudge]'), null);
  await act(async () => release({ items: [item()] }));
  await settle();
  assert.ok(card(m, 'p-1'));
  await m.unmount();
});

test('empty says so and offers the run', async () => {
  const m = await mount(fakeSource({ list: { items: [] } }), { modules: WRITER });
  assert.match(m.text(), /No overdue bill has an open reminder/);
  assert.equal(m.$('[data-nudge]'), null);
  await m.unmount();
});

test('error offers a retry and says nothing changed', async () => {
  const m = await mount(fakeSource({ list: new FeeRiskError(500) }), { modules: WRITER });
  assert.match(m.text(), /Nothing has been changed/);
  assert.equal(m.$('[data-nudge]'), null);
  await m.unmount();
});

test('a reader gets the no-permission state and never reaches the API', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: READER });
  assert.equal(source.calls.list, 0);
  assert.equal(m.$('[data-nudge]'), null);
  assert.equal(m.$('[data-action="run"]'), null);
  await m.unmount();
});

test('a 403 from the API is the no-permission state', async () => {
  const m = await mount(fakeSource({ list: new FeeRiskError(403) }), { modules: WRITER });
  assert.equal(m.$('[data-nudge]'), null);
  assert.equal(m.$('[data-action="run"]') !== null, true, 'the run button is only hidden by the module level');
  await m.unmount();
});

test('the whole screen reads in Hindi', async () => {
  const m = await mount(fakeSource(), { modules: WRITER, locale: 'hi' });
  const hi = stringsFor('hi');
  assert.match(m.text(), new RegExp(hi.feeRisk.title));
  assert.match(card(m, 'p-1').textContent, /व्हाट्सऐप/);
  assert.match(card(m, 'p-2').textContent, /परिवार को फ़ोन करें/);
  await m.unmount();
});
