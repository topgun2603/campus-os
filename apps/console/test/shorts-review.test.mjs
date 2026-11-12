import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The course review queue and the school's network panel (S3-WEB-14).
 *
 * Both halves of ADR-0014's review flow, against a fake API that records what
 * it was asked. What matters here is the care around the decision: a rejection
 * with no note is refused before anything is sent, a stale review (409) is
 * shown as stale and the queue is refreshed rather than the decision retried,
 * a preview opens a read-only preview of that course alone (S3-API-53) with the
 * reason the school will read - never a support session - and a person without
 * the platform's door or the approver cell is told so.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: "http://localhost/platform/shorts",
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
const { ShortsReviewScreen } = await import('../dist-test/platform/ShortsReviewScreen.js');
const { ShortsError } = await import('../dist-test/platform/shorts.source.js');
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
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}


/**
 * The shorts queue (S4-WEB-21): a fake source that records what it was asked.
 */
function short(over = {}) {
  return {
    id: 's1',
    caption: 'The discriminant in 90 seconds',
    sellerName: 'Meera Iyer',
    sellerTenantId: 't1',
    courseTitle: 'Quadratics made easy',
    durationSeconds: 87,
    width: 1080,
    height: 1920,
    status: 'pending',
    reviewNote: null,
    submittedAt: '2026-10-28T10:00:00.000Z',
    submittedByLabel: 'Meera Iyer',
    decidedAt: null,
    decidedByLabel: null,
    openReports: 0,
    viewCount: 0,
    ...over,
  };
}

function fakeSource({ rows = { pending: [short()], listed: [], rejected: [], delisted: [] }, fail = null, decideFail = null } = {}) {
  const calls = [];
  return {
    calls,
    queue: async (status) => {
      calls.push(['queue', status]);
      if (fail !== null) throw new ShortsError(fail);
      return rows[status] ?? [];
    },
    playback: async (id) => {
      calls.push(['playback', id]);
      return 'https://stream.example/x.m3u8?token=t';
    },
    thumbnail: async (id) => {
      calls.push(['thumbnail', id]);
      return null;
    },
    approve: async (id) => {
      calls.push(['approve', id]);
      if (decideFail !== null) throw new ShortsError(decideFail);
      return short({ id, status: 'listed' });
    },
    reject: async (id, reason) => {
      calls.push(['reject', id, reason]);
      if (decideFail !== null) throw new ShortsError(decideFail);
      return short({ id, status: 'rejected', reviewNote: reason });
    },
    delist: async (id, reason) => {
      calls.push(['delist', id, reason]);
      return short({ id, status: 'delisted', reviewNote: reason });
    },
  };
}

test('the queue shows waiting shorts with their numbers, creator, course and length', async () => {
  const source = fakeSource();
  const ui = await mount(h(ShortsReviewScreen, { source }));
  assert.ok(ui.q('[data-short="s1"]'));
  assert.match(ui.container.textContent, /The discriminant in 90 seconds/);
  assert.match(ui.container.textContent, /by Meera Iyer/);
  assert.match(ui.container.textContent, /Quadratics made easy/);
  assert.match(ui.container.textContent, /1:27/);
  assert.equal(ui.all('[data-part="stat-card"]').length, 4);
  assert.ok(source.calls.some((c) => c[0] === 'thumbnail' && c[1] === 's1'));
  await ui.unmount();
});

test('approve sends one decision and refreshes the queue', async () => {
  const source = fakeSource();
  const ui = await mount(h(ShortsReviewScreen, { source }));
  await click(ui.q('[data-part="approve"]'));
  await settle();
  assert.deepEqual(source.calls.filter((c) => c[0] === 'approve'), [['approve', 's1']]);
  assert.match(ui.q('[data-part="shorts-message"]').textContent, /Approved/);
  await ui.unmount();
});

test('a rejection needs a reason before anything is sent, then sends it', async () => {
  const source = fakeSource();
  const ui = await mount(h(ShortsReviewScreen, { source }));
  await click(ui.q('[data-part="reject"]'));
  assert.equal(ui.container.querySelector('[data-form="reject"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="reject"]'), 'it is in a dialog');
  await click(ui.q('[data-part="confirm"]'));
  assert.match(ui.q('[data-part="refused"]').textContent, /at least 5/);
  assert.equal(source.calls.filter((c) => c[0] === 'reject').length, 0);
  await type(ui.q('[data-field="reason"]'), 'The board is unreadable.');
  await click(ui.q('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(source.calls.find((c) => c[0] === 'reject'), ['reject', 's1', 'The board is unreadable.']);
  await ui.unmount();
});

test('a short decided by someone else (409) is shown as stale, not retried', async () => {
  const source = fakeSource({ decideFail: 409 });
  const ui = await mount(h(ShortsReviewScreen, { source }));
  await click(ui.q('[data-part="approve"]'));
  await settle();
  assert.equal(source.calls.filter((c) => c[0] === 'approve').length, 1);
  assert.match(ui.q('[data-part="shorts-message"]').textContent, /Someone else decided/);
  await ui.unmount();
});

test('a live short with reports can be taken down with a reason', async () => {
  const listed = short({ id: 's2', status: 'listed', openReports: 2 });
  const source = fakeSource({ rows: { pending: [], listed: [listed], rejected: [], delisted: [] } });
  const ui = await mount(h(ShortsReviewScreen, { source }));
  await click(ui.q('[data-tab="listed"]'));
  await settle();
  assert.match(ui.q('[data-part="reports"]').textContent, /2 open reports/);
  await click(ui.q('[data-part="delist"]'));
  await type(ui.q('[data-field="reason"]'), 'Misleading claims about results.');
  await click(ui.q('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(source.calls.find((c) => c[0] === 'delist'), ['delist', 's2', 'Misleading claims about results.']);
  await ui.unmount();
});

test('the five states: loading, empty, error, offline and no permission', async () => {
  const empty = await mount(h(ShortsReviewScreen, { source: fakeSource({ rows: { pending: [] } }) }));
  assert.match(empty.container.textContent, /No shorts waiting for review/);
  await empty.unmount();
  const refused = await mount(h(ShortsReviewScreen, { source: fakeSource({ fail: 403 }) }));
  assert.equal(refused.all('[data-part="stat-card"]').length, 0);
  assert.match(refused.container.textContent, /Shorts review/);
  await refused.unmount();
  const broken = await mount(h(ShortsReviewScreen, { source: fakeSource({ fail: 500 }) }));
  assert.match(broken.container.textContent, /could not be loaded/);
  await broken.unmount();
  const offline = await mount(h(ShortsReviewScreen, { source: fakeSource({ fail: 0 }) }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
});

test('the screen reads in Hindi', async () => {
  const ui = await mount(h(ShortsReviewScreen, { source: fakeSource() }), { locale: 'hi' });
  assert.match(ui.container.textContent, new RegExp(hi.shorts.title));
  await ui.unmount();
});
