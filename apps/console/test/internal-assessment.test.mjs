import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Internal assessment (S4-WEB-105): the console's half of S4-API-108, under
 * ADR-0034.
 *
 * Held here: the routes and bodies the source sends; the pure arithmetic
 * (what a cell shows, the inputs it came from, which rows are sent, drafts
 * surviving a dialog); the five screen states, with the 404 "no scheme" state
 * linking to the scheme settings; calculated cells with their inputs on
 * focus, a changed-since marker and an override's reason; the confirm and
 * override dialog bodies (an override needs a reason); manual cells typed like
 * mark entry and saved in one PUT; confirm all; publish disabled while marks
 * are to be kept or unsaved; recall with a reason; R read-only and W writing;
 * offline disabling the writes; and Hindi.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/exams/internal', pretendToBeVisual: true });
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
window.HTMLElement.prototype.scrollIntoView ??= () => {};
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { InternalAssessmentScreen, internalStatus } = await import('../dist-test/exams/InternalAssessmentScreen.js');
const { apiInternalSource } = await import('../dist-test/exams/internal.source.js');
const { AssessmentError } = await import('../dist-test/exams/assessment.source.js');
const { baselineOf, countsOf, entriesOf, figureOf, inputsLine, mergeDrafts, toConfirm, typed } = await import('../dist-test/exams/internal.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en').internal;
const noop = () => undefined;

// ------------------------------------------------------------------ data

const STRUCTURE = {
  academicYear: '2026-27',
  years: ['2026-27'],
  terms: [
    { id: 't1', name: 'Term 1', ordinal: 1, branchId: 'b1', academicYear: '2026-27', startsOn: null, endsOn: null },
    { id: 't2', name: 'Term 2', ordinal: 2, branchId: 'b1', academicYear: '2026-27', startsOn: null, endsOn: null },
  ],
  classes: [
    { id: 'c9', name: 'Grade 9', ordinal: 9, branchId: 'b1', sections: [{ id: 's9a', name: 'A' }, { id: 's9b', name: 'B' }] },
    { id: 'c8', name: 'Grade 8', ordinal: 8, branchId: 'b1', sections: [] },
  ],
  subjects: [
    { id: 'sub1', name: 'Maths', classIds: ['c9'] },
    { id: 'sub2', name: 'Science', classIds: ['c9'] },
  ],
};

const COMPONENTS = [
  { id: 'att', label: 'Attendance', kind: 'attendance', maxMarks: 5, rule: 'bands' },
  { id: 'hw', label: 'Notebook', kind: 'homework', maxMarks: 5, rule: 'completion' },
  { id: 'act', label: 'Activity', kind: 'manual', maxMarks: 10, rule: null },
];
const blank = (componentId, over = {}) => ({
  componentId, value: null, source: null, inputs: null, reason: null, enteredBy: null, calculated: null, changedSince: false, ...over,
});
const calc = (value, inputs = null, note = null) => ({ value, inputs, note });
const ATT = { daysPresent: 19, daysMarked: 20, pct: 95 };

const rowsOf = () => [
  {
    studentId: 'st1', studentName: 'Asha Rao', admissionNo: 'A-1', total: 0, complete: false,
    cells: [
      blank('att', { calculated: calc(5, ATT) }),
      blank('hw', { calculated: calc(4, { handedIn: 3, set: 4 }) }),
      blank('act'),
    ],
  },
  {
    studentId: 'st2', studentName: 'Bala Iyer', admissionNo: 'A-2', total: 17, complete: true,
    cells: [
      blank('att', { value: 4, source: 'calculated', inputs: { daysPresent: 17, daysMarked: 20, pct: 85 }, calculated: calc(5, ATT), changedSince: true }),
      blank('hw', { value: 3, source: 'override', reason: 'Medical leave for two weeks in July', calculated: calc(2, { handedIn: 2, set: 4 }) }),
      blank('act', { value: 10, source: 'manual' }),
    ],
  },
  {
    studentId: 'st3', studentName: 'Chitra Nair', admissionNo: 'A-3', total: 0, complete: false,
    cells: [
      blank('att', { calculated: calc(null, null, 'No attendance was taken for this child in the term.') }),
      blank('hw', { calculated: calc(null, null, 'No homework fell due in the term.') }),
      blank('act', { value: 6, source: 'manual' }),
    ],
  },
];

const sheetOf = (rows = rowsOf(), over = {}) => ({
  sheetId: 'sh1', status: 'entering', schemeId: 'sch1', sectionId: 's9a', sectionName: 'Grade 9-A', subjectId: 'sub1', subjectName: 'Maths',
  termId: 't1', termName: 'Term 1', from: '2026-04-01', to: '2026-09-30', fromExams: ['Term exam'], publishedBy: null, publishedAt: null,
  reopenedBy: null, reopenReason: null, reopenCount: 0, writable: true, components: COMPONENTS, rows, ...over,
});

