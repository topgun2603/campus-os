import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Library and inventory (S4-WEB-03): the console's half of S4-API-01.
 *
 * Held here: money in paise shown as rupees, the five states and the two
 * languages, that the controls follow the grant a person holds on `library`
 * and never the name of their role, that issuing and returning send the right
 * request and show the API's own sentence when it refuses (a copy already out,
 * a loan returned twice), and that a fine is only ever recorded here, never
 * taken.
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

const { act, createElement: h, StrictMode } = await import('react');
const { createRoot } = await import('react-dom/client');
const { LibraryScreen, libraryStatus, writeFailure } = await import('../dist-test/library/LibraryScreen.js');
const { paise, shelfCopy, isOverdue, titleStanding, stockStanding } = await import('../dist-test/library/library.js');
const { apiLibrarySource, LibraryError } = await import('../dist-test/library/library.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { ICON_NAMES } = await import('../dist-test/shell/icons.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;

// ------------------------------------------------------------------ data

const copy = (over = {}) => ({ id: 'c1', accessionNo: 'ACC-001', status: 'available', pricePaise: 35000, ...over });
const title = (over = {}) => ({
  id: 't1',
  branchId: 'branch-main',
  title: 'Wings of Fire',
  author: 'A. P. J. Abdul Kalam',
  isbn: null,
  subject: 'Biography',
  language: 'English',
  copyCount: 2,
  availableCount: 1,
  copies: [copy(), copy({ id: 'c2', accessionNo: 'ACC-002', status: 'on_loan' })],
  ...over,
});
const loan = (over = {}) => ({
  id: 'l1',
  branchId: 'branch-main',
  copyId: 'c2',
  accessionNo: 'ACC-002',
  titleId: 't1',
  title: 'Wings of Fire',
  borrower: { kind: 'student', id: 's1', name: 'Ishita Sharma', label: 'Grade 11 A' },
  issuedOn: '2026-10-01',
  dueOn: '2026-10-15',
  returnedOn: null,
  outcome: null,
  daysOverdue: 11,
  finePaise: 1100,
  fineState: 'none',
  fineNote: null,
  ...over,
});
const owedLoan = loan({
  id: 'l2',
  title: 'Concise Physics II',
  accessionNo: 'ACC-010',
  borrower: { kind: 'student', id: 's2', name: 'Rohan Verma', label: 'Grade 8 C' },
  returnedOn: '2026-10-20',
  outcome: 'returned',
  daysOverdue: 5,
  finePaise: 500,
  fineState: 'due',
});
const asset = (over = {}) => ({
  id: 'a1',
  branchId: 'branch-main',
  name: 'Lab microscopes',
  category: null,
  location: null,
  totalQty: 20,
  workingQty: 18,
  ...over,
});
const SNAP = {
  overview: { titles: 8240, copies: 9100, onLoan: 412, overdue: 14, accruingFinesPaise: 112000, owedFinesPaise: 500 },
  titles: { items: [title(), title({ id: 't2', title: 'Atlas of India', author: null, subject: null, copyCount: 1, availableCount: 0, copies: [copy({ id: 'c9', accessionNo: 'ACC-090', status: 'on_loan' })] })], page: 1, pageSize: 25, total: 2 },
  loans: { items: [loan(), owedLoan], page: 1, pageSize: 25, total: 2 },
  assets: [asset(), asset({ id: 'a2', name: 'Projectors', totalQty: 14, workingQty: 14 })],
};
const EMPTY = {
  overview: { titles: 0, copies: 0, onLoan: 0, overdue: 0, accruingFinesPaise: 0, owedFinesPaise: 0 },
  titles: { items: [], page: 1, pageSize: 25, total: 0 },
  loans: { items: [], page: 1, pageSize: 25, total: 0 },
  assets: [],
};

/** A source that remembers what it was asked, and answers from a script. */
function fakeSource(over = {}) {
  const calls = { read: [], titles: [], loans: [], pupils: [], staff: [], issue: [], returnLoan: [], settle: [], waive: [], asset: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    async read(q) {
      calls.read.push(q);
      if (over.read instanceof Error) throw over.read;
      return over.read ?? SNAP;
    },
    async titles(q) {
      calls.titles.push(q);
      return { ...SNAP.titles, items: SNAP.titles.items.filter((x) => x.title.toLowerCase().includes(q.toLowerCase())) };
    },
    async loans(filter) {
      calls.loans.push(filter);
      return { ...SNAP.loans, items: filter === 'owed' ? [owedLoan] : SNAP.loans.items };
    },
    async pupils(q) {
      calls.pupils.push(q);
      return over.pupils ?? [{ id: 's1', name: 'Ishita Sharma', admissionNo: 'ADM-1', label: 'Grade 11 A' }];
    },
    async staff(q) {
      calls.staff.push(q);
      fail('staff');
      return over.staff ?? [{ id: 'f1', name: 'Meera Iyer', employeeNo: 'EMP-0041', label: 'Senior Teacher' }];
    },
    async addTitle() {
      throw new Error('not used by the screen');
    },
    async issue(copyId, borrower) {
      calls.issue.push([copyId, borrower]);
      fail('issue');
      return loan({ id: 'new', copyId, dueOn: '2026-11-11' });
    },
    async returnLoan(id, lost) {
      calls.returnLoan.push([id, lost]);
      fail('returnLoan');
      return loan({ id, returnedOn: '2026-10-28' });
    },
    async settleFine(id) {
      calls.settle.push(id);
      fail('settle');
      return { ...owedLoan, fineState: 'settled' };
    },
    async waiveFine(id, reason) {
      calls.waive.push([id, reason]);
      fail('waive');
      return { ...owedLoan, fineState: 'waived', fineNote: reason };
    },
    async changeAsset(id, patch) {
      calls.asset.push([id, patch]);
      fail('asset');
      return asset({ id, ...patch });
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const settleSearch = () => act(async () => void (await new Promise((r) => setTimeout(r, 330))));
const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));

async function mount(source, { modules, ctx, locale = 'en', strict = false } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(LibraryScreen, { source }));
  const tree = h(
    TenantProvider,
    { value: tenant(ctx) },
    modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen,
  );
  await act(async () => {
    // The console's main.tsx renders under StrictMode, which runs a mount's effects twice.
    root.render(strict ? h(StrictMode, null, tree) : tree);
  });
  await settle();
  const $ = (sel) => container.querySelector(sel) ?? window.document.querySelector(sel);
  return {
    container,
    $,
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
  if (isSelectTrigger(el)) return pickByValue(window, act, el, value);
  const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
  const setValue = Object.getOwnPropertyDescriptor(proto, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}

const submit = (form) =>
  act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });

const WRITER = [{ key: 'library', level: 'W' }];
const STAFF_READER = [
  { key: 'library', level: 'W' },
  { key: 'staff_hr_payroll', level: 'R' },
];
const READER = [{ key: 'library', level: 'R' }];
const ADMIN = [{ key: 'library', level: 'A' }];

// --------------------------------------------------------------- money

test('paise are shown as rupees, with the paise only when there are some', () => {
  assert.equal(paise(0), '₹0');
  assert.equal(paise(100), '₹1');
  assert.equal(paise(50), '₹0.50', 'half a rupee is not ₹0');
  assert.equal(paise(150), '₹1.50');
  assert.equal(paise(112000), '₹1,120');
  assert.equal(paise(12345600), '₹1,23,456', 'lakh grouping');
  assert.equal(paise(35005), '₹350.05');
});

test('a title’s standing and a stock line’s standing', () => {
  assert.equal(titleStanding({ copyCount: 2, availableCount: 1 }), 'available');
  assert.equal(titleStanding({ copyCount: 2, availableCount: 0 }), 'allOut');
  assert.equal(titleStanding({ copyCount: 0, availableCount: 0 }), 'none');
  assert.equal(stockStanding({ totalQty: 20, workingQty: 18 }), 'someDown');
  assert.equal(stockStanding({ totalQty: 14, workingQty: 14 }), 'allWorking');
  assert.equal(stockStanding({ totalQty: 0, workingQty: 0 }), 'noneHeld');
  assert.equal(shelfCopy(title()).accessionNo, 'ACC-001');
  assert.equal(shelfCopy(title({ copies: [copy({ status: 'lost' })] })), null);
  assert.equal(isOverdue(loan()), true);
  assert.equal(isOverdue(owedLoan), false, 'a closed loan is not overdue, it is owed');
});

// ----------------------------------------------------------- five states

test('loading: the skeleton mirrors the cards, and nothing is offered yet', async () => {
  let release;
  const source = { ...fakeSource(), read: () => new Promise((r) => (release = r)) };
  const { $, unmount } = await mount(source, { modules: WRITER });
  assert.ok($('[data-part="skeleton"]'), 'a skeleton is drawn');
  assert.equal($('[data-panel="catalogue"]'), null);
  assert.equal($('[data-action="issue-open"]'), null);
  await act(async () => release(SNAP));
  await settle();
  assert.ok($('[data-panel="catalogue"]'));
  assert.equal($('[data-part="skeleton"]'), null);
  await unmount();
});

test('loading under StrictMode: a first read slower than the search pause still lands, and nothing searches', async () => {
  // 2026-10-28: Library sat on its skeleton. StrictMode's second effect run
  // searched for '' after 250ms and took the token, so a slower first read
  // was thrown away and the skeleton never left.
  const source = fakeSource();
  const slow = { ...source, read: (q) => new Promise((r) => setTimeout(() => r(source.read(q)), 400)) };
  const { $, unmount } = await mount(slow, { modules: WRITER, strict: true });
  try {
    assert.ok($('[data-part="skeleton"]'), 'still loading');
    await act(async () => void (await new Promise((r) => setTimeout(r, 500))));
    await settle();
    // Booleans, not elements: a failing assert would print a whole DOM node.
    assert.equal(Boolean($('[data-part="skeleton"]')), false, 'the skeleton leaves');
    assert.equal(Boolean($('[data-panel="catalogue"]')), true, 'the catalogue is drawn');
    assert.deepEqual(source.calls.titles, [], 'mounting is not a search');
  } finally {
    // Unmounted even on failure, so a broken screen is not left for the tests after it.
    await unmount();
  }
});

test('ready: the catalogue, the loans with their fines, the stock and the numbers', async () => {
  const { $, $$, unmount } = await mount(fakeSource(), { modules: WRITER });
  assert.equal($('[data-stat="titles"] [data-part="value"]').textContent, '8,240');
  assert.equal($('[data-stat="overdue"] [data-part="value"]').textContent, '14');
  assert.equal($('[data-stat="accruing"] [data-part="value"]').textContent, '₹1,120');
  assert.equal($('[data-stat="owed"] [data-part="value"]').textContent, '₹5');

  const wings = $('[data-title="t1"]');
  assert.equal(wings.querySelector('[data-part="name"]').textContent, 'Wings of Fire');
  assert.equal(wings.querySelector('[data-part="copies"]').textContent, t.library.copies(1, 2));
  assert.equal(wings.querySelector('[data-part="standing"]').textContent, t.library.standing.available);
  assert.equal($('[data-title="t2"] [data-part="standing"]').textContent, t.library.standing.allOut);
  assert.equal($('[data-title="t2"] [data-action="issue-open"]'), null, 'nothing on the shelf, nothing to issue');

  const late = $('[data-loan="l1"]');
  assert.equal(late.querySelector('[data-part="loan"]').dataset.overdue, 'true');
  assert.equal(late.querySelector('[data-part="due"]').textContent, t.library.lateBy(11));
  assert.equal(late.querySelector('[data-part="fine"]').textContent, t.library.fineSoFar('₹11'));
  assert.equal($('[data-loan="l2"] [data-part="fine"]').textContent, t.library.fineDue('₹5'));

  assert.equal($$('[data-asset]').length, 2);
  assert.equal($('[data-asset="a1"] [data-part="working"]').textContent, t.library.working(18, 20));
  assert.equal($('[data-asset="a1"] [data-part="asset"]').dataset.standing, 'someDown');
  await unmount();
});

test('empty: a library with nothing in it says so, and Refresh asks again', async () => {
  const source = fakeSource({ read: EMPTY });
  const { container, text, $, unmount } = await mount(source, { modules: READER });
  assert.match(text(), new RegExp(t.library.empty));
  assert.match(text(), new RegExp(t.library.emptyLead));
  assert.equal($('[data-panel="catalogue"]'), null);
  await click([...container.querySelectorAll('button')].find((b) => b.textContent === t.library.refresh));
  await settle();
  assert.equal(source.calls.read.length, 2);
  await unmount();
});

test('error: a failed read says nothing was changed and Try again reads again', async () => {
  const source = fakeSource({ read: new LibraryError(500) });
  const { container, text, $, unmount } = await mount(source, { modules: WRITER });
  assert.match(text(), new RegExp(t.library.failed));
  assert.match(text(), new RegExp(t.states.wroteNothing));
  assert.equal($('[data-panel="catalogue"]'), null);
  await click([...container.querySelectorAll('button')].find((b) => b.textContent === t.states.retry));
  await settle();
  assert.equal(source.calls.read.length, 2);
  await unmount();
});

test('no permission: a 403 is the no-permission state and offers no controls', async () => {
  const { text, $, unmount } = await mount(fakeSource({ read: new LibraryError(403) }), { modules: READER });
  assert.match(text(), new RegExp(t.states.cannotOpen(t.library.module)));
  assert.equal($('[data-panel="catalogue"]'), null);
  assert.equal($('[data-action="issue-open"]'), null);
  await unmount();
});

test('offline: with nothing loaded it is the error state; loaded, a banner over what we had and no writes', async () => {
  online = false;
  const failed = await mount(fakeSource({ read: new LibraryError(0) }), { modules: WRITER });
  assert.match(failed.text(), new RegExp(t.library.offline));
  await failed.unmount();

  online = true;
  const { $, unmount } = await mount(fakeSource(), { modules: WRITER });
  assert.equal($('[data-state="offline"]'), null);
  assert.ok($('[data-action="issue-open"]'));
  online = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  assert.ok($('[data-state="offline"]'), 'the banner');
  assert.equal($('[data-title="t1"] [data-part="name"]').textContent, 'Wings of Fire', 'what we had is still on screen');
  for (const action of ['issue-open', 'return', 'lost', 'settle', 'one-down', 'one-back']) {
    assert.equal($(`[data-action="${action}"]`), null, `${action} is not offered offline`);
  }
  assert.equal($('[data-part="offline-write"]').textContent, t.library.offlineWrite);
  online = true;
  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  assert.equal($('[data-state="offline"]'), null);
  assert.ok($('[data-action="issue-open"]'));
  await unmount();
});

test('libraryStatus: which state each situation is in', () => {
  const base = { t, snapshot: null, failure: null, offline: false, roles: ['principal'], searching: false, onRetry: noop };
  assert.equal(libraryStatus(base).kind, 'loading');
  assert.equal(libraryStatus({ ...base, snapshot: SNAP }).kind, 'ready');
  assert.equal(libraryStatus({ ...base, snapshot: EMPTY }).kind, 'empty');
  assert.equal(libraryStatus({ ...base, snapshot: EMPTY, searching: true }).kind, 'ready', 'no match is not an empty library');
  assert.equal(libraryStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(libraryStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(libraryStatus({ ...base, failure: 0, offline: true }).what, t.library.offline);
  assert.equal(libraryStatus({ ...base, failure: 500 }).what, t.library.failed);
  assert.equal(libraryStatus({ ...base, failure: 500 }).wrote, 'nothing');
});

// --------------------------------------------- the grant decides, not a role

test('a reader (R) searches and reads and is offered nothing that writes, whatever their roles are called', async () => {
  const { $, text, unmount } = await mount(fakeSource(), {
    modules: READER,
    ctx: { user: { id: 'u', name: 'Lakshmi', roles: ['principal', 'school_admin'] } },
  });
  assert.ok($('[data-title="t1"]'));
  assert.ok($('[data-loan="l1"]'));
  for (const action of ['issue-open', 'return', 'lost', 'settle', 'waive', 'one-down', 'one-back']) {
    assert.equal($(`[data-action="${action}"]`), null, action);
  }
  assert.match(text(), new RegExp(t.library.readOnly));
  await unmount();
});

test('W is offered issue, return and stock but not waiving; A is offered waiving too', async () => {
  const w = await mount(fakeSource(), {
    modules: WRITER,
    ctx: { user: { id: 'u', name: 'Ravi', roles: ['librarian'] } },
  });
  assert.ok(w.$('[data-action="issue-open"]'));
  assert.ok(w.$('[data-action="return"]'));
  assert.ok(w.$('[data-action="settle"]'));
  assert.ok(w.$('[data-action="one-down"]'));
  assert.equal(w.$('[data-action="waive"]'), null);
  assert.equal(w.$('[data-part="read-only"]'), null);
  await w.unmount();

  const a = await mount(fakeSource(), { modules: ADMIN });
  assert.ok(a.$('[data-action="waive"]'));
  await a.unmount();
});

test('the screen carries no role names: permissions are rows', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'library', 'LibraryScreen.tsx'), 'utf8');
  assert.ok(!/role\s*===|roles\.(includes|some)|\.roles\[/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
});

test('the route and the rail agree on the library module, and its icon exists', () => {
  const item = NAV.flatMap((g) => g.items).find((i) => i.to === '/library');
  assert.ok(item, 'in the rail');
  assert.equal(item.module, 'library');
  assert.ok(ICON_NAMES.includes(item.icon));
  const routes = readFileSync(join(HERE, '..', 'src', 'app', 'routes.tsx'), 'utf8');
  assert.match(routes, /path: '\/library'/);
  assert.match(routes, /<Gated path="\/library">/);
  assert.equal(stringsFor('en').nav.items.Library, 'Library');
  assert.match(stringsFor('hi').nav.items.Library, /[ऀ-ॿ]/);
});

// ------------------------------------------------------------------ search

test('typing in the search box narrows the catalogue after a pause, and no match says so', async () => {
  const source = fakeSource();
  const { $, $$, unmount } = await mount(source, { modules: READER });
  await type($('#library-search'), 'atlas');
  assert.equal(source.calls.titles.length, 0, 'not on every keystroke');
  await settleSearch();
  assert.deepEqual(source.calls.titles, ['atlas']);
  assert.equal($$('[data-title]').length, 1);
  assert.equal($('[data-title="t2"] [data-part="name"]').textContent, 'Atlas of India');

  await type($('#library-search'), 'zzz');
  await settleSearch();
  assert.equal($('[data-part="no-titles"]').textContent, t.library.noMatches('zzz'));
  assert.ok($('[data-panel="catalogue"]'), 'the screen is not the empty state');
  await unmount();
});

test('the loan filter asks for that filter and shows only what comes back', async () => {
  const source = fakeSource();
  const { $, $$, unmount } = await mount(source, { modules: READER });
  await click($('[data-filter="owed"]'));
  await settle();
  assert.deepEqual(source.calls.loans, ['owed']);
  assert.deepEqual($$('[data-loan]').map((l) => l.dataset.loan), ['l2']);
  assert.equal($('[data-filter="owed"]').getAttribute('aria-pressed'), 'true');
  await unmount();
});

// ------------------------------------------------------------------- issue

test('issuing: pick a pupil, send that copy and pupil, then read the library again', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-title="t1"] [data-action="issue-open"]'));
  assert.ok($('[data-form="issue"]').closest('[role="dialog"]'), 'the issue form opens in a dialog, not under the page');
  await settleMotion();
  assert.equal($('[data-action="issue-confirm"]').disabled, true, 'no pupil yet');
  await type($('#pupil-t1'), 'ish');
  await settleSearch();
  assert.deepEqual(source.calls.pupils, ['ish']);
  await click($('[data-pupil="s1"]'));
  assert.equal($('[data-part="chosen"]').textContent.includes('ADM-1'), true);
  await submit($('[data-form="issue"]'));
  await settle();
  assert.deepEqual(source.calls.issue, [['c1', { kind: 'student', id: 's1' }]]);
  assert.equal(source.calls.read.length, 2, 'the numbers are the server’s, not a guess');
  assert.equal($('[data-part="notice"]').textContent, t.library.issued('Ishita Sharma', '2026-11-11'));
  await settleMotion();
  assert.equal($('[data-form="issue"]'), null, 'the counter closes');
  await unmount();
});

