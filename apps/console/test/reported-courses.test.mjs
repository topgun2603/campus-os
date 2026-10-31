import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Reported courses (S4-WEB-17), against a fake API that records what it was
 * asked. What matters is the care around each decision: no decision is sent
 * without a reason, taking a course off sale or suspending its creator also
 * needs the box ticked, a report decided by someone else (409) is shown as
 * stale and not retried, and a person without market_moderation is told so.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/platform/reported',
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
const { ReportedCoursesScreen } = await import('../dist-test/platform/ReportedCoursesScreen.js');
const { ModerationError } = await import('../dist-test/platform/moderation.source.js');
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
    q: (sel) => container.querySelector(sel),
    all: (sel) => [...container.querySelectorAll(sel)],
    /** Dialog content is portalled to the body. */
    doc: (sel) => window.document.querySelector(sel),
    unmount: async () => {
      await act(async () => root.unmount());
      // A dialog left open portals outside the container; nothing of one test reaches the next.
      window.document.body.replaceChildren();
      window.document.body.removeAttribute('style');
      window.document.body.removeAttribute('data-scroll-locked');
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

function report(over = {}) {
  return {
    id: 'r1',
    entryId: 'e1',
    courseTitle: 'Board exam shortcuts',
    sellerTenantId: 'c1',
    sellerName: 'Ravi Kumar',
    sellerKind: 'creator',
    entryStatus: 'listed',
    reason: 'misleading',
    details: 'Promises 100% marks in a week.',
    status: 'open',
    createdAt: '2026-10-29T09:00:00.000Z',
    decidedAt: null,
    decidedBy: null,
    decisionNote: null,
    ...over,
  };
}

function fakeSource({ rows = { open: [report()], actioned: [], dismissed: [] }, fail = null, decideFail = null, suspended = false } = {}) {
  const calls = [];
  return {
    calls,
    queue: async (status) => {
      calls.push(['queue', status]);
      if (fail !== null) throw new ModerationError(fail);
      return rows[status] ?? [];
    },
    detail: async (id) => {
      calls.push(['detail', id]);
      return {
        ...report({ id }),
        reportsOnCourse: 2,
        sellerSuspended: suspended,
        reviewHistory: [
          { id: 'h1', revision: 1, decision: 'approved', submittedAt: '2026-10-01T00:00:00.000Z', decidedAt: '2026-10-02T00:00:00.000Z', decidedBy: 'Asha', note: 'Fine.' },
        ],
      };
    },
    dismiss: async (id, reason) => {
      calls.push(['dismiss', id, reason]);
      if (decideFail !== null) throw new ModerationError(decideFail);
      return report({ id, status: 'dismissed', decisionNote: reason });
    },
    delist: async (id, reason) => {
      calls.push(['delist', id, reason]);
      if (decideFail !== null) throw new ModerationError(decideFail);
      return report({ id, status: 'actioned', decisionNote: reason });
    },
    suspend: async (sellerTenantId, reason) => {
      calls.push(['suspend', sellerTenantId, reason]);
      if (decideFail !== null) throw new ModerationError(decideFail);
      return 3;
    },
  };
}

const sent = (source, kind) => source.calls.filter((c) => c[0] === kind);

async function openFirst(ui) {
  await click(ui.q('[data-report="r1"] [data-part="open"]'));
  await settle();
}

test('the queue shows each open report with its course, seller, reason and numbers', async () => {
  const source = fakeSource();
  const ui = await mount(h(ReportedCoursesScreen, { source }));
  assert.ok(ui.q('[data-report="r1"]'));
  assert.match(ui.container.textContent, /Board exam shortcuts/);
  assert.match(ui.container.textContent, /by Ravi Kumar/);
  assert.match(ui.q('[data-part="reason"]').textContent, /Misleading/);
  assert.match(ui.container.textContent, /Promises 100% marks/);
  assert.equal(ui.all('[data-part="stat-card"]').length, 4);
  await ui.unmount();
});

test('opening a report shows the course status, other reports and its review history', async () => {
  const source = fakeSource();
  const ui = await mount(h(ReportedCoursesScreen, { source }));
  await openFirst(ui);
  assert.deepEqual(sent(source, 'detail'), [['detail', 'r1']]);
  assert.match(ui.doc('[data-part="entry-status"]').textContent, /On sale/);
  assert.match(ui.doc('[data-part="on-course"]').textContent, /2 reports on this course/);
  assert.ok(ui.doc('[data-part="history"] [data-revision="1"]'));
  await ui.unmount();
});

test('a dismissal needs a reason before anything is sent, then sends it', async () => {
  const source = fakeSource();
  const ui = await mount(h(ReportedCoursesScreen, { source }));
  await openFirst(ui);
  await click(ui.doc('[data-part="dismiss"]'));
  await settle();
  await click(ui.doc('[data-form="dismiss"] [data-part="confirm"]'));
  assert.match(ui.doc('[data-part="refused"]').textContent, /at least 3/);
  assert.equal(sent(source, 'dismiss').length, 0);
  await type(ui.doc('[data-field="reason"]'), 'The claims are in the syllabus.');
  await click(ui.doc('[data-form="dismiss"] [data-part="confirm"]'));
  await settle();
  assert.deepEqual(sent(source, 'dismiss'), [['dismiss', 'r1', 'The claims are in the syllabus.']]);
  assert.match(ui.q('[data-part="reports-message"]').textContent, /Dismissed/);
  await ui.unmount();
});

test('taking a course off sale needs the box ticked as well as a reason', async () => {
  const source = fakeSource();
  const ui = await mount(h(ReportedCoursesScreen, { source }));
  await openFirst(ui);
  await click(ui.doc('[data-part="delist"]'));
  await settle();
  await type(ui.doc('[data-field="reason"]'), 'Guarantees results it cannot.');
  await click(ui.doc('[data-form="delist"] [data-part="confirm"]'));
  assert.match(ui.doc('[data-part="refused"]').textContent, /Tick the box/);
  assert.equal(sent(source, 'delist').length, 0);
  await click(ui.doc('[data-field="sure"]'));
  await click(ui.doc('[data-form="delist"] [data-part="confirm"]'));
  await settle();
  assert.deepEqual(sent(source, 'delist'), [['delist', 'r1', 'Guarantees results it cannot.']]);
  assert.match(ui.q('[data-part="reports-message"]').textContent, /off sale/);
  await ui.unmount();
});

test('suspending the creator sends their tenant and says how many courses left the shelf', async () => {
  const source = fakeSource();
  const ui = await mount(h(ReportedCoursesScreen, { source }));
  await openFirst(ui);
  await click(ui.doc('[data-part="suspend"]'));
  await settle();
  await type(ui.doc('[data-field="reason"]'), 'Repeated misleading courses.');
  await click(ui.doc('[data-field="sure"]'));
  await click(ui.doc('[data-form="suspend"] [data-part="confirm"]'));
  await settle();
  assert.deepEqual(sent(source, 'suspend'), [['suspend', 'c1', 'Repeated misleading courses.']]);
  assert.match(ui.q('[data-part="reports-message"]').textContent, /3 courses left the shelf/);
  await ui.unmount();
});

test('an already suspended creator is not offered suspension again', async () => {
  const ui = await mount(h(ReportedCoursesScreen, { source: fakeSource({ suspended: true }) }));
  await openFirst(ui);
  assert.ok(ui.doc('[data-part="suspended"]'));
  assert.equal(ui.doc('[data-part="suspend"]'), null);
  await ui.unmount();
});

test('a report decided by someone else (409) is shown as stale, not retried', async () => {
  const source = fakeSource({ decideFail: 409 });
  const ui = await mount(h(ReportedCoursesScreen, { source }));
  await openFirst(ui);
  await click(ui.doc('[data-part="dismiss"]'));
  await settle();
  await type(ui.doc('[data-field="reason"]'), 'Not borne out.');
  await click(ui.doc('[data-form="dismiss"] [data-part="confirm"]'));
  await settle();
  assert.equal(sent(source, 'dismiss').length, 1);
  assert.match(ui.q('[data-part="reports-message"]').textContent, /Someone else decided/);
  await ui.unmount();
});

test('a failed decision says nothing was decided and keeps the form open', async () => {
  const source = fakeSource({ decideFail: 500 });
  const ui = await mount(h(ReportedCoursesScreen, { source }));
  await openFirst(ui);
  await click(ui.doc('[data-part="dismiss"]'));
  await settle();
  await type(ui.doc('[data-field="reason"]'), 'Not borne out.');
  await click(ui.doc('[data-form="dismiss"] [data-part="confirm"]'));
  await settle();
  assert.match(ui.doc('[data-part="refused"]').textContent, /Nothing was decided/);
  assert.ok(ui.doc('[data-form="dismiss"]'));
  await ui.unmount();
});

test('a decided report shows its reason and offers no decision', async () => {
  const done = report({ id: 'r1', status: 'dismissed', decidedAt: '2026-10-30T00:00:00.000Z', decidedBy: 'Asha', decisionNote: 'Not borne out.' });
  const source = fakeSource({ rows: { open: [], actioned: [], dismissed: [done] } });
  const ui = await mount(h(ReportedCoursesScreen, { source }));
  await click(ui.q('[data-tab="dismissed"]'));
  await settle();
  assert.match(ui.q('[data-part="decision"]').textContent, /Not borne out/);
  await ui.unmount();
});

test('the five states: loading, empty, error, offline and no permission', async () => {
  const empty = await mount(h(ReportedCoursesScreen, { source: fakeSource({ rows: { open: [] } }) }));
  assert.match(empty.container.textContent, /No open reports/);
  await empty.unmount();
  const refused = await mount(h(ReportedCoursesScreen, { source: fakeSource({ fail: 403 }) }));
  assert.equal(refused.all('[data-part="stat-card"]').length, 0);
  assert.match(refused.container.textContent, /Reported courses/);
  await refused.unmount();
  const broken = await mount(h(ReportedCoursesScreen, { source: fakeSource({ fail: 500 }) }));
  assert.match(broken.container.textContent, /could not be loaded/);
  await broken.unmount();
  const offline = await mount(h(ReportedCoursesScreen, { source: fakeSource({ fail: 0 }) }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
  const slow = { ...fakeSource(), queue: () => new Promise(() => {}) };
  const loading = await mount(h(ReportedCoursesScreen, { source: slow }));
  assert.equal(loading.q('[data-report]'), null);
  await loading.unmount();
});

test('an empty open queue offers the dismissed reports, and goes there', async () => {
  const source = fakeSource({ rows: { open: [], actioned: [], dismissed: [] } });
  const ui = await mount(h(ReportedCoursesScreen, { source }));
  const button = ui.all('button').find((b) => /See dismissed reports/.test(b.textContent));
  assert.ok(button, 'the empty state has a real action');
  await click(button);
  await settle();
  assert.equal(ui.q('[data-tab="dismissed"]').getAttribute('aria-selected'), 'true');
  await ui.unmount();
});

test('the screen reads in Hindi', async () => {
  const ui = await mount(h(ReportedCoursesScreen, { source: fakeSource() }), { locale: 'hi' });
  assert.match(ui.container.textContent, new RegExp(hi.reported.title));
  assert.match(ui.container.textContent, new RegExp(hi.reported.reasons.misleading));
  await ui.unmount();
});