/** A source that keeps the sheet in memory, so what the screen sees after a call is what the API would return. */
function fakeSource(over = {}) {
  const calls = { structure: [], sheet: [], save: [], confirmAll: [], publish: [], recall: [] };
  let state = over.sheet ?? sheetOf();
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  const rekeep = () => {
    state = {
      ...state,
      rows: state.rows.map((r) => {
        const kept = r.cells.map((c) => c.value);
        return { ...r, total: kept.reduce((s, v) => s + (v ?? 0), 0), complete: kept.every((v) => v !== null) };
      }),
    };
    return state;
  };
  const edit = (studentId, componentId, change) => {
    state = {
      ...state,
      rows: state.rows.map((r) => (r.studentId !== studentId ? r : { ...r, cells: r.cells.map((c) => (c.componentId === componentId ? { ...c, ...change } : c)) })),
    };
  };
  return {
    calls,
    async structure(y, b) {
      calls.structure.push([y, b]);
      fail('structure');
      return over.structure ?? STRUCTURE;
    },
    async sheet(q) {
      calls.sheet.push(q);
      fail('sheet');
      if (typeof over.sheetFor === 'function') return over.sheetFor(q);
      return state;
    },
    async save(q, entries) {
      calls.save.push([q, entries]);
      fail('save');
      for (const e of entries) {
        const cell = state.rows.find((r) => r.studentId === e.studentId).cells.find((c) => c.componentId === e.componentId);
        if (e.action === 'confirm') edit(e.studentId, e.componentId, { value: cell.calculated.value, source: 'calculated', inputs: cell.calculated.inputs });
        if (e.action === 'override') edit(e.studentId, e.componentId, { value: e.value, source: 'override', reason: e.reason });
        if (e.action === 'enter') edit(e.studentId, e.componentId, { value: e.value, source: 'manual' });
        if (e.action === 'clear') edit(e.studentId, e.componentId, { value: null, source: null, reason: null, inputs: null });
      }
      return rekeep();
    },
    async confirmAll(q) {
      calls.confirmAll.push(q);
      fail('confirmAll');
      state = {
        ...state,
        rows: state.rows.map((r) => ({
          ...r,
          cells: r.cells.map((c) => (c.value === null && c.calculated?.value != null && c.componentId !== 'act'
            ? { ...c, value: c.calculated.value, source: 'calculated', inputs: c.calculated.inputs }
            : c)),
        })),
      };
      return rekeep();
    },
    async publish(q) {
      calls.publish.push(q);
      fail('publish');
      state = { ...state, status: 'published', publishedBy: 'Ms Rao', publishedAt: '2026-11-15T08:30:00.000Z' };
      return state;
    },
    async recall(q, reason) {
      calls.recall.push([q, reason]);
      fail('recall');
      state = { ...state, status: 'entering', publishedBy: null, publishedAt: null, reopenedBy: 'Ms Rao', reopenReason: reason, reopenCount: 1 };
      return state;
    },
  };
}

/** A sheet whose every mark is kept, so it can be published. */
const FULL = () =>
  sheetOf(rowsOf().map((r) => ({
    ...r, complete: true, total: 12,
    cells: r.cells.map((c) => (c.value === null ? { ...c, value: c.calculated?.value ?? 5, source: c.componentId === 'act' ? 'manual' : 'calculated' } : c)),
  })));

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

async function mount(source, { modules, locale = 'en', section, subject, term } = {}) {
  window.document.body.innerHTML = '';
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(InternalAssessmentScreen, { source, initialSection: section, initialSubject: subject, initialTerm: term }));
  const tree = h(TenantProvider, { value: tenant() }, modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen);
  await act(async () => root.render(tree));
  await settle();
  const $ = (sel) => window.document.querySelector(sel);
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
    el.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
}

const READER = [{ key: 'exams_grading', level: 'R' }];
const TEACHER = [{ key: 'exams_grading', level: 'W' }];
const row = (m, id) => m.$(`[data-student="${id}"]`);
const calcBtn = (m, id, component) => row(m, id).querySelector(`[data-action="open-cell"][data-component="${component}"]`);
const manualBox = (m, id) => row(m, id).querySelector('[data-field="manual"]');
const button = (m, action) => m.$(`[data-part="sheet-bar"] [data-action="${action}"]`) ?? m.$(`[data-action="${action}"]`);
const Q = { sectionId: 's9a', subjectId: 'sub1', termId: 't1' };

// ------------------------------------------------------------- pure bits

