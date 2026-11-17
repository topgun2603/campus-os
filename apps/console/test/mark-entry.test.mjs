import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Mark entry (S4-WEB-103): the console's half of S4-API-106, under ADR-0034.
 *
 * Held here: the routes and bodies the source sends (and that it never calls the
 * old submit, sign-off, publish or reopen routes); a typed mark above the total
 * is refused inline; Enter moves down; Save sends the changed rows only; Publish
 * is blocked while any child is blank or any row unsaved, and says the API's
 * refusal; a published sheet is read-only with a recall that needs a reason; R
 * sees no Save or Publish; offline disables the writes; and an exam with no
 * open paper says so.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/exams/marks', pretendToBeVisual: true });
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
const { MarkEntryScreen, markStatus } = await import('../dist-test/exams/MarkEntryScreen.js');
const { apiMarkSource, MarkError } = await import('../dist-test/exams/marks.source.js');
const { countsOf, draftOf, entriesOf, typed } = await import('../dist-test/exams/marks.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en').markEntry;
const noop = () => undefined;

// ------------------------------------------------------------------ data

const dsRow = (over = {}) => ({
  paperId: 'pa1', subjectId: 's1', subjectName: 'Maths', setLabel: 'A', version: 1, source: 'studio', status: 'signed_off',
  sitsOn: '2026-09-14', startsAt: '09:30:00', durationMinutes: 180, totalMarks: 80, passMarks: 28, marksStatus: 'entering',
  marksEditable: false, scheduleEditable: false, ...over,
});
const DATE_SHEET = {
  examId: 'e10', examName: 'Half-yearly 2026', classId: 'c10', className: 'Grade 10', startsOn: '2026-09-14', endsOn: '2026-09-26',
  rows: [dsRow(), dsRow({ paperId: 'pa2', subjectName: 'Science', status: 'draft', marksStatus: null })], clashes: [],
};
const mrow = (id, name, over = {}) => ({
  studentId: id, studentName: name, admissionNo: `A-${id}`, sectionId: 's-a', marks: null, absent: false, entered: false,
  remark: null, enteredBy: null, writable: true, grade: null, gradePoint: null, passed: null, ...over,
});
const sheetOf = (rows, over = {}) => ({
  paperId: 'pa1', totalMarks: 80, status: 'entering', open: true, submittedBy: null, signedOffBy: null, signedOffAt: null,
  publishedAt: null, reopenedBy: null, reopenReason: null, reopenCount: 0, gradingScale: null, gradingScalePinned: false, rows, ...over,
});
const OPEN_ROWS = () => [
  mrow('st1', 'Asha Rao'),
  mrow('st2', 'Bala Iyer'),
  mrow('st3', 'Chitra Nair', { sectionId: 's-b' }),
  mrow('st4', 'Dev Shah', { sectionId: 's-b', writable: false, marks: 60, entered: true }),
];
const FULL_ROWS = () => [
  mrow('st1', 'Asha Rao', { marks: 70, entered: true, grade: 'A2', passed: true }),
  mrow('st2', 'Bala Iyer', { absent: true, entered: true }),
  mrow('st3', 'Chitra Nair', { marks: 20, entered: true, passed: false }),
];