test('issuing a copy that is already out shows the API’s own sentence and keeps the form open', async () => {
  const source = fakeSource({ issue: new LibraryError(409, 'Copy ACC-001 is already out on loan.') });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-title="t1"] [data-action="issue-open"]'));
  await settleMotion();
  await type($('#pupil-t1'), 'ish');
  await settleSearch();
  await click($('[data-pupil="s1"]'));
  await submit($('[data-form="issue"]'));
  await settle();
  assert.equal($('[data-part="issue-error"]').textContent, 'Copy ACC-001 is already out on loan.');
  assert.ok($('[data-form="issue"]'), 'still open');
  assert.equal(source.calls.read.length, 1, 'nothing changed, nothing re-read');
  await unmount();
});

test('a dropped connection while issuing says it needs one, and a pupil search with no match says so', async () => {
  const source = fakeSource({ issue: new LibraryError(0), pupils: [] });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-title="t1"] [data-action="issue-open"]'));
  await settleMotion();
  await type($('#pupil-t1'), 'zz');
  await settleSearch();
  assert.equal($('[data-part="no-pupils"]').textContent, t.library.noPupils);
  await unmount();
  assert.equal(writeFailure(t, new LibraryError(0)), t.library.offlineWrite);
  assert.equal(writeFailure(t, new LibraryError(500)), t.library.actionFailed);
  assert.equal(writeFailure(t, new Error('x')), t.library.actionFailed);
});