test('what a cell shows: the kept mark, the figure worked out now, or that it cannot be', () => {
  const [a, b, c] = rowsOf();
  assert.deepEqual(figureOf(a.cells[0]), { kind: 'proposed', value: 5 });
  assert.deepEqual(figureOf(b.cells[0]), { kind: 'kept', value: 4, overridden: false });
  assert.deepEqual(figureOf(b.cells[1]), { kind: 'kept', value: 3, overridden: true });
  assert.deepEqual(figureOf(c.cells[0]), { kind: 'cannot' });
  assert.deepEqual(figureOf(undefined), { kind: 'cannot' });
});

test('the inputs line says what the figure came from, from the frozen inputs of a kept mark or the working of a proposed one', () => {
  const [a, b, c] = rowsOf();
  assert.equal(inputsLine(t, a.cells[0]), '19 of 20 days (95%)');
  assert.equal(inputsLine(t, a.cells[1]), '3 of 4 handed in');
  assert.equal(inputsLine(t, b.cells[0]), '17 of 20 days (85%)', 'a kept mark shows what it was frozen with, not today’s figure');
  assert.equal(inputsLine(t, c.cells[0]), 'No attendance was taken for this child in the term.');
  assert.equal(inputsLine(t, blank('x', { calculated: calc(60, { scored: 5, averagePct: 72 }) })), 'average 72% over 5 scored');
  assert.equal(inputsLine(t, blank('x', { inputs: { note: 'Nothing to count' } })), 'Nothing to count');
  assert.equal(inputsLine(t, undefined), '');
});

test('only changed manual cells are sent: a typed one enters, a blanked one clears, and a read-only sheet sends nothing', () => {
  const sheet = sheetOf();
  assert.deepEqual(entriesOf(sheet, baselineOf(sheet)), []);
  const drafts = { ...baselineOf(sheet), 'st1:act': '7.5', 'st2:act': '', 'st3:act': '6' };
  assert.deepEqual(entriesOf(sheet, drafts), [
    { studentId: 'st1', componentId: 'act', action: 'enter', value: 7.5 },
    { studentId: 'st2', componentId: 'act', action: 'clear' },
  ]);
  assert.deepEqual(entriesOf({ ...sheet, writable: false }, drafts), []);
});

test('a typed, unsaved mark survives a new sheet arriving from a dialog; a saved one does not', () => {
  const before = sheetOf();
  const typedDrafts = { ...baselineOf(before), 'st1:act': '9' };
  const after = sheetOf(rowsOf().map((r) => (r.studentId === 'st2' ? { ...r, cells: r.cells.map((c) => (c.componentId === 'act' ? { ...c, value: 8 } : c)) } : r)));
  const merged = mergeDrafts(before, typedDrafts, after);
  assert.equal(merged['st1:act'], '9', 'typed and unsaved: kept');
  assert.equal(merged['st2:act'], '8', 'not typed: takes the saved mark');
  assert.equal(mergeDrafts(null, typedDrafts, after)['st1:act'], '', 'a fresh read drops drafts');
});

test('typing: above the maximum or not a number is refused, decimals up to two are kept; counts and the confirm-all tally', () => {
  assert.deepEqual(typed('', 10), { ok: true, text: '' });
  assert.deepEqual(typed('9.5', 10), { ok: true, text: '9.5' });
  assert.deepEqual(typed('11', 10), { ok: false, reason: 'over' });
  assert.deepEqual(typed('1x', 10), { ok: false, reason: 'format' });
  assert.deepEqual(typed('1.234', 10), { ok: false, reason: 'format' });
  assert.deepEqual(countsOf(rowsOf()), { complete: 1, incomplete: 2 });
  assert.equal(toConfirm(sheetOf()), 2, 'Asha’s two figures; Bala’s are kept and Chitra’s cannot be worked out');
});

// ------------------------------------------------------------- the source

test('the API source asks the internal assessment routes with the right bodies', async () => {
  const seen = [];
  const reply = (status, body) => ({ data: status < 300 ? body : undefined, error: status < 300 ? undefined : body, response: { ok: status < 300, status } });
  let next = reply(200, sheetOf());
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
    PUT: async (...a) => (seen.push(['PUT', ...a]), next),
  };
  const source = apiInternalSource(client);
  await source.sheet(Q);
  assert.deepEqual([seen[0][0], seen[0][1], seen[0][2].params.query], ['GET', '/v1/internal-assessment', Q]);
  const entries = [{ studentId: 'st1', componentId: 'att', action: 'override', value: 3, reason: 'Medical leave' }];
  await source.save(Q, entries);
  assert.deepEqual([seen[1][0], seen[1][1], seen[1][2].body], ['PUT', '/v1/internal-assessment', { ...Q, entries }]);
  await source.confirmAll(Q);
  assert.deepEqual([seen[2][0], seen[2][1], seen[2][2].body], ['POST', '/v1/internal-assessment/confirm-all', Q]);
  await source.publish(Q);
  assert.deepEqual([seen[3][0], seen[3][1], seen[3][2].body], ['POST', '/v1/internal-assessment/publish', Q]);
  await source.recall(Q, 'Homework entered late');
  assert.deepEqual([seen[4][0], seen[4][1], seen[4][2].body], ['POST', '/v1/internal-assessment/recall', { ...Q, reason: 'Homework entered late' }]);
  for (const [, path] of seen) assert.ok(!/submit|sign-off|reopen|approve/.test(path), path);

  next = reply(404, { message: 'Grade 9 has no assessment scheme for Term 1.' });
  await assert.rejects(source.sheet(Q), (e) => e instanceof AssessmentError && e.status === 404 && e.said === 'Grade 9 has no assessment scheme for Term 1.');
  next = reply(422, { message: ['Asha Rao still has marks to keep'] });
  await assert.rejects(source.publish(Q), (e) => e.status === 422 && e.said === 'Asha Rao still has marks to keep');
  const down = apiInternalSource({ GET: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down.sheet(Q), (e) => e instanceof AssessmentError && e.status === 0);
});

