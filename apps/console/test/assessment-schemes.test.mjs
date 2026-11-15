import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Assessment scheme settings (S4-WEB-104): the console's half of S4-API-107,
 * under ADR-0034.
 *
 * Held here: the routes and bodies the source sends; the pure arithmetic of a
 * scheme form (total, validation, the shape the API takes); the five screen
 * states; a preset loading into the form without saving; the API's refusal
 * sentence shown in the dialog (and a 409 turning it read-only); R reading
 * without any edit control; copy to classes and remove; offline disabling the
 * writes; and Hindi reaching the screen.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/settings/assessment', pretendToBeVisual: true });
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
const { AssessmentSchemesScreen, assessmentStatus } = await import('../dist-test/exams/AssessmentSchemesScreen.js');
const { apiAssessmentSource, AssessmentError } = await import('../dist-test/exams/assessment.source.js');
const { blankComponent, draftOf, moved, problemOf, summaryOf, toInput, totalOf } = await import('../dist-test/exams/assessment.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en').assessmentSchemes;
const noop = () => undefined;

// ------------------------------------------------------------------ data

const STRUCTURE = {
  academicYear: '2026-27',
  years: ['2026-27', '2025-26'],
  terms: [
    { id: 't1', name: 'Term 1', ordinal: 1, branchId: 'b1', academicYear: '2026-27', startsOn: null, endsOn: null },
    { id: 't2', name: 'Term 2', ordinal: 2, branchId: 'b1', academicYear: '2026-27', startsOn: null, endsOn: null },
  ],
  classes: [
    { id: 'c9', name: 'Grade 9', ordinal: 9, branchId: 'b1', sections: [{ id: 's9a', name: 'A' }] },
    { id: 'c10', name: 'Grade 10', ordinal: 10, branchId: 'b1', sections: [{ id: 's10a', name: 'A' }] },
    { id: 'c8', name: 'Grade 8', ordinal: 8, branchId: 'b1', sections: [] },
  ],
  subjects: [{ id: 'sub1', name: 'Maths', classIds: ['c9', 'c10'] }],
};
const cmp = (over) => ({
  id: `cmp-${over.label}`, position: 0, examKind: null, examPlanId: null, combine: null, bestCount: null,
  attendanceRule: null, attendanceBands: null, homeworkRule: null, ...over,
});
const scheme = (over = {}) => ({
  id: 'sch9', classId: 'c9', className: 'Grade 9', termId: 't1', termName: 'Term 1', subjectId: null, subjectName: null,
  totalMarks: 100, updatedBy: 'Ms Rao', updatedAt: '2026-11-10T08:00:00.000Z',
  components: [
    cmp({ label: 'Term exam', kind: 'exam', maxMarks: 80, examKind: 'half_yearly', combine: 'average' }),
    cmp({ label: 'Attendance', kind: 'attendance', maxMarks: 5, attendanceRule: 'bands', attendanceBands: [{ minPct: 95, marks: 5 }, { minPct: 85, marks: 3 }] }),
    cmp({ label: 'Notebook', kind: 'homework', maxMarks: 5, homeworkRule: 'completion' }),
    cmp({ label: 'Activity', kind: 'manual', maxMarks: 10 }),
  ],
  ...over,
});
const PRESETS = [
  {
    key: 'cbse_9_10', name: 'CBSE classes 9-10: 80 + 20', description: 'Board pattern',
    components: [
      { label: 'Term exam', kind: 'exam', maxMarks: 80, examKind: 'half_yearly', combine: 'average' },
      { label: 'Periodic tests', kind: 'exam', maxMarks: 5, examKind: 'periodic_test', combine: 'best', bestCount: 2 },
      { label: 'Attendance', kind: 'attendance', maxMarks: 5, attendanceRule: 'bands', attendanceBands: [{ minPct: 95, marks: 5 }, { minPct: 90, marks: 4 }] },
      { label: 'Activity', kind: 'manual', maxMarks: 10 },
    ],
  },
  { key: 'term_mix', name: 'Term exam with attendance, homework and activities', description: 'x', components: [{ label: 'Term exam', kind: 'exam', maxMarks: 60, examKind: 'half_yearly', combine: 'average' }] },
];

