import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Integrations (S4-PLT-16, S4-PLT-23), against a fake source that records
 * what it was asked.
 *
 * What matters: the key in use is shown masked and never asked for; Test
 * connection records what the provider said; pausing sends exactly the switch
 * and the card says paused; a refusal is said in words and changes nothing.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/platform/integrations', pretendToBeVisual: true });
const { window } = dom;
const install = (name, value) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.matchMedia = window.matchMedia;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { SystemScreen, IntegrationError } = await import('../dist-test/platform/SystemScreen.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

async function mount(element) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'op', name: 'Ops', roles: ['platform_operator'] } }) }, element));
  });
  await settle();
  return { container, q: (sel) => container.querySelector(sel), unmount: () => act(async () => root.unmount()) };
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

const item = (over = {}) => ({
  key: 'razorpay',
  name: 'Razorpay',
  state: 'connected',
  detail: 'Test keys are set, with the webhook secret.',
  purpose: 'Fee payments.',
  identity: 'rzp_test_…3456',
  rotatedAt: '2026-10-01T00:00:00.000Z',
  testable: true,
  pausable: false,
  paused: false,
  note: '',
  lastTest: null,
  ...over,
});
const whatsapp = item({ key: 'whatsapp', name: 'WhatsApp Business', identity: '…7890', rotatedAt: null, pausable: true, testable: false });
const status = () => ({
  checkedAt: '2026-11-02T08:00:00.000Z',
  environment: 'development',
  version: 'local',
  integrations: [item(), whatsapp],
  health: [],
});

function fake(over = {}) {
  const calls = { test: [], change: [] };
  return {
    calls,
    source: {
      status: async () => status(),
      test: async (key) => {
        calls.test.push(key);
        if (over.test) return over.test();
        return item({ lastTest: { at: '2026-11-02T08:01:00.000Z', ok: false, detail: 'Razorpay refused the keys (401).', by: 'Ops' } });
      },
      change: async (key, body) => {
        calls.change.push([key, body]);
        if (over.change) return over.change();
        return { ...whatsapp, ...body };
      },
    },
  };
}

test('ready: the key in use masked, its rotation, never tested, and the keys-on-the-server note', async () => {
  const m = await mount(h(SystemScreen, { source: fake().source, section: 'integrations' }));
  const card = m.q('[data-integration="razorpay"]');
  assert.match(card.querySelector('[data-part="identity"]').textContent, /rzp_test_…3456/);
  assert.match(card.querySelector('[data-part="rotated"]').textContent, /Rotated 1 Oct 2026/);
  assert.match(m.q('[data-integration="whatsapp"] [data-part="rotated"]').textContent, /not recorded/);
  assert.match(card.querySelector('[data-part="last-test"]').textContent, /Not tested/);
  assert.equal(m.container.querySelectorAll('input').length, 0, 'no key is ever typed here');
  assert.match(m.q('[data-part="secrets-note"]').textContent, /Secrets Manager/);
  assert.equal(m.q('[data-integration="whatsapp"] [data-part="test"]'), null, 'no test where there is none');
  await m.unmount();
});

test('Test connection: asked once, and what the provider said replaces the card', async () => {
  const { source, calls } = fake();
  const m = await mount(h(SystemScreen, { source, section: 'integrations' }));
  await click(m.q('[data-integration="razorpay"] [data-part="test"]'));
  await settle();
  assert.deepEqual(calls.test, ['razorpay']);
  assert.match(m.q('[data-integration="razorpay"] [data-part="test-result"]').textContent, /Failing/);
  const said = m.q('[data-integration="razorpay"] [data-part="last-test"]').textContent;
  assert.match(said, /by Ops/);
  assert.match(said, /refused the keys \(401\)/);
  await m.unmount();
});

test('pause: exactly the switch is sent, and the card says paused and offers resume', async () => {
  const { source, calls } = fake();
  const m = await mount(h(SystemScreen, { source, section: 'integrations' }));
  assert.equal(m.q('[data-integration="razorpay"] [data-part="pause"]'), null, 'payments cannot be paused');
  await click(m.q('[data-integration="whatsapp"] [data-part="pause"]'));
  await settle();
  assert.deepEqual(calls.change, [['whatsapp', { paused: true }]]);
  const card = m.q('[data-integration="whatsapp"]');
  assert.equal(card.getAttribute('data-paused'), 'true');
  assert.match(card.querySelector('[data-part="state"]').textContent, /Paused/);
  assert.ok(card.querySelector('[data-part="resume"]'));
  await m.unmount();
});