// ----------------------------------------------------------- five states

test('internalStatus: loading, empty (terms, sections, subjects), no scheme, error, offline, no permission, ready', () => {
  const base = {
    t, structure: STRUCTURE, termCount: 2, sectionCount: 1, subjectCount: 2, sheet: sheetOf(), failure: null, offline: false, roles: ['teacher'],
    onPlanner: noop, onSchemes: noop, onRetry: noop,
  };
  assert.equal(internalStatus(base).kind, 'ready');
  assert.equal(internalStatus({ ...base, structure: null }).kind, 'loading');
  assert.equal(internalStatus({ ...base, sheet: null }).kind, 'loading');
  assert.equal(internalStatus({ ...base, termCount: 0 }).action, t.backToPlanner);
  assert.equal(internalStatus({ ...base, sectionCount: 0 }).what, t.noSections);
  assert.equal(internalStatus({ ...base, subjectCount: 0 }).what, t.noSubjects);
  const none = internalStatus({ ...base, failure: { status: 404, said: 'Grade 9 has no scheme for Term 1.' } });
  assert.deepEqual([none.kind, none.what, none.action], ['empty', 'Grade 9 has no scheme for Term 1.', t.openSchemes]);
  assert.equal(internalStatus({ ...base, failure: { status: 403, said: '' } }).kind, 'noPermission');
  assert.equal(internalStatus({ ...base, failure: { status: 500, said: '' } }).what, t.failed);
  assert.equal(internalStatus({ ...base, failure: { status: 0, said: '' }, offline: true }).what, t.offline);
});

test('loading draws skeleton rows, then the grid lands with the section, subject and term on top', async () => {
  let release;
  const base = fakeSource();
  const source = { ...base, sheet: (q) => (base.calls.sheet.push(q), new Promise((r) => (release = r))) };
  const m = await mount(source, { modules: TEACHER });
  assert.ok(m.$('[data-part="internal-skeleton"]'));
  await act(async () => release(sheetOf()));
  await settle();
  assert.equal(m.$('[data-part="internal-skeleton"]'), null);
  assert.equal(m.$('[data-part="internal-context"]').textContent, 'Grade 9-A · Maths · Term 1');
  assert.deepEqual(base.calls.sheet, [Q], 'opens on the first section, subject and term');
  assert.deepEqual(m.$$('[data-student]').map((r) => r.dataset.student), ['st1', 'st2', 'st3']);
  assert.deepEqual(m.$$('[data-column]').map((c) => c.dataset.column), ['att', 'hw', 'act']);
  assert.match(m.$('[data-part="from-exams"]').textContent, /Term exam comes from exam marks and is not entered here/);
  assert.match(m.$('[data-part="sheet-window"]').textContent, /Counted from/);
  await m.unmount();
});

test('the search opens it on a section, subject and term; the pickers read another sheet', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: TEACHER, section: 's9b', subject: 'sub2', term: 't2' });
  assert.deepEqual(source.calls.sheet[0], { sectionId: 's9b', subjectId: 'sub2', termId: 't2' });
  await type(m.$('[data-filter="internal-subject"]'), 'sub1');
  await settle();
  assert.deepEqual(source.calls.sheet.at(-1), { sectionId: 's9b', subjectId: 'sub1', termId: 't2' });
  await type(m.$('[data-filter="internal-section"]'), 's9a');
  await settle();
  assert.deepEqual(source.calls.sheet.at(-1), { sectionId: 's9a', subjectId: 'sub1', termId: 't2' });
  await m.unmount();
});