function fakeSource(over = {}) {
  const calls = { structure: [], schemes: [], presets: 0, save: [], copy: [], remove: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  const current = () => over.schemes ?? [scheme()];
  return {
    calls,
    async structure(year, branch) {
      calls.structure.push([year, branch]);
      fail('structure');
      return over.structure ?? STRUCTURE;
    },
    async schemes(q) {
      calls.schemes.push(q);
      fail('list');
      return current();
    },
    async presets() {
      calls.presets++;
      return PRESETS;
    },
    async save(body) {
      calls.save.push(body);
      fail('save');
      return scheme({
        id: 'sch-new', classId: body.classId, className: 'Grade 10', subjectId: body.subjectId ?? null,
        components: body.components.map((c, i) => cmp({ ...c, position: i })),
        totalMarks: body.components.reduce((s, c) => s + c.maxMarks, 0),
      });
    },
    async copy(id, classIds) {
      calls.copy.push([id, classIds]);
      fail('copy');
      return classIds.map((c) => scheme({ id: `copy-${c}`, classId: c }));
    },
    async remove(id) {
      calls.remove.push(id);
      fail('remove');
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

async function mount(source, { modules, locale = 'en' } = {}) {
  window.document.body.innerHTML = '';
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(AssessmentSchemesScreen, { source }));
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
const ADMIN = [{ key: 'exams_grading', level: 'A' }];
const TEACHER = [{ key: 'exams_grading', level: 'W' }];
const classRow = (m, id) => m.$(`[data-class="${id}"]`);
const action = (m, a) => m.$(`[data-dialog="assessment-scheme"] [data-action="${a}"]`);
const comp = (m, i) => m.$(`[data-dialog="assessment-scheme"] [data-component="${i}"]`);
const openClass = async (m, id) => {
  await click(classRow(m, id).querySelector('[data-action="open-scheme"]'));
  await settle();
};

// ------------------------------------------------------------- pure bits

test('a scheme form: the total adds what parses, validation names the row, and the input carries only the fields its kind uses', () => {
  const rows = scheme().components.map(draftOf);
  assert.equal(totalOf(rows), 100);
  assert.equal(totalOf([blankComponent(), { ...blankComponent(), maxMarks: '2.5' }]), 2.5, 'an untyped row counts for nothing');
  assert.equal(problemOf(rows), null);
  assert.deepEqual(problemOf([]), { problem: 'noRows' });
  assert.deepEqual(problemOf([{ ...rows[0], label: ' ' }]), { problem: 'label', row: 0 });
  assert.deepEqual(problemOf([rows[0], { ...rows[3], maxMarks: '0' }]), { problem: 'max', row: 1 });
  assert.deepEqual(problemOf([{ ...rows[0], combine: 'best', bestCount: '' }]), { problem: 'bestCount', row: 0 });
  assert.deepEqual(problemOf([{ ...rows[1], bands: [] }]), { problem: 'bands', row: 0 });

  assert.deepEqual(toInput(rows[0]), { label: 'Term exam', kind: 'exam', maxMarks: 80, examKind: 'half_yearly', combine: 'average' });
  assert.deepEqual(toInput(rows[1]), {
    label: 'Attendance', kind: 'attendance', maxMarks: 5, attendanceRule: 'bands',
    attendanceBands: [{ minPct: 95, marks: 5 }, { minPct: 85, marks: 3 }],
  });
  assert.deepEqual(toInput({ ...rows[1], attendanceRule: 'proportional' }), { label: 'Attendance', kind: 'attendance', maxMarks: 5, attendanceRule: 'proportional' });
  assert.deepEqual(toInput(rows[2]), { label: 'Notebook', kind: 'homework', maxMarks: 5, homeworkRule: 'completion' });
  assert.deepEqual(toInput(rows[3]), { label: 'Activity', kind: 'manual', maxMarks: 10 });
  assert.deepEqual(toInput({ ...rows[0], combine: 'best', bestCount: '2' }).bestCount, 2);
  const unsorted = { ...rows[1], bands: [{ minPct: '85', marks: '3' }, { minPct: '95', marks: '5' }] };
  assert.deepEqual(toInput(unsorted).attendanceBands.map((b) => b.minPct), [95, 85], 'bands go highest first');
  assert.deepEqual(moved(['a', 'b', 'c'], 1, -1), ['b', 'a', 'c']);
  assert.deepEqual(moved(['a', 'b'], 0, -1), ['a', 'b']);
  assert.equal(summaryOf(scheme()), 'Term exam 80 + Attendance 5 + Notebook 5 + Activity 10');
});

// ------------------------------------------------------------- the source

test('the API source asks the scheme routes with the right bodies', async () => {
  const seen = [];
  const reply = (status, body) => ({ data: status < 300 ? body : undefined, error: status < 300 ? undefined : body, response: { ok: status < 300, status } });
  let next = reply(200, []);
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
    PUT: async (...a) => (seen.push(['PUT', ...a]), next),
    DELETE: async (...a) => (seen.push(['DELETE', ...a]), next),
  };
  const source = apiAssessmentSource(client);
  await source.schemes({ termId: 't1' });
  assert.deepEqual([seen[0][0], seen[0][1], seen[0][2].params.query], ['GET', '/v1/assessment-schemes', { termId: 't1' }]);
  await source.presets();
  assert.deepEqual([seen[1][0], seen[1][1]], ['GET', '/v1/assessment-schemes/presets']);
  const body = { classId: 'c9', termId: 't1', subjectId: 'sub1', components: [{ label: 'Exam', kind: 'exam', maxMarks: 100, examKind: 'annual', combine: 'average' }] };
  await source.save(body);
  assert.deepEqual([seen[2][0], seen[2][1], seen[2][2].body], ['PUT', '/v1/assessment-schemes', body]);
  await source.copy('sch9', ['c10', 'c8']);
  assert.deepEqual([seen[3][0], seen[3][1], seen[3][2].params.path, seen[3][2].body], ['POST', '/v1/assessment-schemes/{schemeId}/copy', { schemeId: 'sch9' }, { classIds: ['c10', 'c8'] }]);
  next = reply(204, undefined);
  next.response.ok = true;
  await source.remove('sch9');
  assert.deepEqual([seen[4][0], seen[4][1], seen[4][2].params.path], ['DELETE', '/v1/assessment-schemes/{schemeId}', { schemeId: 'sch9' }]);

  next = reply(200, {
    academicYear: '2026-27', years: ['2026-27'], terms: [],
    classes: [{ id: 'c9', name: 'Grade 9', ordinal: 9, branchId: 'b1', active: true, sections: [{ id: 's1', name: 'A', active: true }, { id: 's2', name: 'B', active: false }] }, { id: 'cx', active: false, sections: [] }],
    subjects: [{ id: 'sub1', name: 'Maths', classIds: ['c9'], active: true }, { id: 'sub2', name: 'Old', classIds: [], active: false }],
  });
  const structure = await source.structure('2026-27');
  assert.deepEqual(structure.classes.map((c) => [c.id, c.sections.map((s) => s.id)]), [['c9', ['s1']]]);
  assert.deepEqual(structure.subjects.map((s) => s.id), ['sub1']);

  next = reply(422, { message: ['Two parts are called Attendance', 'Bands must go highest first'] });
  await assert.rejects(source.save(body), (e) => e instanceof AssessmentError && e.status === 422 && e.said === 'Two parts are called Attendance. Bands must go highest first');
  const down = apiAssessmentSource({ GET: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down.schemes({}), (e) => e instanceof AssessmentError && e.status === 0);
});

// ----------------------------------------------------------- five states

test('assessmentStatus: loading, no terms, no classes, error, offline, no permission, ready', () => {
  const base = {
    t, structure: STRUCTURE, schemes: [], termCount: 2, classCount: 3, failure: null, offline: false, roles: ['teacher'],
    onPlanner: noop, onRetry: noop,
  };
  assert.equal(assessmentStatus(base).kind, 'ready');
  assert.equal(assessmentStatus({ ...base, structure: null }).kind, 'loading');
  assert.equal(assessmentStatus({ ...base, schemes: null }).kind, 'loading');
  assert.equal(assessmentStatus({ ...base, termCount: 0 }).action, t.backToPlanner);
  assert.equal(assessmentStatus({ ...base, classCount: 0 }).what, t.noClasses);
  assert.equal(assessmentStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(assessmentStatus({ ...base, failure: 500 }).what, t.failed);
  assert.equal(assessmentStatus({ ...base, failure: 0, offline: true }).what, t.offline);
});

test('loading draws skeleton rows, then every class lands with its scheme or "No scheme"', async () => {
  let release;
  const base = fakeSource();
  const source = { ...base, schemes: (q) => (base.calls.schemes.push(q), new Promise((r) => (release = r))) };
  const m = await mount(source, { modules: ADMIN });
  assert.ok(m.$('[data-part="scheme-skeleton"]'));
  await act(async () => release([scheme(), scheme({ id: 'sub', subjectId: 'sub1', subjectName: 'Maths' })]));
  await settle();
  assert.equal(m.$('[data-part="scheme-skeleton"]'), null);
  assert.deepEqual(base.calls.schemes, [{ termId: 't1' }], 'asked for the first term, every class together');
  const nine = classRow(m, 'c9');
  assert.match(nine.textContent, /100 marks/);
  assert.match(nine.textContent, /Term exam 80 \+ Attendance 5 \+ Notebook 5 \+ Activity 10/);
  assert.match(nine.textContent, /1 subject has its own scheme/);
  assert.equal(classRow(m, 'c10').querySelector('[data-part="no-scheme"]').textContent, t.noScheme);
  await m.unmount();
});

test('changing the term asks for that term; the year and term are pickers', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: ADMIN });
  await type(m.$('[data-filter="scheme-term"]'), 't2');
  await settle();
  assert.deepEqual(source.calls.schemes.at(-1), { termId: 't2' });
  await type(m.$('[data-filter="scheme-year"]'), '2025-26');
  await settle();
  assert.equal(source.calls.structure.at(-1)[0], '2025-26');
  await m.unmount();
});

test('error retries; a 403 is the no-permission state', async () => {
  const bad = fakeSource();
  let n = 0;
  bad.schemes = async () => { if (n++ === 0) throw new AssessmentError(500); return [scheme()]; };
  const e = await mount(bad, { modules: ADMIN });
  assert.match(e.text(), new RegExp(t.failed));
  await click([...window.document.querySelectorAll('button')].find((b) => /try again/i.test(b.textContent)));
  await settle();
  assert.ok(classRow(e, 'c9'));
  await e.unmount();

  const denied = await mount(fakeSource({ list: new AssessmentError(403) }), { modules: ADMIN });
  assert.equal(classRow(denied, 'c9'), null);
  assert.match(denied.text(), /exams grading/);
  await denied.unmount();
});

// ------------------------------------------------------------ the dialog

test('a class with no scheme opens an empty form; a preset loads into it and nothing is saved until Save', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: ADMIN });
  await openClass(m, 'c10');
  assert.ok(m.$('[data-dialog="assessment-scheme"]'), 'a dialog, not content below the page');
  assert.ok(m.$('[data-part="no-components"]'));
  assert.ok(action(m, 'scheme-save').disabled, 'nothing to save yet');
  assert.equal(action(m, 'scheme-copy'), null, 'a scheme not yet saved cannot be copied');
  await type(m.$('[data-field="scheme-preset"]'), 'cbse_9_10');
  assert.deepEqual(source.calls.save, [], 'a preset is not saved on load');
  assert.equal(m.$$('[data-dialog="assessment-scheme"] [data-component]').length, 4);
  assert.equal(m.$('[data-part="scheme-total"]').textContent, t.dialog.total(100));
  assert.match(m.$('[data-part="preset-notice"]').textContent, /CBSE classes 9-10: 80 \+ 20 loaded into the form/);
  assert.equal(comp(m, 1).querySelector('[data-field="label"]').value, 'Periodic tests');
  assert.ok(comp(m, 1).querySelector('[data-field="bestCount"]'), 'best-of shows its count');
  assert.equal(comp(m, 2).querySelector('[data-field="band-minPct"]').value, '95');
  await click(action(m, 'scheme-save'));
  await settle();
  assert.equal(source.calls.save.length, 1);
  assert.deepEqual(source.calls.save[0], { classId: 'c10', termId: 't1', components: PRESETS[0].components });
  assert.match(m.$('[data-part="preset-notice"]').textContent, new RegExp(t.dialog.saved));
  assert.ok(action(m, 'scheme-copy'), 'saved: copy is offered');
  await m.unmount();
});

