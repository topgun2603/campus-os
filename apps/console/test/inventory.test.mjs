import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Inventory (S4-WEB-36): the console's half of S4-API-46.
 *
 * Held here: rupees typed into the receive form go out as whole paise; the five
 * states and the two languages; that the controls follow the grant a person
 * holds on `inventory` (R reads, W receives, issues and returns, A also writes
 * off and corrects) and never the name of their role; that every form is a
 * dialog with its footer, never content under the table; that issuing sends a
 * fresh idempotency key per opening and shows the API's own sentence when it
 * refuses; and that lost and damaged are said to be written off, never charged.
 */
const HERE = dirname(fileURLToPath(import.meta.url));

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/inventory',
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
const { InventoryScreen, inventoryStatus } = await import('../dist-test/inventory/InventoryScreen.js');
const { writeFailure } = await import('../dist-test/inventory/InventoryDialogs.js');
const { rupeesToPaise, wholeUnits, returnProblem, filterItems, categoriesOf, movementSign, freshKey } = await import('../dist-test/inventory/inventory.js');
const { apiInventorySource, InventoryError } = await import('../dist-test/inventory/inventory.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { ICON_NAMES } = await import('../dist-test/shell/icons.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;

// ------------------------------------------------------------------ data

const item = (over = {}) => ({
  id: 'i1',
  branchId: 'branch-main',
  name: 'Notebook',
  category: 'Stationery',
  unit: 'piece',
  kind: 'consumable',
  reorderLevel: 10,
  onHand: 3,
  issuedOut: 0,
  active: true,
  low: true,
  ...over,
});
const NOTEBOOK = item();
const TABLET = item({ id: 'i2', name: 'Tablet', category: 'Equipment', kind: 'returnable', reorderLevel: 0, onHand: 10, issuedOut: 4, low: false });
const BALL = item({ id: 'i3', name: 'Football', category: 'Sports', kind: 'returnable', reorderLevel: 2, onHand: 0, issuedOut: 0, low: true });
const holder = (over = {}) => ({ id: 's1', kind: 'student', label: 'Grade 8 A', name: 'Ishita Sharma', items: [], ...over });
const issue = (over = {}) => ({
  id: 'n1',
  branchId: 'branch-main',
  itemId: 'i2',
  itemName: 'Tablet',
  unit: 'piece',
  kind: 'returnable',
  holder: holder(),
  qty: 4,
  returnedQty: 1,
  lostQty: 0,
  damagedQty: 0,
  outstandingQty: 3,
  issuedOn: '2026-10-01',
  dueOn: '2026-10-15',
  closedOn: null,
  state: 'held',
  overdue: true,
  issuedBy: 'Ravi Nair',
  note: null,
  ...over,
});
const supplier = (over = {}) => ({
  id: 'p1',
  branchId: 'branch-main',
  name: 'Sri Stationers',
  phone: '98400 12345',
  email: null,
  gstin: '33ABCDE1234F1Z5',
  address: null,
  notes: null,
  active: true,
  ...over,
});
const move = (over = {}) => ({
  id: 'm1',
  branchId: 'branch-main',
  itemId: 'i1',
  itemName: 'Notebook',
  kind: 'received',
  qty: 100,
  occurredOn: '2026-11-01',
  actor: 'Ravi Nair',
  supplierId: 'p1',
  supplierName: 'Sri Stationers',
  billRef: 'INV-77',
  unitCostPaise: 1250,
  issueId: null,
  reason: null,
  ...over,
});
const SNAP = {
  summary: { items: 3, lowStock: 2, returnablesOut: 4, writtenOffThisYear: 6, lostOrDamagedThisYear: 2, overdueIssues: 1 },
  academicYear: '2026-27',
  items: [NOTEBOOK, TABLET, BALL],
  issues: [issue()],
  reorder: [
    { ...NOTEBOOK, branchName: 'Anna Nagar Campus', shortBy: 7 },
    { ...BALL, branchName: 'Anna Nagar Campus', shortBy: 2 },
  ],
  suppliers: [supplier(), supplier({ id: 'p2', name: 'Old Traders', active: false, phone: null, gstin: null })],
};
const EMPTY = {
  summary: { items: 0, lowStock: 0, returnablesOut: 0, writtenOffThisYear: 0, lostOrDamagedThisYear: 0, overdueIssues: 0 },
  academicYear: '2026-27',
  items: [],
  issues: [],
  reorder: [],
  suppliers: [],
};

/** A source that remembers what it was asked, and answers from a script. */
function fakeSource(over = {}) {
  const calls = { read: [], issues: [], movements: [], pupils: [], staff: [], addItem: [], changeItem: [], receive: [], issue: [], returnIssue: [], writeOff: [], correct: [], addSupplier: [], changeSupplier: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    async read(branchId) {
      calls.read.push(branchId);
      if (over.read instanceof Error) throw over.read;
      return over.read ?? SNAP;
    },
    async issues(filter, branchId) {
      calls.issues.push([filter, branchId]);
      return filter === 'all' ? [issue(), issue({ id: 'n2', state: 'closed', overdue: false, kind: 'consumable', dueOn: null, itemName: 'Notebook', outstandingQty: 0 })] : SNAP.issues;
    },
    async movements(q) {
      calls.movements.push(q);
      if (over.movements instanceof Error) throw over.movements;
      if (over.movements) return over.movements(q);
      return q.cursor === 'c2'
        ? { items: [move({ id: 'm3', kind: 'issued', qty: 2, supplierName: null, billRef: null, unitCostPaise: null })], nextCursor: null }
        : { items: [move(), move({ id: 'm2', kind: 'lost', qty: 1, supplierName: null, billRef: null, unitCostPaise: null, reason: 'Left on the bus' })], nextCursor: 'c2' };
    },
    async pupils(q) {
      calls.pupils.push(q);
      return over.pupils ?? [{ id: 's1', name: 'Ishita Sharma', admissionNo: 'ADM-1', label: 'Grade 8 A' }];
    },
    async staff(q) {
      calls.staff.push(q);
      fail('staff');
      return [{ id: 'f1', name: 'Meera Iyer', employeeNo: 'EMP-41', label: 'Anna Nagar Campus' }];
    },
    async addItem(draft) {
      calls.addItem.push(draft);
      fail('addItem');
      return item({ ...draft, id: 'new' });
    },
    async changeItem(id, patch) {
      calls.changeItem.push([id, patch]);
      fail('changeItem');
      return item({ id, ...patch });
    },
    async receive(draft) {
      calls.receive.push(draft);
      fail('receive');
      return move();
    },
    async issue(draft) {
      calls.issue.push(draft);
      fail('issue');
      return issue();
    },
    async returnIssue(id, draft) {
      calls.returnIssue.push([id, draft]);
      fail('returnIssue');
      return issue({ state: 'closed' });
    },
    async writeOff(draft) {
      calls.writeOff.push(draft);
      fail('writeOff');
      return move({ kind: 'written_off' });
    },
    async correct(draft) {
      calls.correct.push(draft);
      fail('correct');
      return move({ kind: 'corrected' });
    },
    async addSupplier(draft) {
      calls.addSupplier.push(draft);
      fail('addSupplier');
      return supplier({ ...draft, id: 'newp' });
    },
    async changeSupplier(id, patch) {
      calls.changeSupplier.push([id, patch]);
      fail('changeSupplier');
      return supplier({ id, ...patch });
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const settleSearch = () => act(async () => void (await new Promise((r) => setTimeout(r, 330))));

async function mount(source, { modules, ctx, locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(InventoryScreen, { source }));
  const tree = h(
    TenantProvider,
    { value: tenant(ctx) },
    modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen,
  );
  await act(async () => {
    root.render(tree);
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

/** The tab button with that section's name: the strip's triggers carry roles, not data attributes. */
const tab = (key) =>
  [...window.document.querySelectorAll('[role="tab"]')].find((b) => b.textContent.trim() === t.inventory.tabs[key]);

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

async function type(el, value) {
  if (isSelectTrigger(el)) return pickByValue(window, act, el, value);
  const proto = window.HTMLInputElement.prototype;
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

const READER = [{ key: 'inventory', level: 'R' }];
const WRITER = [{ key: 'inventory', level: 'W' }];
const ADMIN = [{ key: 'inventory', level: 'A' }];

// ------------------------------------------------------------- pure bits

test('rupees typed in become whole paise without touching a float', () => {
  assert.equal(rupeesToPaise('125'), 12500);
  assert.equal(rupeesToPaise('125.5'), 12550);
  assert.equal(rupeesToPaise('125.05'), 12505);
  assert.equal(rupeesToPaise('0.10'), 10);
  assert.equal(rupeesToPaise('₹ 1,250'), 125000);
  assert.equal(rupeesToPaise('  '), null, 'blank is no cost, not zero');
  for (const bad of ['abc', '1.234', '-5', '12.', '.5', '100000000.00']) {
    assert.ok(Number.isNaN(rupeesToPaise(bad)), `${bad} is refused`);
  }
  assert.equal(wholeUnits(' 12 '), 12);
  for (const bad of ['', 'x', '1.5', '-1']) assert.ok(Number.isNaN(wholeUnits(bad)), bad);
  assert.notEqual(freshKey(), freshKey());
});

test('a return must account for something, not more than is out, and say why for lost or damaged', () => {
  const ok = { returned: 2, lost: 0, damaged: 0 };
  assert.equal(returnProblem(ok, 3, ''), null);
  assert.equal(returnProblem({ returned: 0, lost: 0, damaged: 0 }, 3, ''), 'none');
  assert.equal(returnProblem({ returned: 2, lost: 2, damaged: 0 }, 3, 'x'.repeat(5)), 'tooMany');
  assert.equal(returnProblem({ returned: 2, lost: 1, damaged: 0 }, 3, ''), 'needsReason');
  assert.equal(returnProblem({ returned: 2, lost: 1, damaged: 0 }, 3, 'Left on the bus'), null);
  assert.equal(returnProblem({ returned: Number.NaN, lost: 0, damaged: 0 }, 3, ''), 'invalid');
});

test('the stock toolbar narrows by name or category, category, kind and low stock', () => {
  const all = [NOTEBOOK, TABLET, BALL];
  const none = { query: '', category: '', kind: '', lowOnly: false };
  assert.equal(filterItems(all, none).length, 3);
  assert.deepEqual(filterItems(all, { ...none, query: 'STATION' }).map((i) => i.id), ['i1'], 'a category matches the search');
  assert.deepEqual(filterItems(all, { ...none, kind: 'returnable' }).map((i) => i.id), ['i2', 'i3']);
  assert.deepEqual(filterItems(all, { ...none, lowOnly: true }).map((i) => i.id), ['i1', 'i3']);
  assert.deepEqual(filterItems(all, { ...none, category: 'Sports' }).map((i) => i.id), ['i3']);
  assert.deepEqual(categoriesOf(all), ['Equipment', 'Sports', 'Stationery']);
  assert.equal(movementSign('received', 5), '+');
  assert.equal(movementSign('issued', 5), '-');
  assert.equal(movementSign('lost', 1), '', 'lost units left the shelf when they were issued');
  assert.equal(movementSign('corrected', -2), '-');
});

// ----------------------------------------------------------- five states

test('loading: the skeleton keeps the table header, and nothing is offered yet', async () => {
  let release;
  const source = { ...fakeSource(), read: () => new Promise((r) => (release = r)) };
  const { $, unmount } = await mount(source, { modules: WRITER });
  assert.ok($('[data-part="skeleton"]'), 'a skeleton is drawn');
  assert.match($('[data-part="skeleton"]').textContent, new RegExp(t.inventory.stock.cols.onHand));
  assert.equal($('[data-action="receive"]'), null);
  await act(async () => release(SNAP));
  await settle();
  assert.ok($('[data-panel="stock"]'));
  assert.equal($('[data-part="skeleton"]'), null);
  await unmount();
});

test('ready: the five numbers, and the stock table with its low badge', async () => {
  const { $, $$, unmount } = await mount(fakeSource(), { modules: WRITER });
  assert.equal($('[data-stat="items"] [data-part="stat-value"]').textContent, '3');
  assert.equal($('[data-stat="low-stock"] [data-part="stat-value"]').textContent, '2');
  assert.equal($('[data-stat="out"] [data-part="stat-value"]').textContent, '4');
  assert.equal($('[data-stat="written-off"] [data-part="stat-value"]').textContent, '6');
  assert.match($('[data-stat="written-off"]').textContent, /This year/, 'it is this year, not this term');
  assert.doesNotMatch($('[data-stat="written-off"]').textContent, /term/i);
  assert.equal($('[data-stat="overdue"] [data-part="stat-value"]').textContent, '1');

  assert.equal($$('[data-item]').length, 3);
  const notebook = $('[data-item="i1"]');
  assert.equal(notebook.querySelector('[data-part="name"]').textContent, 'Notebook');
  assert.equal(notebook.querySelector('[data-part="on-hand"]').textContent, '3');
  assert.equal(notebook.querySelector('[data-part="low"]').textContent, t.inventory.stock.low);
  assert.equal($('[data-item="i2"] [data-part="low"]'), null, 'the tablets are not low');
  assert.equal($('[data-item="i2"] [data-part="issued-out"]').textContent, '4');
  assert.equal($('[data-item="i1"] [data-part="issued-out"]').textContent, '—', 'a consumable is never out');
  await unmount();
});

test('empty: an empty store offers Add item to a writer and Refresh to a reader', async () => {
  const writer = await mount(fakeSource({ read: EMPTY }), { modules: WRITER });
  assert.match(writer.text(), new RegExp(t.inventory.empty));
  const add = [...writer.container.querySelectorAll('button')].find((b) => b.textContent === t.inventory.actions.addItem);
  assert.ok(add, 'the way out of an empty school is to add the first item');
  await click(add);
  assert.ok(writer.$('[data-dialog="add-item"]'), 'and it opens a dialog');
  await writer.unmount();

  const reader = await mount(fakeSource({ read: EMPTY }), { modules: READER });
  assert.ok([...reader.container.querySelectorAll('button')].some((b) => b.textContent === t.inventory.refresh));
  assert.ok(![...reader.container.querySelectorAll('button')].some((b) => b.textContent === t.inventory.actions.addItem));
  await reader.unmount();
});

test('error: a failed read says nothing was changed and Try again reads again', async () => {
  const source = fakeSource({ read: new InventoryError(500) });
  const { $, text, unmount } = await mount(source, { modules: WRITER });
  assert.match(text(), new RegExp(t.inventory.failed));
  assert.equal($('[data-panel="stock"]'), null);
  const reads = source.calls.read.length;
  const retry = [...document.querySelectorAll('button')].find((b) => /try again/i.test(b.textContent));
  await click(retry);
  await settle();
  assert.equal(source.calls.read.length, reads + 1);
  await unmount();
});

test('no permission: a 403 is the no-permission state and offers no controls', async () => {
  const { $, text, unmount } = await mount(fakeSource({ read: new InventoryError(403) }), { modules: READER });
  assert.match(text(), /inventory/);
  assert.equal($('[data-action="add-item"]'), null);
  assert.equal($('[data-panel="stock"]'), null);
  await unmount();
});

test('offline: with nothing loaded it is the error state; loaded, a banner over what we had and no writes', async () => {
  online = false;
  const failed = await mount(fakeSource({ read: new InventoryError(0) }), { modules: WRITER });
  assert.match(failed.text(), new RegExp(t.inventory.offline));
  await failed.unmount();
  online = true;

  const { $, unmount } = await mount(fakeSource(), { modules: WRITER });
  assert.ok($('[data-action="receive"]'));
  online = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  assert.ok($('[data-state="offline"]'), 'the banner');
  assert.equal($('[data-item="i1"] [data-part="name"]').textContent, 'Notebook', 'what we had is still on screen');
  for (const action of ['add-item', 'receive', 'issue', 'row-receive', 'row-issue', 'row-edit']) {
    assert.equal($(`[data-action="${action}"]`), null, `${action} is not offered offline`);
  }
  assert.equal($('[data-part="offline-write"]').textContent, t.inventory.offlineWrite);
  online = true;
  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  assert.ok($('[data-action="receive"]'));
  await unmount();
});

test('inventoryStatus: which state each situation is in', () => {
  const base = { t, snapshot: SNAP, failure: null, offline: false, roles: ['principal'], mayWrite: true, onAdd: noop, onRetry: noop };
  assert.equal(inventoryStatus({ ...base, snapshot: null }).kind, 'loading');
  assert.equal(inventoryStatus(base).kind, 'ready');
  const empty = inventoryStatus({ ...base, snapshot: EMPTY });
  assert.equal(empty.kind, 'empty');
  assert.equal(empty.action, t.inventory.actions.addItem);
  assert.equal(inventoryStatus({ ...base, snapshot: EMPTY, mayWrite: false }).action, t.inventory.refresh);
  assert.equal(inventoryStatus({ ...base, snapshot: null, failure: 403 }).kind, 'noPermission');
  assert.equal(inventoryStatus({ ...base, snapshot: null, failure: 500 }).kind, 'error');
  assert.equal(inventoryStatus({ ...base, snapshot: null, failure: 0, offline: true }).what, t.inventory.offline);
});

// ------------------------------------------------------------ the grant

test('a reader (R) reads everything and is offered nothing that writes, whatever their roles are called', async () => {
  const { $, text, unmount } = await mount(fakeSource(), {
    modules: READER,
    ctx: { user: { id: 'u', name: 'Lakshmi', roles: ['principal', 'school_admin'] } },
  });
  assert.ok($('[data-item="i1"]'));
  for (const action of ['add-item', 'receive', 'issue', 'row-receive', 'row-issue', 'row-edit', 'row-write-off', 'row-correct']) {
    assert.equal($(`[data-action="${action}"]`), null, action);
  }
  await click(tab('issued'));
  assert.ok($('[data-issue="n1"]'));
  assert.equal($('[data-action="row-return"]'), null);
  await click(tab('suppliers'));
  assert.equal($('[data-action="add-supplier"]'), null);
  assert.equal($('[data-action="row-edit-supplier"]'), null);
  assert.match(text(), new RegExp(t.inventory.readOnly));
  await unmount();
});

test('W receives, issues and edits; only A is offered write-off and correct count', async () => {
  const w = await mount(fakeSource(), { modules: WRITER });
  for (const action of ['add-item', 'receive', 'issue']) assert.ok(w.$(`[data-action="${action}"]`), action);
  const row = w.$('[data-item="i2"]');
  for (const action of ['row-receive', 'row-issue', 'row-edit']) assert.ok(row.querySelector(`[data-action="${action}"]`), action);
  assert.equal(row.querySelector('[data-action="row-write-off"]'), null);
  assert.equal(row.querySelector('[data-action="row-correct"]'), null);
  assert.equal(w.$('[data-item="i3"] [data-action="row-issue"]'), null, 'nothing on the shelf to issue');
  assert.equal(w.$('[data-part="read-only"]'), null);
  await w.unmount();

  const a = await mount(fakeSource(), { modules: ADMIN });
  assert.ok(a.$('[data-item="i2"] [data-action="row-write-off"]'));
  assert.ok(a.$('[data-item="i2"] [data-action="row-correct"]'));
  await a.unmount();
});

test('the screen carries no role names: permissions are rows', () => {
  for (const file of ['InventoryScreen.tsx', 'InventoryDialogs.tsx']) {
    const src = readFileSync(join(HERE, '..', 'src', 'inventory', file), 'utf8');
    assert.ok(!/role\s*===|roles\.(includes|some)|\.roles\[/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), file);
  }
});

test('the route and the rail agree on the inventory module, beside Library, and its icon exists', () => {
  const items = NAV.flatMap((g) => g.items);
  const at = items.findIndex((i) => i.to === '/inventory');
  assert.ok(at > 0, 'in the rail');
  assert.equal(items[at].module, 'inventory');
  assert.equal(items[at - 1].to, '/library', 'next to the library');
  assert.ok(ICON_NAMES.includes(items[at].icon));
  const routes = readFileSync(join(HERE, '..', 'src', 'app', 'routes.tsx'), 'utf8');
  assert.match(routes, /path: '\/inventory'/);
  assert.match(routes, /<Gated path="\/inventory">/);
  assert.equal(stringsFor('en').nav.items.Inventory, 'Inventory');
  assert.match(stringsFor('hi').nav.items.Inventory, /[ऀ-ॿ]/);
});

// ------------------------------------------------------------- the tabs

test('stock filters: search, category, kind and low stock narrow the table', async () => {
  const { $, $$, unmount } = await mount(fakeSource(), { modules: WRITER });
  await type($('[data-part="search"]'), 'tab');
  assert.deepEqual($$('[data-item]').map((e) => e.dataset.item), ['i2']);
  await type($('[data-part="search"]'), 'zzz');
  assert.ok($('[data-part="no-items"]'));
  assert.equal($('[data-part="no-items"]').textContent, t.inventory.stock.noMatches);
  await type($('[data-part="search"]'), '');
  await click($('[data-filter="low"]'));
  assert.deepEqual($$('[data-item]').map((e) => e.dataset.item), ['i1', 'i3']);
  await click($('[data-filter="low"]'));
  await type($('[data-filter="kind"]'), 'returnable');
  assert.deepEqual($$('[data-item]').map((e) => e.dataset.item), ['i2', 'i3']);
  await unmount();
});

test('issued: held, overdue and all ask the API; an overdue one says how late and offers Return', async () => {
  const source = fakeSource();
  const { $, $$, unmount } = await mount(source, { modules: WRITER });
  await click(tab('issued'));
  const row = $('[data-issue="n1"]');
  assert.equal(row.dataset.overdue, 'true');
  assert.match(row.querySelector('[data-part="due"]').textContent, /days? late/);
  assert.equal(row.querySelector('[data-part="holder"]').textContent, 'Ishita Sharma');
  assert.equal(row.querySelector('[data-part="qty"]').textContent, t.inventory.issued.stillOut(3, 4));
  assert.ok(row.querySelector('[data-action="row-return"]'));

  await click($('[data-filter="all"]'));
  await settle();
  assert.deepEqual(source.calls.issues.at(-1), ['all', undefined]);
  assert.equal($$('[data-issue]').length, 2);
  assert.equal($('[data-issue="n2"] [data-part="due"]').textContent, t.inventory.issued.forGood);
  assert.equal($('[data-issue="n2"] [data-action="row-return"]'), null, 'handed over for good: nothing to take back');
  await unmount();
});

test('reorder: the list with how far short, and Receive opens that item', async () => {
  const { $, $$, unmount } = await mount(fakeSource(), { modules: WRITER });
  await click(tab('reorder'));
  assert.equal($$('[data-reorder]').length, 2);
  assert.equal($('[data-reorder="i1"] [data-part="short-by"]').textContent, '7');
  await click($('[data-reorder="i1"] [data-action="row-receive"]'));
  assert.ok($('[data-dialog="receive-stock"]'));
  assert.match($('[data-dialog="receive-stock"] [data-field="item"]').textContent, /Notebook/);
  await unmount();
});

test('suppliers: a table, an inactive one marked, and Add supplier is a dialog', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER, ctx: { branch: { id: 'branch-main', code: 'MAIN', name: 'Anna Nagar Campus' } } });
  await click(tab('suppliers'));
  assert.equal($('[data-supplier="p1"] [data-part="name"]').textContent, 'Sri Stationers');
  assert.equal($('[data-supplier="p2"]').textContent.includes(t.inventory.suppliers.outOfUse), true);
  await click($('[data-action="add-supplier"]'));
  const dialog = $('[data-dialog="add-supplier"]');
  assert.ok(dialog, 'a dialog');
  assert.ok(dialog.querySelector('footer'), 'with a fixed footer');
  await type(dialog.querySelector('[data-field="name"]'), '  Book World ');
  await type(dialog.querySelector('[data-field="gstin"]'), '33abcde1234f1z5');
  await submit(dialog.querySelector('form'));
  await settle();
  assert.deepEqual(source.calls.addSupplier, [{ branchId: 'branch-main', name: 'Book World', gstin: '33ABCDE1234F1Z5' }]);
  assert.equal($('[data-dialog="add-supplier"]'), null, 'closed once it went through');
  assert.equal($('[data-part="notice"]').textContent, t.inventory.supplierDialog.added('Book World'));
  await unmount();
});

test('movements: the ledger pages by cursor, Previous and Next', async () => {
  const source = fakeSource();
  const { $, $$, unmount } = await mount(source, { modules: READER });
  assert.equal(source.calls.movements.length, 0, 'not read until its tab opens');
  await click(tab('movements'));
  await settle();
  assert.deepEqual(source.calls.movements[0], { limit: 10 });
  assert.equal($$('[data-movement]').length, 2);
  assert.equal($('[data-movement="m1"] [data-part="qty"]').textContent, '+100');
  assert.equal($('[data-movement="m2"] [data-part="qty"]').textContent, '1', 'lost units change nothing on the shelf');
  assert.match($('[data-movement="m1"] [data-part="detail"]').textContent, /from Sri Stationers · Bill INV-77 · ₹12\.50 each/);
  assert.equal($('[data-part="previous"]').disabled, true);
  await click($('[data-part="next"]'));
  await settle();
  assert.equal(source.calls.movements.at(-1).cursor, 'c2');
  assert.deepEqual($$('[data-movement]').map((e) => e.dataset.movement), ['m3']);
  assert.equal($('[data-part="next"]').disabled, true);
  await click($('[data-part="previous"]'));
  await settle();
  assert.equal(source.calls.movements.at(-1).cursor, undefined, 'back to the first page');
  assert.equal($$('[data-movement]').length, 2);
  await unmount();
});

test('movements: a failed ledger read says so', async () => {
  const { $, text, unmount } = await mount(fakeSource({ movements: new InventoryError(500) }), { modules: READER });
  await click(tab('movements'));
  await settle();
  assert.ok($('[data-part="movements-failed"]'));
  assert.match(text(), new RegExp(t.inventory.failed));
  await unmount();
});

// ------------------------------------------------------------- the forms

test('add item: a dialog that asks for a campus when the person has none selected, then sends the item', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-action="add-item"]'));
  const dialog = $('[data-dialog="add-item"]');
  assert.ok(dialog.querySelector('footer'));
  await type(dialog.querySelector('[data-field="name"]'), 'Marker');
  await submit(dialog.querySelector('form'));
  assert.equal(source.calls.addItem.length, 0, 'no campus: nothing sent');
  assert.equal($('[data-part="dialog-error"]').textContent, t.inventory.needs.campus);
  await type(dialog.querySelector('[data-field="campus"]'), 'branch-north');
  await type(dialog.querySelector('[data-field="kind"]'), 'returnable');
  await type(dialog.querySelector('[data-field="reorder-level"]'), '5');
  await submit(dialog.querySelector('form'));
  await settle();
  assert.deepEqual(source.calls.addItem, [{ branchId: 'branch-north', name: 'Marker', unit: 'piece', kind: 'returnable', reorderLevel: 5 }]);
  assert.equal($('[data-dialog="add-item"]'), null);
  assert.equal(source.calls.read.length, 2, 'the numbers are read again');
  await unmount();
});

test('edit item: the kind cannot change and the patch carries the rest', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-item="i1"] [data-action="row-edit"]'));
  const dialog = $('[data-dialog="edit-item"]');
  assert.equal(dialog.querySelector('[data-field="kind"]').disabled, true);
  await type(dialog.querySelector('[data-field="reorder-level"]'), '20');
  await submit(dialog.querySelector('form'));
  await settle();
  assert.deepEqual(source.calls.changeItem, [['i1', { name: 'Notebook', category: 'Stationery', unit: 'piece', reorderLevel: 20, active: true }]]);
  await unmount();
});

test('receive: rupees go out as paise, with the supplier, bill and a key; the button is the footer’s', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-item="i1"] [data-action="row-receive"]'));
  const dialog = $('[data-dialog="receive-stock"]');
  assert.ok(dialog.querySelector('footer [data-action="dialog-save"]'), 'the save button sits in the fixed footer');
  await submit(dialog.querySelector('form'));
  assert.equal($('[data-part="dialog-error"]').textContent, t.inventory.needs.qty);
  await type(dialog.querySelector('[data-field="qty"]'), '100');
  await type(dialog.querySelector('[data-field="supplier"]'), 'p1');
  await type(dialog.querySelector('[data-field="bill-ref"]'), 'INV-77');
  await type(dialog.querySelector('[data-field="unit-cost"]'), 'twelve');
  await submit(dialog.querySelector('form'));
  assert.equal($('[data-part="dialog-error"]').textContent, t.inventory.needs.cost);
  await type(dialog.querySelector('[data-field="unit-cost"]'), '12.50');
  await click($('[data-action="dialog-save"]'));
  await settle();
  assert.equal(source.calls.receive.length, 1);
  const sent = source.calls.receive[0];
  assert.deepEqual({ ...sent, idempotencyKey: undefined, receivedOn: undefined }, {
    itemId: 'i1',
    qty: 100,
    supplierId: 'p1',
    billRef: 'INV-77',
    unitCostPaise: 1250,
    receivedOn: undefined,
    idempotencyKey: undefined,
  });
  assert.match(sent.receivedOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(sent.idempotencyKey);
  assert.equal($('[data-part="notice"]').textContent, t.inventory.receiveDialog.done(100, 'Notebook'));
  await unmount();
});

