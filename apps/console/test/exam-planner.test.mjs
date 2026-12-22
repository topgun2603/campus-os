import test, { afterEach } from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The exam planner (S4-WEB-102): the console's half of S4-API-105.
 *
 * Held here: the routes and bodies the source sends; the create dialog says the
 * API's own refusal; the date sheet disables each field by the flags the API
 * sends and sends only what changed; publish makes the right call after a
 * confirm; R sees no New exam, Save or Publish; offline disables the writes;
 * and a campus with no terms is told so.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/exams/planner', pretendToBeVisual: true });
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
const { ExamPlannerScreen, plannerStatus } = await import('../dist-test/exams/ExamPlannerScreen.js');
const { apiPlannerSource, PlannerError } = await import('../dist-test/exams/planner.source.js');
const { changesOf, clashDays, draftOf, rowStatus, removable, whole, kindOfTerm, termForKind } = await import('../dist-test/exams/planner.js');
const { plannerEn, plannerHi } = await import('../dist-test/i18n/exam-planner.strings.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en').examPlanner;
const noop = () => undefined;

// ------------------------------------------------------------------ data

const klass = (over = {}) => ({
  examId: 'e10', classId: 'c10', className: 'Grade 10', papers: 3, dated: 2, published: 1,
  marksEntering: 1, marksSubmitted: 0, marksSignedOff: 0, marksPublished: 0, ...over,
});
const PLANS = [
  {
    id: 'p1', name: 'Half-yearly 2026', kind: 'half_yearly', academicYear: '2026-27', branchId: 'branch-main',
    termId: 'term-1', termName: 'Term 1', startsOn: '2026-09-14', endsOn: '2026-09-26', createdBy: 'u1',
    classes: [klass(), klass({ examId: 'e2', classId: 'c2', className: 'Grade 2', papers: 2, dated: 0, published: 0, marksEntering: 0 })],
  },
];
const STRUCTURE = {
  academicYear: '2026-27',
  years: ['2026-27', '2025-26'],
  terms: [
    { id: 'term-1', name: 'Term 1', ordinal: 1, academicYear: '2026-27', branchId: 'branch-main', startsOn: null, endsOn: null },
    { id: 'term-2', name: 'Term 2', ordinal: 2, academicYear: '2026-27', branchId: 'branch-main', startsOn: null, endsOn: null },
  ],
  classes: [
    { id: 'c10', name: 'Grade 10', ordinal: 10, branchId: 'branch-main' },
    { id: 'c2', name: 'Grade 2', ordinal: 2, branchId: 'branch-main' },
    { id: 'c9', name: 'Other campus', ordinal: 1, branchId: 'branch-north' },
  ],
};
const row = (over = {}) => ({
  paperId: 'pa1', subjectId: 's1', subjectName: 'Maths', setLabel: 'A', version: 1, source: 'marks_only', status: 'draft',
  sitsOn: '2026-09-14', startsAt: '09:30:00', durationMinutes: 180, totalMarks: 100, passMarks: 35, marksStatus: null,
  marksEditable: true, scheduleEditable: true, ...over,
});
const sheet = (rows, over = {}) => ({
  examId: 'e10', examName: 'Half-yearly 2026', classId: 'c10', className: 'Grade 10', startsOn: '2026-09-14', endsOn: '2026-09-26',
  rows, clashes: [], ...over,
});
const ROWS = [
  row(),
  row({ paperId: 'pa2', subjectName: 'Science', sitsOn: '2026-09-15', source: 'studio', status: 'signed_off', marksEditable: false }),
  row({ paperId: 'pa3', subjectName: 'English', sitsOn: '2026-09-16', status: 'signed_off', marksStatus: 'entering', marksEditable: false, scheduleEditable: true }),
  row({ paperId: 'pa4', subjectName: 'Hindi', sitsOn: '2026-09-17', status: 'signed_off', marksStatus: 'submitted', marksEditable: false, scheduleEditable: false }),
];