test('rows are added, edited by kind, reordered and removed, with a running total; the body sent follows the rows', async () => {
  const source = fakeSource({ schemes: [] });
  const m = await mount(source, { modules: ADMIN });
  await openClass(m, 'c10');
  await click(action(m, 'add-component'));
  await type(comp(m, 0).querySelector('[data-field="label"]'), 'Term exam');
  await type(comp(m, 0).querySelector('[data-field="maxMarks"]'), '70');
  await type(comp(m, 0).querySelector('[data-field="kind"]'), 'exam');
  await type(comp(m, 0).querySelector('[data-field="combine"]'), 'best');
  await type(comp(m, 0).querySelector('[data-field="bestCount"]'), '3');
  await click(action(m, 'add-component'));
  await type(comp(m, 1).querySelector('[data-field="label"]'), 'Attendance');
  await type(comp(m, 1).querySelector('[data-field="maxMarks"]'), '10');
  await type(comp(m, 1).querySelector('[data-field="kind"]'), 'attendance');
  assert.ok(comp(m, 1).querySelector('[data-part="bands"]'), 'bands editor');
  await click(comp(m, 1).querySelector('[data-action="add-band"]'));
  assert.equal(comp(m, 1).querySelectorAll('[data-band]').length, 3);
  await click(comp(m, 1).querySelectorAll('[data-action="remove-band"]')[2]);
  await type(comp(m, 1).querySelector('[data-field="attendanceRule"]'), 'proportional');
  assert.equal(comp(m, 1).querySelector('[data-part="bands"]'), null, 'proportional has no bands');
  await click(action(m, 'add-component'));
  await type(comp(m, 2).querySelector('[data-field="label"]'), 'Notebook');
  await type(comp(m, 2).querySelector('[data-field="maxMarks"]'), '5');
  await type(comp(m, 2).querySelector('[data-field="kind"]'), 'homework');
  await type(comp(m, 2).querySelector('[data-field="homeworkRule"]'), 'average');
  assert.equal(m.$('[data-part="scheme-total"]').textContent, t.dialog.total(85));
  await click(comp(m, 2).querySelector('[data-action="move-up"]'));
  assert.equal(comp(m, 1).querySelector('[data-field="label"]').value, 'Notebook');
  await click(comp(m, 0).querySelector('[data-action="remove-row"]'));
  await click(action(m, 'add-component'));
  await type(comp(m, 2).querySelector('[data-field="label"]'), 'Activity');
  await type(comp(m, 2).querySelector('[data-field="maxMarks"]'), '10');
  assert.equal(m.$('[data-part="scheme-total"]').textContent, t.dialog.total(25));
  await click(action(m, 'scheme-save'));
  await settle();
  assert.deepEqual(source.calls.save[0].components, [
    { label: 'Notebook', kind: 'homework', maxMarks: 5, homeworkRule: 'average' },
    { label: 'Attendance', kind: 'attendance', maxMarks: 10, attendanceRule: 'proportional' },
    { label: 'Activity', kind: 'manual', maxMarks: 10 },
  ]);
  await m.unmount();
});