test('issue: consumable has no due day; returnable needs one; each opening carries a fresh key', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });

  await click($('[data-item="i1"] [data-action="row-issue"]'));
  let dialog = $('[data-dialog="issue-stock"]');
  assert.ok(dialog.querySelector('[data-part="no-due"]'), 'a consumable says it has no due day');
  await click(dialog.querySelector('[data-action="kind-room"]'));
  await type(dialog.querySelector('[data-field="room"]'), ' Physics lab ');
  await type(dialog.querySelector('[data-field="qty"]'), '2');
  await submit(dialog.querySelector('form'));
  await settle();
  assert.equal(source.calls.issue.length, 1);
  assert.deepEqual({ ...source.calls.issue[0], idempotencyKey: undefined }, {
    itemId: 'i1',
    qty: 2,
    holder: { kind: 'room', room: 'Physics lab' },
    idempotencyKey: undefined,
  });
  assert.equal('dueOn' in source.calls.issue[0], false, 'no due day is sent for a consumable');
  const first = source.calls.issue[0].idempotencyKey;

  await click($('[data-item="i2"] [data-action="row-issue"]'));
  dialog = $('[data-dialog="issue-stock"]');
  assert.equal(dialog.querySelector('[data-part="no-due"]'), null);
  await type(dialog.querySelector('[data-field="holder"]'), 'ish');
  await settleSearch();
  assert.deepEqual(source.calls.pupils, ['ish']);
  await click($('[data-pupil="s1"]'));
  await submit(dialog.querySelector('form'));
  assert.equal($('[data-part="dialog-error"]').textContent, t.inventory.needs.due, 'a returnable needs a due day');
  assert.equal(source.calls.issue.length, 1);
  await click(dialog.querySelector('[data-action="dialog-cancel"]'));

  // Another opening is another hand-over: its key is new.
  await click($('[data-item="i1"] [data-action="row-issue"]'));
  dialog = $('[data-dialog="issue-stock"]');
  await click(dialog.querySelector('[data-action="kind-room"]'));
  await type(dialog.querySelector('[data-field="room"]'), 'Staff room');
  await submit(dialog.querySelector('form'));
  await settle();
  assert.equal(source.calls.issue.length, 2);
  assert.ok(first && source.calls.issue[1].idempotencyKey);
  assert.notEqual(source.calls.issue[1].idempotencyKey, first);
  await unmount();
});