function fakeSource(over = {}) {
  const calls = { structure: [], plans: [], createPlan: [], dateSheet: [], saveDateSheet: [], publishDateSheet: [], addTerm: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    async structure(year, branchId) {
      calls.structure.push([year, branchId]);
      fail('structure');
      return { ...(over.structure ?? STRUCTURE), academicYear: year ?? STRUCTURE.academicYear };
    },
    async plans(query) {
      calls.plans.push(query);
      fail('plans');
      if (typeof over.plans === 'function') return over.plans(query);
      return over.plans ?? PLANS;
    },
    async createPlan(body) {
      calls.createPlan.push(body);
      fail('createPlan');
      return { ...PLANS[0], name: body.name };
    },
    async dateSheet(id) {
      calls.dateSheet.push(id);
      fail('dateSheet');
      return over.sheet ?? sheet(ROWS);
    },
    async saveDateSheet(id, rows) {
      calls.saveDateSheet.push([id, rows]);
      fail('saveDateSheet');
      return over.sheet ?? sheet(ROWS);
    },
    async publishDateSheet(id) {
      calls.publishDateSheet.push(id);
      fail('publishDateSheet');
      return over.sheet ?? sheet(ROWS);
    },
    async addTerm(body) {
      calls.addTerm.push(body);
      fail('addTerm');
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

/*
 * Every mount, so a test that fails before its own unmount does not leave its
 * screen and dialogs in the document for the next test's `$` to find (S4-WEB-134:
 * a dialog left open by one failing test ran the next out of memory).
 */
const mounted = new Set();
afterEach(async () => {
  for (const m of [...mounted]) await m.unmount();
});

async function mount(source, { modules, locale = 'en', ctx } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(ExamPlannerScreen, { source }));
  const tree = h(TenantProvider, { value: tenant({ branch: { id: 'branch-main', code: 'MAIN', name: 'Anna Nagar Campus' }, ...ctx }) },
    modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen);
  await act(async () => root.render(tree));
  await settle();
  const $ = (sel) => container.querySelector(sel) ?? window.document.querySelector(sel);
  const handle = {
    container,
    $,
    $$: (sel) => [...window.document.querySelectorAll(sel)],
    text: () => container.textContent,
    unmount: async () => {
      if (!mounted.has(handle)) return;
      mounted.delete(handle);
      await act(async () => root.unmount());
      container.remove();
    },
  };
  mounted.add(handle);
  return handle;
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
const submit = async (dialog) => {
  await act(async () => void dialog.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
  await settle();
};

const READER = [{ key: 'exams_grading', level: 'R' }];
const TEACHER = [{ key: 'exams_grading', level: 'W' }];
const ADMIN = [{ key: 'exams_grading', level: 'A' }, { key: 'roles_audit', level: 'W' }];

const openSheet = async (m, examId = 'e10') => {
  await click(m.$(`[data-action="open-sheet"][data-exam="${examId}"]`));
  await settle();
  return m.$('[data-dialog="date-sheet"]');
};

// ------------------------------------------------------------- pure bits

test('a paper chip says where its marks are, else where its date sheet is', () => {
  assert.equal(rowStatus(row()), 'draft');
  assert.equal(rowStatus(row({ status: 'signed_off' })), 'published');
  assert.equal(rowStatus(row({ status: 'signed_off', marksStatus: 'entering' })), 'entering');
  assert.equal(rowStatus(row({ status: 'signed_off', marksStatus: 'submitted' })), 'handedIn');
  assert.equal(rowStatus(row({ status: 'signed_off', marksStatus: 'published' })), 'marksPublished');
  assert.equal(removable(row()), true);
  assert.equal(removable(row({ source: 'studio' })), false, 'a Studio paper is not dropped here');
  assert.equal(removable(row({ status: 'signed_off' })), false);
  assert.equal(whole('12'), 12);
  assert.equal(whole('0'), null);
  assert.equal(whole('1.5'), null);
});

test('only changed fields go, and a locked field is never in the body', () => {
  const rows = [row(), row({ paperId: 'pa2', subjectName: 'English', status: 'signed_off', marksEditable: false })];
  const d = { pa1: draftOf(rows[0]), pa2: draftOf(rows[1]) };
  assert.deepEqual(changesOf(rows, d).changes, [], 'nothing typed, nothing sent');
  d.pa1 = { ...d.pa1, totalMarks: '80', sitsOn: '', startsAt: '10:00', passMarks: '' };
  d.pa2 = { ...d.pa2, totalMarks: '50', durationMinutes: '60', sitsOn: '2026-09-20' };
  assert.deepEqual(changesOf(rows, d).changes, [
    { paperId: 'pa1', totalMarks: 80, sitsOn: null, startsAt: '10:00', passMarks: null },
    { paperId: 'pa2', sitsOn: '2026-09-20' },
  ]);
  assert.deepEqual(changesOf(rows, { ...d, pa1: { ...d.pa1, totalMarks: 'x' } }).problem, { kind: 'number', subject: 'Maths' });
  assert.deepEqual(changesOf(rows, { ...d, pa1: { ...d.pa1, totalMarks: '30', passMarks: '35' } }).problem, { kind: 'passOverMax', subject: 'Maths' });
  assert.deepEqual(changesOf(rows, { pa1: { ...draftOf(rows[0]), drop: true } }).changes, [{ paperId: 'pa1', drop: true }]);
  assert.deepEqual(changesOf(rows, { pa2: { ...draftOf(rows[1]), drop: true } }).changes, [], 'a locked paper cannot be dropped');
});

test('clashes: the API list stands until a date is edited, then it follows the screen', () => {
  const s = sheet([row(), row({ paperId: 'pa2', sitsOn: '2026-09-15' })], { clashes: ['2026-09-20'] });
  const d = { pa1: draftOf(s.rows[0]), pa2: draftOf(s.rows[1]) };
  assert.deepEqual(clashDays(s, d, false), ['2026-09-20']);
  assert.deepEqual(clashDays(s, d, true), []);
  assert.deepEqual(clashDays(s, { ...d, pa2: { ...d.pa2, sitsOn: '2026-09-14' } }, true), ['2026-09-14']);
  assert.deepEqual(clashDays(s, { ...d, pa2: { ...d.pa2, sitsOn: '2026-09-14', drop: true } }, true), []);
});

// ------------------------------------------------------------- the source

test('the API source asks the planner routes with the right queries and bodies', async () => {
  const seen = [];
  const reply = (status, body) => ({ data: status < 300 ? body : undefined, error: status < 300 ? undefined : body, response: { ok: status < 300, status } });
  let next = reply(200, []);
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
    PUT: async (...a) => (seen.push(['PUT', ...a]), next),
  };
  const source = apiPlannerSource(client);
  await source.plans({ academicYear: '2026-27', termId: 'term-1', branchId: 'b1' });
  assert.deepEqual([seen[0][1], seen[0][2].params.query], ['/v1/exam-plans', { academicYear: '2026-27', termId: 'term-1', branchId: 'b1' }]);
  await source.plans({ academicYear: '2026-27' });
  assert.deepEqual(seen[1][2].params.query, { academicYear: '2026-27' }, 'no empty filters');
  next = reply(201, PLANS[0]);
  const body = { name: 'Half', kind: 'half_yearly', academicYear: '2026-27', startsOn: '2026-09-14', endsOn: '2026-09-26', classIds: ['c10'] };
  await source.createPlan(body);
  assert.deepEqual([seen[2][0], seen[2][1], seen[2][2].body], ['POST', '/v1/exam-plans', body]);
  next = reply(200, sheet(ROWS));
  await source.dateSheet('e10');
  assert.deepEqual([seen[3][1], seen[3][2].params.path], ['/v1/exams/{examId}/date-sheet', { examId: 'e10' }]);
  await source.saveDateSheet('e10', [{ paperId: 'pa1', totalMarks: 80 }]);
  assert.deepEqual([seen[4][0], seen[4][1], seen[4][2].body], ['PUT', '/v1/exams/{examId}/date-sheet', { rows: [{ paperId: 'pa1', totalMarks: 80 }] }]);
  await source.publishDateSheet('e10');
  assert.deepEqual([seen[5][0], seen[5][1], seen[5][2].params.path], ['POST', '/v1/exams/{examId}/date-sheet/publish', { examId: 'e10' }]);
  next = reply(201, {});
  await source.addTerm({ name: 'Term 1', academicYear: '2026-27', branchId: 'b1' });
  assert.deepEqual([seen[6][1], seen[6][2].body], ['/v1/academic/terms', { name: 'Term 1', academicYear: '2026-27', branchId: 'b1' }]);

  next = reply(200, {
    academicYear: '2026-27', years: ['2026-27'], branches: [], subjects: [],
    terms: [{ id: 't1', name: 'Term 1', ordinal: 1, academicYear: '2026-27', branchId: 'b1', startsOn: null, endsOn: null }],
    classes: [
      { id: 'c1', name: 'Grade 1', branchId: 'b1', ordinal: 1, active: true, academicYear: '2026-27', sections: [] },
      { id: 'c0', name: 'Old', branchId: 'b1', ordinal: 0, active: false, academicYear: '2026-27', sections: [] },
    ],
  });
  const s = await source.structure('2026-27', 'b1');
  assert.deepEqual(s.classes, [{ id: 'c1', name: 'Grade 1', ordinal: 1, branchId: 'b1' }]);
  assert.equal(s.terms.length, 1);

  next = reply(422, { message: 'Maths has no day yet.' });
  await assert.rejects(source.publishDateSheet('e10'), (e) => e instanceof PlannerError && e.status === 422 && e.said === 'Maths has no day yet.');
  const down = apiPlannerSource({ GET: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down.plans({ academicYear: '2026-27' }), (e) => e instanceof PlannerError && e.status === 0);
});

// ----------------------------------------------------------- five states

test('plannerStatus: loading, empty (no terms, no exams, writer and reader), error, offline, no permission', () => {
  const base = {
    t, structure: STRUCTURE, plans: PLANS, failure: null, offline: false, year: '2026-27', roles: ['principal'],
    canCreate: true, canTerms: true, onNew: noop, onTerms: noop, onRetry: noop,
  };
  assert.equal(plannerStatus({ ...base, plans: null }).kind, 'loading');
  assert.equal(plannerStatus(base).kind, 'ready');
  assert.equal(plannerStatus({ ...base, plans: [] }).action, t.newExam);
  assert.equal(plannerStatus({ ...base, plans: [], canCreate: false }).action, t.refresh);
  const noTerms = { ...base, plans: [], structure: { ...STRUCTURE, terms: [] } };
  assert.equal(plannerStatus(noTerms).action, t.addTerms);
  assert.equal(plannerStatus({ ...noTerms, canTerms: false }).note, t.noTermsAsk);
  assert.equal(plannerStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(plannerStatus({ ...base, failure: 500 }).what, t.failed);
  assert.equal(plannerStatus({ ...base, failure: 0, offline: true }).what, t.offline);
});

test('loading draws skeletons, then the plans land with kind, term, dates and per-class progress', async () => {
  let release;
  const source = { ...fakeSource(), plans: () => new Promise((r) => (release = r)) };
  const m = await mount(source, { modules: ADMIN });
  assert.ok(m.$('[data-part="planner-skeleton"]'));
  await act(async () => release(PLANS));
  await settle();
  assert.equal(m.$('[data-part="planner-skeleton"]'), null);
  const card = m.$('[data-plan="p1"]');
  assert.equal(card.querySelector('[data-part="plan-name"]').textContent, 'Half-yearly 2026');
  assert.equal(card.querySelector('[data-part="plan-kind"]').textContent, t.kinds.half_yearly);
  assert.match(card.querySelector('[data-part="plan-meta"]').textContent, /Term 1/);
  assert.match(card.querySelector('[data-part="plan-meta"]').textContent, /14 Sept? 2026|14 Sep 2026/);
  assert.equal(card.querySelector('[data-exam="e10"] [data-part="class-progress"]').textContent, '2 of 3 papers dated · 1 of 3 published');
  assert.ok(m.$('a[data-action="open-studio"][href="/exams/studio"]'), 'the Studio is one link away');
  await m.unmount();
});

test('the year opens on the one the API names, and the term picker narrows the plans', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: ADMIN });
  assert.deepEqual(source.calls.structure[0], [undefined, 'branch-main']);
  assert.deepEqual(source.calls.plans[0], { academicYear: '2026-27', branchId: 'branch-main' });
  await type(m.$('[data-filter="exam-term"]'), 'term-2');
  await settle();
  assert.deepEqual(source.calls.plans.at(-1), { academicYear: '2026-27', termId: 'term-2', branchId: 'branch-main' });
  await type(m.$('[data-filter="exam-year"]'), '2025-26');
  await settle();
  assert.deepEqual(source.structure && source.calls.structure.at(-1), ['2025-26', 'branch-main']);
  assert.equal(source.calls.plans.at(-1).academicYear, '2025-26');
  assert.equal(source.calls.plans.at(-1).termId, undefined, 'the term is cleared with the year');
  await m.unmount();
});

test('error retries; a 403 is the no-permission state', async () => {
  const source = fakeSource({ plans: undefined });
  source.plans = async () => { throw new PlannerError(500); };
  const e = await mount(source, { modules: ADMIN });
  assert.match(e.text(), new RegExp(t.failed));
  const before = source.calls.structure.length;
  await click([...window.document.querySelectorAll('button')].find((b) => /try again/i.test(b.textContent)));
  await settle();
  assert.equal(source.calls.structure.length, before + 1);
  await e.unmount();
  const n = await mount(fakeSource({ structure: new PlannerError(403) }), { modules: ADMIN });
  assert.equal(n.$('[data-plan]'), null);
  assert.equal(n.$('[data-action="new-exam"]'), null);
  assert.match(n.text(), /exams grading/);
  await n.unmount();
});

test('a campus with no terms is told so: a principal adds them in a dialog, a teacher is told to ask', async () => {
  const none = { ...STRUCTURE, terms: [] };
  const source = fakeSource({ structure: none, plans: [] });
  const w = await mount(source, { modules: ADMIN });
  assert.match(w.text(), new RegExp(t.noTerms('2026-27')));
  await click([...w.container.querySelectorAll('button')].find((b) => b.textContent === t.addTerms));
  const d = w.$('[data-dialog="add-terms"]');
  assert.ok(d, 'a dialog, not content below the page');
  await submit(d);
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.problems.termName);
  await type(d.querySelector('[data-field="term-name"]'), ' Term 1 ');
  await click(d.querySelector('[data-action="add-term-row"]'));
  const names = d.querySelectorAll('[data-field="term-name"]');
  await type(names[1], 'Term 2');
  await submit(d);
  assert.deepEqual(source.calls.addTerm, [
    { name: 'Term 1', academicYear: '2026-27', branchId: 'branch-main' },
    { name: 'Term 2', academicYear: '2026-27', branchId: 'branch-main' },
  ]);
  assert.equal(w.$('[data-dialog="add-terms"]'), null);
  await w.unmount();

  const r = await mount(fakeSource({ structure: none, plans: [] }), { modules: TEACHER });
  assert.match(r.text(), new RegExp(t.noTermsAsk));
  assert.ok(![...r.container.querySelectorAll('button')].some((b) => b.textContent === t.addTerms));
  await r.unmount();
});

// -------------------------------------------------------------- the grant

test('R reads the exams and the date sheet and is offered nothing that writes; A gets New exam', async () => {
  const r = await mount(fakeSource(), { modules: READER, ctx: { user: { id: 'u', name: 'L', roles: ['principal'] } } });
  assert.ok(r.$('[data-plan="p1"]'));
  assert.equal(r.$('[data-action="new-exam"]'), null);
  assert.equal(r.$('[data-action="add-terms"]'), null);
  const d = await openSheet(r);
  assert.ok(d.querySelector('[data-paper="pa1"]'));
  for (const a of ['save-sheet', 'publish-sheet', 'remove-subject']) assert.equal(d.querySelector(`[data-action="${a}"]`), null, a);
  for (const el of d.querySelectorAll('input, [data-part="date-picker"]')) assert.ok(el.disabled, 'every field is read-only');
  await r.unmount();

  // The API asks A across the campus for the date sheet too: W reads it, and is offered nothing.
  const w = await mount(fakeSource(), { modules: TEACHER });
  assert.equal(w.$('[data-action="new-exam"]'), null, 'W does not plan an exam');
  const wd = await openSheet(w);
  for (const a of ['save-sheet', 'publish-sheet']) assert.equal(wd.querySelector(`[data-action="${a}"]`), null, a);
  await w.unmount();

  const a = await mount(fakeSource(), { modules: ADMIN });
  assert.ok(a.$('[data-action="new-exam"]'));
  await a.unmount();
});

test('offline: the exams stay on screen and nothing that writes is offered', async () => {
  const m = await mount(fakeSource(), { modules: ADMIN });
  assert.ok(m.$('[data-action="new-exam"]'));
  online = false;
  await act(async () => void window.dispatchEvent(new window.Event('offline')));
  assert.ok(m.$('[data-plan="p1"]'));
  assert.ok(m.$('[data-action="new-exam"]').disabled);
  assert.ok(m.$('[data-part="offline-writes"]'));
  await openSheet(m);
  assert.equal(m.$('[data-action="save-sheet"]'), null);
  assert.equal(m.$('[data-action="publish-sheet"]'), null);
  for (const el of m.$('[data-dialog="date-sheet"]').querySelectorAll('input')) assert.ok(el.disabled);
  online = true;
  await act(async () => void window.dispatchEvent(new window.Event('online')));
  await m.unmount();
});

// ---------------------------------------------------------------- dialogs

test('New exam: classes in school order with select all, sent as one body; the API refusal is shown in the dialog', async () => {
  const said = 'Grade 10 already has an exam called Half-yearly 2026 in this window.';
  const source = fakeSource({ createPlan: new PlannerError(409, said) });
  const m = await mount(source, { modules: ADMIN });
  await click(m.$('[data-action="new-exam"]'));
  const d = m.$('[data-dialog="new-exam"]');
  assert.ok(d);
  assert.deepEqual([...d.querySelectorAll('[data-part="class-picker"] label')].map((l) => l.textContent), ['Grade 2', 'Grade 10'], 'school order, this campus only');
  assert.equal(d.querySelector('[data-field="name"]').value, 'Half-yearly 2026-27', 'the name is suggested from the type');
  await type(d.querySelector('[data-field="name"]'), '  ');
  await submit(d);
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.problems.name);
  await type(d.querySelector('[data-field="name"]'), '  Half-yearly 2026 ');
  await type(d.querySelector('[data-field="kind"]'), 'half_yearly');
  await click(d.querySelector('[data-action="select-all"]'));
  await type(d.querySelector('[data-field="total-marks"]'), '100');
  await type(d.querySelector('[data-field="pass-marks"]'), '35');
  await submit(d);
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.problems.window, 'the window is needed');
  assert.equal(source.calls.createPlan.length, 0);
  await m.unmount();
});