test('a class with no scheme for the term is the 404 state: the API sentence and a way to the scheme settings', async () => {
  const said = 'Grade 9 has no assessment scheme for Term 1.';
  const m = await mount(fakeSource({ sheet: undefined, sheetFor: () => { throw new AssessmentError(404, said); } }), { modules: TEACHER });
  assert.equal(m.$('[data-student]'), null);
  assert.match(m.text(), new RegExp(said));
  assert.ok([...m.container.querySelectorAll('button, a')].some((b) => b.textContent === t.openSchemes), 'links to the scheme settings');
  assert.ok(m.$('[data-action="open-schemes"]'), 'and the header carries the link too');
  await m.unmount();
});

test('error retries; a 403 is the no-permission state', async () => {
  const bad = fakeSource();
  let n = 0;
  const first = bad.sheet.bind(bad);
  bad.sheet = async (q) => { if (n++ === 0) throw new AssessmentError(500); return first(q); };
  const e = await mount(bad, { modules: TEACHER });
  assert.match(e.text(), new RegExp(t.failed));
  await click([...window.document.querySelectorAll('button')].find((b) => /try again/i.test(b.textContent)));
  await settle();
  assert.ok(e.$('[data-student="st1"]'));
  await e.unmount();

  const denied = await mount(fakeSource({ sheetFor: () => { throw new AssessmentError(403); } }), { modules: TEACHER });
  assert.equal(denied.$('[data-student]'), null);
  assert.match(denied.text(), /exams grading/);
  await denied.unmount();
});

// -------------------------------------------------------------- the cells

test('calculated cells show the kept mark or the proposed figure, with their inputs, a changed-since marker and an override’s reason', async () => {
  const m = await mount(fakeSource(), { modules: TEACHER });
  const proposed = calcBtn(m, 'st1', 'att');
  assert.equal(proposed.dataset.figure, 'proposed');
  assert.equal(proposed.querySelector('[data-part="cell-proposed"]').textContent, '5');
  assert.match(proposed.textContent, /proposed/);
  assert.equal(row(m, 'st1').querySelector('[data-cell="att"] [data-part="cell-inputs"]').textContent, '19 of 20 days (95%)');
  assert.equal(row(m, 'st1').querySelector('[data-cell="hw"] [data-part="cell-inputs"]').textContent, '3 of 4 handed in');
  assert.equal(proposed.title, '19 of 20 days (95%)', 'also on hover');

  const kept = calcBtn(m, 'st2', 'att');
  assert.equal(kept.dataset.figure, 'kept');
  assert.equal(kept.querySelector('[data-part="cell-value"]').textContent, '4');
  assert.ok(kept.querySelector('[data-part="changed-since"]'), 'the register changed after it was kept');
  assert.equal(calcBtn(m, 'st1', 'att').querySelector('[data-part="changed-since"]'), null);
  const overridden = row(m, 'st2').querySelector('[data-cell="hw"]');
  assert.ok(overridden.querySelector('[data-part="cell-override"]'));
  assert.equal(overridden.querySelector('[data-part="cell-reason"]').textContent, 'Medical leave for two weeks in July');
  assert.equal(calcBtn(m, 'st3', 'att').dataset.figure, 'cannot');
  assert.equal(row(m, 'st2').querySelector('[data-part="row-total"]').textContent.startsWith('17'), true);
  assert.ok(row(m, 'st2').querySelector('[data-part="row-complete"]'));
  assert.ok(row(m, 'st1').querySelector('[data-part="row-incomplete"]'));
  await m.unmount();
});

test('clicking a calculated cell opens a dialog; Confirm sends one confirm entry and the cell becomes kept', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: TEACHER });
  await click(calcBtn(m, 'st1', 'att'));
  const d = m.$('[data-dialog="internal-cell"]');
  assert.ok(d, 'a small dialog');
  assert.equal(d.querySelector('[data-part="cell-calculated"]').textContent, '5 / 5');
  assert.equal(d.querySelector('[data-part="cell-inputs"]').textContent, '19 of 20 days (95%)');
  assert.equal(d.querySelector('[data-part="cell-kept"]').textContent, t.cellDialog.nothingKept);
  assert.equal(d.querySelector('[data-action="cell-clear"]'), null, 'nothing kept, nothing to clear');
  await click(d.querySelector('[data-action="cell-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.save, [[Q, [{ studentId: 'st1', componentId: 'att', action: 'confirm' }]]]);
  assert.equal(m.$('[data-dialog="internal-cell"]'), null);
  assert.equal(calcBtn(m, 'st1', 'att').dataset.figure, 'kept');
  await m.unmount();
});

