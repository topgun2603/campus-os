import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The header bell as a popover of notices (S4-WEB-70): the badge counts unread
 * notices plus approvals waiting, a press marks one read and opens the ticket it
 * is about - on the platform desk for an operator, on /support for a school -
 * and a failed list or a failed mark says so instead of pretending.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const { window } = dom;
const install = (name, value) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} });
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { NoticesBell, noticeTarget, POLL_MS } = await import('../dist-test/shell/NoticesBell.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const en = stringsFor('en').look;
const hi = stringsFor('hi').look;
const noop = () => undefined;
const doc = window.document;
const settle = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });

const notice = (over = {}) => ({
  id: 'n1',
  kind: 'support_answered',
  title: 'Support answered your ticket',
  body: 'We fixed the receipts.',
  aboutType: 'support_ticket',
  aboutId: 'tk-7',
  createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
  readAt: null,
  ...over,
});

function fake({ items = [notice(), notice({ id: 'n2', title: 'Old one', readAt: '2026-10-01T00:00:00.000Z', aboutId: 'tk-1' })], listErr, readErr } = {}) {
  const calls = { list: 0, read: [] };
  let state = items;
  return {
    calls,
    source: {
      async list() {
        calls.list += 1;
        if (listErr && calls.list <= listErr) throw new Error('down');
        return state;
      },
      async read(ids) {
        calls.read.push(ids);
        if (readErr) throw new Error('refused');
        state = state.map((n) => (!ids || ids.includes(n.id) ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n));
        return state;
      },
    },
  };
}

async function mount({ alerts = { count: 0, to: '/' }, source, operator = false, locale } = {}) {
  const gone = [];
  const go = (to) => gone.push(to);
  const container = doc.createElement('div');
  doc.body.append(container);
  const root = createRoot(container);
  const bell = h(NoticesBell, { alerts, source, go });
  const withModules = h(
    ModulesProvider,
    { value: { modules: operator ? [{ key: 'platform_support', level: 'W' }] : [{ key: 'students', level: 'R' }], claudeAddon: null, signOut: noop, reload: noop } },
    bell,
  );
  const spoken = locale ? h(LanguageProvider, { locale, setLocale: noop }, withModules) : withModules;
  await act(async () => { root.render(h(TenantProvider, { value: tenant() }, spoken)); });
  await settle();
  const view = {
    gone,
    q: (s) => container.querySelector(s),
    all: (s) => [...container.querySelectorAll(s)],
    unmount: () => act(async () => root.unmount()),
  };
  return view;
}
const openBell = async (v) => { await click(v.q('[data-part="bell"]')); await settle(); };

test('the badge counts unread notices plus approvals, and the label says both', async () => {
  const f = fake();
  const v = await mount({ alerts: { count: 2, to: '/' }, source: f.source });
  assert.equal(v.q('.header-bell-badge').textContent, '3');
  assert.match(v.q('[data-part="bell"]').getAttribute('aria-label'), /^Notifications: 2 approvals waiting on you, 1 unread notice$/);
  await v.unmount();

  const only = await mount({ alerts: { count: null, to: '/' }, source: fake({ items: [] }).source });
  assert.equal(only.q('.header-bell-badge'), null);
  assert.match(only.q('[data-part="bell"]').getAttribute('aria-label'), /could not be checked/);
  await only.unmount();

  const unread = await mount({ alerts: { count: null, to: '/' }, source: f.source });
  assert.equal(unread.q('.header-bell-badge').textContent, '1');
  await unread.unmount();
});

test('coming back to the tab checks at once, and a new notice lands on the badge (S4-WEB-73)', async () => {
  const f = fake({ items: [] });
  const v = await mount({ source: f.source });
  assert.equal(v.q('.header-bell-badge'), null);
  const before = f.calls.list;
  f.source.list = async () => { f.calls.list += 1; return [notice({ id: 'n9', title: 'Greenwood rated #1: 4 of 5' })]; };
  await act(async () => { window.dispatchEvent(new window.Event('focus')); });
  await settle();
  assert.equal(f.calls.list, before + 1);
  assert.equal(v.q('.header-bell-badge').textContent, '1');
  await v.unmount();
  await act(async () => { window.dispatchEvent(new window.Event('focus')); });
  assert.equal(f.calls.list, before + 1, 'an unmounted bell stops listening');
});

test('the slow check is only a fallback: two and a half minutes', () => {
  assert.equal(POLL_MS, 150_000);
});

test('a notice event reloads the list and the badge without waiting for the poll (S4-WEB-74)', async () => {
  const f = fake({ items: [] });
  let fire = () => undefined;
  let unsubscribed = 0;
  f.source.subscribe = (onNotice) => { fire = onNotice; return () => { unsubscribed += 1; }; };
  const v = await mount({ source: f.source });
  assert.equal(v.q('.header-bell-badge'), null);
  const before = f.calls.list;
  f.source.list = async () => { f.calls.list += 1; return [notice({ id: 'n9' })]; };
  await act(async () => { fire(); });
  await settle();
  assert.equal(f.calls.list, before + 1);
  assert.equal(v.q('.header-bell-badge').textContent, '1');
  assert.equal(unsubscribed, 0);
  await v.unmount();
  assert.equal(unsubscribed, 1, 'unmounting closes the stream');
});

test('a source with no subscribe behaves as before', async () => {
  const f = fake();
  assert.equal(f.source.subscribe, undefined);
  const v = await mount({ source: f.source });
  assert.equal(f.calls.list, 1);
  await v.unmount();
});