test('New exam: the type picks the term named after it and names the exam, and a type under another kind’s term is warned', async () => {
  const terms = ['Quarterly', 'Half-yearly', 'Annual'].map((name, i) => ({
    id: `t-${i}`, name, ordinal: i + 1, academicYear: '2026-27', branchId: 'branch-main', startsOn: null, endsOn: null,
  }));
  const source = fakeSource({ structure: { ...STRUCTURE, terms } });
  const m = await mount(source, { modules: ADMIN });
  await click(m.$('[data-action="new-exam"]'));
  const d = m.$('[data-dialog="new-exam"]');
  const term = () => d.querySelector('[data-field="term"]');
  const termText = () => term().textContent;
  assert.match(d.textContent, /Type of exam/);
  assert.match(d.textContent, /Report card term/);
  assert.match(termText(), /Half-yearly/, 'Half-yearly picks the Half-yearly term');
  assert.equal(d.querySelector('[data-field="name"]').value, 'Half-yearly 2026-27');
  assert.equal(d.querySelector('[data-part="kind-term-mismatch"]'), null);

  await type(d.querySelector('[data-field="kind"]'), 'annual');
  assert.match(termText(), /Annual/);
  assert.equal(d.querySelector('[data-field="name"]').value, 'Annual 2026-27', 'the name follows while it is the suggested one');

  await type(term(), 't-0');
  assert.match(termText(), /Quarterly/);
  // Quarterly is a kind now (S4-API-126), so an Annual exam under it is warned.
  assert.match(d.querySelector('[data-part="kind-term-mismatch"]').textContent, /Annual exam under the Quarterly term/);
  await type(term(), 't-1');
  assert.match(d.querySelector('[data-part="kind-term-mismatch"]').textContent, /Annual exam under the Half-yearly term/);

  await type(d.querySelector('[data-field="name"]'), 'Board practice');
  await type(d.querySelector('[data-field="kind"]'), 'pre_board');
  assert.match(termText(), /Half-yearly/, 'a term the person chose stays');
  assert.equal(d.querySelector('[data-field="name"]').value, 'Board practice', 'a name the person typed stays');
  await m.unmount();
});

