import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Handing kits out (S4-WEB-81): the console's half of S4-API-86.
 *
 * Held here: the routes and bodies; the grid as a checklist with pending
 * marked, stock per line and an out-of-stock line flagged, a charged line's
 * price shown; a hand-over preselects what is pending, records who collected
 * it (the pupil, a linked parent, or a typed name) and sends one fresh
 * idempotency key per opening; one item to a section with a result per pupil;
 * undo with a reason; the printable checklist and the pending CSV; the five
 * states; R reads and W writes; English and Hindi; the Items held card.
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
const { handoutStatus, sectionsOf } = await import('../dist-test/inventory/KitHandout.js');
const { handResultMessage } = await import('../dist-test/inventory/HandoutDialogs.js');
const { ItemsHeld } = await import('../dist-test/inventory/ItemsHeld.js');
const { handLines, handInput, pendingCsv, fileSlug } = await import('../dist-test/inventory/handout.js');
const { apiKitSource } = await import('../dist-test/inventory/kits.source.js');
const { InventoryError } = await import('../dist-test/inventory/inventory.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;

// ------------------------------------------------------------------ data

const SNAP = {
  summary: { items: 2, lowStock: 0, returnablesOut: 0, writtenOffThisYear: 0, lostOrDamagedThisYear: 0, overdueIssues: 0 },
  academicYear: '2026-27',
  items: [],
  issues: [],
  reorder: [],
  suppliers: [{ id: 'p1', branchId: 'branch-main', name: 'S', phone: null, email: null, gstin: null, address: null, notes: null, active: true }],
};
const kitLine = (over = {}) => ({ id: 'l1', itemId: 'i1', itemName: 'Notebook', unit: 'piece', itemKind: 'consumable', qty: 6, charged: false, pricePaise: null, ordinal: 1, ...over });
const kit = (over = {}) => ({
  id: 'k1', branchId: 'branch-main', name: 'Term 1 books', academicYear: '2026-27', forKind: 'class',
  classId: 'c10', className: 'Grade 10', sectionId: null, sectionName: null, designation: null,
  termId: null, termName: null, active: true, note: null,
  lines: [kitLine(), kitLine({ id: 'l2', itemId: 'i2', itemName: 'Maths textbook', unit: 'copy', itemKind: 'returnable', qty: 1, charged: true, pricePaise: 125000, ordinal: 2 })],
  lineCount: 2, chargedTotalPaise: 125000, ...over,
});
const STAFF_KIT = kit({ id: 'k4', name: 'Teacher kit', forKind: 'staff', classId: null, className: null, designation: 'Teacher', lines: [kitLine({ id: 'l9', itemName: 'Diary', qty: 1 })], lineCount: 1, chargedTotalPaise: 0 });
const KITS = [kit(), STAFF_KIT];
const STRUCTURE = {
  academicYear: '2026-27',
  years: ['2026-27'],
  classes: [{ id: 'c10', name: 'Grade 10', branchId: 'branch-main', ordinal: 10, sections: [{ id: 's10a', name: 'A' }, { id: 's10b', name: 'B' }] }],
};
const cell = (kitLineId, entitledQty, handedQty) => ({ kitLineId, entitledQty, handedQty, pendingQty: Math.max(0, entitledQty - handedQty), lastCollectedBy: null, lastCollectorName: null, lastHandedOn: null });
const person = (id, name, cells, over = {}) => ({
  holder: { id, kind: 'student', name, label: 'Grade 10 A' }, sectionName: 'A', cells, complete: cells.every((c) => c.pendingQty === 0), ...over,
});
const SHEET = {
  kitId: 'k1', kitName: 'Term 1 books', forKind: 'class', branchId: 'branch-main', className: 'Grade 10', sectionName: 'A', designation: null, active: true,
  lines: [
    { kitLineId: 'l1', itemId: 'i1', itemName: 'Notebook', unit: 'piece', itemKind: 'consumable', qty: 6, charged: false, handedTotal: 14, pendingTotal: 4, onHand: 30, short: false },
    { kitLineId: 'l2', itemId: 'i2', itemName: 'Maths textbook', unit: 'copy', itemKind: 'returnable', qty: 1, charged: true, handedTotal: 1, pendingTotal: 2, onHand: 0, short: true },
  ],
  rows: [
    person('s1', 'Ishita Sharma', [cell('l1', 6, 6), cell('l2', 1, 0)]),
    person('s2', 'Rohan Mehta', [cell('l1', 6, 2), cell('l2', 1, 0)]),
    person('s3', 'Zoya Khan', [cell('l1', 6, 6), cell('l2', 1, 1)]),
  ],
  peopleCount: 3,
  completeCount: 1,
};
const STAFF_SHEET = {
  ...SHEET, kitId: 'k4', kitName: 'Teacher kit', forKind: 'staff', className: null, sectionName: null, designation: 'Teacher',
  lines: [{ ...SHEET.lines[0], kitLineId: 'l9', itemName: 'Diary', qty: 1, pendingTotal: 1 }],
  rows: [person('f1', 'Meera Iyer', [cell('l9', 1, 0)], { holder: { id: 'f1', kind: 'staff', name: 'Meera Iyer', label: 'EMP-41' }, sectionName: null })],
  peopleCount: 1, completeCount: 0,
};
const handoutView = (over = {}) => ({
  id: 'h1', branchId: 'branch-main', kitId: 'k1', kitName: 'Term 1 books', kitLineId: 'l1', itemId: 'i1', itemName: 'Notebook', unit: 'piece', itemKind: 'consumable', qty: 2,
  holder: { id: 's2', kind: 'student', name: 'Rohan Mehta', label: 'Grade 10 A' }, collectedBy: 'guardian', guardianId: 'g1', collectedByName: 'Anita Mehta', collectedRelationship: 'Mother',
  handedOn: '2026-11-10', handedBy: 'Ravi', note: null, state: 'handed', issueId: 'n1', dueOn: null, undoneOn: null, undoneBy: null, undoReason: null, ...over,
});
const result = (over = {}) => ({ status: 'done', replayed: false, holder: { id: 's2', kind: 'student', name: 'Rohan Mehta', label: null }, handouts: [handoutView()], short: [], summary: null, ...over });

const inventorySource = () => ({
  read: async () => SNAP,
  issues: async () => [],
  movements: async () => ({ items: [], nextCursor: null }),
  pupils: async () => [],
  staff: async () => [],
});

function fakeKits(over = {}) {
  const calls = { sheet: [], pending: [], handOut: [], bulk: [], handouts: [], undo: [], guardians: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    list: async () => KITS,
    structure: async () => STRUCTURE,
    designations: async () => [],
    async sheet(kitId, sectionId) {
      calls.sheet.push([kitId, sectionId]);
      if (typeof over.sheet === 'function') return over.sheet(kitId, sectionId);
      fail('sheet');
      return kitId === 'k4' ? STAFF_SHEET : over.sheet ?? SHEET;
    },
    async pending(kitId, sectionId) {
      calls.pending.push([kitId, sectionId]);
      fail('pending');
      return { kitId, kitName: 'Term 1 books', items: [{ holder: SHEET.rows[1].holder, sectionName: 'A', lines: [{ kitLineId: 'l1', itemName: 'Notebook', pendingQty: 4 }] }] };
    },
    async handOut(kitId, draft) {
      calls.handOut.push([kitId, draft]);
      if (Array.isArray(over.handOut)) {
        const next = over.handOut.shift();
        if (next instanceof Error) throw next;
        return next;
      }
      fail('handOut');
      return result();
    },
    async handOutBulk(kitId, draft) {
      calls.bulk.push([kitId, draft]);
      fail('bulk');
      return {
        results: [result({ holder: { id: 's1', kind: 'student', name: 'Ishita Sharma', label: null }, status: 'already_had' }), result(), result({ holder: { id: 's3', kind: 'student', name: 'Zoya Khan', label: null }, status: 'short' })],
        doneCount: 1, shortCount: 1, alreadyHadCount: 1,
      };
    },
    async handouts(holder) {
      calls.handouts.push(holder);
      fail('handouts');
      return [handoutView(), handoutView({ id: 'h0', state: 'undone', undoReason: 'Wrong pupil', itemName: 'Maths textbook' })];
    },
    async undo(id, reason) {
      calls.undo.push([id, reason]);
      fail('undo');
      return handoutView({ state: 'undone' });
    },
    async guardians(studentId) {
      calls.guardians.push(studentId);
      fail('guardians');
      return over.guardianList ?? [{ userId: 'g1', name: 'Anita Mehta', relationship: 'Mother' }];
    },
  };
}

const settle = (ms = 40) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const click = (el) => act(async () => void el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })));
async function type(el, value) {
  if (isSelectTrigger(el)) return pickByValue(window, act, el, value);
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const submit = async (dialog) => {
  await act(async () => void dialog.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
  await settle();
};

/** The inventory screen, on the Kits tab, with the hand-out sheet of `kitId` open. */
async function open(kits, { modules, locale = 'en', kitId = 'k1' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(InventoryScreen, { source: inventorySource(), kits }));
  const tree = h(TenantProvider, { value: tenant({ branch: { id: 'branch-main', code: 'MAIN', name: 'Anna Nagar Campus' } }) },
    modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen);
  await act(async () => root.render(tree));
  await settle();
  const tab = [...window.document.querySelectorAll('[role="tab"]')].find((b) => b.textContent.trim() === stringsFor(locale).kits.tab);
  await act(async () => {
    tab.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    tab.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });
  await settle();
  await click(container.querySelector(`[data-kit="${kitId}"] [data-action="kit-handout"]`));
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

const READER = [{ key: 'inventory', level: 'R' }];
const WRITER = [{ key: 'inventory', level: 'W' }];

// ------------------------------------------------------------- pure bits

test('a hand-over opens on what is pending, and never sends more than that', () => {
  const lines = handLines(SHEET.lines, SHEET.rows[1]);
  assert.deepEqual(lines.map((l) => [l.kitLineId, l.pending, l.ticked, l.qty]), [['l1', 4, true, '4'], ['l2', 1, true, '1']]);
  assert.deepEqual(handInput(lines), { lines: [{ kitLineId: 'l1', qty: 4 }, { kitLineId: 'l2', qty: 1 }] });
  assert.deepEqual(handInput([{ ...lines[0], qty: '2' }, { ...lines[1], ticked: false }]), { lines: [{ kitLineId: 'l1', qty: 2 }] }, 'part now, the rest later');
  assert.deepEqual(handInput([{ ...lines[0], qty: '5' }]), { problem: { kind: 'qty', item: 'Notebook', max: 4 } });
  assert.deepEqual(handInput([{ ...lines[0], qty: '0' }]), { problem: { kind: 'qty', item: 'Notebook', max: 4 } });
  assert.deepEqual(handInput(lines.map((l) => ({ ...l, ticked: false }))), { problem: { kind: 'lines' } });
  const done = handLines(SHEET.lines, SHEET.rows[2]);
  assert.ok(done.every((l) => !l.ticked && l.pending === 0), 'someone with everything has nothing ticked');
});

test('the pending CSV quotes what needs quoting and never starts a cell with a formula', () => {
  const csv = pendingCsv({
    kitId: 'k1', kitName: 'K',
    items: [
      { holder: { id: 's1', kind: 'student', name: 'Menon, Asha', label: 'Grade 10 A' }, sectionName: 'A', lines: [{ kitLineId: 'l1', itemName: 'Notebook', pendingQty: 4 }, { kitLineId: 'l2', itemName: 'The "big" atlas', pendingQty: 1 }] },
      { holder: { id: 's2', kind: 'student', name: '=HYPERLINK("x")', label: null }, sectionName: null, lines: [{ kitLineId: 'l1', itemName: 'Notebook', pendingQty: 6 }] },
    ],
  }, t.handout.csvHead);
  assert.equal(csv, [
    'Name,Class or number,Section,Item,Pending',
    '"Menon, Asha",Grade 10 A,A,Notebook,4',
    '"Menon, Asha",Grade 10 A,A,"The ""big"" atlas",1',
    `"'=HYPERLINK(""x"")",,,Notebook,6`,
    '',
  ].join('\r\n'));
  assert.equal(fileSlug('Term 1 books', 'Grade 10 A'), 'term-1-books-grade-10-a');
  assert.equal(fileSlug(null, ''), 'kit');
});

test('the result sentence says done, short or already had', () => {
  assert.equal(handResultMessage(t, result()), t.handout.handDialog.done(2, 'Rohan Mehta'));
  assert.equal(handResultMessage(t, result({ status: 'already_had', handouts: [] })), t.handout.handDialog.alreadyHad('Rohan Mehta'));
  assert.equal(
    handResultMessage(t, result({ status: 'short', short: [{ kitLineId: 'l2', itemName: 'Maths textbook', wanted: 1, available: 0, handed: 0 }] })),
    t.handout.handDialog.doneShort('Rohan Mehta', 'Maths textbook'),
  );
  assert.deepEqual(sectionsOf(kit(), STRUCTURE).map((s) => s.id), ['s10a', 's10b']);
  assert.deepEqual(sectionsOf(kit({ sectionId: 's10b', sectionName: 'B' }), STRUCTURE), [{ id: 's10b', name: 'B' }]);
  assert.deepEqual(sectionsOf(kit(), null), [], 'no class list: every section the kit covers');
  assert.deepEqual(sectionsOf(STAFF_KIT, STRUCTURE), []);
});

// ------------------------------------------------------------- the source

test('the API source asks the hand-out routes with the right bodies', async () => {
  const seen = [];
  const reply = (status, body) => ({ data: status < 300 ? body : undefined, error: status < 300 ? undefined : body, response: { ok: status < 300, status } });
  let next = reply(200, SHEET);
  const client = { GET: async (...a) => (seen.push(['GET', ...a]), next), POST: async (...a) => (seen.push(['POST', ...a]), next) };
  const source = apiKitSource(client);
  await source.sheet('k1', 's10a');
  await source.sheet('k1');
  await source.pending('k1', 's10b');
  assert.deepEqual(seen.map((s) => [s[1], s[2].params.query]), [
    ['/v1/inventory/kits/{kitId}/sheet', { sectionId: 's10a' }],
    ['/v1/inventory/kits/{kitId}/sheet', {}],
    ['/v1/inventory/kits/{kitId}/pending', { sectionId: 's10b' }],
  ]);
  next = reply(201, result());
  await source.handOut('k1', { holder: { kind: 'student', id: 's2' }, lines: [{ kitLineId: 'l1', qty: 2 }], collectedBy: 'guardian', guardianId: 'g1', note: undefined, idempotencyKey: 'key-1' });
  assert.deepEqual(seen[3][2].body, { studentId: 's2', lines: [{ kitLineId: 'l1', qty: 2 }], collectedBy: 'guardian', guardianId: 'g1', idempotencyKey: 'key-1' });
  await source.handOut('k4', { holder: { kind: 'staff', id: 'f1' }, collectedBy: 'self', idempotencyKey: 'key-2' });
  assert.deepEqual(seen[4][2].body, { staffId: 'f1', collectedBy: 'self', idempotencyKey: 'key-2' });
  await source.handOutBulk('k1', { sectionId: 's10a', lines: [{ kitLineId: 'l1' }], collectedBy: 'self', idempotencyKey: 'key-3' });
  assert.deepEqual([seen[5][1], seen[5][2].body], ['/v1/inventory/kits/{kitId}/handouts/bulk', { sectionId: 's10a', lines: [{ kitLineId: 'l1' }], collectedBy: 'self', idempotencyKey: 'key-3' }]);
  await source.undo('h1', 'Wrong pupil');
  assert.deepEqual([seen[6][1], seen[6][2].params.path, seen[6][2].body], ['/v1/inventory/kits/handouts/{handoutId}/undo', { handoutId: 'h1' }, { reason: 'Wrong pupil' }]);
  next = reply(200, { holder: {}, items: [handoutView()] });
  assert.equal((await source.handouts({ kind: 'staff', id: 'f1' })).length, 1);
  assert.deepEqual(seen[7][2].params.query, { staffId: 'f1' });
  next = reply(200, { guardians: [{ userId: 'g1', fullName: 'Anita Mehta', relationship: 'Mother', phone: null, isPrimary: true, appStatus: 'invited', hasParentRole: true, lastSignInAt: null }] });
  assert.deepEqual(await source.guardians('s2'), [{ userId: 'g1', name: 'Anita Mehta', relationship: 'Mother' }]);
  assert.equal(seen[8][1], '/v1/students/{id}/guardians');
  next = reply(409, { message: 'Only 0 Maths textbook left on this campus.' });
  await assert.rejects(source.handOut('k1', { holder: { kind: 'student', id: 's2' }, collectedBy: 'self', idempotencyKey: 'k' }),
    (e) => e instanceof InventoryError && e.status === 409 && e.said === 'Only 0 Maths textbook left on this campus.');
});

// ------------------------------------------------------------ the sheet

test('the grid: pupils against lines, pending marked, stock per line, out of stock flagged, the price shown', async () => {
  const kits = fakeKits();
  const { $, $$, text, unmount } = await open(kits, { modules: WRITER });
  assert.deepEqual(kits.calls.sheet[0], ['k1', 's10a'], 'a whole-class kit opens on its first section');
  assert.equal($$('[data-person]').length, 3);
  const rohan = $('[data-person="s2"]');
  assert.equal(rohan.querySelector('[data-cell="l1"]').textContent, '2/6');
  assert.equal(rohan.querySelector('[data-cell="l1"]').dataset.pending, 'true');
  assert.equal($('[data-person="s1"] [data-cell="l1"]').dataset.pending, 'false');
  assert.equal($('[data-person="s3"]').dataset.complete, 'true');
  assert.equal($('[data-person="s3"] [data-part="complete"]').textContent, t.handout.complete);
  assert.equal($('[data-person="s3"] [data-action="hand-over"]'), null, 'nothing left to hand over');
  const l1 = $('[data-line-head="l1"]');
  assert.match(l1.textContent, new RegExp(t.handout.inStock(30)));
  assert.equal(l1.querySelector('[data-part="out-of-stock"]'), null);
  const l2 = $('[data-line-head="l2"]');
  assert.equal(l2.dataset.out, 'true');
  assert.equal(l2.querySelector('[data-part="out-of-stock"]').textContent, t.handout.outOfStock);
  assert.match(l2.textContent, new RegExp(t.handout.price('₹1,250')), 'a charged line shows its price');
  assert.equal(l2.querySelector('[data-action="hand-to-all"]'), null, 'nothing on the shelf to hand to all');
  assert.ok(l1.querySelector('[data-action="hand-to-all"]'));
  assert.match(text(), new RegExp(t.handout.progress(1, 3)));

  await type($('[data-filter="handout-section"]'), 's10b');
  await settle();
  assert.deepEqual(kits.calls.sheet.at(-1), ['k1', 's10b']);
  await type($('[data-filter="handout-section"]'), '');
  await settle();
  assert.deepEqual(kits.calls.sheet.at(-1), ['k1', undefined]);
  assert.equal($('[data-line-head="l1"] [data-action="hand-to-all"]'), null, 'one item to a section needs the section');
  await click($('[data-action="handout-back"]'));
  assert.ok($('[data-kit="k1"]'), 'back to the kit cards');
  await unmount();
});

test('R reads the sheet and what a pupil received, and is offered no hand-over, bulk or undo', async () => {
  const { $, unmount } = await open(fakeKits(), { modules: READER });
  assert.ok($('[data-person="s2"]'));
  for (const a of ['hand-over', 'hand-to-all']) assert.equal($(`[data-action="${a}"]`), null, a);
  await click($('[data-person="s2"] [data-action="received"]'));
  await settle();
  assert.ok($('[data-dialog="received"] [data-handout="h1"]'));
  assert.equal($('[data-action="undo-handout"]'), null);
  await unmount();
});

test('states: loading, empty section, failed read, no permission and offline', async () => {
  const base = { t, sheet: SHEET, failure: null, offline: false, roles: ['storekeeper'], onRetry: noop };
  assert.equal(handoutStatus({ ...base, sheet: null }).kind, 'loading');
  assert.equal(handoutStatus(base).kind, 'ready');
  assert.equal(handoutStatus({ ...base, sheet: { ...SHEET, rows: [] } }).what, t.handout.emptyClass);
  assert.equal(handoutStatus({ ...base, sheet: { ...STAFF_SHEET, rows: [] } }).what, t.handout.emptyStaff);
  assert.equal(handoutStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(handoutStatus({ ...base, failure: 0, offline: true }).what, t.handout.offline);

  let release;
  const slow = await open(fakeKits({ sheet: () => new Promise((r) => (release = r)) }), { modules: WRITER });
  assert.ok(slow.$('[data-panel="handout"] [data-slot="skeleton"], [data-panel="handout"] [aria-busy="true"]') ?? slow.$('[data-panel="handout"] table'), 'a skeleton table');
  assert.equal(slow.$('[data-person]'), null);
  await act(async () => release(SHEET));
  await settle();
  assert.ok(slow.$('[data-person="s1"]'));
  await slow.unmount();

  const empty = await open(fakeKits({ sheet: { ...SHEET, rows: [] } }), { modules: WRITER });
  assert.match(empty.text(), new RegExp(t.handout.emptyClass));
  await empty.unmount();

  const kits = fakeKits({ sheet: new InventoryError(500) });
  const failed = await open(kits, { modules: WRITER });
  assert.match(failed.text(), new RegExp(t.handout.failed));
  const reads = kits.calls.sheet.length;
  await click([...document.querySelectorAll('button')].find((b) => /try again/i.test(b.textContent)));
  await settle();
  assert.equal(kits.calls.sheet.length, reads + 1);
  await failed.unmount();

  const denied = await open(fakeKits({ sheet: new InventoryError(403) }), { modules: WRITER });
  assert.equal(denied.$('[data-person]'), null);
  assert.match(denied.text(), /inventory/);
  await denied.unmount();

  const { $, unmount } = await open(fakeKits(), { modules: WRITER });
  online = false;
  await act(async () => void window.dispatchEvent(new window.Event('offline')));
  assert.ok($('[data-person="s2"]'), 'the sheet stays');
  for (const a of ['hand-over', 'hand-to-all']) assert.equal($(`[data-action="${a}"]`), null, a);
  online = true;
  await act(async () => void window.dispatchEvent(new window.Event('online')));
  assert.ok($('[data-action="hand-over"]'));
  await unmount();
});

// -------------------------------------------------------------- dialogs

test('Hand over: pending preselected, a parent from the linked guardians, one key per opening kept across a retry', async () => {
  const said = 'Only 0 Maths textbook left on this campus.';
  const kits = fakeKits({ handOut: [new InventoryError(409, said), result(), result()] });
  const { $, unmount } = await open(kits, { modules: WRITER });
  await click($('[data-person="s2"] [data-action="hand-over"]'));
  await settle();
  const d = $('[data-dialog="hand-over"]');
  const qty = [...d.querySelectorAll('[data-field="hand-qty"]')];
  assert.deepEqual(qty.map((q) => q.value), ['4', '1']);
  await type(qty[0], '5');
  await submit(d);
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.handout.problems.qty('Notebook', 4));
  await type(qty[0], '2');
  await click(d.querySelector('[data-action="collector-guardian"]'));
  await submit(d);
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.handout.problems.guardian);
  await type(d.querySelector('[data-field="guardian"]'), 'g1');
  await submit(d);
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, said, 'the API says why, in its words');
  await submit(d);
  assert.equal(kits.calls.handOut.length, 2);
  const [[kitId, first], [, second]] = kits.calls.handOut;
  assert.equal(kitId, 'k1');
  assert.deepEqual({ ...first, handedOn: undefined }, {
    holder: { kind: 'student', id: 's2' }, lines: [{ kitLineId: 'l1', qty: 2 }, { kitLineId: 'l2', qty: 1 }],
    collectedBy: 'guardian', guardianId: 'g1', handedOn: undefined, idempotencyKey: first.idempotencyKey,
  });
  assert.match(first.handedOn, /^\d{4}-\d{2}-\d{2}$/, 'today by default');
  assert.equal(second.idempotencyKey, first.idempotencyKey, 'a retry is the same hand-over');
  assert.equal($('[data-dialog="hand-over"]'), null);
  assert.equal($('[data-part="handout-notice"]').textContent, t.handout.handDialog.done(2, 'Rohan Mehta'));

  await click($('[data-person="s2"] [data-action="hand-over"]'));
  await settle();
  await submit($('[data-dialog="hand-over"]'));
  assert.notEqual(kits.calls.handOut[2][1].idempotencyKey, first.idempotencyKey, 'a new opening is a new hand-over');
  assert.equal(kits.calls.handOut[2][1].collectedBy, 'self');
  await unmount();
});

test('Hand over without access to the parents: says so, and a typed name with part of the kit and partial', async () => {
  const kits = fakeKits({ guardians: new InventoryError(403) });
  const { $, unmount } = await open(kits, { modules: WRITER });
  await click($('[data-person="s2"] [data-action="hand-over"]'));
  await settle();
  const d = $('[data-dialog="hand-over"]');
  assert.equal(d.querySelector('[data-part="no-guardians"]').textContent, t.handout.handDialog.guardiansDenied);
  assert.equal(d.querySelector('[data-action="collector-guardian"]').disabled, true);
  await click(d.querySelectorAll('[data-field="hand-tick"]')[1]);
  await click(d.querySelector('[data-action="collector-other"]'));
  await submit(d);
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.handout.problems.name);
  await type(d.querySelector('[data-field="collector-name"]'), 'Ravi, the uncle');
  await click(d.querySelector('[data-field="partial"]'));
  await submit(d);
  const body = kits.calls.handOut[0][1];
  assert.deepEqual(body.lines, [{ kitLineId: 'l1', qty: 4 }]);
  assert.equal(body.collectedBy, 'other');
  assert.equal(body.collectedByName, 'Ravi, the uncle');
  assert.equal(body.partial, true);
  assert.equal(body.guardianId, undefined);
  await unmount();
});