test('Override needs a value and a reason, then sends both; the reason shows on the cell', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: TEACHER });
  await click(calcBtn(m, 'st1', 'att'));
  const d = m.$('[data-dialog="internal-cell"]');
  await click(d.querySelector('[data-action="cell-override"]'));
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.cellDialog.valueNeeded);
  await type(d.querySelector('[data-field="override-value"]'), '9');
  assert.equal(d.querySelector('[data-field="override-value"]').value, '', 'above the maximum of 5 is refused');
  await type(d.querySelector('[data-field="override-value"]'), '3');
  await click(d.querySelector('[data-action="cell-override"]'));
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.cellDialog.reasonNeeded);
  assert.deepEqual(source.calls.save, [], 'nothing sent without a reason');
  await type(d.querySelector('[data-field="override-reason"]'), '  Medical leave for two weeks in July  ');
  await click(d.querySelector('[data-action="cell-override"]'));
  await settle();
  assert.deepEqual(source.calls.save, [[Q, [{ studentId: 'st1', componentId: 'att', action: 'override', value: 3, reason: 'Medical leave for two weeks in July' }]]]);
  assert.equal(m.$('[data-dialog="internal-cell"]'), null);
  assert.equal(row(m, 'st1').querySelector('[data-cell="att"] [data-part="cell-reason"]').textContent, 'Medical leave for two weeks in July');
  await m.unmount();
});

test('Clear is offered on a kept mark and sends a clear entry; the API refusal is said in the dialog', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: TEACHER });
  await click(calcBtn(m, 'st2', 'att'));
  const d = m.$('[data-dialog="internal-cell"]');
  assert.equal(d.querySelector('[data-part="cell-kept"]').textContent, '4 / 5');
  await click(d.querySelector('[data-action="cell-clear"]'));
  await settle();
  assert.deepEqual(source.calls.save[0][1], [{ studentId: 'st2', componentId: 'att', action: 'clear' }]);
  assert.equal(calcBtn(m, 'st2', 'att').dataset.figure, 'proposed', 'cleared: the working figure is proposed again');
  await m.unmount();

  const said = 'Overriding Attendance needs a reason.';
  const refused = await mount(fakeSource({ save: new AssessmentError(422, said) }), { modules: TEACHER });
  await click(calcBtn(refused, 'st1', 'att'));
  await click(refused.$('[data-dialog="internal-cell"] [data-action="cell-confirm"]'));
  await settle();
  assert.equal(refused.$('[data-dialog="internal-cell"] [data-part="dialog-error"]').textContent, said);
  await refused.unmount();
});

// ------------------------------------------------------------ manual cells

test('manual cells are typed like mark entry: the maximum is enforced, Enter moves down, and Save sends the changes in one PUT', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: TEACHER });
  assert.ok(button(m, 'save-marks').disabled, 'nothing changed yet');
  const first = manualBox(m, 'st1');
  await type(first, '7.5');
  assert.equal(first.value, '7.5');
  await type(first, '11');
  assert.equal(manualBox(m, 'st1').value, '7.5', 'refused, not accepted');
  assert.equal(row(m, 'st1').querySelector('[data-part="manual-refused"]').textContent, t.overMax(10));
  await type(first, '7x');
  assert.equal(row(m, 'st1').querySelector('[data-part="manual-refused"]').textContent, t.notNumber);
  await type(first, '8');
  assert.equal(row(m, 'st1').querySelector('[data-part="manual-refused"]'), null);
  first.focus();
  await act(async () => void first.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  assert.equal(window.document.activeElement, manualBox(m, 'st2'));
  await type(manualBox(m, 'st3'), '');
  assert.equal(row(m, 'st1').dataset.unsaved, 'true');
  assert.equal(row(m, 'st2').dataset.unsaved, 'false');
  assert.equal(m.$('[data-part="unsaved-count"]').textContent, t.unsavedCount(2));
  await click(button(m, 'save-marks'));
  await settle();
  assert.deepEqual(source.calls.save, [[Q, [
    { studentId: 'st1', componentId: 'act', action: 'enter', value: 8 },
    { studentId: 'st3', componentId: 'act', action: 'clear' },
  ]]]);
  assert.equal(row(m, 'st1').dataset.unsaved, 'false');
  assert.equal(m.$('[data-part="internal-notice"]').textContent, t.saved(2));
  await m.unmount();
});

test('a refused save says the API sentence and keeps the typed marks; a typed mark survives a confirm made in a dialog', async () => {
  const source = fakeSource({ save: new AssessmentError(422, 'A Activity mark of 99 is more than its 10.') });
  const m = await mount(source, { modules: TEACHER });
  await type(manualBox(m, 'st1'), '4');
  await click(button(m, 'save-marks'));
  await settle();
  assert.equal(m.$('[data-part="internal-problem"]').textContent, 'A Activity mark of 99 is more than its 10.');
  assert.equal(row(m, 'st1').dataset.unsaved, 'true');
  await m.unmount();

  const ok = fakeSource();
  const n = await mount(ok, { modules: TEACHER });
  await type(manualBox(n, 'st1'), '4');
  await click(calcBtn(n, 'st1', 'hw'));
  await click(n.$('[data-dialog="internal-cell"] [data-action="cell-confirm"]'));
  await settle();
  assert.equal(manualBox(n, 'st1').value, '4', 'the typed mark is still there');
  assert.equal(row(n, 'st1').dataset.unsaved, 'true');
  await n.unmount();
});