test('New exam submits once the window is picked, and says the API sentence when it is refused', async () => {
  const said = 'Grade 10 already has an exam called Half-yearly 2026 in this window.';
  const source = fakeSource({ createPlan: new PlannerError(409, said) });
  const m = await mount(source, { modules: ADMIN });
  await click(m.$('[data-action="new-exam"]'));
  const d = m.$('[data-dialog="new-exam"]');
  await type(d.querySelector('[data-field="name"]'), ' Half-yearly 2026 ');
  await click(d.querySelector('[data-action="select-all"]'));
  await type(d.querySelector('[data-field="total-marks"]'), '100');
  // The date pickers are calendars in popovers; the window is set the way the tests of the other screens do, by a click on a day.
  for (const label of [t.newDialog.from, t.newDialog.to]) {
    await click([...d.querySelectorAll('[data-part="date-picker"]')].find((b) => b.getAttribute('aria-label').startsWith(label)));
    const day = window.document.querySelector('[role="gridcell"] button:not([disabled])');
    await click(day);
  }
  await submit(d);
  assert.equal(source.calls.createPlan.length, 1);
  const body = source.calls.createPlan[0];
  assert.equal(body.name, 'Half-yearly 2026');
  assert.equal(body.kind, 'half_yearly');
  assert.equal(body.academicYear, '2026-27');
  assert.equal(body.branchId, 'branch-main');
  assert.deepEqual(body.classIds, ['c2', 'c10']);
  assert.equal(body.totalMarks, 100);
  assert.equal(body.termId, undefined, 'no term chosen, none sent');
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, said);
  assert.ok(m.$('[data-dialog="new-exam"]'), 'the dialog stays so the person can fix it');
  await m.unmount();
});