// ------------------------------------------------------------------ return

test('taking a book back sends that loan as not lost and reads again', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-loan="l1"] [data-action="return"]'));
  await settle();
  assert.deepEqual(source.calls.returnLoan, [['l1', false]]);
  assert.equal(source.calls.read.length, 2);
  assert.equal($('[data-part="notice"]').textContent, t.library.returnedDone('Wings of Fire'));
  await unmount();
});

test('returning twice: the API refuses and its sentence is shown, nothing re-read', async () => {
  const source = fakeSource({ returnLoan: new LibraryError(409, 'Copy ACC-002 was already returned on 2026-10-28.') });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-loan="l1"] [data-action="return"]'));
  await settle();
  assert.equal($('[data-loan="l1"] [data-part="loan-error"]').textContent, 'Copy ACC-002 was already returned on 2026-10-28.');
  assert.equal(source.calls.read.length, 1);
  await unmount();
});

test('a lost book asks first by name and Keep sends nothing; confirming sends lost: true', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-loan="l1"] [data-action="lost"]'));
  await settleMotion();
  assert.equal($('[data-part="lost-ask"] p').textContent, t.library.lostAsk('Wings of Fire'));
  await click($('[data-action="lost-keep"]'));
  await settleMotion();
  assert.equal(source.calls.returnLoan.length, 0);
  assert.equal($('[data-part="lost-ask"]'), null);

  await click($('[data-loan="l1"] [data-action="lost"]'));
  await settleMotion();
  await click($('[data-action="lost-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.returnLoan, [['l1', true]]);
  assert.equal($('[data-part="notice"]').textContent, t.library.lostDone('Wings of Fire'));
  await unmount();
});

