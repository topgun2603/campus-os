import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';


/**
 * Renewals and holds in the console (S4-WEB-146), on S4-API-128: renew a loan,
 * queue a borrower for a title with every copy out, see the holds, lend a copy
 * set aside to the borrower it waits for, and let a hold go with a reason.
 * Refusals are the API's own sentence; the controls follow the library grant.
 */
const HERE = dirname(fileURLToPath(import.meta.url));

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/library',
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

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { LibraryScreen } = await import('../dist-test/library/LibraryScreen.js');
const { apiLibrarySource, LibraryError } = await import('../dist-test/library/library.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const hs = t.libraryHolds;
const noop = () => undefined;
const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: 'UTC' });

const copy = (over = {}) => ({ id: 'c1', accessionNo: 'ACC-001', status: 'on_loan', pricePaise: 35000, statusNote: null, ...over });
const title = (over = {}) => ({
  id: 't1',
  branchId: 'branch-main',
  title: 'Wings of Fire',
  author: 'Kalam',
  isbn: null,
  subject: null,
  language: null,
  copyCount: 1,
  availableCount: 0,
  waitingHolds: 2,
  copies: [copy()],
  ...over,
});
const loan = (over = {}) => ({
  id: 'l1',
  branchId: 'branch-main',
  copyId: 'c1',
  accessionNo: 'ACC-001',
  titleId: 't1',
  title: 'Wings of Fire',
  borrower: { kind: 'student', id: 's1', name: 'Ishita Sharma', label: '8 A' },
  issuedOn: '2026-12-10',
  dueOn: '2026-12-24',
  returnedOn: null,
  outcome: null,
  daysOverdue: 0,
  finePaise: 0,
  fineState: 'none',
  fineNote: null,
  renewals: 0,
  ...over,
});
const holdOf = (over = {}) => ({
  id: 'h1',
  branchId: 'branch-main',
  titleId: 't1',
  title: 'Wings of Fire',
  borrower: { kind: 'student', id: 's2', name: 'Meera Nair', label: '8 A' },
  placedAt: '2026-12-20T09:00:00.000Z',
  state: 'waiting',
  position: 1,
  copyId: null,
  accessionNo: null,
  readyOn: null,
  readyUntil: null,
  expired: false,
  loanId: null,
  closedAt: null,
  closeReason: null,
  ...over,
});
const READY = holdOf({ id: 'h2', state: 'ready', position: null, copyId: 'c9', accessionNo: 'ACC-009', readyOn: '2026-12-22', readyUntil: '2026-12-25', borrower: { kind: 'staff', id: 'f1', name: 'R. Iyer', label: 'EMP-9' } });
const page = (items) => ({ items, page: 1, pageSize: 25, total: items.length });
const SNAP = {
  overview: { titles: 1, copies: 1, onLoan: 1, overdue: 0, accruingFinesPaise: 0, owedFinesPaise: 0, holdsWaiting: 1, holdsReady: 1 },
  titles: page([title()]),
  loans: page([loan(), loan({ id: 'l2', daysOverdue: 3, dueOn: '2026-12-19', renewals: 1 })]),
  holds: page([READY, holdOf()]),
};