test('a term named after a kind is read as that kind, in English or Hindi', () => {
  const labels = [plannerEn.kinds, plannerHi.kinds];
  assert.equal(kindOfTerm('Half-yearly', labels), 'half_yearly');
  assert.equal(kindOfTerm('Half Yearly Exam', labels), 'half_yearly');
  assert.equal(kindOfTerm('Annual', labels), 'annual');
  assert.equal(kindOfTerm('अर्धवार्षिक', labels), 'half_yearly');
  assert.equal(kindOfTerm('Pre-board', labels), 'pre_board');
  assert.equal(kindOfTerm('Quarterly', labels), 'quarterly', 'the Tamil Nadu first-term exam (S4-API-126)');
  assert.equal(kindOfTerm('त्रैमासिक', labels), 'quarterly');
  assert.equal(kindOfTerm('Term 1', labels), null);
  const terms = [{ id: 'q', name: 'Quarterly' }, { id: 'h', name: 'Half-yearly' }, { id: 'a', name: 'Annual' }];
  assert.equal(termForKind('half_yearly', terms, labels).id, 'h');
  assert.equal(termForKind('quarterly', terms, labels).id, 'q');
  assert.equal(termForKind('unit_test', terms, labels), null);
  assert.equal(termForKind('annual', [...terms, { id: 'a2', name: 'Annual (2)' }], labels), null, 'two candidates: nothing is guessed');
});