test('a form problem is said before anything is sent', async () => {
  const source = fakeSource({ schemes: [] });
  const m = await mount(source, { modules: ADMIN });
  await openClass(m, 'c10');
  await click(action(m, 'add-component'));
  await click(action(m, 'scheme-save'));
  assert.equal(m.$('[data-dialog="assessment-scheme"] [data-part="dialog-error"]').textContent, t.dialog.problems.label(1));
  assert.deepEqual(source.calls.save, []);
  await m.unmount();
});

test('a subject override loads that subject’s own scheme and saves with its subjectId', async () => {
  const own = scheme({ id: 'sub-s', subjectId: 'sub1', subjectName: 'Maths', totalMarks: 50, components: [cmp({ label: 'Maths exam', kind: 'exam', maxMarks: 50, examKind: 'annual', combine: 'average' })] });
  const source = fakeSource({ schemes: [scheme(), own] });
  const m = await mount(source, { modules: ADMIN });
  await openClass(m, 'c9');
  assert.equal(comp(m, 0).querySelector('[data-field="label"]').value, 'Term exam');
  await type(m.$('[data-field="scheme-subject"]'), 'sub1');
  assert.equal(m.$$('[data-dialog="assessment-scheme"] [data-component]').length, 1);
  assert.equal(comp(m, 0).querySelector('[data-field="label"]').value, 'Maths exam');
  await type(comp(m, 0).querySelector('[data-field="maxMarks"]'), '60');
  await click(action(m, 'scheme-save'));
  await settle();
  assert.equal(source.calls.save[0].subjectId, 'sub1');
  assert.equal(source.calls.save[0].components[0].maxMarks, 60);
  await m.unmount();
});

