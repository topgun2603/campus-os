import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Teacher appraisal (S4-WEB-07): the console's half of S4-API-08.
 *
 * Held here: the five states (loading, empty, offline, error, no-permission)
 * and the two languages; that the controls follow the flags the API puts on
 * each cycle and never the name of a role; that evidence is drawn read-only
 * with its source beside it and has no input anywhere; that a teacher scores
 * nobody and finalises nothing; that a finalised appraisal is drawn locked
 * with only the teacher's one acknowledgement left; and that the source sends
 * the right requests and shows the API's own sentence when it refuses.
 */
const HERE = dirname(fileURLToPath(import.meta.url));

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/appraisal',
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
const { AppraisalScreen, sectionStatus, writeFailure } = await import('../dist-test/appraisal/AppraisalScreen.js');
const { COMPETENCIES, EVIDENCE_KEYS, percent, runningMean, scoreOf, dayLabel } = await import('../dist-test/appraisal/appraisal.js');
const { apiAppraisalSource, AppraisalError } = await import('../dist-test/appraisal/appraisal.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { ICON_NAMES } = await import('../dist-test/shell/icons.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;

// ------------------------------------------------------------------ data

const summary = (over = {}) => ({
  id: 'cy-1',
  branchId: 'branch-main',
  staffId: 'st-1',
  teacherName: 'R. Iyer',
  employeeNo: 'EMP-1',
  title: 'Annual appraisal 2026-27',
  periodStart: '2026-04-01',
  periodEnd: '2027-03-31',
  status: 'open',
  appraiserName: 'Sunita Rao',
  scored: 2,
  overallScore: null,
  selfReviewed: false,
  acknowledged: false,
  isMine: false,
  ...over,
});
const evidence = (over = {}) => ({
  linked: true,
  frozen: false,
  computedAt: '2026-10-28T04:00:00.000Z',
  items: [
    { key: 'attendance_on_time', count: 41, of: 46, source: 'attendance_mark: register sessions this teacher marked, synced by the end of the day after the register date' },
    { key: 'homework_set', count: 12, of: 12, source: 'homework: pieces of homework this teacher set in the period' },
    { key: 'homework_checked', count: 0, of: 0, source: 'homework_submission: hand-ins marked or returned' },
    { key: 'marks_on_time', count: 3, of: 4, source: 'exam_mark_sheet: mark sheets submitted within 7 days of the exam ending' },
  ],
  ...over,
});
const score = (competency, n, comment = null) => ({ competency, score: n, comment, scoredBy: 'Sunita Rao', scoredAt: '2026-10-28T04:00:00.000Z' });
const detail = (over = {}) => ({
  ...summary(),
  selfReview: null,
  selfReviewedAt: null,
  summary: null,
  finalisedAt: null,
  finalisedBy: null,
  acknowledgedAt: null,
  acknowledgement: null,
  scores: [score('subject_knowledge', 4, 'Explains with worked examples'), score('student_care', 5)],
  evidence: evidence(),
  canSelfReview: false,
  canScore: false,
  canFinalise: false,
  canAcknowledge: false,
  ...over,
});
const FULL = COMPETENCIES.map((c, i) => score(c, 3 + (i % 3)));
const APPRAISER_VIEW = detail({ canScore: true });
const TEACHER_VIEW = detail({ ...summary({ isMine: true }), canSelfReview: true });
const FINAL_VIEW = detail({
  status: 'finalised',
  scored: 5,
  overallScore: 4,
  scores: FULL,
  summary: 'A steady year.',
  finalisedAt: '2026-10-28T05:00:00.000Z',
  finalisedBy: 'Sunita Rao',
  evidence: evidence({ frozen: true }),
  selfReview: 'Ran two remedial weeks.',
});
const OPTIONS = {
  teachers: [
    { id: 'st-1', branchId: 'branch-main', name: 'R. Iyer', employeeNo: 'EMP-1', hasLogin: true },
    { id: 'st-9', branchId: 'branch-main', name: 'No Login', employeeNo: 'EMP-9', hasLogin: false },
  ],
  appraisers: [{ userId: 'u-hod', name: 'Sunita Rao', branchId: 'branch-main' }],
};

/** A source that remembers what it was asked, and answers from a script. */
function fakeSource(over = {}) {
  const calls = { list: 0, detail: [], options: 0, open: [], selfReview: [], score: [], finalise: [], acknowledge: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  const view = (id) => (over.views?.[id] ?? over.view ?? APPRAISER_VIEW);
  return {
    calls,
    async list() {
      calls.list += 1;
      fail('list');
      return over.list ?? [summary(), summary({ id: 'cy-2', teacherName: 'M. Rao', status: 'finalised', scored: 5, overallScore: 4.2 })];
    },
    async detail(id) {
      calls.detail.push(id);
      fail('detail');
      return { ...view(id), id };
    },
    async options() {
      calls.options += 1;
      fail('options');
      return over.options ?? OPTIONS;
    },
    async open(d) {
      calls.open.push(d);
      fail('open');
      return detail({ teacherName: 'R. Iyer' });
    },
    async selfReview(id, text) {
      calls.selfReview.push([id, text]);
      fail('selfReview');
      return { ...TEACHER_VIEW, id, selfReview: text, selfReviewed: true };
    },
    async score(id, competency, n, comment) {
      calls.score.push([id, competency, n, comment]);
      fail('score');
      const rest = APPRAISER_VIEW.scores.filter((s) => s.competency !== competency);
      return { ...APPRAISER_VIEW, id, scores: [...rest, score(competency, n, comment || null)] };
    },
    async finalise(id, text) {
      calls.finalise.push([id, text]);
      fail('finalise');
      return { ...FINAL_VIEW, id, summary: text };
    },
    async acknowledge(id, note) {
      calls.acknowledge.push([id, note]);
      fail('acknowledge');
      return { ...FINAL_VIEW, id, acknowledgedAt: '2026-10-29T05:00:00.000Z', acknowledgement: note.trim() || null };
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));

async function mount(source, { modules, ctx, locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(AppraisalScreen, { source }));
  await act(async () => {
    root.render(
      h(
        TenantProvider,
        { value: tenant(ctx) },
        modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen,
      ),
    );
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
  const proto =
    el.tagName === 'SELECT'
      ? window.HTMLSelectElement.prototype
      : el.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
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

const ADMIN = [{ key: 'appraisal', level: 'A' }];
const APPRAISER = [{ key: 'appraisal', level: 'W' }];
const TEACHER = [{ key: 'appraisal', level: 'R' }];

const openCycle = async ($, id = 'cy-1') => {
  await click($(`[data-cycle="${id}"] [data-action="open"]`));
  await settleMotion();
  await settle();
};

// ------------------------------------------------------------- helpers

test('percent, running mean, scores and dates', () => {
  assert.equal(percent({ count: 41, of: 46 }), 89);
  assert.equal(percent({ count: 0, of: 0 }), null, 'nothing to measure is not 0% and not 100%');
  assert.equal(percent({ count: 3, of: 3 }), 100);
  assert.equal(runningMean([]), null);
  assert.equal(runningMean([{ score: 4 }, { score: 5 }]), 4.5);
  assert.equal(scoreOf(FULL, 'student_care')?.competency, 'student_care');
  assert.equal(scoreOf([], 'student_care'), undefined);
  assert.equal(COMPETENCIES.length, 5);
  assert.equal(EVIDENCE_KEYS.length, 4);
  assert.match(dayLabel('2026-04-01', 'en'), /2026/);
  assert.equal(dayLabel('nonsense', 'en'), 'nonsense');
});

test('sectionStatus: which state each situation is in', () => {
  const base = { t, loaded: false, empty: false, failure: null, offline: false, roles: ['teacher'], onRetry: noop };
  assert.equal(sectionStatus(base).kind, 'loading');
  assert.equal(sectionStatus({ ...base, loaded: true }).kind, 'ready');
  assert.equal(sectionStatus({ ...base, loaded: true, empty: true }).kind, 'empty');
  assert.equal(sectionStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(sectionStatus({ ...base, failure: 404 }).kind, 'noPermission', 'a cycle that is not yours reads as no permission');
  assert.equal(sectionStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(sectionStatus({ ...base, failure: 0, offline: true }).what, t.appraisal.offline);
  assert.equal(sectionStatus({ ...base, failure: 500 }).wrote, 'nothing');
  assert.equal(writeFailure(t, new AppraisalError(409, 'This appraisal is finalised and locked.')), 'This appraisal is finalised and locked.');
  assert.equal(writeFailure(t, new AppraisalError(0)), t.appraisal.offlineWrite);
  assert.equal(writeFailure(t, new AppraisalError(500)), t.appraisal.actionFailed);
});

// ---------------------------------------------------------------- list

test('list loading: the skeleton mirrors the card and nothing is offered', async () => {
  let release;
  const source = { ...fakeSource(), list: () => new Promise((r) => (release = r)) };
  const { $, unmount } = await mount(source, { modules: ADMIN });
  assert.ok($('[data-part="skeleton"]'));
  assert.equal($('[data-panel="cycles"]'), null);
  await act(async () => release([summary()]));
  await settle();
  assert.ok($('[data-panel="cycles"]'));
  assert.equal($('[data-part="skeleton"]'), null);
  await unmount();
});

test('list ready: each cycle with its teacher, status, scored count and overall', async () => {
  const { $, $$, unmount } = await mount(fakeSource(), { modules: APPRAISER });
  assert.equal($$('[data-cycle]').length, 2);
  assert.equal($('[data-cycle="cy-1"] [data-part="teacher"]').textContent, 'R. Iyer');
  assert.equal($('[data-cycle="cy-1"] [data-part="status"]').textContent, t.appraisal.list.status.open);
  assert.equal($('[data-cycle="cy-2"] [data-part="status"]').textContent, t.appraisal.list.status.finalised);
  assert.match($('[data-cycle="cy-2"]').textContent, /Overall 4\.2/);
  assert.match($('[data-cycle="cy-1"]').textContent, /2 of 5 scored/);
  assert.ok($('[data-part="hr-notice"]'));
  await unmount();
});

test('list empty: a teacher with nothing opened sees the empty state; an admin still gets the form to open the first', async () => {
  const teacher = await mount(fakeSource({ list: [] }), { modules: TEACHER });
  assert.match(teacher.text(), new RegExp(t.appraisal.empty));
  assert.equal(teacher.$('[data-action="open-cycle"]'), null);
  await teacher.unmount();

  const admin = await mount(fakeSource({ list: [] }), { modules: ADMIN });
  assert.ok(admin.$('[data-action="open-cycle"]'));
  assert.ok(admin.$('[data-part="no-cycles"]'));
  await admin.unmount();
});

test('list error and no-permission', async () => {
  const bad = await mount(fakeSource({ list: new AppraisalError(500) }), { modules: ADMIN });
  assert.match(bad.text(), new RegExp(t.appraisal.failed));
  await bad.unmount();

  const refused = await mount(fakeSource({ list: new AppraisalError(403) }), { modules: ADMIN });
  assert.match(refused.text(), new RegExp(t.states.cannotOpen(t.appraisal.module)));
  assert.equal(refused.$('[data-panel="cycles"]'), null);
  await refused.unmount();
});

test('list offline: with nothing loaded it is the error state; loaded, a banner over what we had and no writes', async () => {
  online = false;
  const failed = await mount(fakeSource({ list: new AppraisalError(0) }), { modules: ADMIN });
  assert.match(failed.text(), new RegExp(t.appraisal.offline));
  await failed.unmount();

  online = true;
  const { $, unmount } = await mount(fakeSource(), { modules: ADMIN });
  assert.equal($('[data-state="offline"]'), null);
  assert.ok($('[data-action="open-cycle"]'));
  online = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  assert.ok($('[data-state="offline"]'), 'the banner');
  assert.ok($('[data-cycle="cy-1"]'), 'what we had is still on screen');
  assert.equal($('[data-action="open-cycle"]'), null, 'no opening a cycle offline');
  assert.equal($('[data-part="offline-write"]').textContent, t.appraisal.offlineWrite);
  online = true;
  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  assert.equal($('[data-state="offline"]'), null);
  assert.ok($('[data-action="open-cycle"]'));
  await unmount();
});

// ------------------------------------------------------------- opening

test('opening a cycle is for appraisal A only, asks for options only then, and sends the right body', async () => {
  const w = fakeSource();
  const appraiser = await mount(w, { modules: APPRAISER });
  assert.equal(appraiser.$('[data-action="open-cycle"]'), null, 'W cannot open a cycle');
  assert.equal(w.calls.options, 0, 'the teacher and appraiser lists are never requested without A');
  await appraiser.unmount();

  const source = fakeSource();
  const { $, text, unmount } = await mount(source, { modules: ADMIN });
  await click($('[data-action="open-cycle"]'));
  assert.ok($('[data-form="open"]').closest('[role="dialog"]'), 'the cycle form opens in a dialog, not under the page');
  await settleMotion();
  assert.equal(source.calls.options, 1);
  assert.equal($('[data-action="open-save"]').disabled, true, 'nothing chosen yet');
  await type($('#open-teacher'), 'st-9');
  assert.ok($('[data-part="no-login"]'), 'a teacher with no login is flagged before the cycle is opened');
  await type($('#open-teacher'), 'st-1');
  assert.equal($('[data-part="no-login"]'), null);
  await type($('#open-appraiser'), 'u-hod');
  await type($('#open-title'), '  Annual appraisal 2026-27 ');
  await type($('#open-from'), '2027-03-31');
  await type($('#open-to'), '2026-04-01');
  assert.equal($('[data-action="open-save"]').disabled, true, 'a period that ends before it starts is not accepted');
  await type($('#open-from'), '2026-04-01');
  await type($('#open-to'), '2027-03-31');
  await submit($('[data-form="open"]'));
  await settleMotion();
  assert.deepEqual(source.calls.open, [
    { staffId: 'st-1', appraiserUserId: 'u-hod', title: 'Annual appraisal 2026-27', periodStart: '2026-04-01', periodEnd: '2027-03-31' },
  ]);
  assert.match(text(), /A cycle was opened for R\. Iyer\./);
  assert.equal($('[data-form="open"]'), null);
  assert.equal(source.calls.list >= 2, true, 'the list is re-read');
  await unmount();
});

test('opening shows the API’s own sentence when it refuses', async () => {
  const source = fakeSource({ open: new AppraisalError(409, 'This teacher already has an appraisal for that period.') });
  const { $, unmount } = await mount(source, { modules: ADMIN });
  await click($('[data-action="open-cycle"]'));
  assert.ok($('[data-form="open"]').closest('[role="dialog"]'), 'the cycle form opens in a dialog, not under the page');
  await settleMotion();
  await type($('#open-teacher'), 'st-1');
  await type($('#open-appraiser'), 'u-hod');
  await type($('#open-title'), 'Again');
  await type($('#open-from'), '2026-04-01');
  await type($('#open-to'), '2027-03-31');
  await submit($('[data-form="open"]'));
  assert.equal($('[data-part="open-error"]').textContent, 'This teacher already has an appraisal for that period.');
  await unmount();
});

// -------------------------------------------------------------- detail

test('detail: loading, then the evidence with its source, the five competencies and the notice', async () => {
  let release;
  const base = fakeSource();
  const source = { ...base, detail: () => new Promise((r) => (release = r)) };
  const { $, $$, unmount } = await mount(source, { modules: APPRAISER });
  await click($('[data-cycle="cy-1"] [data-action="open"]'));
  await settleMotion();
  assert.ok($('[data-part="skeleton"]'), 'the skeleton while it loads');
  await act(async () => release(APPRAISER_VIEW));
  await settle();
  assert.ok($('[data-panel="evidence"]'));
  assert.equal($('[data-evidence="attendance_on_time"] [data-part="figure"]').textContent, '41 of 46 · 89%');
  assert.equal($('[data-evidence="homework_set"] [data-part="figure"]').textContent, '12 of 12');
  assert.equal($('[data-evidence="homework_checked"] [data-part="figure"]').textContent, t.appraisal.detail.nothingToMeasure);
  assert.equal($('[data-evidence="marks_on_time"] [data-part="figure"]').textContent, '3 of 4 · 75%');
  for (const key of EVIDENCE_KEYS) {
    assert.match($(`[data-evidence="${key}"] [data-part="source"]`).textContent, /: \S/, `${key} shows where it came from`);
  }
  assert.equal($$('[data-competency]').length, 5);
  assert.match($('[data-part="evidence-mode"]').textContent, new RegExp(t.appraisal.detail.live));
  assert.ok($('[data-part="no-ai"]'), 'it says no model scores');
  await unmount();
});

test('evidence has no input anywhere: it cannot be typed in, only read', async () => {
  const { $, unmount } = await mount(fakeSource({ view: detail({ canScore: true, canSelfReview: true, canFinalise: true }) }), { modules: APPRAISER });
  await openCycle($);
  assert.equal($('[data-panel="evidence"] input, [data-panel="evidence"] textarea, [data-panel="evidence"] select, [data-panel="evidence"] button'), null);
  await unmount();
});

test('detail for a teacher with no login says nothing can be attributed rather than showing zeros', async () => {
  const source = fakeSource({ view: detail({ evidence: evidence({ linked: false, items: EVIDENCE_KEYS.map((key) => ({ key, count: 0, of: 0, source: 's' })) }) }) });
  const { $, unmount } = await mount(source, { modules: APPRAISER });
  await openCycle($);
  assert.ok($('[data-part="evidence-unlinked"]'));
  assert.equal($('[data-evidence]'), null);
  await unmount();
});

test('detail no-permission: a cycle that is not yours reads as no permission, with no data', async () => {
  const source = fakeSource({ views: {} });
  source.detail = async () => {
    throw new AppraisalError(404);
  };
  const { $, text, unmount } = await mount(source, { modules: TEACHER });
  await openCycle($);
  assert.match(text(), new RegExp(t.states.cannotOpen(t.appraisal.module)));
  assert.equal($('[data-panel="evidence"]'), null);
  await click($('[data-action="back"]'));
  await settleMotion();
  assert.ok($('[data-panel="cycles"]'), 'back to the list');
  await unmount();
});

test('detail error: the retry asks again', async () => {
  let fails = true;
  const source = fakeSource();
  source.detail = async (id) => {
    source.calls.detail.push(id);
    if (fails) throw new AppraisalError(500);
    return APPRAISER_VIEW;
  };
  const { $, text, unmount } = await mount(source, { modules: APPRAISER });
  await openCycle($);
  assert.match(text(), new RegExp(t.appraisal.failed));
  fails = false;
  const retry = [...window.document.querySelectorAll('button')].find((b) => /try again|retry/i.test(b.textContent));
  assert.ok(retry, 'a retry control');
  await click(retry);
  await settle();
  assert.ok($('[data-panel="evidence"]'));
  await unmount();
});

// ------------------------------------------------------------- scoring

test('the appraiser scores a competency: the right request, the saved notice, the new score on screen', async () => {
  const source = fakeSource();
  const { $, text, unmount } = await mount(source, { modules: APPRAISER });
  await openCycle($);
  assert.equal($('[data-competency="lesson_delivery"] [data-part="score"]').textContent, t.appraisal.detail.notScored);
  const form = $('[data-competency="lesson_delivery"] [data-form="score"]');
  assert.equal(form.querySelector('[data-action="score-save"]').disabled, true, 'no score picked yet');
  await click(form.querySelector('[data-score="4"]'));
  await type(form.querySelector('textarea'), '  Clear and well paced ');
  await submit(form);
  await settle();
  assert.deepEqual(source.calls.score, [['cy-1', 'lesson_delivery', 4, '  Clear and well paced ']]);
  assert.match(text(), /Lesson delivery was saved\./);
  assert.equal($('[data-competency="lesson_delivery"] [data-part="score"]').textContent, '4 of 5');
  await unmount();
});

test('a teacher is shown their scores and comments but no way to score; the finalise panel is absent', async () => {
  const source = fakeSource({ view: detail({ ...summary({ isMine: true }), canSelfReview: true }) });
  const { $, $$, unmount } = await mount(source, { modules: TEACHER });
  await openCycle($);
  assert.equal($$('[data-form="score"]').length, 0, 'no score form for the teacher');
  assert.equal($$('[data-score]').length, 0);
  assert.equal($('[data-panel="finalise"]'), null);
  assert.match($('[data-competency="subject_knowledge"]').textContent, /Explains with worked examples/);
  assert.ok($('[data-form="self-review"]'));
  await unmount();
});

test('the controls follow the cycle’s flags and never the name of a role', async () => {
  // A user whose role is literally called "principal" but whom the API flags can do nothing here.
  const source = fakeSource({ view: detail() });
  const { $, $$, unmount } = await mount(source, { modules: ADMIN, ctx: { user: { id: 'u', name: 'P', roles: ['principal'] } } });
  await openCycle($);
  assert.equal($$('[data-form]').length, 0);
  assert.ok($('[data-part="read-only"]'));
  await unmount();

  const named = fakeSource({ view: detail({ canScore: true }) });
  const other = await mount(named, { modules: TEACHER, ctx: { user: { id: 'u', name: 'T', roles: ['teacher'] } } });
  await openCycle(other.$);
  assert.equal(other.$$('[data-form="score"]').length, 5, 'flagged, so scoring is offered whatever the role is called');
  await other.unmount();
});

test('a refused score shows the API’s sentence and keeps what was typed', async () => {
  const source = fakeSource({ score: new AppraisalError(403, 'A teacher cannot score themself.') });
  const { $, unmount } = await mount(source, { modules: APPRAISER });
  await openCycle($);
  const form = $('[data-competency="student_care"] [data-form="score"]');
  await click(form.querySelector('[data-score="2"]'));
  await submit(form);
  assert.equal($('[data-competency="student_care"] [data-part="score-error"]').textContent, 'A teacher cannot score themself.');
  assert.equal($('[data-competency="student_care"] [data-score="2"]').getAttribute('aria-checked'), 'true');
  await unmount();
});

// ---------------------------------------------------------- self-review

test('the teacher writes their self-review', async () => {
  const source = fakeSource({ view: TEACHER_VIEW });
  const { $, text, unmount } = await mount(source, { modules: TEACHER });
  await openCycle($);
  assert.equal($('[data-action="self-save"]').disabled, true, 'empty text is not saved');
  await type($('[data-form="self-review"] textarea'), '  Ran two remedial weeks. ');
  await submit($('[data-form="self-review"]'));
  await settle();
  assert.deepEqual(source.calls.selfReview, [['cy-1', 'Ran two remedial weeks.']]);
  assert.match(text(), new RegExp(t.appraisal.detail.selfSaved));
  await unmount();
});

test('an appraiser reads the self-review but cannot write it; with none written it says so', async () => {
  const none = await mount(fakeSource({ view: APPRAISER_VIEW }), { modules: APPRAISER });
  await openCycle(none.$);
  assert.equal(none.$('[data-form="self-review"]'), null);
  assert.ok(none.$('[data-part="self-none"]'));
  await none.unmount();

  const written = await mount(fakeSource({ view: detail({ selfReview: 'My own words' }) }), { modules: APPRAISER });
  await openCycle(written.$);
  assert.equal(written.$('[data-part="self-text"]').textContent, 'My own words');
  assert.equal(written.$('[data-form="self-review"]'), null);
  await written.unmount();
});

// ------------------------------------------------------------ finalise

test('finalising: needs all five scored, then a summary, and sends it once', async () => {
  const partial = await mount(fakeSource({ view: detail({ canScore: true, canFinalise: false }) }), { modules: APPRAISER });
  await openCycle(partial.$);
  assert.ok(partial.$('[data-part="finalise-needs"]'));
  assert.equal(partial.$('[data-form="finalise"]'), null);
  await partial.unmount();

  const source = fakeSource({ view: detail({ canScore: true, canFinalise: true, scores: FULL, scored: 5 }) });
  const { $, text, unmount } = await mount(source, { modules: APPRAISER });
  await openCycle($);
  assert.equal($('[data-action="finalise"]').disabled, true, 'a summary is required');
  await type($('#finalise-summary'), ' A steady year. ');
  await submit($('[data-form="finalise"]'));
  await settle();
  assert.deepEqual(source.calls.finalise, [['cy-1', 'A steady year.']]);
  assert.match(text(), /was finalised and is now locked/);
  assert.equal($('[data-form="score"]'), null, 'locked: no score forms any more');
  assert.equal($('[data-form="finalise"]'), null);
  assert.ok($('[data-part="locked"], [data-part="read-only"]'));
  assert.equal($('[data-evidence-frozen]'), null);
  assert.equal($('[data-panel="evidence"]').dataset.frozen, 'true');
  await unmount();
});

test('a second finalise is refused by the API and the screen shows its sentence', async () => {
  const source = fakeSource({
    view: detail({ canScore: true, canFinalise: true, scores: FULL, scored: 5 }),
    finalise: new AppraisalError(409, 'This appraisal was already finalised.'),
  });
  const { $, unmount } = await mount(source, { modules: APPRAISER });
  await openCycle($);
  await type($('#finalise-summary'), 'Again');
  await submit($('[data-form="finalise"]'));
  assert.equal($('[data-part="finalise-error"]').textContent, 'This appraisal was already finalised.');
  await unmount();
});

test('a finalised appraisal is drawn locked: frozen evidence, summary, overall, and not one editable field', async () => {
  const { $, $$, unmount } = await mount(fakeSource({ view: FINAL_VIEW }), { modules: APPRAISER });
  await openCycle($);
  assert.equal($$('[data-form]').length, 0);
  assert.equal($$('textarea, input').length, 0);
  assert.match($('[data-part="overall"]').textContent, /4\.0/);
  assert.equal($('[data-part="summary"]').textContent, 'A steady year.');
  assert.match($('[data-part="evidence-mode"]').textContent, new RegExp(t.appraisal.detail.frozen));
  assert.equal($('[data-part="read-only"]').textContent, t.appraisal.detail.locked);
  assert.equal($('[data-part="self-text"]').textContent, 'Ran two remedial weeks.');
  await unmount();
});

// ---------------------------------------------------------- acknowledge

test('the teacher acknowledges a finalised appraisal, once', async () => {
  const source = fakeSource({ view: { ...FINAL_VIEW, canAcknowledge: true, isMine: true } });
  const { $, $$, unmount } = await mount(source, { modules: TEACHER });
  await openCycle($);
  assert.equal($$('[data-form]').length, 1, 'the acknowledgement is the only thing left to do');
  await type($('#ack-note'), ' Read and understood. ');
  await submit($('[data-form="acknowledge"]'));
  await settle();
  assert.deepEqual(source.calls.acknowledge, [['cy-1', ' Read and understood. ']]);
  assert.ok($('[data-part="acknowledged"]'));
  assert.equal($('[data-part="ack-note"]').textContent, 'Read and understood.');
  assert.equal($('[data-form="acknowledge"]'), null, 'once');
  assert.equal($('[data-panel="evidence"]').dataset.frozen, 'true', 'acknowledging unlocks nothing');
  await unmount();
});

test('only the teacher is offered the acknowledgement; an appraiser sees it as pending by its absence', async () => {
  const { $, unmount } = await mount(fakeSource({ view: FINAL_VIEW }), { modules: APPRAISER });
  await openCycle($);
  assert.equal($('[data-panel="acknowledgement"]'), null);
  await unmount();
});

test('offline in the detail: a banner over what we had, and no writes', async () => {
  online = true;
  const { $, unmount } = await mount(fakeSource({ view: detail({ canScore: true, canSelfReview: true }) }), { modules: APPRAISER });
  await openCycle($);
  assert.equal($('[data-competency="lesson_delivery"] [data-action="score-save"]').disabled, true);
  online = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  assert.ok($('[data-state="offline"]'));
  assert.equal($('[data-form="score"]'), null, 'no scoring offline');
  assert.ok($('[data-panel="evidence"]'), 'what we had is still on screen');
  online = true;
  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  assert.equal($('[data-state="offline"]'), null);
  await unmount();
});

// ------------------------------------------------------------- language

test('the rail has the section, with an icon that exists, in both languages', () => {
  const item = NAV.flatMap((g) => g.items).find((i) => i.to === '/appraisal');
  assert.ok(item, 'a rail item');
  assert.equal(item.module, 'appraisal', 'gated on its own cell, not staff_hr_payroll');
  assert.ok(ICON_NAMES.includes(item.icon));
  assert.match(stringsFor('hi').nav.items['Teacher appraisal'], /[ऀ-ॿ]/);
  assert.equal(t.nav.items['Teacher appraisal'], 'Teacher appraisal');
});

test('Hindi: the whole screen is in Hindi', async () => {
  const hi = stringsFor('hi');
  const { $, text, unmount } = await mount(fakeSource({ view: FINAL_VIEW }), { modules: APPRAISER, locale: 'hi' });
  assert.match(text(), new RegExp(hi.appraisal.title));
  assert.match(text(), new RegExp(hi.appraisal.hrNotice.slice(0, 12)));
  await openCycle($);
  assert.match(text(), new RegExp(hi.appraisal.detail.evidenceHeading));
  assert.match(text(), new RegExp(hi.appraisal.competency.student_care.name));
  assert.match(text(), new RegExp(hi.appraisal.noAi.slice(0, 10)));
  await unmount();
});

test('every English string has a Hindi one, and a function is a function in both', () => {
  const en = stringsFor('en').appraisal;
  const hi = stringsFor('hi').appraisal;
  const walk = (a, b, path) => {
    assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), `${path} has the same keys`);
    for (const key of Object.keys(a)) {
      const here = `${path}.${key}`;
      assert.equal(typeof a[key], typeof b[key], here);
      if (typeof a[key] === 'object') walk(a[key], b[key], here);
      else if (typeof a[key] === 'string') {
        assert.ok(a[key].length > 0 && b[key].length > 0, `${here} is not empty`);
        assert.ok(b[key] !== a[key] || /^[A-Za-z0-9 ]{0,12}$/.test(a[key]), `${here} is translated`);
      }
    }
  };
  walk(en, hi, 'appraisal');
  assert.match(hi.list.scored(3), /3/);
  assert.match(hi.detail.ratio(3, 4), /3/);
});

test('animation goes through Framer Motion: no hand-rolled transitions in the screen', () => {
  const src = readFileSync(join(HERE, '..', 'src', 'appraisal', 'AppraisalScreen.tsx'), 'utf8');
  assert.match(src, /from 'framer-motion'/);
  assert.ok(!/transition-|animate-|@keyframes|requestAnimationFrame/.test(src));
});

test('no AI: the screen and its source never touch a proposal or a model', () => {
  for (const file of ['AppraisalScreen.tsx', 'appraisal.source.ts', 'appraisal.ts']) {
    const src = readFileSync(join(HERE, '..', 'src', 'appraisal', file), 'utf8');
    assert.ok(!/ai_proposal|\/v1\/ai|suggest/i.test(src.replace(/no model scores or suggests/gi, '')), file);
  }
});

// --------------------------------------------------------------- the API

test('the API source asks for the right routes, sends the right bodies, and maps failures to the status the screen reads', async () => {
  const seen = [];
  const reply = (status, body) => ({
    data: status < 300 ? body : undefined,
    error: status < 300 ? undefined : body,
    response: { ok: status < 300, status },
  });
  let next = reply(200, { items: [summary()] });
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
    PUT: async (...a) => (seen.push(['PUT', ...a]), next),
  };
  const source = apiAppraisalSource(client);
  assert.equal((await source.list()).length, 1);
  next = reply(200, APPRAISER_VIEW);
  await source.detail('cy-1');
  next = reply(200, OPTIONS);
  await source.options();
  next = reply(201, APPRAISER_VIEW);
  await source.open({ staffId: 's', appraiserUserId: 'u', title: 'T', periodStart: '2026-04-01', periodEnd: '2027-03-31' });
  next = reply(200, APPRAISER_VIEW);
  await source.selfReview('cy-1', 'text');
  await source.score('cy-1', 'student_care', 4, '  fine ');
  await source.score('cy-1', 'student_care', 3, '   ');
  next = reply(201, APPRAISER_VIEW);
  await source.finalise('cy-1', 'Done');
  await source.acknowledge('cy-1', '  ok ');
  await source.acknowledge('cy-1', '');

  assert.deepEqual(
    seen.map((s) => [s[0], s[1]]),
    [
      ['GET', '/v1/appraisals'],
      ['GET', '/v1/appraisals/{cycleId}'],
      ['GET', '/v1/appraisals/options'],
      ['POST', '/v1/appraisals'],
      ['PUT', '/v1/appraisals/{cycleId}/self-review'],
      ['PUT', '/v1/appraisals/{cycleId}/scores/{competency}'],
      ['PUT', '/v1/appraisals/{cycleId}/scores/{competency}'],
      ['POST', '/v1/appraisals/{cycleId}/finalise'],
      ['POST', '/v1/appraisals/{cycleId}/acknowledge'],
      ['POST', '/v1/appraisals/{cycleId}/acknowledge'],
    ],
  );
  assert.deepEqual(seen[5][2].body, { score: 4, comment: 'fine' });
  assert.deepEqual(seen[6][2].body, { score: 3 }, 'a blank comment is not sent');
  assert.deepEqual(seen[8][2].body, { note: 'ok' });
  assert.deepEqual(seen[9][2].body, {});
  assert.deepEqual(seen[5][2].params.path, { cycleId: 'cy-1', competency: 'student_care' });
  // Nothing the screen sends can carry a figure of evidence.
  for (const call of seen) assert.ok(!JSON.stringify(call[2]?.body ?? {}).includes('evidence'));

  next = reply(409, { message: 'This appraisal is finalised and locked.' });
  await assert.rejects(source.score('cy-1', 'student_care', 1, ''), (e) => e.status === 409 && e.said === 'This appraisal is finalised and locked.');
  next = reply(404, { message: 'No such appraisal.' });
  await assert.rejects(source.detail('x'), (e) => e.status === 404);
  next = reply(403, { message: ['Nope', 'Really'] });
  await assert.rejects(source.open({}), (e) => e.status === 403 && e.said === 'Nope. Really');
  const down = apiAppraisalSource({
    ...client,
    GET: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(down.list(), (e) => e instanceof AppraisalError && e.status === 0);
});