test('the date sheet: fields follow the API flags, status chips say where each paper is, a clash is warned', async () => {
  const source = fakeSource({ sheet: sheet(ROWS, { clashes: ['2026-09-15'] }) });
  const m = await mount(source, { modules: ADMIN });
  const d = await openSheet(m);
  assert.deepEqual(source.calls.dateSheet, ['e10']);
  const cells = (id) => ({
    date: d.querySelector(`[data-paper="${id}"] [data-part="date-picker"]`),
    time: d.querySelector(`[data-paper="${id}"] [data-field="starts-at"]`),
    duration: d.querySelector(`[data-paper="${id}"] [data-field="duration"]`),
    max: d.querySelector(`[data-paper="${id}"] [data-field="total-marks"]`),
    pass: d.querySelector(`[data-paper="${id}"] [data-field="pass-marks"]`),
  });
  const off = (c) => Object.fromEntries(Object.entries(c).map(([k, el]) => [k, el.disabled]));
  assert.deepEqual(off(cells('pa1')), { date: false, time: false, duration: false, max: false, pass: false }, 'a draft: everything');
  assert.deepEqual(off(cells('pa2')), { date: false, time: false, duration: true, max: true, pass: false }, 'published: the maximum is fixed');
  assert.deepEqual(off(cells('pa3')), { date: false, time: false, duration: true, max: true, pass: false }, 'marks entering: day and pass mark still move');
  assert.deepEqual(off(cells('pa4')), { date: true, time: true, duration: true, max: true, pass: true }, 'handed in: nothing');
  assert.deepEqual([...d.querySelectorAll('[data-part="status-chip"]')].map((c) => c.textContent), [t.statuses.draft, t.statuses.published, t.statuses.entering, t.statuses.handedIn]);
  assert.equal(cells('pa1').max.value, '100');
  assert.equal(cells('pa1').time.value, '09:30');
  assert.ok(d.querySelector('[data-part="clash"]'));
  assert.ok(d.querySelector('[data-paper="pa2"] a[data-action="open-in-studio"][href="/exams/studio?paper=pa2"]'), 'a Studio paper links to the Studio');
  assert.equal(d.querySelector('[data-paper="pa1"] a[data-action="open-in-studio"]'), null);
  assert.ok(d.querySelector('[data-paper="pa1"] [data-action="remove-subject"]'), 'a draft marks-only paper can be removed');
  assert.equal(d.querySelector('[data-paper="pa2"] [data-action="remove-subject"]'), null);
  assert.ok(d.querySelector('[data-action="save-sheet"]').disabled, 'nothing to save yet');
  await m.unmount();
});