test('the API refusal sentence is shown in the dialog; a 409 says why and turns the form read-only', async () => {
  const said = 'Two parts are both called Attendance.';
  const source = fakeSource({ save: new AssessmentError(422, said) });
  const m = await mount(source, { modules: ADMIN });
  await openClass(m, 'c9');
  await type(comp(m, 3).querySelector('[data-field="maxMarks"]'), '12');
  await click(action(m, 'scheme-save'));
  await settle();
  assert.equal(m.$('[data-dialog="assessment-scheme"] [data-part="dialog-error"]').textContent, said);
  assert.equal(action(m, 'scheme-save').disabled, false, 'the person may fix it and try again');
  await m.unmount();

  const lockedSaid = 'Marks are published under this scheme, so it cannot change.';
  const locked = fakeSource({ save: new AssessmentError(409, lockedSaid) });
  const l = await mount(locked, { modules: ADMIN });
  await openClass(l, 'c9');
  await type(comp(l, 3).querySelector('[data-field="maxMarks"]'), '12');
  await click(action(l, 'scheme-save'));
  await settle();
  assert.equal(l.$('[data-dialog="assessment-scheme"] [data-part="dialog-error"]').textContent, lockedSaid);
  assert.ok(comp(l, 3).querySelector('[data-field="maxMarks"]').disabled, 'read-only after a 409');
  assert.equal(action(l, 'add-component'), null);
  assert.ok(action(l, 'scheme-save').disabled);
  await l.unmount();
});

