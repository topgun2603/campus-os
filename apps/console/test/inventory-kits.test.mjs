import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Kits on the inventory screen (S4-WEB-80): the console's half of S4-API-85.
 *
 * Held here: the routes and bodies the source sends; rupees typed for a charged
 * line go out as integer paise and a free line carries no price; kits are
 * grouped by standard in the school's order with staff roles after; the five
 * states inside the tab; R reads and W writes, by grant and never by role name;
 * every form is a dialog showing the API's own refusal.
 */
const HERE = dirname(fileURLToPath(import.meta.url));

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/inventory', pretendToBeVisual: true });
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

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { InventoryScreen } = await import('../dist-test/inventory/InventoryScreen.js');
const { kitsStatus } = await import('../dist-test/inventory/KitsTab.js');
const kitHelpers = await import('../dist-test/inventory/kits.js');
const { apiKitSource } = await import('../dist-test/inventory/kits.source.js');
const { InventoryError } = await import('../dist-test/inventory/inventory.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const { groupKits, yearsAround, yearChoices, knownTerms, paiseToRupeesText, linesInput, draftTotalPaise, draftsOf, moveRow } = kitHelpers;
const t = stringsFor('en');
const noop = () => undefined;

// ------------------------------------------------------------------ data

const item = (over = {}) => ({
  id: 'i1', branchId: 'branch-main', name: 'Notebook', category: 'Stationery', unit: 'piece', kind: 'consumable',
  reorderLevel: 10, onHand: 30, issuedOut: 0, active: true, low: false, ...over,
});
const ITEMS = [
  item(),
  item({ id: 'i2', name: 'Maths textbook', unit: 'copy', kind: 'returnable' }),
  item({ id: 'i3', name: 'Tie', unit: 'piece' }),
  item({ id: 'i9', name: 'Other campus pen', branchId: 'branch-north' }),
];
const SNAP = {
  summary: { items: 4, lowStock: 0, returnablesOut: 0, writtenOffThisYear: 0, lostOrDamagedThisYear: 0, overdueIssues: 0 },
  academicYear: '2026-27',
  items: ITEMS,
  issues: [],
  reorder: [],
  suppliers: [],
};
const line = (over = {}) => ({ id: 'l1', itemId: 'i1', itemName: 'Notebook', unit: 'piece', itemKind: 'consumable', qty: 6, charged: false, pricePaise: null, ordinal: 1, ...over });
const kit = (over = {}) => ({
  id: 'k1', branchId: 'branch-main', name: 'Term 1 books', academicYear: '2026-27', forKind: 'class',
  classId: 'c10', className: 'Grade 10', sectionId: null, sectionName: null, designation: null,
  termId: 'term-a', termName: 'Term 1', active: true, note: null,
  lines: [line(), line({ id: 'l2', itemId: 'i2', itemName: 'Maths textbook', unit: 'copy', qty: 1, charged: true, pricePaise: 125000, ordinal: 2 })],
  lineCount: 2, chargedTotalPaise: 125000, ...over,
});
const KITS = [
  kit(),
  kit({ id: 'k2', name: 'Uniform', classId: 'c2', className: 'Grade 2', termId: null, termName: null, lines: [], lineCount: 0, chargedTotalPaise: 0 }),
  kit({ id: 'k3', name: 'Section A extras', sectionId: 's10a', sectionName: 'A', lines: [], lineCount: 0, chargedTotalPaise: 0, active: false }),
  kit({ id: 'k4', name: 'Teacher kit', forKind: 'staff', classId: null, className: null, designation: 'Teacher', termId: null, termName: null, lines: [], lineCount: 0, chargedTotalPaise: 0 }),
];
const STRUCTURE = {
  academicYear: '2026-27',
  years: ['2026-27', '2025-26'],
  classes: [
    { id: 'c2', name: 'Grade 2', branchId: 'branch-main', ordinal: 2, sections: [{ id: 's2a', name: 'A' }] },
    { id: 'c10', name: 'Grade 10', branchId: 'branch-main', ordinal: 10, sections: [{ id: 's10a', name: 'A' }, { id: 's10b', name: 'B' }] },
  ],
};

const inventorySource = () => ({
  read: async () => SNAP,
  issues: async () => [],
  movements: async () => ({ items: [], nextCursor: null }),
  pupils: async () => [],
  staff: async () => [],
});

function fakeKits(over = {}) {
  const calls = { list: [], create: [], update: [], setLines: [], copy: [], structure: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    async list(year, branchId) {
      calls.list.push([year, branchId]);
      if (over.list instanceof Error) throw over.list;
      if (typeof over.list === 'function') return over.list(year);
      return over.list ?? KITS;
    },
    async structure(year, branchId) {
      calls.structure.push([year, branchId]);
      fail('structure');
      return { ...STRUCTURE, academicYear: year };
    },
    async designations() {
      fail('designations');
      return ['Teacher', 'Driver'];
    },
    async create(draft) {
      calls.create.push(draft);
      fail('create');
      return kit({ ...draft, id: 'knew', lines: [], lineCount: 0, chargedTotalPaise: 0, termId: draft.termId ?? null, termName: null });
    },
    async update(id, patch) {
      calls.update.push([id, patch]);
      fail('update');
      return kit({ id, ...patch });
    },
    async setLines(id, lines) {
      calls.setLines.push([id, lines]);
      fail('setLines');
      return kit({ id });
    },
    async copy(id, body) {
      calls.copy.push([id, body]);
      fail('copy');
      return kit({ id: 'kc', academicYear: body.academicYear, name: body.name ?? 'Term 1 books' });
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

async function mount(kits, { modules, locale = 'en', ctx } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(InventoryScreen, { source: inventorySource(), kits }));
  const tree = h(TenantProvider, { value: tenant({ branch: { id: 'branch-main', code: 'MAIN', name: 'Anna Nagar Campus' }, ...ctx }) },
    modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen);
  await act(async () => root.render(tree));
  await settle();
  const strings = stringsFor(locale);
  const kitsTab = [...window.document.querySelectorAll('[role="tab"]')].find((b) => b.textContent.trim() === strings.kits.tab);
  assert.ok(kitsTab, 'a Kits tab');
  await act(async () => {
    kitsTab.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    kitsTab.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });
  await settle();
  const $ = (sel) => container.querySelector(sel) ?? window.document.querySelector(sel);
  return {
    container,
    $,
    $$: (sel) => [...window.document.querySelectorAll(sel)],
    text: () => container.textContent,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

const click = (el) => act(async () => void el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })));
async function type(el, value) {
  if (isSelectTrigger(el)) return pickByValue(window, act, el, value);
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const setValue = Object.getOwnPropertyDescriptor(proto, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const submit = async (dialog) => {
  await act(async () => void dialog.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
  await settle();
};

const READER = [{ key: 'inventory', level: 'R' }];
const WRITER = [{ key: 'inventory', level: 'W' }];

// ------------------------------------------------------------- pure bits

test('rupees on a charged line become integer paise; a free line sends no price', () => {
  const rows = [
    { key: 'a', itemId: 'i1', qty: '6', charged: false, price: '' },
    { key: 'b', itemId: 'i2', qty: '1', charged: true, price: '1,250.50' },
    { key: 'c', itemId: 'i3', qty: '2', charged: true, price: '₹ 99' },
  ];
  assert.deepEqual(linesInput(rows), {
    lines: [
      { itemId: 'i1', qty: 6, charged: false, pricePaise: null },
      { itemId: 'i2', qty: 1, charged: true, pricePaise: 125050 },
      { itemId: 'i3', qty: 2, charged: true, pricePaise: 9900 },
    ],
  });
  assert.equal(draftTotalPaise(rows), 125050 + 2 * 9900);
  assert.deepEqual(linesInput([{ ...rows[1], price: '' }]), { problem: { kind: 'price', row: 1 } }, 'charged needs a price');
  assert.deepEqual(linesInput([{ ...rows[1], price: '12.345' }]), { problem: { kind: 'price', row: 1 } });
  assert.deepEqual(linesInput([rows[0], { ...rows[0], key: 'x' }]), { problem: { kind: 'duplicate', row: 2 } });
  assert.deepEqual(linesInput([{ ...rows[0], qty: '0' }]), { problem: { kind: 'qty', row: 1 } });
  assert.deepEqual(linesInput([{ ...rows[0], qty: '1.5' }]), { problem: { kind: 'qty', row: 1 } });
  assert.deepEqual(linesInput([{ ...rows[0], itemId: '' }]), { problem: { kind: 'item', row: 1 } });
  assert.deepEqual(linesInput([]), { lines: [] }, 'an empty list is a kit with nothing in it');
  assert.equal(draftTotalPaise([{ ...rows[1], price: 'abc' }]), null);

  assert.equal(paiseToRupeesText(125050), '1250.50');
  assert.equal(paiseToRupeesText(9900), '99');
  assert.equal(paiseToRupeesText(5), '0.05');
  assert.equal(paiseToRupeesText(null), '');
  assert.deepEqual(draftsOf([line({ ordinal: 2, id: 'b' }), line({ ordinal: 1, id: 'a', charged: true, pricePaise: 2550 })]).map((d) => [d.key, d.price]), [['a', '25.50'], ['b', '']]);
  assert.deepEqual(moveRow(['a', 'b', 'c'], 2, -1), ['a', 'c', 'b']);
  assert.deepEqual(moveRow(['a', 'b'], 0, -1), ['a', 'b']);
});

test('kits group by standard in the school order, staff roles after, whole-class kits first', () => {
  const groups = groupKits(KITS, STRUCTURE.classes);
  assert.deepEqual(groups.map((g) => g.title), ['Grade 2', 'Grade 10', 'Teacher']);
  assert.deepEqual(groups[1].kits.map((k) => k.id), ['k1', 'k3']);
  assert.deepEqual(groupKits(KITS).map((g) => g.title), ['Grade 2', 'Grade 10', 'Teacher'], 'Grade 2 before Grade 10 without the class list');
  assert.deepEqual(yearsAround('2026-27'), ['2027-28', '2026-27', '2025-26']);
  assert.deepEqual(yearsAround('2099-00'), ['2100-01', '2099-00', '2098-99']);
  assert.deepEqual(yearChoices(['2025-26'], ['2026-27', '2025-26', 'junk']), ['2026-27', '2025-26']);
  assert.deepEqual(knownTerms(KITS, 'branch-main', '2026-27'), [{ id: 'term-a', name: 'Term 1' }]);
  assert.deepEqual(knownTerms(KITS, 'branch-north', '2026-27'), []);
});

// ------------------------------------------------------------- the source

test('the API source asks the kit routes with the right bodies and keeps the API sentence', async () => {
  const seen = [];
  const reply = (status, body) => ({ data: status < 300 ? body : undefined, error: status < 300 ? undefined : body, response: { ok: status < 300, status } });
  let next = reply(200, { items: [] });
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
    PATCH: async (...a) => (seen.push(['PATCH', ...a]), next),
    PUT: async (...a) => (seen.push(['PUT', ...a]), next),
  };
  const source = apiKitSource(client);
  await source.list('2026-27', 'b1');
  assert.deepEqual(seen[0][2].params.query, { academicYear: '2026-27', includeInactive: true, branchId: 'b1' });
  next = reply(201, kit());
  await source.create({ branchId: 'b1', name: 'K', academicYear: '2026-27', forKind: 'staff', designation: 'Teacher', termId: undefined });
  assert.deepEqual(seen[1][2].body, { branchId: 'b1', name: 'K', academicYear: '2026-27', forKind: 'staff', designation: 'Teacher' }, 'no undefined keys');
  await source.update('k1', { active: false, note: undefined });
  assert.deepEqual([seen[2][1], seen[2][2].params.path, seen[2][2].body], ['/v1/inventory/kits/{kitId}', { kitId: 'k1' }, { active: false }]);
  await source.setLines('k1', [{ itemId: 'i1', qty: 2, charged: true, pricePaise: 2500 }]);
  assert.deepEqual([seen[3][0], seen[3][1], seen[3][2].body], ['PUT', '/v1/inventory/kits/{kitId}/lines', { lines: [{ itemId: 'i1', qty: 2, charged: true, pricePaise: 2500 }] }]);
  await source.copy('k1', { academicYear: '2027-28', classId: undefined });
  assert.deepEqual([seen[4][1], seen[4][2].body], ['/v1/inventory/kits/{kitId}/copy', { academicYear: '2027-28' }]);

  next = reply(200, {
    academicYear: '2026-27', years: ['2026-27'], branches: [], subjects: [],
    classes: [
      { id: 'c1', name: 'Grade 1', branchId: 'b1', ordinal: 1, active: true, academicYear: '2026-27', sections: [{ id: 's1', name: 'A', active: true }, { id: 's2', name: 'Z', active: false }] },
      { id: 'c0', name: 'Old', branchId: 'b1', ordinal: 0, active: false, academicYear: '2026-27', sections: [] },
    ],
  });
  const s = await source.structure('2026-27', 'b1');
  assert.deepEqual(s.classes, [{ id: 'c1', name: 'Grade 1', branchId: 'b1', ordinal: 1, sections: [{ id: 's1', name: 'A' }] }]);
  next = reply(200, { designations: [{ value: 'pgt', label: 'PGT' }] });
  assert.deepEqual(await source.designations(), ['PGT']);

  next = reply(409, { message: 'Grade 10 already has a kit called Term 1 books in 2026-27.' });
  await assert.rejects(source.create({ branchId: 'b1', name: 'K', academicYear: '2026-27', forKind: 'class', classId: 'c1' }),
    (e) => e instanceof InventoryError && e.status === 409 && e.said === 'Grade 10 already has a kit called Term 1 books in 2026-27.');
  const down = apiKitSource({ GET: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down.list('2026-27'), (e) => e instanceof InventoryError && e.status === 0);
});

// ----------------------------------------------------------- five states

test('kitsStatus: loading, empty for a writer and a reader, error, offline and no permission', () => {
  const base = { t, kits: KITS, failure: null, offline: false, year: '2026-27', write: true, roles: ['storekeeper'], onNew: noop, onRetry: noop };
  assert.equal(kitsStatus({ ...base, kits: null }).kind, 'loading');
  assert.equal(kitsStatus(base).kind, 'ready');
  assert.equal(kitsStatus({ ...base, kits: [] }).action, t.kits.newKit);
  assert.equal(kitsStatus({ ...base, kits: [], write: false }).action, t.kits.refresh);
  assert.equal(kitsStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(kitsStatus({ ...base, failure: 500 }).what, t.kits.failed);
  assert.equal(kitsStatus({ ...base, failure: 0, offline: true }).what, t.kits.offline);
});

test('loading draws card skeletons, then the kits land grouped with term, section, count and price', async () => {
  let release;
  const kits = { ...fakeKits(), list: () => new Promise((r) => (release = r)) };
  const { $, $$, unmount } = await mount(kits, { modules: WRITER });
  assert.ok($('[data-part="kits-skeleton"]'));
  await act(async () => release(KITS));
  await settle();
  assert.equal($('[data-part="kits-skeleton"]'), null);
  assert.deepEqual($$('[data-kit-group]').map((g) => g.querySelector('h2').textContent), ['Grade 2', 'Grade 10', t.kits.groups.staffRole('Teacher')]);
  const k1 = $('[data-kit="k1"]');
  assert.equal(k1.querySelector('[data-part="kit-name"]').textContent, 'Term 1 books');
  assert.equal(k1.querySelector('[data-part="kit-meta"]').textContent, `Term 1 · ${t.kits.wholeClass}`);
  assert.equal(k1.querySelector('[data-part="line-count"]').textContent, '2 items');
  assert.equal(k1.querySelector('[data-part="charged-total"]').textContent, t.kits.chargedTotal('₹1,250'));
  assert.match(k1.querySelector('[data-line="l2"]').textContent, /Maths textbook × 1.*₹1,250 each/);
  assert.equal($('[data-kit="k2"] [data-part="kit-meta"]').textContent, `${t.kits.wholeYear} · ${t.kits.wholeClass}`);
  assert.equal($('[data-kit="k2"] [data-part="charged-total"]').textContent, t.kits.freeKit);
  assert.match($('[data-kit="k3"] [data-part="kit-meta"]').textContent, /Section A/);
  assert.equal($('[data-kit="k3"] [data-part="kit-state"]').textContent, t.kits.off);
  assert.equal($('[data-kit="k4"] [data-part="kit-meta"]').textContent, t.kits.wholeYear, 'a staff kit has no section');
  await unmount();
});

test('empty: a writer is offered New kit (a dialog), a reader Refresh', async () => {
  const w = await mount(fakeKits({ list: [] }), { modules: WRITER });
  assert.match(w.text(), new RegExp(t.kits.empty('2026-27')));
  const add = [...w.container.querySelectorAll('button')].find((b) => b.textContent === t.kits.newKit);
  await click(add);
  assert.ok(w.$('[data-dialog="new-kit"]'));
  await w.unmount();
  const r = await mount(fakeKits({ list: [] }), { modules: READER });
  assert.ok([...r.container.querySelectorAll('button')].some((b) => b.textContent === t.kits.refresh));
  assert.ok(![...r.container.querySelectorAll('button')].some((b) => b.textContent === t.kits.newKit));
  await r.unmount();
});

test('error and no permission: a failed read retries; a 403 is the no-permission state', async () => {
  const kits = fakeKits({ list: new InventoryError(500) });
  const e = await mount(kits, { modules: WRITER });
  assert.match(e.text(), new RegExp(t.kits.failed));
  const before = kits.calls.list.length;
  await click([...document.querySelectorAll('button')].find((b) => /try again/i.test(b.textContent)));
  await settle();
  assert.equal(kits.calls.list.length, before + 1);
  await e.unmount();
  const n = await mount(fakeKits({ list: new InventoryError(403) }), { modules: WRITER });
  assert.equal(n.$('[data-kit]'), null);
  assert.equal(n.$('[data-action="new-kit"]'), null);
  assert.match(n.text(), /inventory/);
  await n.unmount();
});

test('offline: the kits stay on screen and nothing that writes is offered', async () => {
  const { $, unmount } = await mount(fakeKits(), { modules: WRITER });
  assert.ok($('[data-action="new-kit"]'));
  online = false;
  await act(async () => void window.dispatchEvent(new window.Event('offline')));
  assert.ok($('[data-kit="k1"]'));
  for (const a of ['new-kit', 'kit-lines', 'kit-edit', 'kit-copy']) assert.equal($(`[data-action="${a}"]`), null, a);
  online = true;
  await act(async () => void window.dispatchEvent(new window.Event('online')));
  assert.ok($('[data-action="new-kit"]'));
  await unmount();
});

// ------------------------------------------------------------ the grant

test('R reads the kits and their items and is offered nothing that writes; W gets the actions', async () => {
  const r = await mount(fakeKits(), { modules: READER, ctx: { user: { id: 'u', name: 'L', roles: ['principal', 'school_admin'] } } });
  assert.ok(r.$('[data-kit="k1"] [data-line="l1"]'));
  for (const a of ['new-kit', 'kit-lines', 'kit-edit', 'kit-copy']) assert.equal(r.$(`[data-action="${a}"]`), null, a);
  await r.unmount();
  const w = await mount(fakeKits(), { modules: WRITER });
  for (const a of ['kit-lines', 'kit-edit', 'kit-copy']) assert.ok(w.$(`[data-kit="k1"] [data-action="${a}"]`), a);
  await w.unmount();
});

test('changing the year reads that year', async () => {
  const kits = fakeKits();
  const { $, unmount } = await mount(kits, { modules: WRITER });
  await type($('[data-filter="kit-year"]'), '2025-26');
  await settle();
  assert.deepEqual(kits.calls.list.at(-1), ['2025-26', 'branch-main']);
  await unmount();
});

// -------------------------------------------------------------- dialogs

test('New kit: a section kit for a standard is sent with its term, then its items open', async () => {
  const kits = fakeKits();
  const { $, unmount } = await mount(kits, { modules: WRITER });
  await click($('[data-action="new-kit"]'));
  const d = $('[data-dialog="new-kit"]');
  await submit(d);
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.kits.problems.klass);
  await type(d.querySelector('[data-field="class"]'), 'c10');
  await type(d.querySelector('[data-field="section"]'), 's10b');
  await type(d.querySelector('[data-field="term"]'), 'term-a');
  await type(d.querySelector('[data-field="name"]'), '  Term 1 books B ');
  await submit(d);
  assert.deepEqual(kits.calls.create[0], { branchId: 'branch-main', name: 'Term 1 books B', academicYear: '2026-27', forKind: 'class', classId: 'c10', sectionId: 's10b', termId: 'term-a' });
  assert.equal($('[data-dialog="new-kit"]'), null);
  assert.ok($('[data-dialog="kit-lines"]'), 'the items of the new kit come next');
  await unmount();
});

test('New kit for a staff role; the API refusal is shown in the dialog in its own words', async () => {
  const said = 'Teacher already has a kit called Welcome in 2026-27.';
  const kits = fakeKits({ create: new InventoryError(409, said) });
  const { $, unmount } = await mount(kits, { modules: WRITER });
  await click($('[data-action="new-kit"]'));
  const d = $('[data-dialog="new-kit"]');
  await click(d.querySelector('[data-action="for-staff"]'));
  await type(d.querySelector('[data-field="designation"]'), 'Teacher');
  await type(d.querySelector('[data-field="name"]'), 'Welcome');
  await submit(d);
  assert.deepEqual(kits.calls.create[0], { branchId: 'branch-main', name: 'Welcome', academicYear: '2026-27', forKind: 'staff', designation: 'Teacher' });
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, said);
  assert.ok($('[data-dialog="new-kit"]'), 'still open to fix');
  await unmount();
});

test('without the class list, New kit offers staff kits only and says why', async () => {
  const { $, unmount } = await mount(fakeKits({ structure: new InventoryError(403) }), { modules: WRITER });
  assert.equal($('[data-part="structure-denied"]').textContent, t.kits.structureDenied);
  await click($('[data-action="new-kit"]'));
  const d = $('[data-dialog="new-kit"]');
  assert.equal(d.querySelector('[data-action="for-class"]').disabled, true);
  assert.ok(d.querySelector('[data-field="designation"]'));
  await unmount();
});

test('Items: the whole list goes out as one PUT in the order shown, with paise', async () => {
  const kits = fakeKits();
  const { $, unmount } = await mount(kits, { modules: WRITER });
  await click($('[data-kit="k1"] [data-action="kit-lines"]'));
  const d = $('[data-dialog="kit-lines"]');
  const rows = () => [...d.querySelectorAll('[data-line-row]')];
  assert.equal(rows().length, 2);
  assert.equal(rows()[1].querySelector('[data-field="line-price"]').value, '1250', 'paise shown back as rupees');
  // Add a tie at ₹45.50 each, move it to the top, make the notebooks charged without a price.
  await click(d.querySelector('[data-action="line-add"]'));
  const tie = rows()[2];
  await type(tie.querySelector('[data-field="line-item"]'), 'i3');
  assert.ok(!document.querySelector('[role="option"][data-value="i9"]'), 'no item from another campus');
  await type(tie.querySelector('[data-field="line-qty"]'), '2');
  await type(tie.querySelector('[data-field="line-charge"]'), 'charged');
  await type(rows()[2].querySelector('[data-field="line-price"]'), '45.50');
  await click(rows()[2].querySelector('[data-action="line-up"]'));
  await click(rows()[1].querySelector('[data-action="line-up"]'));
  assert.equal(d.querySelector('[data-part="lines-total"]').textContent, t.kits.linesDialog.total('₹1,341'));
  await type(rows()[1].querySelector('[data-field="line-charge"]'), 'charged');
  await submit(d);
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.kits.problems.price(2));
  assert.equal(kits.calls.setLines.length, 0, 'nothing sent');
  await type(rows()[1].querySelector('[data-field="line-charge"]'), 'free');
  await click(rows()[2].querySelector('[data-action="line-remove"]'));
  await submit(d);
  assert.deepEqual(kits.calls.setLines[0], ['k1', [
    { itemId: 'i3', qty: 2, charged: true, pricePaise: 4550 },
    { itemId: 'i1', qty: 6, charged: false, pricePaise: null },
  ]]);
  assert.equal($('[data-dialog="kit-lines"]'), null);
  assert.match($('[data-part="kit-notice"]').textContent, /saved/);
  await unmount();
});

test('Edit: switching a kit off sends only what changed', async () => {
  const kits = fakeKits();
  const { $, unmount } = await mount(kits, { modules: WRITER });
  await click($('[data-kit="k1"] [data-action="kit-edit"]'));
  const d = $('[data-dialog="edit-kit"]');
  await type(d.querySelector('[data-field="active"]'), 'no');
  await type(d.querySelector('[data-field="term"]'), '');
  await submit(d);
  assert.deepEqual(kits.calls.update[0], ['k1', { termId: null, active: false }]);
  await unmount();
});

test('Copy: into next year onto the standard of the same name, or a chosen one', async () => {
  const kits = fakeKits();
  const { $, unmount } = await mount(kits, { modules: WRITER });
  await click($('[data-kit="k1"] [data-action="kit-copy"]'));
  let d = $('[data-dialog="copy-kit"]');
  await settle();
  await submit(d);
  assert.deepEqual(kits.calls.copy[0], ['k1', { academicYear: '2027-28' }]);
  await click($('[data-kit="k1"] [data-action="kit-copy"]'));
  d = $('[data-dialog="copy-kit"]');
  await type(d.querySelector('[data-field="copy-year"]'), '2026-27');
  await settle();
  await type(d.querySelector('[data-field="copy-class"]'), 'c2');
  await type(d.querySelector('[data-field="copy-name"]'), 'Grade 2 books');
  await submit(d);
  assert.deepEqual(kits.calls.copy[1], ['k1', { academicYear: '2026-27', classId: 'c2', name: 'Grade 2 books' }]);
  await unmount();
});

// ------------------------------------------------------------ language

test('Hindi: the tab and its words are in Hindi, and every key has both', async () => {
  const { text, unmount } = await mount(fakeKits(), { modules: WRITER, locale: 'hi' });
  const hi = stringsFor('hi').kits;
  assert.match(text(), new RegExp(hi.lead.slice(0, 20)));
  assert.match(hi.tab, /[ऀ-ॿ]/);
  await unmount();
  const walk = (en, other, path) => {
    for (const [k, v] of Object.entries(en)) {
      assert.equal(typeof other[k], typeof v, `${path}.${k}`);
      if (v && typeof v === 'object') walk(v, other[k], `${path}.${k}`);
    }
  };
  walk(t.kits, stringsFor('hi').kits, 'kits');
});

test('the kit files carry no role names and no hand-rolled transitions; forms are dialogs', () => {
  for (const file of ['KitsTab.tsx', 'KitDialogs.tsx']) {
    const src = readFileSync(join(HERE, '..', 'src', 'inventory', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/role\s*===|roles\.(includes|some)|\.roles\[/.test(src), file);
    assert.ok(!/transition-|animate-|@keyframes/.test(src), file);
  }
  const dialogs = readFileSync(join(HERE, '..', 'src', 'inventory', 'KitDialogs.tsx'), 'utf8');
  assert.equal((dialogs.match(/<Frame /g) ?? []).length, 4, 'each of the four forms is a Frame dialog');
});