// ------------------------------------------------------------------- fines

test('a fine is marked collected on the loan; nothing here takes a payment', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-loan="l2"] [data-action="settle"]'));
  await settle();
  assert.deepEqual(source.calls.settle, ['l2']);
  const src = readFileSync(join(HERE, '..', 'src', 'library', 'LibraryScreen.tsx'), 'utf8');
  assert.ok(!/razorpay|checkout|payment|\bupi\b/i.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'no payment code');
  await unmount();
});

test('waiving needs a reason of three characters, sends it trimmed, and shows a refusal', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: ADMIN });
  await click($('[data-loan="l2"] [data-action="waive"]'));
  await settleMotion();
  assert.equal($('[data-action="waive-confirm"]').disabled, true);
  await type($('#waive-l2'), '  Bereavement ');
  assert.equal($('[data-action="waive-confirm"]').disabled, false);
  await submit($('[data-part="waive-ask"]'));
  await settle();
  assert.deepEqual(source.calls.waive, [['l2', 'Bereavement']]);
  await unmount();

  const refused = fakeSource({ waive: new LibraryError(403, 'Not permitted at this campus.') });
  const again = await mount(refused, { modules: ADMIN });
  await click(again.$('[data-loan="l2"] [data-action="waive"]'));
  assert.ok(again.$('[data-part="waive-ask"]').closest('[role="dialog"]'), 'the waive form opens in a dialog, not under the page');
  await settleMotion();
  await type(again.$('#waive-l2'), 'Because');
  await submit(again.$('[data-part="waive-ask"]'));
  await settle();
  assert.equal(again.$('[data-dialog="waive-fine"] [data-part="loan-error"]').textContent, 'Not permitted at this campus.');
  await again.unmount();
});