// ------------------------------------------------------------ confirm all

test('Confirm all calculated says how many marks it will keep, posts once, and keeps them', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: TEACHER });
  await click(button(m, 'confirm-all'));
  const d = m.$('[data-dialog="internal-confirm-all"]');
  assert.equal(d.querySelector('[data-part="confirm-all-count"]').textContent, t.confirmAllDialog.count(2));
  await click(d.querySelector('[data-action="confirm-all-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.confirmAll, [Q]);
  assert.equal(m.$('[data-dialog="internal-confirm-all"]'), null);
  assert.equal(m.$('[data-part="internal-notice"]').textContent, t.confirmAllDialog.done(2));
  assert.equal(calcBtn(m, 'st1', 'att').dataset.figure, 'kept');
  assert.ok(button(m, 'confirm-all').disabled, 'nothing left to confirm');
  await m.unmount();
});

test('Confirm all says the API sentence when it refuses (nothing left)', async () => {
  const said = 'Every calculated mark that can be worked out is already kept.';
  const m = await mount(fakeSource({ confirmAll: new AssessmentError(409, said) }), { modules: TEACHER });
  await click(button(m, 'confirm-all'));
  await click(m.$('[data-dialog="internal-confirm-all"] [data-action="confirm-all-confirm"]'));
  await settle();
  assert.equal(m.$('[data-dialog="internal-confirm-all"] [data-part="dialog-error"]').textContent, said);
  await m.unmount();
});

// ---------------------------------------------------------------- publish

test('Publish is blocked while marks are still to be kept, with the counts, and nothing is called', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: TEACHER });
  await click(button(m, 'publish-marks'));
  const d = m.$('[data-dialog="internal-publish"]');
  assert.ok(d);
  assert.equal(d.querySelector('[data-count="complete"]').textContent, t.publishDialog.complete(1));
  assert.equal(d.querySelector('[data-count="incomplete"]').textContent, t.publishDialog.incomplete(2));
  assert.ok(d.querySelector('[data-part="publish-blocked"]'));
  assert.ok(d.querySelector('[data-action="publish-confirm"]').disabled);
  await click(d.querySelector('[data-action="publish-confirm"]'));
  assert.deepEqual(source.calls.publish, []);
  await m.unmount();
});

