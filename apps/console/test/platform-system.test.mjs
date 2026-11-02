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