// --------------------------------------------------------------- inventory

test('one down and one back send the new working count for that line only', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-asset="a1"] [data-action="one-down"]'));
  await settle();
  await click($('[data-asset="a1"] [data-action="one-back"]'));
  await settle();
  assert.deepEqual(source.calls.asset, [
    ['a1', { workingQty: 17 }],
    ['a1', { workingQty: 19 }],
  ]);
  assert.equal($('[data-asset="a2"] [data-action="one-back"]').disabled, true, 'all fourteen already work');
  await unmount();
});

test('a refused stock change says so in the API’s words', async () => {
  const source = fakeSource({ asset: new LibraryError(403, 'Not permitted at this campus.') });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-asset="a1"] [data-action="one-down"]'));
  await settle();
  assert.equal($('[data-asset="a1"] [data-part="asset-error"]').textContent, 'Not permitted at this campus.');
  await unmount();
});

// ------------------------------------------------------------------ source

test('the API source asks for the right routes, and maps failures to the status the screen reads', async () => {
  const seen = [];
  const reply = (status, body) => ({
    data: status < 300 ? body : undefined,
    error: status < 300 ? undefined : body,
    response: { ok: status < 300, status },
  });
  let next = reply(200, SNAP.titles);
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
    PATCH: async (...a) => (seen.push(['PATCH', ...a]), next),
  };
  const source = apiLibrarySource(client);
  await source.titles(' wings ');
  await source.loans('overdue');
  next = reply(200, loan());
  await source.issue('c1', { kind: 'student', id: 's1' });
  await source.returnLoan('l1', true);
  await source.settleFine('l2');
  await source.waiveFine('l2', 'Kind');
  next = reply(200, asset());
  await source.changeAsset('a1', { workingQty: 3 });
  assert.deepEqual(
    seen.map((s) => [s[0], s[1]]),
    [
      ['GET', '/v1/library/titles'],
      ['GET', '/v1/library/loans'],
      ['POST', '/v1/library/loans'],
      ['POST', '/v1/library/loans/{loanId}/return'],
      ['POST', '/v1/library/loans/{loanId}/fine/settle'],
      ['POST', '/v1/library/loans/{loanId}/fine/waive'],
      ['PATCH', '/v1/library/assets/{assetId}'],
    ],
  );
  assert.equal(seen[0][2].params.query.query, 'wings', 'trimmed');
  assert.equal(seen[1][2].params.query.status, 'overdue');
  assert.deepEqual(seen[2][2].body, { copyId: 'c1', studentId: 's1' });
  assert.deepEqual(seen[3][2], { params: { path: { loanId: 'l1' } }, body: { lost: true } });
  assert.deepEqual(seen[5][2].body, { reason: 'Kind' });

  next = reply(409, { message: ['Copy ACC-001 is already out on loan.'] });
  await assert.rejects(source.issue('c1', { kind: 'student', id: 's1' }), (e) => e instanceof LibraryError && e.status === 409 && /already out/.test(e.said));
  next = reply(403, { message: 'Nope' });
  await assert.rejects(source.titles(''), (e) => e.status === 403);
  const down = apiLibrarySource({
    ...client,
    GET: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(down.titles(''), (e) => e instanceof LibraryError && e.status === 0);
});

test('reading everything at once asks the four routes and returns one snapshot', async () => {
  const paths = [];
  const client = {
    GET: async (path) => {
      paths.push(path);
      const body = {
        '/v1/library/overview': SNAP.overview,
        '/v1/library/titles': SNAP.titles,
        '/v1/library/loans': SNAP.loans,
        '/v1/library/assets': { items: SNAP.assets },
      }[path];
      return { data: body, error: undefined, response: { ok: true, status: 200 } };
    },
  };
  const snap = await apiLibrarySource(client).read({ q: '', loans: 'open' });
  assert.deepEqual([...paths].sort(), ['/v1/library/assets', '/v1/library/loans', '/v1/library/overview', '/v1/library/titles']);
  assert.equal(snap.assets.length, 2);
  assert.equal(snap.overview.onLoan, 412);

  const refused = {
    GET: async (path) => ({
      data: path === '/v1/library/overview' ? undefined : SNAP.titles,
      error: {},
      response: { ok: path !== '/v1/library/overview', status: path === '/v1/library/overview' ? 403 : 200 },
    }),
  };
  await assert.rejects(apiLibrarySource(refused).read({ q: '', loans: 'open' }), (e) => e.status === 403);
});

// ---------------------------------------------------------------- Hindi

test('Hindi: the whole screen is in Hindi', async () => {
  const hi = stringsFor('hi');
  const { $, text, unmount } = await mount(fakeSource(), { modules: WRITER, locale: 'hi' });
  assert.match(text(), new RegExp(hi.library.title));
  assert.equal($('[data-title="t1"] [data-part="standing"]').textContent, hi.library.standing.available);
  assert.equal($('[data-loan="l1"] [data-part="due"]').textContent, hi.library.lateBy(11));
  assert.equal($('[data-filter="owed"]').textContent, hi.library.filters.owed);
  await unmount();
});

test('every English string has a Hindi one, and a function is a function in both', () => {
  const en = stringsFor('en').library;
  const hi = stringsFor('hi').library;
  const walk = (a, b, path) => {
    assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), path);
    for (const key of Object.keys(a)) {
      assert.equal(typeof b[key], typeof a[key], `${path}.${key}`);
      if (typeof a[key] === 'object') walk(a[key], b[key], `${path}.${key}`);
      if (typeof a[key] === 'string') assert.notEqual(b[key], '', `${path}.${key}`);
    }
  };
  walk(en, hi, 'library');
  assert.match(hi.title, /[ऀ-ॿ]/);
});

