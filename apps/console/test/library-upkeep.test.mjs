import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';


/**
 * The library catalogue's upkeep in the console (S4-WEB-145), on S4-API-127:
 * add a title, correct one, look after its copies, import a campus's
 * catalogue. Every form opens in a dialog; the controls follow the library
 * grant, never a role name; refusals are the API's own sentence; and an empty
 * library still offers the way to fill it.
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
const lib = await import('../dist-test/library/library.js');
const { apiLibrarySource, LibraryError } = await import('../dist-test/library/library.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');
const { guess } = await import('../dist-test/platform/sheets.js');

const t = stringsFor('en');
const u = t.libraryUpkeep;
const noop = () => undefined;

const copy = (over = {}) => ({ id: 'c1', accessionNo: 'ACC-001', status: 'available', pricePaise: 35000, statusNote: null, ...over });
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
  copies: [copy(), copy({ id: 'c2', accessionNo: 'ACC-002', status: 'lost', pricePaise: null })],
  ...over,
});
const overview = { titles: 1, copies: 1, onLoan: 0, overdue: 0, accruingFinesPaise: 0, owedFinesPaise: 0 };
const SNAP = {
  overview,
  titles: { items: [title()], page: 1, pageSize: 25, total: 1 },
  loans: { items: [], page: 1, pageSize: 25, total: 0 },
  holds: { items: [], page: 1, pageSize: 25, total: 0 },
};
const EMPTY = {
  overview: { ...overview, titles: 0, copies: 0 },
  titles: { items: [], page: 1, pageSize: 25, total: 0 },
  loans: { items: [], page: 1, pageSize: 25, total: 0 },
  holds: { items: [], page: 1, pageSize: 25, total: 0 },
};

function fakeSource(over = {}) {
  const calls = { read: 0, addTitle: [], updateTitle: [], addCopies: [], reprice: [], withdraw: [], reinstate: [], import: [] };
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
    async holds() {
      return { items: [], page: 1, pageSize: 25, total: 0 };
    },
    async renew() {
      throw new Error('not used');
    },
    async placeHold() {
      throw new Error('not used');
    },
    async cancelHold() {
      throw new Error('not used');
    },
    async loans() {
      return SNAP.loans;
    },
    async pupils() {
      return [];
    },
    async staff() {
      return [];
    },
    async issue() {
      throw new Error('not used');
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
    async addTitle(draft) {
      calls.addTitle.push(draft);
      fail('addTitle');
      return title({ id: 'new', title: draft.title });
    },
    async updateTitle(id, patch) {
      calls.updateTitle.push([id, patch]);
      fail('updateTitle');
      return title({ ...patch });
    },
    async addCopies(id, copies) {
      calls.addCopies.push([id, copies]);
      return title({ copies: [...title().copies, ...copies.map((c, i) => copy({ id: `n${i}`, ...c }))] });
    },
    async repriceCopy(id, pricePaise) {
      calls.reprice.push([id, pricePaise]);
      return title({ copies: [copy({ pricePaise }), title().copies[1]] });
    },
    async withdrawCopy(id, reason) {
      calls.withdraw.push([id, reason]);
      fail('withdraw');
      return title({ copies: [copy({ status: 'withdrawn', statusNote: reason }), title().copies[1]] });
    },
    async reinstateCopy(id, reason) {
      calls.reinstate.push([id, reason]);
      return title({ copies: [copy(), copy({ id: 'c2', accessionNo: 'ACC-002', pricePaise: null })] });
    },
    async importCatalogue(body) {
      calls.import.push(body);
      return over.import ? over.import(body) : { dryRun: body.dryRun, imported: !body.dryRun, newTitles: 1, copiesAdded: body.rows.length, refused: 0, rows: [] };
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));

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

async function chooseFile(input, name, text) {
  const file = new File([text], name, { type: 'text/csv' });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await settle();
}

const WRITER = [{ key: 'library', level: 'W' }];
const READER = [{ key: 'library', level: 'R' }];
const dialog = (name) => window.document.querySelector(`[data-dialog="${name}"]`);

// ---------------------------------------------------------------- pure

test('accession numbers split on commas, spaces and lines, and a malformed one refuses the lot', () => {
  assert.deepEqual(lib.accessionList('ACC-1, ACC-2\nACC-3;ACC-4  ACC-5'), ['ACC-1', 'ACC-2', 'ACC-3', 'ACC-4', 'ACC-5']);
  assert.deepEqual(lib.accessionList('   '), []);
  assert.equal(lib.accessionList('ACC-1, bad#2'), null);
});

test('rupees typed become whole paise; blank is no price and anything else is not money', () => {
  assert.equal(lib.rupeesToPaise('350'), 35000);
  assert.equal(lib.rupeesToPaise('350.5'), 35050);
  assert.equal(lib.rupeesToPaise('₹1,250.75'), 125075);
  assert.equal(lib.rupeesToPaise(''), null);
  assert.ok(Number.isNaN(lib.rupeesToPaise('12.345')));
  assert.ok(Number.isNaN(lib.rupeesToPaise('-5')));
  assert.ok(Number.isNaN(lib.rupeesToPaise('abc')));
  assert.equal(lib.paiseToRupees(35050), '350.50');
  assert.equal(lib.paiseToRupees(35000), '350');
  assert.equal(lib.paiseToRupees(null), '');
});

test('a school’s own column names are recognised, and rows map through the chosen columns', () => {
  const headers = ['Acc. No.', 'Book Name', 'Author(s)', 'ISBN-13', 'Category', 'Medium', 'MRP', 'Shelf'];
  const columns = guess(headers, lib.CATALOGUE_ALIASES);
  assert.deepEqual(columns, ['accessionNo', 'title', 'author', 'isbn', 'subject', 'language', 'price', null]);
  const rows = lib.catalogueRows(
    [
      { cells: ['ACC-1', ' Wings of Fire ', 'Kalam', '', 'Biography', 'English', '350', 'B2'] },
      { cells: ['ACC-2', 'Atlas', '', '978-0-14-303103-1', '', '', 'free', 'C1'] },
    ],
    columns,
  );
  assert.deepEqual(rows, [
    { title: 'Wings of Fire', accessionNo: 'ACC-1', author: 'Kalam', subject: 'Biography', language: 'English', pricePaise: 35000 },
    { title: 'Atlas', accessionNo: 'ACC-2', isbn: '978-0-14-303103-1' },
  ]);
  assert.match(lib.catalogueTemplate(), /^Accession no,Title,Author,ISBN,Subject,Language,Price\r\n/);
});

// ----------------------------------------------------------- the grant

test('W is offered add, import, edit and copies; R is offered none of them', async () => {
  const writer = await mount(fakeSource());
  for (const action of ['add-title', 'import-catalogue']) assert.ok(writer.$(`[data-action="${action}"]`), action);
  assert.ok(writer.$('[data-title="t1"] [data-action="edit-title"]'));
  assert.equal(writer.$('[data-title="t1"] [data-action="copies"]').textContent, u.copiesAction(2));
  await writer.unmount();

  const reader = await mount(fakeSource(), { modules: READER });
  for (const action of ['add-title', 'import-catalogue', 'edit-title', 'copies']) {
    assert.equal(reader.$(`[data-action="${action}"]`), null, action);
  }
  await reader.unmount();
});

test('an empty library still offers a first title and an import to someone who may write', async () => {
  const { $, unmount } = await mount(fakeSource({ read: EMPTY }));
  assert.ok($('[data-action="add-title"]'), 'add a title');
  assert.ok($('[data-action="import-catalogue"]'), 'import');
  await unmount();
});

// ----------------------------------------------------------- add, edit

test('adding a title opens a dialog, says what is missing, and sends the copies with their price in paise', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { ctx: { branch: { id: 'branch-main', name: 'Main' } } });
  await click($('[data-action="add-title"]'));
  await settleMotion();
  const form = $('[data-form="add-title"]');
  assert.ok(form.closest('[role="dialog"]'), 'a dialog, not under the page');
  await type(form.querySelector('[data-field="title"]'), 'Malgudi Days');
  await submit(form);
  assert.equal($('[data-part="dialog-error"]').textContent, u.needs.accession);
  await type(form.querySelector('[data-field="accessions"]'), 'ACC-100, ACC-101');
  await type(form.querySelector('[data-field="price"]'), '12x');
  await submit(form);
  assert.equal($('[data-part="dialog-error"]').textContent, u.needs.price);
  assert.equal(source.calls.addTitle.length, 0);
  await type(form.querySelector('[data-field="price"]'), '199.50');
  await type(form.querySelector('[data-field="author"]'), ' R. K. Narayan ');
  await submit(form);
  await settle();
  assert.deepEqual(source.calls.addTitle, [
    {
      branchId: 'branch-main',
      title: 'Malgudi Days',
      author: 'R. K. Narayan',
      copies: [
        { accessionNo: 'ACC-100', pricePaise: 19950 },
        { accessionNo: 'ACC-101', pricePaise: 19950 },
      ],
    },
  ]);
  assert.equal($('[data-part="notice"]').textContent, u.title.added('Malgudi Days', 2));
  assert.equal(source.calls.read, 2, 'the library is read again');
  await settleMotion();
  assert.equal(dialog('add-title'), null);
  await unmount();
});

test('an accession number already in use is refused in the API’s own words, and the dialog stays open', async () => {
  const source = fakeSource({ addTitle: new LibraryError(409, 'An accession number is already in use at this school.') });
  const { $, unmount } = await mount(source, { ctx: { branch: { id: 'branch-main', name: 'Main' } } });
  await click($('[data-action="add-title"]'));
  await settleMotion();
  const form = $('[data-form="add-title"]');
  await type(form.querySelector('[data-field="title"]'), 'Clash');
  await type(form.querySelector('[data-field="accessions"]'), 'ACC-001');
  await submit(form);
  await settle();
  assert.equal($('[data-part="dialog-error"]').textContent, 'An accession number is already in use at this school.');
  assert.ok(dialog('add-title'));
  await unmount();
});

test('editing sends only what changed, and a cleared field as null', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source);
  await click($('[data-title="t1"] [data-action="edit-title"]'));
  await settleMotion();
  const form = $('[data-form="edit-title"]');
  assert.equal(form.querySelector('[data-field="title"]').value, 'Wings of Fire');
  assert.equal(form.querySelector('[data-field="accessions"]'), null, 'copies are looked after in their own dialog');
  await type(form.querySelector('[data-field="isbn"]'), '978-81-7371-146-6');
  await type(form.querySelector('[data-field="subject"]'), '   ');
  await submit(form);
  await settle();
  assert.deepEqual(source.calls.updateTitle, [['t1', { isbn: '978-81-7371-146-6', subject: null }]]);
  assert.equal($('[data-part="notice"]').textContent, u.title.saved('Wings of Fire'));
  await unmount();
});

// ------------------------------------------------------------- copies

test('the copies dialog withdraws a copy with a reason and shows it, without closing', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source);
  await click($('[data-title="t1"] [data-action="copies"]'));
  await settleMotion();
  assert.ok(dialog('library-copies'));
  const row = () => $('[data-copy="c1"]');
  assert.equal(row().querySelector('[data-part="price"]').textContent, '₹350');
  assert.ok($('[data-copy="c2"] [data-action="reinstate"]'), 'a lost copy can come back');
  assert.equal($('[data-copy="c2"] [data-action="withdraw"]'), null);

  await click(row().querySelector('[data-action="withdraw"]'));
  await submit(row().querySelector('[data-part="withdraw-ask"]'));
  assert.equal($('[data-part="dialog-error"]').textContent, u.needs.reason);
  await type(row().querySelector('[data-field="reason"]'), '  Spine torn  ');
  await submit(row().querySelector('[data-part="withdraw-ask"]'));
  await settle();
  assert.deepEqual(source.calls.withdraw, [['c1', 'Spine torn']]);
  assert.equal(row().dataset.status, 'withdrawn');
  assert.equal(row().querySelector('[data-part="note"]').textContent, 'Spine torn');
  assert.equal($('[data-part="dialog-notice"]').textContent, u.copies.withdrawn('ACC-001'));
  assert.equal(source.calls.read, 1, 'not read again until the dialog closes');

  await click($('[data-action="dialog-close"]'));
  await settle();
  assert.equal(source.calls.read, 2, 'closing after a change reads the library again');
  await unmount();
});

test('a lost copy put back says its fine stands; a price is sent in paise, blank as null', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source);
  await click($('[data-title="t1"] [data-action="copies"]'));
  await settleMotion();
  await click($('[data-copy="c2"] [data-action="reinstate"]'));
  assert.equal($('[data-copy="c2"] [data-part="lost-fine"]').textContent, u.copies.lostFineStands);
  await type($('[data-copy="c2"] [data-field="reason"]'), 'Found in 8A');
  await submit($('[data-copy="c2"] [data-part="reinstate-ask"]'));
  await settle();
  assert.deepEqual(source.calls.reinstate, [['c2', 'Found in 8A']]);
  assert.equal($('[data-copy="c2"]').dataset.status, 'available');

  await click($('[data-copy="c1"] [data-action="price"]'));
  assert.equal($('[data-copy="c1"] [data-field="price"]').value, '350', 'starts from the price held');
  await type($('[data-copy="c1"] [data-field="price"]'), '420.25');
  await submit($('[data-copy="c1"] [data-part="price-ask"]'));
  await settle();
  await click($('[data-copy="c1"] [data-action="price"]'));
  await type($('[data-copy="c1"] [data-field="price"]'), '');
  await submit($('[data-copy="c1"] [data-part="price-ask"]'));
  await settle();
  assert.deepEqual(source.calls.reprice, [['c1', 42025], ['c1', null]]);
  await unmount();
});

test('a refused withdrawal shows the API’s sentence; copies are added to the title from the same dialog', async () => {
  const source = fakeSource({ withdraw: new LibraryError(409, 'Copy ACC-001 is out on loan: take it back before withdrawing it.') });
  const { $, unmount } = await mount(source);
  await click($('[data-title="t1"] [data-action="copies"]'));
  await settleMotion();
  await click($('[data-copy="c1"] [data-action="withdraw"]'));
  await type($('[data-copy="c1"] [data-field="reason"]'), 'Damaged');
  await submit($('[data-copy="c1"] [data-part="withdraw-ask"]'));
  await settle();
  assert.match($('[data-part="dialog-error"]').textContent, /out on loan/);
  assert.equal($('[data-copy="c1"]').dataset.status, 'available');

  const form = $('[data-form="add-copies"]');
  await type(form.querySelector('[data-field="accessions"]'), 'ACC-003 ACC-004');
  await type(form.querySelector('[data-field="price"]'), '300');
  await submit(form);
  await settle();
  assert.deepEqual(source.calls.addCopies, [['t1', [{ accessionNo: 'ACC-003', pricePaise: 30000 }, { accessionNo: 'ACC-004', pricePaise: 30000 }]]]);
  assert.ok($('[data-copy="n0"]'), 'the new copies are listed');
  await unmount();
});

// ------------------------------------------------------------- import

const CSV = 'Acc No,Book Name,Author,MRP\nACC-1,Wings of Fire,Kalam,350\nACC-2,Malgudi Days,Narayan,\n';

test('an import reads the sheet, guesses the columns, checks first and shows the refused rows first', async () => {
  const source = fakeSource({
    import: (body) => ({
      dryRun: body.dryRun,
      imported: false,
      newTitles: 1,
      copiesAdded: 1,
      refused: 1,
      rows: [
        { row: 1, accessionNo: 'ACC-1', title: 'Wings of Fire', action: 'add_copy', titleId: 't1', reason: null },
        { row: 2, accessionNo: 'ACC-2', title: 'Malgudi Days', action: 'refused', titleId: null, reason: 'Accession number ACC-2 is already in use at this school.' },
      ],
    }),
  });
  const { $, $$, unmount } = await mount(source, { ctx: { branch: { id: 'branch-main', name: 'Main' } } });
  await click($('[data-action="import-catalogue"]'));
  await settleMotion();
  assert.ok(dialog('import-catalogue').closest('[role="dialog"]') || dialog('import-catalogue'));
  assert.equal($('[data-action="import-check"]').disabled, true, 'nothing to check without a sheet');
  await chooseFile($('[data-field="file"]'), 'catalogue.csv', CSV);
  assert.equal($$('[data-part="columns"] [data-column]').length, 4);

  await click($('[data-action="import-check"]'));
  await settle();
  const [sent] = source.calls.import;
  assert.equal(sent.dryRun, true);
  assert.equal(sent.branchId, 'branch-main');
  assert.equal(sent.fileName, 'catalogue.csv');
  assert.deepEqual(sent.rows, [
    { title: 'Wings of Fire', accessionNo: 'ACC-1', author: 'Kalam', pricePaise: 35000 },
    { title: 'Malgudi Days', accessionNo: 'ACC-2', author: 'Narayan' },
  ]);
  assert.equal($('[data-part="summary"]').textContent, u.import.refusedSummary(1));
  const rows = $$('[data-part="check"] tbody tr');
  assert.equal(rows[0].dataset.row, '2', 'the row to fix comes first');
  assert.match(rows[0].querySelector('[data-part="reason"]').textContent, /already in use/);
  assert.equal($('[data-action="import-run"]'), null, 'nothing is imported while a row is refused');
  await unmount();
});

test('a clean check offers the import, and the import closes the dialog and reads the library again', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { ctx: { branch: { id: 'branch-main', name: 'Main' } } });
  await click($('[data-action="import-catalogue"]'));
  await settleMotion();
  await chooseFile($('[data-field="file"]'), 'catalogue.csv', CSV);
  await click($('[data-action="import-check"]'));
  await settle();
  assert.equal($('[data-part="summary"]').textContent, u.import.summary(1, 2));
  assert.equal($('[data-action="import-run"]').textContent, u.import.run(2));
  await click($('[data-action="import-run"]'));
  await settle();
  assert.deepEqual(source.calls.import.map((b) => b.dryRun), [true, false]);
  assert.equal($('[data-part="notice"]').textContent, u.import.done(2, 1));
  assert.equal(source.calls.read, 2);
  await settleMotion();
  assert.equal(dialog('import-catalogue'), null);
  await unmount();
});

test('a sheet without a title or accession column is not sent, and an empty sheet says so', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { ctx: { branch: { id: 'branch-main', name: 'Main' } } });
  await click($('[data-action="import-catalogue"]'));
  await settleMotion();
  await chooseFile($('[data-field="file"]'), 'odd.csv', 'Shelf,Colour\nB2,Red\n');
  await click($('[data-action="import-check"]'));
  await settle();
  assert.equal($('[data-part="dialog-error"]').textContent, u.import.needColumns);
  assert.equal(source.calls.import.length, 0);
  await chooseFile($('[data-field="file"]'), 'empty.csv', 'Acc No,Title\n');
  assert.equal($('[data-part="dialog-error"]').textContent, u.import.noRows);
  await unmount();
});

// ---------------------------------------------------------- the client

test('the API source sends the upkeep routes and carries the API’s refusal', async () => {
  const seen = [];
  const reply = (status, body) => ({
    data: status < 300 ? body : undefined,
    error: status < 300 ? undefined : body,
    response: { ok: status < 300, status },
  });
  let next = reply(200, title());
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
    PATCH: async (...a) => (seen.push(['PATCH', ...a]), next),
  };
  const source = apiLibrarySource(client);
  await source.updateTitle('t1', { subject: null });
  await source.addCopies('t1', [{ accessionNo: 'ACC-9' }]);
  await source.repriceCopy('c1', 100);
  await source.withdrawCopy('c1', 'Torn');
  await source.reinstateCopy('c1', 'Mended');
  await source.importCatalogue({ branchId: 'b', dryRun: true, rows: [{ title: 'x', accessionNo: 'A' }] });
  assert.deepEqual(
    seen.map((s) => [s[0], s[1]]),
    [
      ['PATCH', '/v1/library/titles/{titleId}'],
      ['POST', '/v1/library/titles/{titleId}/copies'],
      ['PATCH', '/v1/library/copies/{copyId}'],
      ['POST', '/v1/library/copies/{copyId}/withdraw'],
      ['POST', '/v1/library/copies/{copyId}/reinstate'],
      ['POST', '/v1/library/import'],
    ],
  );
  assert.deepEqual(seen[0][2], { params: { path: { titleId: 't1' } }, body: { subject: null } });
  assert.deepEqual(seen[2][2].body, { pricePaise: 100 });
  assert.deepEqual(seen[3][2].body, { reason: 'Torn' });
  next = reply(409, { message: 'Copy ACC-001 is already withdrawn.' });
  await assert.rejects(source.withdrawCopy('c1', 'x'), (e) => e instanceof LibraryError && e.status === 409 && /withdrawn/.test(e.said));
});

// ------------------------------------------------------------ languages

test('every upkeep string exists in Hindi and Tamil, and a function is a function in each', () => {
  const en = stringsFor('en').libraryUpkeep;
  for (const locale of ['hi', 'ta']) {
    const other = stringsFor(locale).libraryUpkeep;
    const walk = (a, b, path) => {
      assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), path);
      for (const key of Object.keys(a)) {
        assert.equal(typeof b[key], typeof a[key], `${path}.${key}`);
        if (typeof a[key] === 'object') walk(a[key], b[key], `${path}.${key}`);
        if (typeof a[key] === 'string') assert.notEqual(b[key], a[key] === 'ISBN' ? '' : a[key], `${locale} ${path}.${key}`);
      }
    };
    walk(en, other, `${locale}.libraryUpkeep`);
  }
});

test('Tamil: the upkeep buttons are in Tamil', async () => {
  const ta = stringsFor('ta').libraryUpkeep;
  const { $, unmount } = await mount(fakeSource(), { locale: 'ta' });
  assert.equal($('[data-action="add-title"] [data-part="label"]').textContent, ta.addTitle);
  assert.equal($('[data-action="import-catalogue"] [data-part="label"]').textContent, ta.importCatalogue);
  await unmount();
});

test('the dialogs move through Framer Motion and name no role', () => {
  const code = readFileSync(join(HERE, '..', 'src', 'library', 'LibraryDialogs.tsx'), 'utf8');
  assert.doesNotMatch(code, /transition\s*:/i, 'no hand-rolled CSS transitions');
  assert.doesNotMatch(code, /'(teacher|principal|librarian|admin)'/);
});