test('a staff kit lists staff directly, offers no section, no parent and no hand-to-all', async () => {
  const kits = fakeKits();
  const { $, unmount } = await open(kits, { modules: WRITER, kitId: 'k4' });
  assert.deepEqual(kits.calls.sheet[0], ['k4', undefined]);
  assert.equal($('[data-filter="handout-section"]'), null);
  assert.equal($('[data-action="hand-to-all"]'), null);
  await click($('[data-person="f1"] [data-action="hand-over"]'));
  await settle();
  const d = $('[data-dialog="hand-over"]');
  assert.equal(d.querySelector('[data-action="collector-guardian"]'), null);
  assert.equal(kits.calls.guardians.length, 0);
  await submit(d);
  assert.deepEqual(kits.calls.handOut[0][1].holder, { kind: 'staff', id: 'f1' });
  await unmount();
});

test('Hand to everyone pending: one item to the section, a result for each pupil, then the sheet is read again', async () => {
  const kits = fakeKits();
  const { $, unmount } = await open(kits, { modules: WRITER });
  await click($('[data-line-head="l1"] [data-action="hand-to-all"]'));
  const d = $('[data-dialog="hand-to-all"]');
  await click(d.querySelector('[data-action="collector-other"]'));
  await submit(d);
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.handout.problems.name);
  await type(d.querySelector('[data-field="collector-name"]'), 'Mrs Iyer, class teacher');
  await submit(d);
  const [kitId, body] = kits.calls.bulk[0];
  assert.equal(kitId, 'k1');
  assert.deepEqual({ ...body, handedOn: 'x', idempotencyKey: 'x' }, {
    sectionId: 's10a', lines: [{ kitLineId: 'l1' }], collectedBy: 'other', collectedByName: 'Mrs Iyer, class teacher', handedOn: 'x', idempotencyKey: 'x',
  });
  assert.equal(d.querySelector('[data-part="bulk-summary"]').textContent, t.handout.bulkDialog.summary(1, 1, 1));
  assert.deepEqual([...d.querySelectorAll('[data-bulk-person]')].map((li) => [li.dataset.bulkPerson, li.dataset.status]), [['s1', 'already_had'], ['s2', 'done'], ['s3', 'short']]);
  assert.equal(d.querySelector('[data-action="dialog-save"]'), null, 'it ran once; only Close is left');
  const reads = kits.calls.sheet.length;
  await click(d.querySelector('[data-action="dialog-cancel"]'));
  await settle();
  assert.equal($('[data-dialog="hand-to-all"]'), null);
  assert.equal(kits.calls.sheet.length, reads + 1);
  assert.equal($('[data-part="handout-notice"]').textContent, t.handout.bulkDialog.summary(1, 1, 1));
  await unmount();
});