function fakeSource(over = {}) {
  const calls = { read: 0, holds: [], renew: [], placeHold: [], cancelHold: [], issue: [], pupils: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    async read() {
      calls.read += 1;
      return over.read ?? SNAP;
    },
    async titles() {
      return SNAP.titles;
    },
    async loans() {
      return SNAP.loans;
    },
    async holds(filter) {
      calls.holds.push(filter);
      return filter === 'closed' ? page([holdOf({ id: 'h3', state: 'cancelled', position: null, closeReason: 'Changed her mind' })]) : SNAP.holds;
    },
    async pupils(q) {
      calls.pupils.push(q);
      return [{ id: 's3', name: 'Rohan Verma', admissionNo: 'ADM-3', label: '8 A' }];
    },
    async staff() {
      return [];
    },
    async issue(copyId, borrower) {
      calls.issue.push([copyId, borrower]);
      fail('issue');
      return loan({ id: 'new', copyId });
    },
    async renew(id) {
      calls.renew.push(id);
      fail('renew');
      return loan({ id, dueOn: '2027-01-05', renewals: 1 });
    },
    async placeHold(titleId, borrower) {
      calls.placeHold.push([titleId, borrower]);
      fail('placeHold');
      return holdOf({ id: 'h9', position: 3, borrower: { kind: 'student', id: borrower.id, name: 'Rohan Verma', label: '8 A' } });
    },
    async cancelHold(id, reason) {
      calls.cancelHold.push([id, reason]);
      fail('cancelHold');
      return holdOf({ id, state: 'cancelled', closeReason: reason });
    },
    async returnLoan() {
      throw new Error('not used');
    },
    async settleFine() {
      throw new Error('not used');
    },
    async waiveFine() {
      throw new Error('not used');
    },
    async addTitle() {
      throw new Error('not used');
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));
const settleSearch = () => act(async () => void (await new Promise((r) => setTimeout(r, 330))));

async function mount(source, { modules = WRITER, locale = 'en', ctx } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(LibraryScreen, { source }));
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant(ctx) }, h(ModulesProvider, { value: { modules, signOut: noop } }, screen)));
  });
  await settle();
  const $ = (sel) => container.querySelector(sel) ?? window.document.querySelector(sel);
  return {
    $,
    $$: (sel) => [...window.document.querySelectorAll(sel)],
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
  if (isSelectTrigger(el)) return pickByValue(window, act, el, value);
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const setValue = Object.getOwnPropertyDescriptor(proto, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

const submit = (form) =>
  act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });

const WRITER = [{ key: 'library', level: 'W' }];
const READER = [{ key: 'library', level: 'R' }];

// ---------------------------------------------------------------- renew

test('renew is offered on a loan that is not overdue, sends that loan, and says the new due day', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source);
  assert.ok($('[data-loan="l1"] [data-action="renew"]'));
  assert.equal($('[data-loan="l2"] [data-action="renew"]'), null, 'an overdue book comes back first');
  assert.equal($('[data-loan="l2"] [data-part="renewals"]').textContent, hs.renewals(1));
  await click($('[data-loan="l1"] [data-action="renew"]'));
  await settle();
  assert.deepEqual(source.calls.renew, ['l1']);
  assert.match($('[data-part="notice"]').textContent, new RegExp(`renewed, now due ${day('2027-01-05')}`));
  assert.equal(source.calls.read, 2, 'read again');
  await unmount();
});

test('a refused renewal shows the API’s sentence on the loan', async () => {
  const source = fakeSource({ renew: new LibraryError(409, '2 borrowers are waiting for this title, so it cannot be renewed.') });
  const { $, unmount } = await mount(source);
  await click($('[data-loan="l1"] [data-action="renew"]'));
  await settle();
  assert.match($('[data-loan="l1"] [data-part="loan-error"]').textContent, /waiting for this title/);
  assert.equal(source.calls.read, 1, 'nothing changed, nothing re-read');
  await unmount();
});

// ---------------------------------------------------------------- holds

test('a title with every copy out offers a hold, shows its queue, and the hold dialog has no copy to pick', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source);
  assert.equal($('[data-title="t1"] [data-part="waiting"]').textContent, hs.waiting(2));
  assert.equal($('[data-title="t1"] [data-action="issue-open"]'), null);
  await click($('[data-title="t1"] [data-action="hold-open"]'));
  await settleMotion();
  const form = $('[data-form="hold"]');
  assert.ok(form.closest('[role="dialog"]'), 'in a dialog');
  assert.equal(form.querySelector('#copy-t1'), null);
  assert.equal($('[data-action="hold-confirm"]').disabled, true);
  await type($('#pupil-t1'), 'roh');
  await settleSearch();
  await click($('[data-pupil="s3"]'));
  await submit(form);
  await settle();
  assert.deepEqual(source.calls.placeHold, [['t1', { kind: 'student', id: 's3' }]]);
  assert.equal($('[data-part="notice"]').textContent, hs.held('Rohan Verma', 3));
  await unmount();
});