function fakeSource(over = {}) {
  const calls = { dateSheet: [], sections: [], sheet: [], save: [], release: [], recall: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    async dateSheet(id) {
      calls.dateSheet.push(id);
      fail('dateSheet');
      return over.dateSheet ?? DATE_SHEET;
    },
    async sections(classId) {
      calls.sections.push(classId);
      if (over.sectionsDelay) await new Promise((r) => setTimeout(r, over.sectionsDelay));
      return [{ id: 's-a', name: 'A' }, { id: 's-b', name: 'B' }];
    },
    async sheet(paperId) {
      calls.sheet.push(paperId);
      fail('sheet');
      if (typeof over.sheet === 'function') return over.sheet(paperId);
      return over.sheet ?? sheetOf(OPEN_ROWS());
    },
    async save(paperId, entries) {
      calls.save.push([paperId, entries]);
      fail('save');
      const base = over.sheet ?? sheetOf(OPEN_ROWS());
      return { ...base, rows: base.rows.map((r) => {
        const e = entries.find((x) => x.studentId === r.studentId);
        return e ? { ...r, marks: e.marks ?? null, absent: !!e.absent, entered: true, remark: e.remark ?? null } : r;
      }) };
    },
    async release(paperId) {
      calls.release.push(paperId);
      fail('release');
      return sheetOf(over.sheet?.rows ?? FULL_ROWS(), { status: 'published', open: false, signedOffBy: 'Ms Rao', publishedAt: '2026-11-15T08:30:00.000Z' });
    },
    async recall(paperId, reason) {
      calls.recall.push([paperId, reason]);
      fail('recall');
      return sheetOf(FULL_ROWS());
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

async function mount(source, { modules, locale = 'en', examId = 'e10', paper } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(MarkEntryScreen, { source, examId, initialPaperId: paper }));
  const tree = h(TenantProvider, { value: tenant({ branch: { id: 'branch-main', code: 'MAIN', name: 'Anna Nagar Campus' } }) },
    modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen);
  await act(async () => root.render(tree));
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
    el.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
}

const READER = [{ key: 'exams_grading', level: 'R' }];
const TEACHER = [{ key: 'exams_grading', level: 'W' }];
const row = (m, id) => m.$(`[data-student="${id}"]`);
const marksBox = (m, id) => row(m, id).querySelector('[data-field="marks"]');
const button = (m, action) => m.$(`[data-action="${action}"]`);

// ------------------------------------------------------------- pure bits

test('typing: a mark above the total or not a number is refused, decimals up to two are kept', () => {
  assert.deepEqual(typed('', 80), { ok: true, text: '' });
  assert.deepEqual(typed('80', 80), { ok: true, text: '80' });
  assert.deepEqual(typed('62.5', 80), { ok: true, text: '62.5' });
  assert.deepEqual(typed('81', 80), { ok: false, reason: 'over' });
  assert.deepEqual(typed('8x', 80), { ok: false, reason: 'format' });
  assert.deepEqual(typed('1.234', 80), { ok: false, reason: 'format' });
});

test('only changed, writable rows are sent; a changed row with neither a mark nor an absence waits', () => {
  const rows = OPEN_ROWS();
  const d = Object.fromEntries(rows.map((r) => [r.studentId, draftOf(r)]));
  assert.deepEqual(entriesOf(rows, d), { entries: [], incomplete: [] });
  d.st1 = { marks: '45', absent: false, remark: ' good ' };
  d.st2 = { marks: '', absent: true, remark: '' };
  d.st4 = { marks: '10', absent: false, remark: '' };
  assert.deepEqual(entriesOf(rows, d), {
    entries: [{ studentId: 'st1', marks: 45, remark: 'good' }, { studentId: 'st2', absent: true }],
    incomplete: [],
  }, 'a row that is not writable is never sent');
  assert.deepEqual(entriesOf(rows, { ...d, st3: { marks: '', absent: false, remark: 'late' } }).incomplete, ['st3']);
  assert.deepEqual(countsOf([...FULL_ROWS(), mrow('st9', 'Blank')]), { marked: 2, absent: 1, blank: 1 });
});

// ------------------------------------------------------------- the source

test('the API source asks the marks routes with the right bodies and never the approval chain', async () => {
  const seen = [];
  const reply = (status, body) => ({ data: status < 300 ? body : undefined, error: status < 300 ? undefined : body, response: { ok: status < 300, status } });
  let next = reply(200, sheetOf([]));
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
    PUT: async (...a) => (seen.push(['PUT', ...a]), next),
  };
  const source = apiMarkSource(client);
  await source.sheet('pa1');
  assert.deepEqual([seen[0][0], seen[0][1], seen[0][2].params.path], ['GET', '/v1/exams/papers/{paperId}/marks', { paperId: 'pa1' }]);
  await source.save('pa1', [{ studentId: 'st1', marks: 45 }]);
  assert.deepEqual([seen[1][0], seen[1][1], seen[1][2].body], ['PUT', '/v1/exams/papers/{paperId}/marks', { entries: [{ studentId: 'st1', marks: 45 }] }]);
  await source.release('pa1');
  assert.deepEqual([seen[2][0], seen[2][1], seen[2][2].params.path], ['POST', '/v1/exams/papers/{paperId}/marks/release', { paperId: 'pa1' }]);
  await source.recall('pa1', 'Swapped two children');
  assert.deepEqual([seen[3][0], seen[3][1], seen[3][2].body], ['POST', '/v1/exams/papers/{paperId}/marks/recall', { reason: 'Swapped two children' }]);
  for (const [, path] of seen) assert.ok(!/submit|sign-off|\/publish|reopen|return/.test(path), path);

  next = reply(200, DATE_SHEET);
  await source.dateSheet('e10');
  assert.deepEqual([seen[4][1], seen[4][2].params.path], ['/v1/exams/{examId}/date-sheet', { examId: 'e10' }]);
  next = reply(200, { classes: [{ id: 'c10', sections: [{ id: 's-a', name: 'A', active: true }, { id: 's-x', name: 'X', active: false }] }] });
  assert.deepEqual(await source.sections('c10'), [{ id: 's-a', name: 'A' }]);

  next = reply(422, { message: 'Asha Rao still has no mark.' });
  await assert.rejects(source.release('pa1'), (e) => e instanceof MarkError && e.status === 422 && e.said === 'Asha Rao still has no mark.');
  const down = apiMarkSource({ GET: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down.sheet('pa1'), (e) => e instanceof MarkError && e.status === 0);
});

// ----------------------------------------------------------- five states

test('markStatus: no exam, loading, empty, error, offline, no permission, ready', () => {
  const base = {
    t, hasExam: true, dateSheet: DATE_SHEET, papers: 1, sheet: sheetOf([]), failure: null, offline: false, roles: ['teacher'],
    onPlanner: noop, onRetry: noop,
  };
  assert.equal(markStatus(base).kind, 'ready');
  assert.equal(markStatus({ ...base, hasExam: false }).kind, 'empty');
  assert.equal(markStatus({ ...base, dateSheet: null }).kind, 'loading');
  assert.equal(markStatus({ ...base, sheet: null }).kind, 'loading');
  assert.equal(markStatus({ ...base, papers: 0 }).action, t.backToPlanner);
  assert.equal(markStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(markStatus({ ...base, failure: 500 }).what, t.failed);
  assert.equal(markStatus({ ...base, failure: 0, offline: true }).what, t.offline);
});

test('loading draws skeleton rows, then the grid lands in the API order with the exam and class on top', async () => {
  let release;
  const base = fakeSource();
  const source = { ...base, sheet: (id) => (base.calls.sheet.push(id), new Promise((r) => (release = r))) };
  const m = await mount(source, { modules: TEACHER });
  assert.ok(m.$('[data-part="mark-skeleton"]'));
  await act(async () => release(sheetOf(OPEN_ROWS())));
  await settle();
  assert.equal(m.$('[data-part="mark-skeleton"]'), null);
  assert.equal(m.$('[data-part="mark-context"]').textContent, 'Half-yearly 2026 · Grade 10');
  assert.deepEqual(m.$$('[data-student]').map((r) => r.dataset.student), ['st1', 'st2', 'st3', 'st4']);
  assert.equal(base.calls.sheet[0], 'pa1', 'opens on the first paper that takes marks');
  await m.unmount();
});

test('the subject picker lists papers off the date sheet disabled; a section narrows the grid', async () => {
  const m = await mount(fakeSource(), { modules: TEACHER });
  const trigger = m.$('[data-filter="mark-paper"]');
  assert.match(trigger.textContent, /Maths/);
  await act(async () => void trigger.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  const science = window.document.querySelector('[role="option"][data-value="pa2"]');
  assert.ok(science, 'listed');
  assert.match(science.textContent, /not published on the date sheet yet/);
  assert.ok(science.getAttribute('aria-disabled') === 'true' || science.hasAttribute('data-disabled'), 'and not choosable');
  await act(async () => void window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await type(m.$('[data-filter="mark-section"]'), 's-b');
  assert.deepEqual(m.$$('[data-student]').map((r) => r.dataset.student), ['st3', 'st4']);
  await type(m.$('[data-filter="mark-section"]'), 'all');
  assert.equal(m.$$('[data-student]').length, 4);
  await m.unmount();
});

test('the sections arriving after the paper’s sheet still fill the section filter', async () => {
  // The real order on a school's network (owner, 2026-11-17): the sheet read
  // starts while the sections are on their way, and once discarded them.
  const m = await mount(fakeSource({ sectionsDelay: 80 }), { modules: [{ key: 'exams_grading', level: 'W' }] });
  await act(async () => void (await new Promise((r) => setTimeout(r, 140))));
  const trigger = m.$('[data-filter="mark-section"]');
  await type(trigger, 's-b');
  assert.match(trigger.textContent, /B/, 'section B can be picked');
  await m.unmount();
});

test('error retries; a 403 is the no-permission state; an exam with no open paper is empty and links back', async () => {
  const bad = fakeSource();
  let n = 0;
  bad.sheet = async () => { if (n++ === 0) throw new MarkError(500); return sheetOf(OPEN_ROWS()); };
  const e = await mount(bad, { modules: TEACHER });
  assert.match(e.text(), new RegExp(t.failed));
  await click([...window.document.querySelectorAll('button')].find((b) => /try again/i.test(b.textContent)));
  await settle();
  assert.ok(e.$('[data-student="st1"]'));
  await e.unmount();

  const denied = await mount(fakeSource({ sheet: new MarkError(403) }), { modules: TEACHER });
  assert.equal(denied.$('[data-student]'), null);
  assert.match(denied.text(), /exams grading/);
  await denied.unmount();

  const none = { ...DATE_SHEET, rows: [dsRow({ status: 'draft', marksStatus: null })] };
  const source = fakeSource({ dateSheet: none });
  const empty = await mount(source, { modules: TEACHER });
  assert.match(empty.text(), new RegExp(t.noPapers));
  assert.deepEqual(source.calls.sheet, [], 'no sheet is asked for');
  assert.ok([...empty.container.querySelectorAll('button, a')].some((b) => b.textContent === t.backToPlanner));
  assert.equal(button(empty, 'save-marks'), null);
  await empty.unmount();
});

// --------------------------------------------------------------- the grid

test('Enter moves to the next row; a mark above the total is refused inline and the box is left as it was', async () => {
  const m = await mount(fakeSource(), { modules: TEACHER });
  const first = marksBox(m, 'st1');
  await type(first, '45');
  assert.equal(first.value, '45');
  await type(first, '120');
  assert.equal(marksBox(m, 'st1').value, '45', 'refused, not accepted');
  assert.equal(row(m, 'st1').querySelector('[data-part="mark-refused"]').textContent, t.overMax(80));
  await type(first, '8x');
  assert.equal(row(m, 'st1').querySelector('[data-part="mark-refused"]').textContent, t.notNumber);
  await type(first, '50');
  assert.equal(row(m, 'st1').querySelector('[data-part="mark-refused"]'), null, 'cleared by a valid mark');
  first.focus();
  await act(async () => void first.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  assert.equal(window.document.activeElement, marksBox(m, 'st2'));
  marksBox(m, 'st2').focus();
  await act(async () => void marksBox(m, 'st2').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  assert.equal(window.document.activeElement, marksBox(m, 'st3'));
  assert.ok(marksBox(m, 'st4').disabled, 'a row that is not writable is read-only');
  assert.ok(row(m, 'st4').querySelector('[data-field="absent"]').disabled);
  await m.unmount();
});

test('changed rows are marked unsaved and Save sends them, and only them, in one PUT', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: TEACHER });
  assert.ok(button(m, 'save-marks').disabled, 'nothing changed yet');
  await type(marksBox(m, 'st1'), '45');
  await click(row(m, 'st2').querySelector('[data-field="absent"]'));
  await type(row(m, 'st2').querySelector('[data-field="remark"]'), 'Fever');
  assert.equal(row(m, 'st1').dataset.unsaved, 'true');
  assert.equal(row(m, 'st3').dataset.unsaved, 'false');
  assert.ok(row(m, 'st1').querySelector('[data-part="unsaved-chip"]'));
  assert.equal(m.$('[data-part="unsaved-count"]').textContent, t.unsavedCount(2));
  assert.ok(marksBox(m, 'st2').disabled, 'absent takes the mark box');
  await click(button(m, 'save-marks'));
  await settle();
  assert.deepEqual(source.calls.save, [['pa1', [{ studentId: 'st1', marks: 45 }, { studentId: 'st2', absent: true, remark: 'Fever' }]]]);
  assert.equal(row(m, 'st1').dataset.unsaved, 'false', 'saved rows are no longer unsaved');
  assert.equal(m.$('[data-part="mark-notice"]').textContent, t.saved(2));
  await m.unmount();
});

test('a refused save says the API sentence and keeps the rows unsaved', async () => {
  const source = fakeSource({ save: new MarkError(409, 'These marks are locked.') });
  const m = await mount(source, { modules: TEACHER });
  await type(marksBox(m, 'st1'), '45');
  await click(button(m, 'save-marks'));
  await settle();
  assert.equal(m.$('[data-part="mark-problem"]').textContent, 'These marks are locked.');
  assert.equal(row(m, 'st1').dataset.unsaved, 'true');
  await m.unmount();
});

// ---------------------------------------------------------------- publish

test('Publish is blocked while any child is blank, with the counts, and nothing is called', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: TEACHER });
  await click(button(m, 'publish-marks'));
  const d = m.$('[data-dialog="mark-publish"]');
  assert.ok(d, 'a dialog');
  assert.equal(d.querySelector('[data-count="marked"]').textContent, t.publishDialog.marked(1));
  assert.equal(d.querySelector('[data-count="absent"]').textContent, t.publishDialog.absent(0));
  assert.equal(d.querySelector('[data-count="blank"]').textContent, t.publishDialog.blank(3));
  assert.ok(d.querySelector('[data-part="publish-blocked"]'));
  assert.ok(d.querySelector('[data-action="publish-confirm"]').disabled);
  assert.match(d.textContent, /Families will see the marks as soon as you publish/);
  await click(d.querySelector('[data-action="publish-confirm"]'));
  assert.deepEqual(source.calls.release, []);
  await m.unmount();
});

test('Publish is blocked while rows are unsaved, then calls release once and the sheet turns read-only', async () => {
  const full = sheetOf(FULL_ROWS().map((r) => (r.studentId === 'st3' ? { ...r, marks: null, entered: false, passed: null } : r)));
  const source = fakeSource({ sheet: full });
  const m = await mount(source, { modules: TEACHER });
  await type(marksBox(m, 'st3'), '20');
  await click(button(m, 'publish-marks'));
  let d = m.$('[data-dialog="mark-publish"]');
  assert.ok(d.querySelector('[data-part="publish-unsaved"]'));
  assert.ok(d.querySelector('[data-action="publish-confirm"]').disabled);
  await click(d.querySelector('[data-action="publish-cancel"]'));
  await click(button(m, 'save-marks'));
  await settle();
  await click(button(m, 'publish-marks'));
  d = m.$('[data-dialog="mark-publish"]');
  assert.equal(d.querySelector('[data-count="blank"]').textContent, t.publishDialog.blank(0));
  assert.equal(d.querySelector('[data-action="publish-confirm"]').disabled, false);
  await click(d.querySelector('[data-action="publish-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.release, ['pa1']);
  assert.equal(m.$('[data-dialog="mark-publish"]'), null);
  assert.ok(m.$('[data-part="published-banner"]'));
  assert.equal(button(m, 'publish-marks'), null);
  assert.equal(button(m, 'save-marks'), null);
  await m.unmount();
});

test('the API refusal to publish is shown in the dialog', async () => {
  const said = 'Only a teacher of this subject in every section can publish it.';
  const source = fakeSource({ sheet: sheetOf(FULL_ROWS()), release: new MarkError(403, said) });
  const m = await mount(source, { modules: TEACHER });
  await click(button(m, 'publish-marks'));
  const d = m.$('[data-dialog="mark-publish"]');
  await click(d.querySelector('[data-action="publish-confirm"]'));
  await settle();
  assert.equal(m.$('[data-dialog="mark-publish"] [data-part="dialog-error"]').textContent, said);
  assert.equal(source.calls.release.length, 1);
  await m.unmount();
});

// -------------------------------------------------------------- published

const PUBLISHED = () => sheetOf(FULL_ROWS(), { status: 'published', open: false, signedOffBy: 'Ms Rao', publishedAt: '2026-11-15T08:30:00.000Z' });

test('a published sheet is read-only, says who published and when, and Recall needs a reason', async () => {
  const source = fakeSource({ sheet: PUBLISHED() });
  const m = await mount(source, { modules: TEACHER });
  assert.match(m.$('[data-part="published-banner"]').textContent, /Published by Ms Rao on 15 Nov 2026/);
  for (const el of m.$$('[data-part="mark-grid"] input')) assert.ok(el.disabled, 'read-only');
  assert.equal(button(m, 'save-marks'), null);
  assert.equal(button(m, 'publish-marks'), null);
  for (const a of ['submit-marks', 'sign-off', 'reopen-marks']) assert.equal(button(m, a), null, 'no approval chain');
  await click(button(m, 'recall-marks'));
  const d = m.$('[data-dialog="mark-recall"]');
  assert.ok(d);
  await click(d.querySelector('[data-action="recall-confirm"]'));
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.recallDialog.tooShort);
  assert.deepEqual(source.calls.recall, []);
  await type(d.querySelector('[data-field="recall-reason"]'), '  Two children swapped  ');
  await click(d.querySelector('[data-action="recall-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.recall, [['pa1', 'Two children swapped']]);
  assert.equal(m.$('[data-dialog="mark-recall"]'), null);
  assert.ok(button(m, 'publish-marks'), 'recalled marks are open for the teacher again');
  await m.unmount();
});

// ----------------------------------------------------------- the grant

test('R reads the marks and is offered neither Save nor Publish nor Recall; every field is read-only', async () => {
  const r = await mount(fakeSource(), { modules: READER });
  assert.ok(r.$('[data-student="st1"]'));
  for (const a of ['save-marks', 'publish-marks', 'recall-marks']) assert.equal(button(r, a), null, a);
  for (const el of r.$$('[data-part="mark-grid"] input')) assert.ok(el.disabled);
  assert.ok(r.$('[data-part="reader-note"]'));
  await r.unmount();

  const p = await mount(fakeSource({ sheet: PUBLISHED() }), { modules: READER });
  assert.equal(button(p, 'recall-marks'), null);
  await p.unmount();
});

test('offline: the grid stays on screen and every write is disabled', async () => {
  const m = await mount(fakeSource({ sheet: sheetOf(FULL_ROWS()) }), { modules: TEACHER });
  assert.equal(marksBox(m, 'st1').disabled, false);
  online = false;
  await act(async () => void window.dispatchEvent(new window.Event('offline')));
  assert.ok(m.$('[data-student="st1"]'));
  assert.ok(m.$('[data-part="offline-writes"]'));
  assert.ok(marksBox(m, 'st1').disabled);
  assert.ok(button(m, 'save-marks').disabled);
  assert.ok(button(m, 'publish-marks').disabled);
  online = true;
  await act(async () => void window.dispatchEvent(new window.Event('online')));
  await m.unmount();
});

test('Hindi strings reach the screen', async () => {
  const m = await mount(fakeSource(), { modules: TEACHER, locale: 'hi' });
  const hi = stringsFor('hi').markEntry;
  assert.match(m.text(), new RegExp(hi.columns.student));
  assert.ok([...m.container.querySelectorAll('button')].some((b) => b.textContent === hi.publish));
  await m.unmount();
});