test('an optional subject’s draft paper says it is not held without a day, and held once it has one', async () => {
  const rows = [
    row({ paperId: 'pe', subjectName: 'Physical Education', sitsOn: null, optional: true }),
    row({ paperId: 'pe2', subjectName: 'Yoga', sitsOn: '2026-09-18', optional: true }),
    row({ paperId: 'm', subjectName: 'Mathematics', sitsOn: null, optional: false }),
  ];
  const m = await mount(fakeSource({ sheet: sheet(rows) }), { modules: ADMIN });
  const d = await openSheet(m);
  assert.equal(d.querySelector('[data-paper="pe"] [data-part="optional"]').textContent, t.sheet.optionalNotHeld);
  assert.equal(d.querySelector('[data-paper="pe2"] [data-part="optional"]').textContent, t.sheet.optionalHeld);
  assert.equal(d.querySelector('[data-paper="m"] [data-part="optional"]'), null, 'a subject that is examined says nothing');
  await m.unmount();
});

test('Save sends one PUT with only what changed, and a removed subject as a drop', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: ADMIN });
  const d = await openSheet(m);
  await type(d.querySelector('[data-paper="pa1"] [data-field="total-marks"]'), '80');
  await type(d.querySelector('[data-paper="pa1"] [data-field="starts-at"]'), '10:00');
  await type(d.querySelector('[data-paper="pa3"] [data-field="pass-marks"]'), '');
  assert.equal(d.querySelector('[data-action="save-sheet"]').disabled, false);
  await click(d.querySelector('[data-action="save-sheet"]'));
  await settle();
  assert.deepEqual(source.calls.saveDateSheet, [['e10', [
    { paperId: 'pa1', totalMarks: 80, startsAt: '10:00' },
    { paperId: 'pa3', passMarks: null },
  ]]]);
  assert.match(d.textContent, new RegExp(t.sheet.saved));

  await click(d.querySelector('[data-paper="pa1"] [data-action="remove-subject"]'));
  assert.equal(d.querySelector('[data-paper="pa1"]').getAttribute('data-dropped'), 'true');
  await click(d.querySelector('[data-action="save-sheet"]'));
  await settle();
  assert.deepEqual(source.calls.saveDateSheet[1], ['e10', [{ paperId: 'pa1', drop: true }]]);
  await m.unmount();
});

test('Save: a bad number stops before the API, and a refusal is said in the dialog', async () => {
  const said = 'Maths cannot sit outside 2026-09-14 to 2026-09-26.';
  const source = fakeSource({ saveDateSheet: new PlannerError(422, said) });
  const m = await mount(source, { modules: ADMIN });
  const d = await openSheet(m);
  await type(d.querySelector('[data-paper="pa1"] [data-field="total-marks"]'), 'abc');
  await click(d.querySelector('[data-action="save-sheet"]'));
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, t.sheet.badNumber('Maths'));
  assert.equal(source.calls.saveDateSheet.length, 0);
  await type(d.querySelector('[data-paper="pa1"] [data-field="total-marks"]'), '90');
  await click(d.querySelector('[data-action="save-sheet"]'));
  await settle();
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, said);
  await m.unmount();
});