test('a refused hold keeps the dialog open with the API’s sentence', async () => {
  const source = fakeSource({ placeHold: new LibraryError(409, 'This borrower is already waiting for "Wings of Fire".') });
  const { $, unmount } = await mount(source);
  await click($('[data-title="t1"] [data-action="hold-open"]'));
  await settleMotion();
  await type($('#pupil-t1'), 'roh');
  await settleSearch();
  await click($('[data-pupil="s3"]'));
  await submit($('[data-form="hold"]'));
  await settle();
  assert.match($('[data-part="issue-error"]').textContent, /already waiting/);
  assert.ok($('[data-form="hold"]'));
  await unmount();
});

test('the holds panel shows the ready copy and the queue place, and the stat counts ready holds', async () => {
  const { $, unmount } = await mount(fakeSource());
  assert.equal($('[data-stat="holds-ready"] [data-part="value"]').textContent, '1');
  const ready = $('[data-hold="h2"]');
  assert.equal(ready.querySelector('[data-part="state"]').textContent, hs.states.ready);
  assert.match(ready.querySelector('[data-part="book"]').textContent, /ACC-009/);
  assert.equal(ready.querySelector('[data-part="detail"]').textContent, hs.collectBy(day('2026-12-25')));
  assert.equal($('[data-hold="h1"] [data-part="detail"]').textContent, hs.position(1));
  assert.equal($('[data-hold="h1"] [data-action="lend"]'), null, 'nothing to lend while waiting');
  await unmount();
});

test('lending a ready hold issues the copy set aside to the borrower it waits for', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source);
  await click($('[data-hold="h2"] [data-action="lend"]'));
  await settle();
  assert.deepEqual(source.calls.issue, [['c9', { kind: 'staff', id: 'f1' }]]);
  assert.equal($('[data-part="notice"]').textContent, hs.lent('Wings of Fire', 'R. Iyer'));
  await unmount();
});

test('an expired hold says so and its cancel reason starts as not collected; cancelling sends it trimmed', async () => {
  const expired = { ...READY, expired: true, readyUntil: '2026-12-19' };
  const source = fakeSource({ read: { ...SNAP, holds: page([expired]) } });
  const { $, unmount } = await mount(source);
  const row = $('[data-hold="h2"]');
  assert.equal(row.querySelector('[data-part="hold"]').dataset.expired, 'true');
  assert.equal(row.querySelector('[data-part="detail"]').textContent, hs.expired(day('2026-12-19')));
  await click(row.querySelector('[data-action="cancel-hold"]'));
  await settleMotion();
  const field = $('[data-dialog="cancel-hold"] [data-field="reason"]');
  assert.equal(field.value, hs.expiredReason);
  await type(field, '  Not collected by Friday  ');
  await submit($('[data-part="cancel-ask"]'));
  await settle();
  assert.deepEqual(source.calls.cancelHold, [['h2', 'Not collected by Friday']]);
  assert.equal($('[data-part="notice"]').textContent, hs.cancelled('R. Iyer'));
  await unmount();
});

test('a cancel needs a reason, and a refusal stays in the dialog', async () => {
  const source = fakeSource({ cancelHold: new LibraryError(409, 'This hold is already fulfilled.') });
  const { $, unmount } = await mount(source);
  await click($('[data-hold="h1"] [data-action="cancel-hold"]'));
  await settleMotion();
  assert.equal($('[data-action="cancel-confirm"]').disabled, true);
  await type($('[data-dialog="cancel-hold"] [data-field="reason"]'), 'Asked to');
  await submit($('[data-part="cancel-ask"]'));
  await settle();
  assert.match($('[data-dialog="cancel-hold"] [data-part="hold-error"]').textContent, /already fulfilled/);
  await unmount();
});