// ------------------------------------------------------------ copy, remove

test('Copy to classes lists the other classes, needs a tick, and posts the ticked ones', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: ADMIN });
  await openClass(m, 'c9');
  await click(action(m, 'scheme-copy'));
  const d = m.$('[data-dialog="assessment-copy"]');
  assert.ok(d);
  assert.equal(m.$('[data-dialog="assessment-scheme"]'), null, 'one dialog at a time');
  assert.deepEqual([...d.querySelectorAll('[data-class]')].map((b) => b.dataset.class), ['c8', 'c10'], 'every class but this one, in class order');
  await click(d.querySelector('[data-action="copy-confirm"]'));
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.copyDialog.none);
  assert.deepEqual(source.calls.copy, []);
  await click(d.querySelector('[data-class="c10"]'));
  await click(d.querySelector('[data-class="c8"]'));
  await click(d.querySelector('[data-action="copy-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.copy, [['sch9', ['c10', 'c8']]]);
  assert.equal(m.$('[data-dialog="assessment-copy"]'), null);
  assert.equal(m.$('[data-part="scheme-notice"]').textContent, t.copyDialog.done(2));
  await m.unmount();
});

test('Remove scheme confirms, deletes, and says the 409 sentence when marks were entered', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: ADMIN });
  await openClass(m, 'c9');
  await click(action(m, 'scheme-remove'));
  const d = m.$('[data-dialog="assessment-remove"]');
  assert.ok(d);
  await click(d.querySelector('[data-action="remove-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.remove, ['sch9']);
  assert.equal(m.$('[data-dialog="assessment-remove"]'), null);
  assert.equal(m.$('[data-part="scheme-notice"]').textContent, t.removeDialog.done);
  await m.unmount();

  const said = 'Marks were entered under this scheme, so it cannot be removed.';
  const refused = await mount(fakeSource({ remove: new AssessmentError(409, said) }), { modules: ADMIN });
  await openClass(refused, 'c9');
  await click(action(refused, 'scheme-remove'));
  await click(refused.$('[data-dialog="assessment-remove"] [data-action="remove-confirm"]'));
  await settle();
  assert.equal(refused.$('[data-dialog="assessment-remove"] [data-part="dialog-error"]').textContent, said);
  await refused.unmount();
});

