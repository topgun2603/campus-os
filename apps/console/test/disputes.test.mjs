import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The platform's refund dispute queue (S3-WEB-16, S3-API-51, S3-API-57).
 *
 * Against a fake API that records what it was asked. What matters is the care
 * around the decision: a refusal with no note is blocked before anything is
 * sent, a 409 is shown as stale and the queue refreshed rather than the
 * decision retried, a caller without the cell is told so, and the row shows
 * only what the API exposes - never the learner.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/platform/disputes',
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
const { DisputesScreen, rupees, share } = await import('../dist-test/platform/DisputesScreen.js');
const { DisputeError } = await import('../dist-test/platform/disputes.source.js');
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
    unmount: () => act(async () => root.unmount()),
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

const dispute = (over = {}) => ({
  id: 'rd-1',
  purchaseId: 'pur-1',
  courseTitle: 'Algebra Foundations',
  sellerName: 'Greenwood Public School',
  sellerTenantId: 'tenant-greenwood',
  totalPaise: 149900,
  route: 'dispute',
  status: 'open',
  policyRefusal: 'watched_too_much',
  reason: 'The course was not what the description said.',
  watchedBp: 4250,
  paidAt: '2026-10-01T09:30:00.000Z',
  refundUntil: '2026-10-08T09:30:00.000Z',
  createdAt: '2026-10-20T08:00:00.000Z',
  attempts: 0,
  decidedAt: null,
  decidedBy: null,
  decisionNote: null,
  creditNoteNumber: null,
  lastFailure: null,
  refundedAt: null,
  ...over,
});

function fakeDisputes({ rows = [dispute()], queue, approve, decline } = {}) {
  const calls = { queue: 0, approve: [], decline: [] };
  return {
    calls,
    source: {
      async queue() {
        calls.queue += 1;
        if (queue) return queue(calls.queue);
        return rows;
      },
      async approve(id, note) {
        calls.approve.push([id, note]);
        if (approve) return approve();
        return dispute({ status: 'refunded' });
      },
      async decline(id, note) {
        calls.decline.push([id, note]);
        if (decline) return decline();
        return dispute({ status: 'declined', decisionNote: note });
      },
    },
  };
}

const screen = (source, opts) => mount(h(DisputesScreen, { source }), opts);

test('loading: the queue is a skeleton that mirrors the rows', async () => {
  const m = await screen({ queue: () => new Promise(() => {}) });
  assert.ok(m.q('[data-skeleton="disputes"]'));
  await m.unmount();
});

test('empty: nothing waiting says so, and says what happens next', async () => {
  const { source } = fakeDisputes({ rows: [] });
  const m = await screen(source);
  assert.match(m.container.textContent, /No refund disputes are waiting/);
  assert.match(m.container.textContent, /They appear here when a learner asks outside the policy/);
  await m.unmount();
});

test('no permission: a caller without the network_disputes cell is told, not shown an error', async () => {
  const { source } = fakeDisputes({
    queue: async () => {
      throw new DisputeError(403);
    },
  });
  const m = await screen(source);
  assert.match(m.container.textContent, /network refund disputes/);
  assert.equal(m.q('[data-dispute]'), null);
  assert.equal(m.q('[data-part="approve"]'), null);
  await m.unmount();
});

test('error: a failed load says nothing was written and retries', async () => {
  const { source } = fakeDisputes({
    queue: async (n) => {
      if (n === 1) throw new DisputeError(502);
      return [dispute()];
    },
  });
  const m = await screen(source);
  assert.match(m.container.textContent, /could not be loaded/);
  await click(m.all('button').find((b) => b.textContent === 'Try again'));
  await settle();
  assert.ok(m.q('[data-dispute="rd-1"]'));
  await m.unmount();
});

test('offline: a request that never reached the server says the person is offline', async () => {
  const { source } = fakeDisputes({
    queue: async () => {
      throw new DisputeError(0);
    },
  });
  const m = await screen(source);
  assert.match(m.container.textContent, /You are offline/);
  await m.unmount();
});