test('the hold filter asks for that view, and a re-read after a change keeps it', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source);
  await click($('[data-hold-filter="closed"]'));
  await settle();
  assert.deepEqual(source.calls.holds, ['closed']);
  assert.equal($('[data-hold="h3"] [data-part="detail"]').textContent, 'Changed her mind');
  assert.equal($('[data-hold="h3"] [data-action="cancel-hold"]'), null, 'a closed hold has nothing to do');
  await click($('[data-loan="l1"] [data-action="renew"]'));
  await settle();
  assert.deepEqual(source.calls.holds, ['closed', 'closed'], 'still looking at the closed holds');
  assert.ok($('[data-hold="h3"]'));
  await unmount();
});

test('a reader sees the holds and renewals but is offered none of the writes', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: READER });
  assert.ok($('[data-panel="holds"]'));
  for (const action of ['renew', 'hold-open', 'lend', 'cancel-hold']) assert.equal($(`[data-action="${action}"]`), null, action);
  await unmount();
});

// ------------------------------------------------------------- the client

test('the API source sends renew, hold, cancel and the hold list to their routes', async () => {
  const seen = [];
  const reply = (status, body) => ({ data: status < 300 ? body : undefined, error: status < 300 ? undefined : body, response: { ok: status < 300, status } });
  let next = reply(200, loan());
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
  };
  const source = apiLibrarySource(client);
  await source.renew('l1');
  next = reply(200, holdOf());
  await source.placeHold('t1', { kind: 'staff', id: 'f1' });
  await source.cancelHold('h1', 'Asked');
  next = reply(200, page([]));
  await source.holds('ready');
  assert.deepEqual(seen.map((s) => [s[0], s[1]]), [
    ['POST', '/v1/library/loans/{loanId}/renew'],
    ['POST', '/v1/library/holds'],
    ['POST', '/v1/library/holds/{holdId}/cancel'],
    ['GET', '/v1/library/holds'],
  ]);
  assert.deepEqual(seen[1][2].body, { titleId: 't1', staffId: 'f1' });
  assert.deepEqual(seen[2][2], { params: { path: { holdId: 'h1' } }, body: { reason: 'Asked' } });
  assert.equal(seen[3][2].params.query.status, 'ready');
  next = reply(409, { message: 'A copy of "x" is on the shelf: issue it rather than holding it.' });
  await assert.rejects(source.placeHold('t1', { kind: 'student', id: 's1' }), (e) => e instanceof LibraryError && e.status === 409 && /on the shelf/.test(e.said));
});

test('every hold string exists in Hindi and Tamil, and a function is a function in each', () => {
  const en = stringsFor('en').libraryHolds;
  for (const locale of ['hi', 'ta']) {
    const other = stringsFor(locale).libraryHolds;
    const walk = (a, b, path) => {
      assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), path);
      for (const key of Object.keys(a)) {
        assert.equal(typeof b[key], typeof a[key], `${path}.${key}`);
        if (typeof a[key] === 'object') walk(a[key], b[key], `${path}.${key}`);
        if (typeof a[key] === 'string') assert.notEqual(b[key], a[key], `${locale} ${path}.${key}`);
      }
    };
    walk(en, other, `${locale}.libraryHolds`);
  }
});

test('the holds panel moves through Framer Motion and names no role', () => {
  const code = readFileSync(join(HERE, '..', 'src', 'library', 'HoldsPanel.tsx'), 'utf8');
  assert.doesNotMatch(code, /transition\s*:/i);
  assert.doesNotMatch(code, /'(teacher|principal|librarian|admin)'/);
});