test('Received: the list with who collected it, an undone one marked, and undo asks why', async () => {
  const kits = fakeKits();
  const { $, unmount } = await open(kits, { modules: WRITER });
  await click($('[data-person="s2"] [data-action="received"]'));
  await settle();
  const d = $('[data-dialog="received"]');
  assert.deepEqual(kits.calls.handouts[0], { kind: 'student', id: 's2' });
  assert.match(d.querySelector('[data-handout="h1"]').textContent, /Anita Mehta \(Mother\)/);
  assert.equal(d.querySelector('[data-handout="h0"]').dataset.state, 'undone');
  assert.match(d.querySelector('[data-handout="h0"]').textContent, /Wrong pupil/);
  assert.equal(d.querySelector('[data-handout="h0"] [data-action="undo-handout"]'), null);
  await click(d.querySelector('[data-handout="h1"] [data-action="undo-handout"]'));
  const u = $('[data-dialog="undo-handout"]');
  await submit(u);
  assert.equal(u.querySelector('[data-part="dialog-error"]').textContent, t.handout.problems.reason);
  await type(u.querySelector('[data-field="reason"]'), 'Handed to the wrong pupil');
  await submit(u);
  assert.deepEqual(kits.calls.undo[0], ['h1', 'Handed to the wrong pupil']);
  assert.equal($('[data-dialog="undo-handout"]'), null);
  assert.equal($('[data-part="handout-notice"]').textContent, t.handout.receivedDialog.undoneDone('Notebook'));
  await unmount();
});