test('issue to a member of staff sends a staffId; a pupil sends a studentId; the API’s sentence is shown as it says it', async () => {
  const source = fakeSource({ issue: new InventoryError(409, 'Only 3 Notebook left on this campus.') });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-item="i1"] [data-action="row-issue"]'));
  const dialog = $('[data-dialog="issue-stock"]');
  await click(dialog.querySelector('[data-action="kind-staff"]'));
  await type(dialog.querySelector('[data-field="holder"]'), 'meer');
  await settleSearch();
  assert.deepEqual(source.calls.staff, ['meer']);
  await click($('[data-staff="f1"]'));
  await type(dialog.querySelector('[data-field="qty"]'), '5');
  await submit(dialog.querySelector('form'));
  await settle();
  assert.deepEqual(source.calls.issue[0].holder, { kind: 'staff', id: 'f1' });
  assert.equal($('[data-part="dialog-error"]').textContent, 'Only 3 Notebook left on this campus.');
  assert.ok($('[data-dialog="issue-stock"]'), 'the dialog stays open for another try');
  await unmount();
});

test('a refused staff search says the person may not search; a pupil search with no match says so', async () => {
  const { $, unmount } = await mount(fakeSource({ staff: new InventoryError(403), pupils: [] }), { modules: WRITER });
  await click($('[data-action="issue"]'));
  const dialog = $('[data-dialog="issue-stock"]');
  await type(dialog.querySelector('[data-field="holder"]'), 'zz');
  await settleSearch();
  assert.equal($('[data-part="no-pupils"]').textContent, t.inventory.issueDialog.noPupils);
  await click(dialog.querySelector('[data-action="kind-staff"]'));
  assert.equal($('[data-part="no-pupils"]'), null, 'switching clears the other search');
  await type(dialog.querySelector('[data-field="holder"]'), 'zz');
  await settleSearch();
  assert.equal($('[data-part="dialog-error"]').textContent, t.inventory.issueDialog.staffDenied);
  await unmount();
});