test('Publish asks first, then posts the publish call and says so', async () => {
  const source = fakeSource();
  const m = await mount(source, { modules: ADMIN });
  const d = await openSheet(m);
  await click(d.querySelector('[data-action="publish-sheet"]'));
  assert.equal(source.calls.publishDateSheet.length, 0, 'a confirm comes first');
  assert.match(d.textContent, new RegExp(t.sheet.confirmTitle));
  await click(d.querySelector('[data-action="publish-cancel"]'));
  assert.equal(source.calls.publishDateSheet.length, 0);
  await click(d.querySelector('[data-action="publish-sheet"]'));
  await click(d.querySelector('[data-action="publish-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.publishDateSheet, ['e10']);
  assert.match(d.textContent, new RegExp(t.sheet.published));
  await m.unmount();
});

test('Publish: the API sentence for a paper with no day is shown in the dialog', async () => {
  const said = 'Maths has no day yet, so the date sheet cannot be published.';
  const source = fakeSource({ publishDateSheet: new PlannerError(422, said) });
  const m = await mount(source, { modules: ADMIN });
  const d = await openSheet(m);
  await click(d.querySelector('[data-action="publish-sheet"]'));
  await click(d.querySelector('[data-action="publish-confirm"]'));
  await settle();
  assert.equal(d.querySelector('[data-part="dialog-error"]').textContent, said);
  await m.unmount();
});

test('the date sheet dialog has its own loading, error and no-permission states', async () => {
  let release;
  const slow = { ...fakeSource(), dateSheet: () => new Promise((r) => (release = r)) };
  const m = await mount(slow, { modules: ADMIN });
  await click(m.$('[data-action="open-sheet"][data-exam="e10"]'));
  assert.ok(m.$('[data-dialog="date-sheet"] [data-state="loading"]'));
  await act(async () => release(sheet(ROWS)));
  await settle();
  assert.ok(m.$('[data-paper="pa1"]'));
  await m.unmount();

  const broken = fakeSource({ dateSheet: new PlannerError(500) });
  const e = await mount(broken, { modules: ADMIN });
  await click(e.$('[data-action="open-sheet"][data-exam="e10"]'));
  await settle();
  assert.ok(e.$('[data-dialog="date-sheet"] [data-state="error"]'));
  await click(e.$('[data-action="retry-sheet"]'));
  await settle();
  assert.equal(broken.calls.dateSheet.length, 2);
  await e.unmount();

  const denied = await mount(fakeSource({ dateSheet: new PlannerError(403) }), { modules: ADMIN });
  await click(denied.$('[data-action="open-sheet"][data-exam="e10"]'));
  await settle();
  assert.ok(denied.$('[data-dialog="date-sheet"] [data-state="no-permission"]'));
  await denied.unmount();
});

test('Hindi: the screen and the dialogs speak Hindi', async () => {
  const hi = stringsFor('hi').examPlanner;
  const m = await mount(fakeSource(), { modules: ADMIN, locale: 'hi' });
  assert.match(m.text(), new RegExp(hi.title));
  assert.equal(m.$('[data-plan="p1"] [data-part="plan-kind"]').textContent, hi.kinds.half_yearly);
  await click(m.$('[data-action="new-exam"]'));
  assert.match(m.$('[data-dialog="new-exam"]').textContent, new RegExp(hi.newDialog.lead));
  await m.unmount();
});

// ------------------------------------------------------- exams as accordions

/*
 * S4-WEB-134. Owner, 2026-11-20: every exam should be an accordion that opens
 * to its classes, because the page grows with every exam.
 */
const TWO_PLANS = [
  PLANS[0],
  { ...PLANS[0], id: 'p2', name: 'Unit Test 1', kind: 'unit_test', classes: [klass({ examId: 'e30', classId: 'c30', className: 'Std 3' })] },
];

test('with several exams each is closed, says how many classes it has, and opens to them', async () => {
  const m = await mount(fakeSource({ plans: TWO_PLANS }), { modules: ADMIN });
  for (const id of ['p1', 'p2']) {
    const card = m.$(`[data-plan="${id}"]`);
    assert.equal(card.dataset.open, 'false', id);
    assert.equal(card.querySelector('[data-action="toggle-plan"]').getAttribute('aria-expanded'), 'false');
    assert.equal(card.querySelector('[data-part="plan-classes"]'), null, 'no class rows while closed');
  }
  assert.equal(m.$('[data-plan="p1"] [data-part="plan-count"]').textContent, '2 classes');
  assert.equal(m.$('[data-plan="p2"] [data-part="plan-count"]').textContent, '1 class');

  await click(m.$('[data-plan="p2"] [data-action="toggle-plan"]'));
  await settle();
  const toggle = m.$('[data-plan="p2"] [data-action="toggle-plan"]');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.ok(m.$(`#${toggle.getAttribute('aria-controls')}`), 'the button names the panel it opens');
  assert.ok(m.$('[data-plan="p2"] [data-action="open-marks"][data-exam="e30"]'), 'the class rows, with Marks');
  assert.equal(m.$('[data-plan="p1"] [data-part="plan-classes"]'), null, 'the other exam stays closed');

  const d = await openSheet(m, 'e30');
  assert.ok(d, 'a class row still opens its date sheet');
  await m.unmount();
});

test('an open exam closes again, and a single exam opens by itself', async () => {
  const m = await mount(fakeSource({ plans: TWO_PLANS }), { modules: ADMIN });
  await click(m.$('[data-plan="p1"] [data-action="toggle-plan"]'));
  await settle();
  assert.ok(m.$('[data-plan="p1"] [data-part="plan-classes"]'));
  await click(m.$('[data-plan="p1"] [data-action="toggle-plan"]'));
  await settle(); await settle();
  assert.equal(m.$('[data-plan="p1"] [data-action="toggle-plan"]').getAttribute('aria-expanded'), 'false');
  await m.unmount();

  const one = await mount(fakeSource(), { modules: ADMIN });
  assert.equal(one.$('[data-plan="p1"] [data-action="toggle-plan"]').getAttribute('aria-expanded'), 'true');
  assert.ok(one.$('[data-plan="p1"] [data-part="plan-classes"]'));
  await one.unmount();
});