test('a row shows the purchase, the policy facts, the watch share and the learner’s reason - and no learner', async () => {
  const { source } = fakeDisputes();
  const m = await screen(source);
  const row = m.q('[data-dispute="rd-1"]');
  const text = row.textContent;
  assert.match(text, /Algebra Foundations/);
  assert.match(text, /Greenwood Public School/);
  assert.match(text, /₹1,499/);
  assert.match(text, /Watched too much/);
  assert.match(text, /2026-10-01/);
  assert.match(text, /2026-10-08/);
  assert.match(text, /42\.5%/);
  assert.match(m.q('[data-part="learner-reason"]').textContent, /not what the description said/);
  assert.ok(!/learner(Id|Name)|student/i.test(row.innerHTML), 'nothing identifying the learner is rendered');
  await m.unmount();
});

test('refuse without a note is blocked, and nothing is sent', async () => {
  const { source, calls } = fakeDisputes();
  const m = await screen(source);
  await click(m.q('[data-part="refuse"]'));
  assert.equal(m.container.querySelector('[data-form="refuse"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="refuse"]'), 'it is in a dialog');
  await click(m.q('[data-part="confirm"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /A refusal needs a note/);
  assert.equal(calls.decline.length, 0, 'the API was never asked');
  await type(m.q('[data-field="note"]'), '   ');
  await click(m.q('[data-part="confirm"]'));
  assert.equal(calls.decline.length, 0, 'whitespace is not a note');
  await m.unmount();
});

test('refuse with a note sends it, refreshes the queue and says so', async () => {
  const { source, calls } = fakeDisputes({ queue: async (n) => (n === 1 ? [dispute()] : []) });
  const m = await screen(source);
  await click(m.q('[data-part="refuse"]'));
  await type(m.q('[data-field="note"]'), 'Watched well past the free window.');
  await click(m.q('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(calls.decline, [['rd-1', 'Watched well past the free window.']]);
  assert.equal(calls.queue, 2);
  assert.match(m.q('[data-part="dispute-message"]').textContent, /Refused, with your note/);
  assert.equal(m.q('[data-dispute]'), null);
  await m.unmount();
});

test('approve needs no note and refunds', async () => {
  const { source, calls } = fakeDisputes({ queue: async (n) => (n === 1 ? [dispute()] : []) });
  const m = await screen(source);
  await click(m.q('[data-part="approve"]'));
  await click(m.q('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(calls.approve, [['rd-1', undefined]]);
  assert.match(m.q('[data-part="dispute-message"]').textContent, /Approved/);
  await m.unmount();
});

test('409: an already-decided dispute is shown as stale and the queue is refreshed, not retried', async () => {
  const { source, calls } = fakeDisputes({
    approve: async () => {
      throw new DisputeError(409);
    },
  });
  const m = await screen(source);
  await click(m.q('[data-part="approve"]'));
  await click(m.q('[data-part="confirm"]'));
  await settle();
  assert.match(m.q('[data-part="dispute-message"]').textContent, /already decided by someone else/);
  assert.equal(calls.approve.length, 1, 'not retried');
  assert.equal(calls.queue, 2, 'refreshed');
  await m.unmount();
});

test('an aggregator that did not answer says nothing was charged and keeps the form for another try', async () => {
  const { source } = fakeDisputes({
    approve: async () => {
      throw new DisputeError(503);
    },
  });
  const m = await screen(source);
  await click(m.q('[data-part="approve"]'));
  await click(m.q('[data-part="confirm"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /Nothing was charged/);
  assert.ok(m.q('[data-form="approve"]'));
  await m.unmount();
});

test('offline: deciding is refused on the screen, and nothing is sent', async () => {
  const { source, calls } = fakeDisputes();
  const m = await screen(source);
  await click(m.q('[data-part="approve"]'));
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
  try {
    await click(m.q('[data-part="confirm"]'));
    assert.match(m.q('[data-part="refused"]').textContent, /You are offline/);
    assert.equal(calls.approve.length, 0);
  } finally {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
  }
  await m.unmount();
});

test('Hindi: the screen and its refusal are translated', async () => {
  const { source } = fakeDisputes();
  const m = await screen(source, { locale: 'hi' });
  assert.match(m.container.textContent, new RegExp(hi.disputes.title));
  assert.match(m.container.textContent, new RegExp(hi.disputes.reasonIs));
  await click(m.q('[data-part="refuse"]'));
  await click(m.q('[data-part="confirm"]'));
  assert.equal(m.q('[data-part="refused"]').textContent, hi.disputes.noteRequired);
  await m.unmount();
});

test('money and share formatting', () => {
  assert.equal(rupees(149900), '₹1,499');
  assert.equal(share(4250), '42.5%');
});