test('animation goes through Framer Motion: no hand-rolled transitions in the screen', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'library', 'LibraryScreen.tsx'), 'utf8');
  assert.match(src, /from 'framer-motion'/);
  assert.ok(!/transition-|animate-|@keyframes|requestAnimationFrame/.test(src));
});

// ------------------------------------------------------------- issue to staff

const openIssue = async ($) => {
  await click($('[data-title="t1"] [data-action="issue-open"]'));
  await settleMotion();
};

test('issuing to staff: toggle to staff, search the register, and send a staffId', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: STAFF_READER });
  await openIssue($);
  await click($('[data-action="kind-staff"]'));
  assert.equal($('[data-form="issue"]').getAttribute('data-borrower-kind'), 'staff');
  await type($('#staff-t1'), 'meer');
  await settleSearch();
  assert.deepEqual(source.calls.staff, ['meer']);
  assert.deepEqual(source.calls.pupils, [], 'the pupil search is not asked');
  await click($('[data-staff="f1"]'));
  assert.match($('[data-part="chosen"]').textContent, /EMP-0041/);
  await submit($('[data-form="issue"]'));
  await settle();
  assert.deepEqual(source.calls.issue, [['c1', { kind: 'staff', id: 'f1' }]]);
  await unmount();
});

test('a librarian without HR access still gets the staff toggle and searches through the library endpoint', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await openIssue($);
  assert.ok($('[data-action="kind-staff"]'), 'the toggle needs library W only');
  assert.equal($('[data-part="staff-withheld"]'), null);
  await click($('[data-action="kind-staff"]'));
  await type($('#staff-t1'), 'meer');
  await settleSearch();
  assert.deepEqual(source.calls.staff, ['meer']);
  await unmount();
});