test('return: lost and damaged need a reason and are written off, never charged - and it says so', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click(tab('issued'));
  await click($('[data-issue="n1"] [data-action="row-return"]'));
  const dialog = $('[data-dialog="return-stock"]');
  assert.equal(dialog.querySelector('[data-part="no-charge"]').textContent, t.inventory.returnDialog.noCharge);
  assert.match(t.inventory.returnDialog.noCharge, /written off/);
  assert.match(t.inventory.returnDialog.noCharge, /never charged/);
  assert.equal(dialog.querySelector('[data-part="still-out"]').textContent, t.inventory.returnDialog.stillOut(3));
  assert.equal(dialog.querySelector('[data-field="returned"]').value, '3', 'defaults to all of it back');

  await type(dialog.querySelector('[data-field="returned"]'), '1');
  await type(dialog.querySelector('[data-field="lost"]'), '1');
  await submit(dialog.querySelector('form'));
  assert.equal($('[data-part="dialog-error"]').textContent, t.inventory.returnDialog.problems.needsReason);
  await type(dialog.querySelector('[data-field="lost"]'), '3');
  await submit(dialog.querySelector('form'));
  assert.equal($('[data-part="dialog-error"]').textContent, t.inventory.returnDialog.problems.tooMany(3));
  assert.equal(source.calls.returnIssue.length, 0);

  await type(dialog.querySelector('[data-field="lost"]'), '1');
  await type(dialog.querySelector('[data-field="damaged"]'), '1');
  await type(dialog.querySelector('[data-field="reason"]'), 'One left on the bus, one cracked');
  await submit(dialog.querySelector('form'));
  await settle();
  const [id, body] = source.calls.returnIssue[0];
  assert.equal(id, 'n1');
  assert.deepEqual({ ...body, idempotencyKey: undefined }, { returned: 1, lost: 1, damaged: 1, reason: 'One left on the bus, one cracked', idempotencyKey: undefined });
  assert.ok(body.idempotencyKey);
  assert.equal($('[data-dialog="return-stock"]'), null);
  await unmount();
});

