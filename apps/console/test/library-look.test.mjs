import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';


/**
 * The library screen's look (S4-WEB-149): the quick actions follow the grant,
 * the figures open what they count, the catalogue filters to what is on the
 * shelf, loans and holds sit behind one switch, and the issue and take-back
 * finders search and send the same requests the rows do.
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
const { LibraryError } = await import('../dist-test/library/library.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;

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
const settleSearch = () => act(async () => void (await new Promise((r) => setTimeout(r, 330))));

async function mount(source, { modules = WRITER, locale = 'en', ctx, props = {} } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(LibraryScreen, { source, ...props }));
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

const look = t.libraryLook;
const SHELF = title({ id: 't2', title: 'Malgudi Days', author: 'R. K. Narayan', language: 'English', copyCount: 2, availableCount: 2, waitingHolds: 0, copies: [copy({ id: 'c2', accessionNo: 'ACC-002', status: 'available' }), copy({ id: 'c3', accessionNo: 'ACC-003', status: 'available' })] });
const LATE = loan({ id: 'l2', accessionNo: 'ACC-007', title: 'Malgudi Days', daysOverdue: 3, dueOn: '2026-12-19', finePaise: 600, borrower: { kind: 'student', id: 's4', name: 'Kavin Raj', label: '9 B' } });

function lookSource(over = {}) {
  const source = fakeSource();
  source.calls.loans = [];
  source.calls.returned = [];
  source.calls.titles = [];
  source.read = async () => ({ ...SNAP, titles: page([title(), SHELF]), loans: page([loan(), LATE]) });
  source.loans = async (filter) => {
    source.calls.loans.push(filter);
    return page([loan(), LATE]);
  };
  source.titles = async (q) => {
    source.calls.titles.push(q);
    return page([SHELF]);
  };
  source.returnLoan = async (id, lost) => {
    source.calls.returned.push([id, lost]);
    if (over.returnLoan instanceof Error) throw over.returnLoan;
    return { ...LATE, id, returnedOn: '2026-12-23', outcome: 'returned', fineState: 'due' };
  };
  return source;
}

function fakeReports(calls = { csv: 0 }) {
  return {
    calls,
    async report() {
      return { from: '2026-12-01', to: '2026-12-23', issued: 0, returned: 0, lost: 0, overdueNow: 0, topTitles: [], byClass: [], fines: { chargedPaise: 0, settledPaise: 0, waivedPaise: 0 } };
    },
    async overdueCsv() {
      calls.csv += 1;
      return { blob: new Blob(['a,b']), fileName: 'overdue.csv' };
    },
    async checks() {
      return { items: [] };
    },
  };
}

const actions = ($$) => $$('[data-part="quick-actions"] [data-action]').map((b) => b.getAttribute('data-action'));

test('the quick actions follow the library grant, and the reading ones come with the reports', async () => {
  const writer = await mount(lookSource(), { props: { reports: fakeReports() } });
  assert.deepEqual(actions(writer.$$), ['quick-issue', 'quick-return', 'add-title', 'import-catalogue', 'quick-overdue', 'quick-reports', 'quick-stock']);
  await writer.unmount();

  const reader = await mount(lookSource(), { modules: READER, props: { reports: fakeReports() } });
  assert.deepEqual(actions(reader.$$), ['quick-overdue', 'quick-reports', 'quick-stock'], 'a reader lends nothing and keeps no catalogue');
  await reader.unmount();

  const bare = await mount(lookSource(), { modules: READER });
  assert.equal(bare.$('[data-part="quick-actions"]'), null, 'nothing to offer, no row');
  await bare.unmount();
});

test('the reports and stock check actions open their tabs', async () => {
  const { $, unmount } = await mount(lookSource(), { props: { reports: fakeReports() } });
  await click($('[data-action="quick-reports"]'));
  await settle();
  assert.ok($('[data-panel="reports"]'));
  await click($('[data-action="quick-stock"]'));
  await settle();
  assert.ok($('[data-panel="stock-check"]'));
  await unmount();
});

test('loans and holds sit behind one switch, and the figures open what they count', async () => {
  const source = lookSource();
  const { $, unmount } = await mount(source);
  assert.equal($('[data-side="loans"]').hidden, false);
  assert.equal($('[data-side="holds"]').hidden, true, 'the holds wait behind the switch');
  assert.match($('[data-switch="holds"]').textContent, /2$/, 'with their count');

  await click($('[data-stat="holds-ready"]'));
  await settle();
  assert.equal($('[data-side="holds"]').hidden, false);
  assert.equal($('[data-side="loans"]').hidden, true);
  assert.equal($('[data-switch="holds"]').getAttribute('aria-pressed'), 'true');

  await click($('[data-stat="overdue"]'));
  await settle();
  assert.equal($('[data-side="loans"]').hidden, false);
  assert.deepEqual(source.calls.loans, ['overdue'], 'the overdue figure filters the loans to it');
  assert.equal($('[data-filter="overdue"]').getAttribute('aria-pressed'), 'true');

  await click($('[data-switch="holds"]'));
  await settle();
  assert.equal($('[data-side="holds"]').hidden, false);
  await unmount();
});

test('the catalogue filters to what is on the shelf and what is all out, and says how many it shows', async () => {
  const { $, $$, unmount } = await mount(lookSource());
  const names = () => $$('[data-panel="catalogue"] [data-part="name"]').map((n) => n.textContent);
  assert.deepEqual(names(), ['Wings of Fire', 'Malgudi Days']);
  assert.ok($('[data-title="t2"] [data-part="cover"]'), 'a cover tile');
  assert.ok($('[data-title="t2"] [data-part="shelf-meter"]'), 'a shelf meter');

  await click($('[data-shelf="available"]'));
  assert.deepEqual(names(), ['Malgudi Days']);
  assert.equal($('[data-part="shown"]').textContent, look.shown(1, 2));

  await click($('[data-shelf="allOut"]'));
  assert.deepEqual(names(), ['Wings of Fire']);
  await click($('[data-shelf="all"]'));
  assert.deepEqual(names(), ['Wings of Fire', 'Malgudi Days']);
  await unmount();
});

test('take a book back: the books out, narrowed by accession number or name, each returned on its own', async () => {
  const source = lookSource();
  const { $, $$, unmount } = await mount(source);
  await click($('[data-action="quick-return"]'));
  await settle();
  const dialog = $('[data-part="take-back"]');
  assert.ok(dialog.closest('[role="dialog"]'), 'in a dialog');
  assert.equal($$('[data-take-back]').length, 2);
  assert.equal($('[data-take-back="l2"] [data-part="late"]').textContent, t.library.lateBy(3));

  await type($('#take-back-search'), 'acc-007');
  assert.deepEqual($$('[data-take-back]').map((r) => r.getAttribute('data-take-back')), ['l2']);
  await type($('#take-back-search'), 'kavin');
  assert.deepEqual($$('[data-take-back]').map((r) => r.getAttribute('data-take-back')), ['l2']);
  await type($('#take-back-search'), 'nobody');
  assert.equal($('[data-part="take-back-none"]').textContent, look.noLoanMatches('nobody'));

  await type($('#take-back-search'), 'malgudi');
  await click($('[data-take-back="l2"] [data-action="take-back-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.returned, [['l2', false]], 'a return, never a loss');
  assert.equal($('[data-take-back="l2"]'), null, 'gone from the list');
  assert.equal($('[data-part="notice"]').textContent, t.library.returnedDone('Malgudi Days'));
  await unmount();
});

test('a refused take-back shows the API’s sentence in the dialog', async () => {
  const source = lookSource({ returnLoan: new LibraryError(409, 'That loan was already returned.') });
  const { $, unmount } = await mount(source);
  await click($('[data-action="quick-return"]'));
  await settle();
  await click($('[data-take-back="l2"] [data-action="take-back-confirm"]'));
  await settle();
  assert.equal($('[data-part="take-back-error"]').textContent, 'That loan was already returned.');
  assert.ok($('[data-take-back="l2"]'), 'still listed');
  await unmount();
});

test('issue a book from the top: find it, then the same counter, and the copy on the shelf is lent', async () => {
  const source = lookSource();
  const { $, unmount } = await mount(source);
  await click($('[data-action="quick-issue"]'));
  await settle();
  assert.ok($('[data-part="find-book"]').closest('[role="dialog"]'));
  await type($('#find-book-search'), 'm');
  await settleSearch();
  assert.deepEqual(source.calls.titles, [], 'one letter searches nothing');
  await type($('#find-book-search'), 'malg');
  await settleSearch();
  assert.deepEqual(source.calls.titles, ['malg']);
  await click($('[data-find="t2"] [data-action="find-issue"]'));
  await settle();
  const form = $('[data-form="issue"]');
  assert.ok(form, 'the counter');
  await type(form.querySelector('input:not([readonly])'), 'Ro');
  await settleSearch();
  await click($('[data-pupil="s3"]'));
  await submit($('[data-form="issue"]'));
  await settle();
  assert.deepEqual(source.calls.issue, [['c2', { kind: 'student', id: 's3' }]]);
  assert.equal($('[data-part="find-book"]'), null, 'the finder closed');
  await unmount();
});

test('a title with every copy out is queued from the finder, not lent', async () => {
  const source = lookSource();
  source.titles = async () => page([title()]);
  const { $, unmount } = await mount(source);
  await click($('[data-action="quick-issue"]'));
  await settle();
  await type($('#find-book-search'), 'wings');
  await settleSearch();
  assert.equal($('[data-find="t1"] [data-action="find-issue"]'), null);
  await click($('[data-find="t1"] [data-action="find-hold"]'));
  await settle();
  assert.ok($('[data-form="hold"]'));
  await unmount();
});

test('the overdue list downloads from the top and says so', async () => {
  const saved = [];
  const reports = fakeReports();
  const { $, unmount } = await mount(lookSource(), { props: { reports, save: (blob, name) => saved.push(name) } });
  await click($('[data-action="quick-overdue"]'));
  await settle();
  assert.equal(reports.calls.csv, 1);
  assert.deepEqual(saved, ['overdue.csv']);
  assert.equal($('[data-part="notice"]').textContent, look.downloaded);
  await unmount();
});

test('Tamil and Hindi: the quick actions are in the school’s language', async () => {
  for (const locale of ['ta', 'hi']) {
    const words = stringsFor(locale).libraryLook;
    const { $, unmount } = await mount(lookSource(), { locale });
    assert.equal($('[data-action="quick-issue"] [data-part="label"]').textContent, words.actions.issue);
    assert.equal($('[data-action="quick-return"] [data-part="label"]').textContent, words.actions.takeBack);
    assert.equal($('[data-switch="loans"]').textContent.replace(/\d+$/, ''), words.panels.loans);
    await unmount();
  }
});

test('the look moves through Framer Motion and names no role', () => {
  const code = readFileSync(join(HERE, '..', 'src', 'library', 'LibraryLook.tsx'), 'utf8');
  assert.doesNotMatch(code, /transition\s*:|transition-(all|colors|transform)/i, 'no hand-rolled CSS transitions');
  assert.doesNotMatch(code, /'(teacher|principal|librarian|admin)'/);
});