test('a staff search with no match says so, and switching back to pupils clears it', async () => {
  const source = fakeSource({ staff: [] });
  const { $, unmount } = await mount(source, { modules: STAFF_READER });
  await openIssue($);
  await click($('[data-action="kind-staff"]'));
  await type($('#staff-t1'), 'zz');
  await settleSearch();
  assert.equal($('[data-part="no-staff"]').textContent, t.library.noStaff);
  await click($('[data-action="kind-student"]'));
  assert.equal($('[data-part="no-staff"]'), null);
  assert.ok($('#pupil-t1'));
  await unmount();
});

test('a refused or failed staff search shows an error, and a refused issue shows the API sentence', async () => {
  const denied = fakeSource({ staff: new LibraryError(403) });
  const a = await mount(denied, { modules: STAFF_READER });
  await openIssue(a.$);
  await click(a.$('[data-action="kind-staff"]'));
  await type(a.$('#staff-t1'), 'meer');
  await settleSearch();
  assert.equal(a.$('[data-part="issue-error"]').textContent, t.library.staffDenied);
  await a.unmount();

  const down = fakeSource({ staff: new LibraryError(0) });
  const b = await mount(down, { modules: STAFF_READER });
  await openIssue(b.$);
  await click(b.$('[data-action="kind-staff"]'));
  await type(b.$('#staff-t1'), 'meer');
  await settleSearch();
  assert.equal(b.$('[data-part="issue-error"]').textContent, t.library.offlineWrite);
  await b.unmount();

  const refused = fakeSource({ issue: new LibraryError(409, 'Meera Iyer already holds 3 books.') });
  const c = await mount(refused, { modules: STAFF_READER });
  await openIssue(c.$);
  await click(c.$('[data-action="kind-staff"]'));
  await type(c.$('#staff-t1'), 'meer');
  await settleSearch();
  await click(c.$('[data-staff="f1"]'));
  await submit(c.$('[data-form="issue"]'));
  await settle();
  assert.equal(c.$('[data-part="issue-error"]').textContent, 'Meera Iyer already holds 3 books.');
  await c.unmount();
});