test('write off and correct count (A): reason needed, the right payloads, the API’s sentence on a refusal', async () => {
  const source = fakeSource({ writeOff: new InventoryError(409, 'Only 3 Notebook on the shelf to write off.') });
  const { $, unmount } = await mount(source, { modules: ADMIN });
  await click($('[data-item="i1"] [data-action="row-write-off"]'));
  let dialog = $('[data-dialog="write-off"]');
  await type(dialog.querySelector('[data-field="qty"]'), '9');
  await submit(dialog.querySelector('form'));
  assert.equal($('[data-part="dialog-error"]').textContent, t.inventory.needs.reason);
  await type(dialog.querySelector('[data-field="reason"]'), 'Water damage');
  await submit(dialog.querySelector('form'));
  await settle();
  assert.deepEqual(source.calls.writeOff, [{ itemId: 'i1', qty: 9, reason: 'Water damage' }]);
  assert.equal($('[data-part="dialog-error"]').textContent, 'Only 3 Notebook on the shelf to write off.');
  await click($('[data-action="dialog-cancel"]'));
  assert.equal($('[data-dialog="write-off"]'), null);

  await click($('[data-item="i1"] [data-action="row-correct"]'));
  dialog = $('[data-dialog="correct-count"]');
  assert.equal(dialog.querySelector('[data-field="counted"]').value, '3');
  await type(dialog.querySelector('[data-field="counted"]'), '7');
  await type(dialog.querySelector('[data-field="reason"]'), 'Stock-take found a carton');
  await submit(dialog.querySelector('form'));
  await settle();
  assert.deepEqual(source.calls.correct, [{ itemId: 'i1', countedQty: 7, reason: 'Stock-take found a carton' }]);
  await unmount();
});