// ----------------------------------------------------------- the grant

test('R reads the scheme: no preset, add, save, copy or remove, and every field is read-only', async () => {
  const r = await mount(fakeSource(), { modules: READER });
  assert.ok(r.$('[data-part="reader-note"]'));
  assert.equal(classRow(r, 'c9').querySelector('[data-action="edit-scheme"]').textContent, t.view);
  await openClass(r, 'c9');
  for (const a of ['scheme-save', 'scheme-copy', 'scheme-remove', 'add-component', 'move-up', 'remove-row']) assert.equal(action(r, a), null, a);
  assert.equal(r.$('[data-field="scheme-preset"]'), null);
  for (const el of r.$$('[data-dialog="assessment-scheme"] input')) assert.ok(el.disabled);
  assert.equal(comp(r, 0).querySelector('[data-field="label"]').value, 'Term exam');
  await r.unmount();
});

test('W is not enough to change a scheme: the API wants A, so the edit controls stay away', async () => {
  const w = await mount(fakeSource(), { modules: TEACHER });
  await openClass(w, 'c9');
  assert.equal(action(w, 'scheme-save'), null);
  assert.equal(action(w, 'add-component'), null);
  await w.unmount();
});

test('offline: the list stays on screen and every write is disabled', async () => {
  const m = await mount(fakeSource(), { modules: ADMIN });
  await openClass(m, 'c9');
  await type(comp(m, 3).querySelector('[data-field="maxMarks"]'), '12');
  assert.equal(action(m, 'scheme-save').disabled, false);
  online = false;
  await act(async () => void window.dispatchEvent(new window.Event('offline')));
  assert.ok(m.$('[data-part="offline-writes"]'));
  assert.ok(action(m, 'scheme-save').disabled);
  assert.equal(action(m, 'add-component'), null);
  assert.ok(comp(m, 3).querySelector('[data-field="maxMarks"]').disabled);
  online = true;
  await act(async () => void window.dispatchEvent(new window.Event('online')));
  await m.unmount();
});

test('Hindi strings reach the screen and the dialog', async () => {
  const m = await mount(fakeSource(), { modules: ADMIN, locale: 'hi' });
  const hi = stringsFor('hi').assessmentSchemes;
  assert.match(m.text(), new RegExp(hi.title));
  assert.match(classRow(m, 'c10').textContent, new RegExp(hi.noScheme));
  await openClass(m, 'c9');
  assert.equal(action(m, 'scheme-save').textContent, hi.dialog.save);
  assert.match(m.$('[data-part="scheme-total"]').textContent, /कुल 100 अंक/);
  await m.unmount();
});