test('Publish is blocked while manual marks are unsaved, then publishes once and the sheet turns read-only', async () => {
  const source = fakeSource({ sheet: FULL() });
  const m = await mount(source, { modules: TEACHER });
  await type(manualBox(m, 'st1'), '2');
  await click(button(m, 'publish-marks'));
  let d = m.$('[data-dialog="internal-publish"]');
  assert.ok(d.querySelector('[data-part="publish-unsaved"]'));
  assert.ok(d.querySelector('[data-action="publish-confirm"]').disabled);
  await click(d.querySelector('[data-action="publish-cancel"]'));
  await click(button(m, 'save-marks'));
  await settle();
  await click(button(m, 'publish-marks'));
  d = m.$('[data-dialog="internal-publish"]');
  assert.equal(d.querySelector('[data-count="incomplete"]').textContent, t.publishDialog.incomplete(0));
  assert.equal(d.querySelector('[data-action="publish-confirm"]').disabled, false);
  await click(d.querySelector('[data-action="publish-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.publish, [Q]);
  assert.equal(m.$('[data-dialog="internal-publish"]'), null);
  assert.match(m.$('[data-part="published-banner"]').textContent, /Published by Ms Rao on 15 Nov 2026/);
  assert.equal(button(m, 'publish-marks'), null);
  assert.equal(button(m, 'save-marks'), null);
  assert.equal(button(m, 'confirm-all'), null);
  for (const el of m.$$('[data-part="internal-grid"] input')) assert.ok(el.disabled, 'read-only');
  await m.unmount();
});

test('the API refusal to publish is shown in the dialog', async () => {
  const said = 'Asha Rao still has marks to keep.';
  const m = await mount(fakeSource({ sheet: FULL(), publish: new AssessmentError(422, said) }), { modules: TEACHER });
  await click(button(m, 'publish-marks'));
  await click(m.$('[data-dialog="internal-publish"] [data-action="publish-confirm"]'));
  await settle();
  assert.equal(m.$('[data-dialog="internal-publish"] [data-part="dialog-error"]').textContent, said);
  await m.unmount();
});

// ----------------------------------------------------------------- recall

test('a published sheet says who published it and when, and Recall to fix needs a reason of three letters', async () => {
  const published = sheetOf(FULL().rows, { status: 'published', publishedBy: 'Ms Rao', publishedAt: '2026-11-15T08:30:00.000Z' });
  const source = fakeSource({ sheet: published });
  const m = await mount(source, { modules: TEACHER });
  assert.match(m.$('[data-part="published-banner"]').textContent, /Published by Ms Rao on 15 Nov 2026/);
  for (const el of m.$$('[data-part="internal-grid"] input')) assert.ok(el.disabled);
  await click(button(m, 'recall-marks'));
  const d = m.$('[data-dialog="internal-recall"]');
  assert.ok(d);
  await type(d.querySelector('[data-field="recall-reason"]'), 'ab');
  await click(d.querySelector('[data-action="recall-confirm"]'));
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.recallDialog.tooShort);
  assert.deepEqual(source.calls.recall, []);
  await type(d.querySelector('[data-field="recall-reason"]'), '  Homework for July was entered late  ');
  await click(d.querySelector('[data-action="recall-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.recall, [[Q, 'Homework for July was entered late']]);
  assert.equal(m.$('[data-dialog="internal-recall"]'), null);
  assert.ok(button(m, 'publish-marks'), 'recalled marks are open for the teacher again');
  assert.match(m.$('[data-part="reopened-note"]').textContent, /Recalled by Ms Rao: Homework for July was entered late/);
  await m.unmount();
});

// ----------------------------------------------------------- the grant

test('R reads the sheet and its inputs but is offered no confirm all, publish, save or recall; the cell dialog has no actions', async () => {
  const r = await mount(fakeSource(), { modules: READER });
  assert.ok(r.$('[data-student="st1"]'));
  for (const a of ['confirm-all', 'publish-marks', 'save-marks', 'recall-marks']) assert.equal(button(r, a), null, a);
  for (const el of r.$$('[data-part="internal-grid"] input')) assert.ok(el.disabled);
  assert.ok(r.$('[data-part="reader-note"]'));
  await click(calcBtn(r, 'st1', 'att'));
  const d = r.$('[data-dialog="internal-cell"]');
  assert.equal(d.querySelector('[data-part="cell-inputs"]').textContent, '19 of 20 days (95%)', 'the inputs are readable');
  for (const a of ['cell-confirm', 'cell-override', 'cell-clear']) assert.equal(d.querySelector(`[data-action="${a}"]`), null, a);
  assert.equal(d.querySelector('[data-field="override-value"]'), null);
  await r.unmount();

  const p = await mount(fakeSource({ sheet: sheetOf(FULL().rows, { status: 'published' }) }), { modules: READER });
  assert.equal(button(p, 'recall-marks'), null);
  await p.unmount();
});

test('a sheet the API says is not writable for this person is read-only even with W', async () => {
  const m = await mount(fakeSource({ sheet: sheetOf(rowsOf(), { writable: false }) }), { modules: TEACHER });
  for (const a of ['confirm-all', 'publish-marks', 'save-marks']) assert.equal(button(m, a), null, a);
  for (const el of m.$$('[data-part="internal-grid"] input')) assert.ok(el.disabled);
  await m.unmount();
});

test('offline: the grid stays on screen and every write is disabled', async () => {
  const m = await mount(fakeSource(), { modules: TEACHER });
  assert.equal(manualBox(m, 'st1').disabled, false);
  online = false;
  await act(async () => void window.dispatchEvent(new window.Event('offline')));
  assert.ok(m.$('[data-student="st1"]'));
  assert.ok(m.$('[data-part="offline-writes"]'));
  assert.ok(manualBox(m, 'st1').disabled);
  for (const a of ['save-marks', 'publish-marks', 'confirm-all']) assert.ok(button(m, a).disabled, a);
  await click(calcBtn(m, 'st1', 'att'));
  const d = m.$('[data-dialog="internal-cell"]');
  assert.equal(d.querySelector('[data-action="cell-confirm"]'), null, 'no write controls while offline');
  online = true;
  await act(async () => void window.dispatchEvent(new window.Event('online')));
  await m.unmount();
});

test('Hindi strings reach the screen and the dialogs', async () => {
  const m = await mount(fakeSource(), { modules: TEACHER, locale: 'hi' });
  const hi = stringsFor('hi').internal;
  assert.match(m.text(), new RegExp(hi.columns.student));
  assert.ok([...m.container.querySelectorAll('button')].some((b) => b.textContent === hi.publish));
  assert.equal(row(m, 'st1').querySelector('[data-cell="att"] [data-part="cell-inputs"]').textContent, hi.inputs.attendance(19, 20, 95));
  await click(button(m, 'confirm-all'));
  assert.match(m.$('[data-dialog="internal-confirm-all"]').textContent, new RegExp(hi.confirmAllDialog.title));
  await m.unmount();
});