test('the stream reader fires on notice events only, across split chunks', async () => {
  const { readNotices } = await import('../dist-test/shell/notices.stream.js');
  const enc = new TextEncoder();
  const body = new ReadableStream({
    start(c) {
      c.enqueue(enc.encode(': ping\n\nevent: notice\ndata: {"id":"a"}\n'));
      c.enqueue(enc.encode('\nevent: other\ndata: {}\n\nevent: notice\ndata: {"id":"b"}\n\n'));
      c.close();
    },
  });
  let n = 0;
  await readNotices(body, () => { n += 1; });
  assert.equal(n, 2);
});

test('opening lists the notices, unread ones marked, and the approvals row links where the bell used to', async () => {
  const v = await mount({ alerts: { count: 3, to: '/approvals' }, source: fake().source });
  assert.equal(v.q('[data-notice]'), null);
  await openBell(v);
  assert.equal(v.all('[data-notice]').length, 2);
  assert.equal(v.q('[data-notice="n1"]').getAttribute('data-unread'), 'true');
  assert.equal(v.q('[data-notice="n2"]').getAttribute('data-unread'), 'false');
  assert.match(v.q('[data-notice="n1"]').textContent, /Support answered your ticket/);
  assert.match(v.q('[data-notice="n1"]').textContent, /5 min ago/);
  assert.match(v.q('[data-part="approvals-row"]').textContent, /3 approvals waiting on you/);
  await click(v.q('[data-part="approvals-row"]'));
  assert.deepEqual(v.gone, ['/approvals']);
  await v.unmount();
});

test('pressing a support notice marks it read and opens the ticket - /support for a school', async () => {
  const f = fake();
  const v = await mount({ source: f.source });
  await openBell(v);
  await click(v.q('[data-notice="n1"] button'));
  await settle();
  assert.deepEqual(f.calls.read, [['n1']]);
  assert.deepEqual(v.gone, ['/support?ticket=tk-7']);
  assert.match(v.q('[data-part="bell"]').getAttribute('aria-label'), /Nothing waiting on you/);
  await v.unmount();
});

test('an operator goes to the platform desk', async () => {
  const f = fake();
  const v = await mount({ source: f.source, operator: true });
  await openBell(v);
  await click(v.q('[data-notice="n1"] button'));
  await settle();
  assert.deepEqual(v.gone, ['/platform/support?ticket=tk-7']);
  assert.equal(noticeTarget({ aboutType: 'pupil_login', aboutId: null }, false), null);
  assert.equal(noticeTarget({ aboutType: 'student', aboutId: 'x' }, true), null);
  await v.unmount();
});

test('a notice with nowhere to go is marked read and the panel stays', async () => {
  const f = fake({ items: [notice({ kind: 'pupil_login_given', aboutType: 'student', aboutId: 's1' })] });
  const v = await mount({ source: f.source });
  await openBell(v);
  await click(v.q('[data-notice="n1"] button'));
  await settle();
  assert.deepEqual(f.calls.read, [['n1']]);
  assert.deepEqual(v.gone, []);
  assert.equal(v.q('[data-notice="n1"]').getAttribute('data-unread'), 'false');
  await v.unmount();
});

test('Mark all read sends no ids, and is disabled when nothing is unread', async () => {
  const f = fake();
  const v = await mount({ source: f.source });
  await openBell(v);
  assert.equal(v.q('[data-part="mark-all"]').disabled, false);
  await click(v.q('[data-part="mark-all"]'));
  await settle();
  assert.deepEqual(f.calls.read, [undefined]);
  assert.equal(v.q('[data-part="mark-all"]').disabled, true);
  assert.match(v.q('[data-part="bell"]').getAttribute('aria-label'), /Nothing waiting on you/);
  await v.unmount();
});

test('empty says you are caught up', async () => {
  const v = await mount({ source: fake({ items: [] }).source });
  await openBell(v);
  assert.match(v.q('[data-part="notices-empty"]').textContent, /You're all caught up/);
  await v.unmount();
});

test('failure: a list that rejects shows an error with Retry, and Retry recovers', async () => {
  const f = fake({ listErr: 2 });
  const v = await mount({ source: f.source });
  await openBell(v);
  assert.ok(v.q('[data-part="notices-error"]'));
  assert.match(v.q('[data-part="notices-error"]').textContent, /could not be loaded/);
  await click(v.q('[data-part="retry"]'));
  await settle();
  assert.equal(v.q('[data-part="notices-error"]'), null);
  assert.equal(v.all('[data-notice]').length, 2);
  await v.unmount();
});

test('failure: a read that rejects leaves the notice unread, says so, and does not navigate', async () => {
  const f = fake({ readErr: true });
  const v = await mount({ source: f.source });
  await openBell(v);
  await click(v.q('[data-notice="n1"] button'));
  await settle();
  assert.match(v.q('[data-part="not-marked"]').textContent, /stays unread/);
  assert.equal(v.q('[data-notice="n1"]').getAttribute('data-unread'), 'true');
  assert.deepEqual(v.gone, []);
  assert.equal(v.q('.header-bell-badge').textContent, '1');
  await v.unmount();
});

test('Hindi has every string the bell uses', async () => {
  for (const key of ['noticesMarkAll', 'noticesCaughtUp', 'noticesFailed', 'noticesRetry', 'noticesNotMarked']) {
    assert.ok(hi[key] && hi[key] !== en[key], key);
  }
  const v = await mount({ source: fake().source, locale: 'hi' });
  await openBell(v);
  assert.match(v.q('[data-part="mark-all"]').textContent, /सभी पढ़ी हुई करें/);
  await v.unmount();
});