test('a staff loan reads like a pupil loan, marked as staff, with its fine', async () => {
  const staffLoan = loan({
    id: 'l9',
    borrower: { kind: 'staff', id: 'f1', name: 'Meera Iyer', label: 'EMP-0041' },
    finePaise: 300,
    fineState: 'due',
    returnedOn: '2026-10-20',
    outcome: 'returned',
    daysOverdue: 3,
  });
  const source = fakeSource({ read: { ...SNAP, loans: { ...SNAP.loans, items: [loan(), staffLoan] } } });
  const { $, unmount } = await mount(source, { modules: WRITER });
  assert.equal($('[data-loan="l9"] [data-part="borrower-staff"]').textContent, t.library.staffLabel);
  assert.equal($('[data-loan="l1"] [data-part="borrower-staff"]'), null, 'a pupil carries no badge');
  assert.match($('[data-loan="l9"] [data-part="fine"]').textContent, /₹3/);
  await unmount();
});

test('apiLibrarySource: staff searches the library endpoint and issue sends staffId or studentId', async () => {
  const seen = [];
  const client = {
    async GET(path, init) {
      seen.push(['GET', path, init.params.query]);
      return {
        response: { ok: true, status: 200 },
        data: { items: [{ id: 'f1', displayName: 'Meera Iyer', staffCode: 'EMP-0041', branchId: 'b1', branchName: 'Main' }] },
      };
    },
    async POST(path, init) {
      seen.push(['POST', path, init.body]);
      return { response: { ok: true, status: 201 }, data: loan() };
    },
  };
  const src = apiLibrarySource(client);
  assert.deepEqual(await src.staff('meer'), [{ id: 'f1', name: 'Meera Iyer', employeeNo: 'EMP-0041', label: 'Main' }]);
  await src.issue('c1', { kind: 'staff', id: 'f1' });
  await src.issue('c1', { kind: 'student', id: 's1' });
  assert.deepEqual(seen[0], ['GET', '/v1/library/borrowers/staff', { query: 'meer', pageSize: 6 }]);
  assert.deepEqual(seen[1][2], { copyId: 'c1', staffId: 'f1' });
  assert.deepEqual(seen[2][2], { copyId: 'c1', studentId: 's1' });
});