test('a dropped connection while saving says it needs one', () => {
  assert.equal(writeFailure(t, new InventoryError(0)), t.inventory.offlineWrite);
  assert.equal(writeFailure(t, new InventoryError(409, 'No.')), 'No.');
  assert.equal(writeFailure(t, new InventoryError(500)), t.inventory.actionFailed);
  assert.equal(writeFailure(t, new Error('x')), t.inventory.actionFailed);
});

// ------------------------------------------------------------------ source

test('the API source asks for the right routes, in paise and with exactly one holder', async () => {
  const seen = [];
  const reply = (status, body) => ({
    data: status < 300 ? body : undefined,
    error: status < 300 ? undefined : body,
    response: { ok: status < 300, status },
  });
  let next = reply(200, {});
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
    PATCH: async (...a) => (seen.push(['PATCH', ...a]), next),
  };
  const source = apiInventorySource(client);
  await source.receive({ itemId: 'i1', qty: 5, unitCostPaise: 1250, idempotencyKey: 'k' });
  await source.issue({ itemId: 'i2', qty: 1, holder: { kind: 'staff', id: 'f1' }, dueOn: '2026-12-01', idempotencyKey: 'k2' });
  await source.issue({ itemId: 'i1', qty: 1, holder: { kind: 'room', room: 'Lab' }, idempotencyKey: 'k3' });
  await source.issue({ itemId: 'i1', qty: 1, holder: { kind: 'student', id: 's1' }, idempotencyKey: 'k4' });
  await source.returnIssue('n1', { returned: 1, lost: 0, damaged: 0, idempotencyKey: 'k5' });
  await source.writeOff({ itemId: 'i1', qty: 1, reason: 'x' });
  await source.correct({ itemId: 'i1', countedQty: 3, reason: 'y' });
  await source.changeItem('i1', { name: 'N', category: undefined });
  await source.changeSupplier('p1', { active: false });
  await source.issues('overdue', 'b1');
  await source.movements({ branchId: 'b1', cursor: 'c', limit: 25 });
  assert.deepEqual(
    seen.map((s) => [s[0], s[1]]),
    [
      ['POST', '/v1/inventory/receipts'],
      ['POST', '/v1/inventory/issues'],
      ['POST', '/v1/inventory/issues'],
      ['POST', '/v1/inventory/issues'],
      ['POST', '/v1/inventory/issues/{issueId}/return'],
      ['POST', '/v1/inventory/write-offs'],
      ['POST', '/v1/inventory/corrections'],
      ['PATCH', '/v1/inventory/items/{itemId}'],
      ['PATCH', '/v1/inventory/suppliers/{supplierId}'],
      ['GET', '/v1/inventory/issues'],
      ['GET', '/v1/inventory/movements'],
    ],
  );
  assert.deepEqual(seen[0][2].body, { itemId: 'i1', qty: 5, unitCostPaise: 1250, idempotencyKey: 'k' });
  assert.deepEqual(seen[1][2].body, { itemId: 'i2', qty: 1, staffId: 'f1', dueOn: '2026-12-01', idempotencyKey: 'k2' });
  assert.deepEqual(seen[2][2].body, { itemId: 'i1', qty: 1, room: 'Lab', idempotencyKey: 'k3' });
  assert.deepEqual(seen[3][2].body, { itemId: 'i1', qty: 1, studentId: 's1', idempotencyKey: 'k4' });
  assert.deepEqual(seen[7][2].body, { name: 'N' }, 'an undefined field is left out, not sent');
  assert.deepEqual(seen[9][2].params.query, { branchId: 'b1', state: 'held', overdue: true, limit: 200 });
  assert.deepEqual(seen[10][2].params.query, { branchId: 'b1', cursor: 'c', limit: 25 });

  next = reply(409, { message: ['Only 3 Notebook left on this campus.'] });
  await assert.rejects(
    source.issue({ itemId: 'i1', qty: 9, holder: { kind: 'room', room: 'Lab' }, idempotencyKey: 'k' }),
    (e) => e instanceof InventoryError && e.status === 409 && e.said === 'Only 3 Notebook left on this campus.',
  );
  next = reply(403, { message: 'Nope' });
  await assert.rejects(source.issues('held'), (e) => e.status === 403);
  const down = apiInventorySource({
    ...client,
    GET: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(down.issues('held'), (e) => e instanceof InventoryError && e.status === 0);
});

test('reading everything at once asks five routes for the campus and returns one snapshot', async () => {
  const seen = [];
  const bodies = {
    '/v1/inventory/summary': { academicYear: '2026-27', campuses: [], total: SNAP.summary },
    '/v1/inventory/items': { items: SNAP.items },
    '/v1/inventory/issues': { items: SNAP.issues },
    '/v1/inventory/reorder': { items: SNAP.reorder },
    '/v1/inventory/suppliers': { items: SNAP.suppliers },
  };
  const client = {
    GET: async (path, init) => {
      seen.push([path, init?.params?.query]);
      return { data: bodies[path], error: undefined, response: { ok: true, status: 200 } };
    },
  };
  const snap = await apiInventorySource(client).read('b1');
  assert.deepEqual(seen.map((s) => s[0]).sort(), Object.keys(bodies).sort());
  assert.ok(seen.every((s) => s[1].branchId === 'b1'));
  assert.equal(seen.find((s) => s[0] === '/v1/inventory/suppliers')[1].includeInactive, true);
  assert.equal(snap.summary.writtenOffThisYear, 6);
  assert.equal(snap.academicYear, '2026-27');

  const refused = {
    GET: async (path) => ({
      data: path === '/v1/inventory/summary' ? undefined : bodies[path],
      error: {},
      response: { ok: path !== '/v1/inventory/summary', status: path === '/v1/inventory/summary' ? 403 : 200 },
    }),
  };
  await assert.rejects(apiInventorySource(refused).read(), (e) => e.status === 403);
});

// ---------------------------------------------------------------- Hindi

test('Hindi: the whole screen is in Hindi', async () => {
  const hi = stringsFor('hi');
  const { $, text, unmount } = await mount(fakeSource(), { modules: WRITER, locale: 'hi' });
  assert.match(text(), new RegExp(hi.inventory.title));
  assert.equal($('[data-item="i1"] [data-part="low"]').textContent, hi.inventory.stock.low);
  assert.equal($('[data-action="receive"]').textContent, hi.inventory.actions.receive);
  await click($('[data-action="receive"]'));
  assert.match($('[data-dialog="receive-stock"]').textContent, new RegExp(hi.inventory.receiveDialog.title));
  await unmount();
});

test('every English string has a Hindi one, and a function is a function in both', () => {
  const walk = (en, hi, path) => {
    assert.equal(typeof hi, typeof en, `${path} has the same shape`);
    if (typeof en === 'function') {
      assert.equal(typeof hi(1, 2, 3), 'string', `${path} returns a string`);
      return;
    }
    if (en && typeof en === 'object') {
      assert.deepEqual(Object.keys(hi).sort(), Object.keys(en).sort(), `${path} has the same keys`);
      for (const key of Object.keys(en)) walk(en[key], hi[key], `${path}.${key}`);
    } else {
      assert.ok(String(hi).length > 0, `${path} is not empty`);
    }
  };
  walk(stringsFor('en').inventory, stringsFor('hi').inventory, 'inventory');
  assert.match(stringsFor('hi').inventory.title, /[ऀ-ॿ]/);
});

test('animation goes through Framer Motion, and every form is a dialog, not content under the table', () => {
  for (const file of ['InventoryScreen.tsx', 'InventoryDialogs.tsx']) {
    const src = readFileSync(join(HERE, '..', 'src', 'inventory', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/transition-|animate-|@keyframes/.test(src), `${file} has no hand-rolled transitions`);
  }
  const dialogs = readFileSync(join(HERE, '..', 'src', 'inventory', 'InventoryDialogs.tsx'), 'utf8');
  assert.match(dialogs, /<FormDialog/);
  const screen = readFileSync(join(HERE, '..', 'src', 'inventory', 'InventoryScreen.tsx'), 'utf8');
  assert.ok(!/AnimatePresence/.test(screen), 'nothing expands below the table');
});