test('Print checklist prints a sheet of names, lines, tick boxes and a signature column; pending downloads as CSV', async () => {
  let printed = 0;
  window.print = () => void printed++;
  const blobs = [];
  URL.createObjectURL = (blob) => (blobs.push(blob), 'blob:x');
  URL.revokeObjectURL = () => undefined;
  const kits = fakeKits();
  const { $, unmount } = await open(kits, { modules: READER });
  const sheet = $('[data-print="kit-checklist"]');
  assert.match(sheet.querySelector('style').textContent, /@media print/);
  assert.equal(sheet.querySelectorAll('[data-print-row]').length, 3);
  assert.match(sheet.querySelector('thead').textContent, /Notebook × 6.*Maths textbook × 1.*Signature/);
  assert.equal(sheet.querySelectorAll('[data-print-row]')[1].querySelectorAll('[data-part="tick-box"]').length, 2);
  assert.equal(sheet.querySelectorAll('[data-print-row]')[2].querySelectorAll('[data-part="tick-box"]').length, 0, 'what was received is already ticked');
  await click($('[data-action="print-checklist"]'));
  assert.equal(printed, 1);

  await click($('[data-action="pending-csv"]'));
  await settle();
  assert.deepEqual(kits.calls.pending[0], ['k1', 's10a']);
  assert.equal(blobs.length, 1);
  const csv = await blobs[0].text();
  assert.match(csv, /Name,Class or number,Section,Item,Pending\r\nRohan Mehta,Grade 10 A,A,Notebook,4/);
  await unmount();
});