test('a note: a refusal is said and the draft kept; then sent and shown', async () => {
  let fail = true;
  const { source, calls } = fake({
    change: async () => {
      if (fail) throw new IntegrationError(403);
      return { ...whatsapp, note: 'Account owner: accounts team. Runbook in docs.' };
    },
  });
  const m = await mount(h(SystemScreen, { source, section: 'integrations' }));
  await click(m.q('[data-integration="whatsapp"] [data-part="edit-note"]'));
  await type(m.q('[data-integration="whatsapp"] [data-field="note"]'), 'Account owner: accounts team. Runbook in docs.');
  await click(m.q('[data-integration="whatsapp"] [data-part="save-note"]'));
  await settle();
  assert.match(m.q('[data-integration="whatsapp"] [data-part="refused"]').textContent, /may read integrations but not change/);
  assert.ok(m.q('[data-integration="whatsapp"] [data-field="note"]'), 'the draft stays');
  fail = false;
  await click(m.q('[data-integration="whatsapp"] [data-part="save-note"]'));
  await settle();
  assert.deepEqual(calls.change.at(-1), ['whatsapp', { note: 'Account owner: accounts team. Runbook in docs.' }]);
  assert.match(m.q('[data-integration="whatsapp"] [data-part="note-text"]').textContent, /Runbook in docs/);
  await m.unmount();
});

test('a 409 says what the server said; offline says offline', async () => {
  let error = new IntegrationError(409, 'Razorpay is not set on this server, so there is nothing to test.');
  const m = await mount(
    h(SystemScreen, {
      source: fake({
        test: async () => {
          throw error;
        },
      }).source,
      section: 'integrations',
    }),
  );
  await click(m.q('[data-integration="razorpay"] [data-part="test"]'));
  await settle();
  assert.match(m.q('[data-integration="razorpay"] [data-part="refused"]').textContent, /nothing to test/);
  error = new IntegrationError(0);
  await click(m.q('[data-integration="razorpay"] [data-part="test"]'));
  await settle();
  assert.match(m.q('[data-integration="razorpay"] [data-part="refused"]').textContent, /offline/);
  await m.unmount();
});

test('loading, no permission and error states', async () => {
  const fails = (status) => ({
    status: async () => {
      throw Object.assign(new Error('x'), { status });
    },
  });
  const loading = await mount(h(SystemScreen, { source: { status: () => new Promise(() => {}) }, section: 'integrations' }));
  assert.ok(loading.q('[data-skeleton="system"]'));
  await loading.unmount();
  const denied = await mount(h(SystemScreen, { source: fails(403), section: 'integrations' }));
  assert.match(denied.container.textContent, /platform tenants/);
  await denied.unmount();
  const broken = await mount(h(SystemScreen, { source: fails(500), section: 'integrations' }));
  assert.match(broken.container.textContent, /could not be read/);
  await broken.unmount();
});

test('Hindi has every key', () => {
  const en = stringsFor('en').platformSystem;
  const hi = stringsFor('hi').platformSystem;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  assert.notEqual(hi.pause, en.pause);
});

// ------------------------------------------------------------- health (S4-PLT-24)

const minute = (i, requests, errors) => ({ at: new Date(Date.UTC(2026, 10, 2, 2, i)).toISOString(), requests, errors, p95Ms: requests ? 120 : null });
const healthStatus = () => ({
  ...status(),
  health: [
    { key: 'database', name: 'Database', state: 'down', detail: 'PostgreSQL did not answer.', ms: 2500 },
    { key: 'jobs', name: 'Background jobs', state: 'warn', detail: 'Chat releases failed its last run: timeout.', ms: null },
  ],
  alerts: [{ key: 'database', name: 'Database', since: '2026-11-02T02:00:00.000Z', detail: 'PostgreSQL did not answer.' }],
  vitals: {
    windowMinutes: 15,
    requests: 120,
    errors: 9,
    errorRate: 0.075,
    p50Ms: 40,
    p95Ms: 310,
    perMinute: Array.from({ length: 15 }, (_, i) => minute(i, i === 14 ? 30 : 6, i === 14 ? 9 : 0)),
  },
  database: { sizeBytes: 41_943_040, connections: 90, maxConnections: 100, migration: '0222' },
  jobs: [
    { key: 'notifications', name: 'Notifications', state: 'ok', everyMs: 15_000, lastRunAt: '2026-11-02T07:59:50.000Z', lastOk: true, lastError: null, runs: 40, failures: 0 },
    { key: 'chat_releases', name: 'Chat releases', state: 'warn', everyMs: 30_000, lastRunAt: '2026-11-02T07:59:40.000Z', lastOk: false, lastError: 'timeout', runs: 20, failures: 1 },
  ],
  work: [
    { key: 'notifications', name: 'Notifications', rule: 'Waiting more than 10 minutes past their retry time.', stuck: 12, failed: 2, schools: [{ id: 's-1', name: 'Greenwood', stuck: 12, failed: 2 }] },
    { key: 'sms', name: 'Text messages', rule: 'Queued more than 10 minutes and not sent.', stuck: 0, failed: 0, schools: [] },
  ],
});
const history = (over = {}) => ({
  from: '2026-11-01T08:00:00.000Z',
  to: '2026-11-02T08:00:00.000Z',
  checks: [
    {
      key: 'database',
      name: 'Database',
      uptimePct: 97.5,
      outages: 1,
      segments: [
        { state: 'ok', from: '2026-11-01T08:00:00.000Z', to: '2026-11-02T07:24:00.000Z', detail: 'fine' },
        { state: 'down', from: '2026-11-02T07:24:00.000Z', to: '2026-11-02T08:00:00.000Z', detail: 'gone' },
      ],
    },
    { key: 'ai', name: 'Claude service', uptimePct: null, outages: 0, segments: [] },
  ],
  ...over,
});