test('Items held on a pupil profile: what was received, undone ones left out; a 403 is one quiet line', async () => {
  const render = async (source) => {
    const container = window.document.createElement('div');
    window.document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(h(LanguageProvider, { locale: 'en', setLocale: noop }, h(ItemsHeld, { source, studentId: 's2' }))));
    await settle();
    return { container, done: () => act(async () => root.unmount()) };
  };
  const ok = await render(fakeKits());
  assert.equal(ok.container.querySelectorAll('[data-held]').length, 1);
  assert.match(ok.container.textContent, /Notebook × 2 piece/);
  await ok.done();
  const denied = await render(fakeKits({ handouts: new InventoryError(403) }));
  assert.equal(denied.container.querySelector('[data-section="items-held"]').dataset.state, 'denied');
  assert.match(denied.container.textContent, new RegExp(t.handout.held.denied));
  await denied.done();
  // On the profile's Kit & library tab since S4-WEB-94, fed the route's kit source.
  const tabs = readFileSync(join(HERE, '..', 'src', 'students', 'profile', 'ProfileTabs.tsx'), 'utf8');
  assert.match(tabs, /<ItemsHeld source=\{kits\} studentId=\{studentId\} \/>/);
  const routes = readFileSync(join(HERE, '..', 'src', 'app', 'routes.tsx'), 'utf8');
  assert.match(routes, /kits=\{inlineKitSource\}/);
});

// ------------------------------------------------------------ language

test('Hindi: the sheet is in Hindi and every key has both', async () => {
  const { text, unmount } = await open(fakeKits(), { modules: WRITER, locale: 'hi' });
  const hi = stringsFor('hi').handout;
  assert.match(text(), new RegExp(hi.handOver));
  assert.match(text(), new RegExp(hi.outOfStock));
  await unmount();
  const walk = (en, other, path) => {
    for (const [k, v] of Object.entries(en)) {
      assert.equal(typeof other[k], typeof v, `${path}.${k}`);
      if (v && typeof v === 'object') walk(v, other[k], `${path}.${k}`);
    }
  };
  walk(t.handout, hi, 'handout');
});

test('the hand-out files carry no role names, no hand-rolled transitions, and no PDF library', () => {
  for (const file of ['KitHandout.tsx', 'HandoutDialogs.tsx', 'ItemsHeld.tsx']) {
    const src = readFileSync(join(HERE, '..', 'src', 'inventory', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/role\s*===|roles\.(includes|some)|\.roles\[/.test(src), file);
    assert.ok(!/transition-|animate-|@keyframes/.test(src), file);
    assert.ok(!/jspdf|pdfmake|react-pdf/i.test(src), file);
  }
});