test('health: the alert, the API minutes, the database, a failing job and stuck work at a named school', async () => {
  const asked = [];
  const source = { status: async () => healthStatus(), history: async (from, to) => (asked.push([from, to]), history()) };
  const m = await mount(h(SystemScreen, { source, section: 'health' }));
  assert.match(m.q('[data-part="alerts"]').textContent, /1 check has been down for 5 minutes or more.*Database/);
  assert.match(m.q('[data-part="vitals"]').textContent, /120/);
  assert.match(m.q('[data-part="vitals"]').textContent, /9 · 7\.5%/);
  assert.equal(m.container.querySelectorAll('[data-minute]').length, 15);
  assert.match(m.q('[data-part="connections"]').textContent, /90 of 100 connections/);
  assert.match(m.q('[data-job="chat_releases"] [data-part="job-state"]').textContent, /Last run failed/);
  assert.match(m.q('[data-job="chat_releases"] [data-part="job-error"]').textContent, /timeout/);
  assert.equal(m.q('[data-job="notifications"] [data-part="job-error"]'), null);
  assert.equal(m.q('[data-queue="notifications"] [data-part="stuck"]').textContent, '12');
  assert.equal(m.q('[data-queue="notifications"] a').getAttribute('href'), '/platform/tenants/s-1');
  assert.match(m.q('[data-queue="sms"]').textContent, /Nothing stuck/);
  await settle();
  assert.equal(asked.length, 1, 'the last 24 hours, once');
  assert.match(m.q('[data-history="database"] [data-part="uptime"]').textContent, /97\.50% up/);
  assert.deepEqual([...m.container.querySelectorAll('[data-history="database"] [data-state]')].map((e) => e.getAttribute('data-state')), ['ok', 'down']);
  assert.match(m.q('[data-history="ai"] [data-part="uptime"]').textContent, /No data/);
  assert.equal(m.q('[data-part="recorded-since"]'), null, 'recorded from the start of the range');
  await m.unmount();
});

test('history: a period reloads it; custom waits for both dates; a failure is said', async () => {
  const asked = [];
  let fail = false;
  const source = {
    status: async () => healthStatus(),
    history: async (from, to) => {
      asked.push([from, to]);
      if (fail) throw new Error('x');
      return history();
    },
  };
  const m = await mount(h(SystemScreen, { source, section: 'health' }));
  await settle();
  await click(m.q('[data-period="week"]'));
  await settle();
  assert.equal(asked.length, 2);
  const [from, to] = asked[1];
  assert.equal(Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000), 7);
  await click(m.q('[data-period="custom"]'));
  await settle();
  assert.ok(m.q('[data-part="custom-range"]'), 'From and To are offered');
  assert.match(asked.at(-1)[0], /^\d{4}-\d{2}-\d{2}$/, 'custom starts from the range on screen, as days');
  fail = true;
  await click(m.q('[data-period="month"]'));
  await settle();
  assert.match(m.q('[data-part="history-failed"]').textContent, /could not be read/);
  await m.unmount();
});

test('history: nothing recorded yet is said, not drawn as empty strips', async () => {
  const source = { status: async () => ({ ...healthStatus(), alerts: [] }), history: async () => history({ checks: [{ key: 'ai', name: 'Claude service', uptimePct: null, outages: 0, segments: [] }] }) };
  const m = await mount(h(SystemScreen, { source, section: 'health' }));
  await settle();
  assert.equal(m.q('[data-part="alerts"]'), null, 'no alert, no banner');
  assert.match(m.q('[data-part="history-empty"]').textContent, /Nothing recorded/);
  await m.unmount();
});

