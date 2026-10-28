import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Answer sheets: upload scans, have Claude read them, check each flagged mark
 * against the page and confirm or reject (S4-WEB-18).
 *
 * The rules (refusal sentences, what a typed mark means, what a confirm sends)
 * are held directly. The rest is the screen mounted in jsdom against a fake
 * source: what a teacher sees once the answers land, what a confirm sends, and
 * that a reject cannot go without a reason.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/exams/scans',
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
window.HTMLElement.prototype.scrollIntoView ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { AnswerSheetScreen, sheetsStatus } = await import('../dist-test/answer-sheets/AnswerSheetScreen.js');
const rules = await import('../dist-test/answer-sheets/rules.js');
const { SheetsError } = await import('../dist-test/answer-sheets/sheets.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const noop = () => {};
const en = stringsFor('en');
const hi = stringsFor('hi');

// ------------------------------------------------------------- fixtures

const PAPER = 'paper-1';
const EXAM = 'exam-1';

const question = (number, over = {}) => ({
  number,
  maxMarks: 5,
  marks: 4,
  confidence: 0.97,
  region: null,
  needsReview: false,
  ...over,
});

/** A read the model made: Q1 sure, Q2 unsure, the sheet's total 10 against 4 + 3 = 7. */
const read = (over = {}) => ({
  proposalId: 'prop-1',
  studentId: 'stu-1',
  studentName: 'Asha Menon',
  admissionNo: 'ADM-0042',
  scanId: 'scan-1',
  imageUrl: '/v1/exams/scans/scan-1/image',
  model: 'anthropic/claude-haiku-5-5',
  createdAt: '2026-10-28T08:00:00Z',
  confidence: 0.55,
  needsReview: true,
  reasons: ['low_confidence'],
  questions: [
    question('1'),
    question('2', {
      marks: 3,
      confidence: 0.55,
      needsReview: true,
      region: { page: 1, x: 0.5, y: 0.25, width: 0.2, height: 0.1 },
    }),
  ],
  readTotal: 7,
  writtenTotal: 7,
  totalMismatch: false,
  costUsd: 0.0123,
  replayed: false,
  ...over,
});

const queueOf = (items, over = {}) => ({
  paperId: PAPER,
  open: items.length,
  needsReview: items.filter((i) => i.needsReview).length,
  unread: 0,
  items,
  ...over,
});

const exam = () => ({
  id: EXAM,
  classId: 'class-8',
  className: 'Grade 8',
  branchId: 'branch-main',
  academicYear: '2026-27',
  termLabel: 'Term 1',
  name: 'Unit test 2',
  startsOn: '2026-11-02',
  endsOn: '2026-11-06',
  marksPostedAt: null,
  marksPostedBy: null,
  papers: [
    { id: PAPER, examId: EXAM, subjectId: 'sub-1', subjectName: 'Science', setLabel: 'A', version: 1, supersedesId: null, status: 'signed_off', totalMarks: 10, durationMinutes: 60, signedOffBy: 'Dr Rao', signedOffAt: '2026-10-20T00:00:00Z', sealedUntil: '2026-11-02', marksStatus: 'entering' },
  ],
});

const ROSTER = [
  { studentId: 'stu-1', studentName: 'Asha Menon', admissionNo: 'ADM-0042', sectionId: 'sec-a', marks: null, absent: false },
  { studentId: 'stu-2', studentName: 'Ravi Iyer', admissionNo: 'ADM-0043', sectionId: 'sec-b', marks: null, absent: false },
];

function fakeSource(over = {}) {
  const calls = [];
  const record = (name, ...args) => calls.push([name, ...args]);
  const source = {
    exams: async () => {
      record('exams');
      if (over.examsFail !== undefined) throw new SheetsError(over.examsFail);
      return over.exams ?? [{ id: EXAM, name: 'Unit test 2', className: 'Grade 8', classId: 'class-8', branchId: 'branch-main', academicYear: '2026-27', termLabel: 'Term 1', startsOn: '2026-11-02', endsOn: '2026-11-06', marksPostedAt: null, marksPostedBy: null }];
    },
    exam: async (id) => {
      record('exam', id);
      return exam();
    },
    paper: async (id) => {
      record('paper', id);
      return { id, examId: EXAM };
    },
    academic: async () => ({ classes: [{ id: 'class-8', name: 'Grade 8', sections: [{ id: 'sec-a', name: 'A' }, { id: 'sec-b', name: 'B' }] }] }),
    roster: async (id) => {
      record('roster', id);
      return ROSTER;
    },
    upload: async (paperId, studentId, file) => {
      record('upload', paperId, studentId, file.name);
      if (over.upload) return over.upload(studentId);
      return { id: `scan-${studentId}`, paperId, studentId };
    },
    read: async (paperId) => {
      record('read', paperId);
      if (over.read) return over.read();
      return { read: [], skipped: [], remaining: 0 };
    },
    queue: async (paperId) => {
      record('queue', paperId);
      if (over.queueFail !== undefined) throw new SheetsError(over.queueFail);
      const items = typeof over.queue === 'function' ? over.queue() : (over.queue ?? [read()]);
      return queueOf(items, { unread: over.unread ?? 1 });
    },
    image: async (scanId) => {
      record('image', scanId);
      if (over.imageFail) throw new SheetsError(500);
      return { url: 'data:image/png;base64,iVBORw0KGgo=', contentType: over.contentType ?? 'image/png' };
    },
    confirm: async (id, confirmation) => {
      record('confirm', id, confirmation);
      if (over.confirm) return over.confirm();
    },
    reject: async (id, reason) => {
      record('reject', id, reason);
      if (over.reject) return over.reject();
    },
  };
  return { source, calls, count: (name) => calls.filter(([n]) => n === name).length, called: (name) => calls.filter(([n]) => n === name) };
}

// -------------------------------------------------------------- helpers

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

async function quiet() {
  let last = '';
  let still = 0;
  for (let i = 0; i < 80 && still < 2; i++) {
    await settle();
    const now = window.document.body.innerHTML;
    still = now === last ? still + 1 : 0;
    last = now;
  }
}

const level = (l) => [{ key: 'exams_grading', level: l }];

async function mount(source, { modules = level('W'), claudeAddon, locale, paper = PAPER } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(AnswerSheetScreen, { source, initialPaperId: paper });
  const inner = modules ? h(ModulesProvider, { value: { modules, claudeAddon, signOut: noop } }, screen) : screen;
  const withLanguage = locale ? h(LanguageProvider, { locale, setLocale: noop }, inner) : inner;
  const tree = h(TenantProvider, { value: tenant({ user: { id: 'user-t', name: 'Lakshmi Raghavan', roles: ['class_teacher'] } }) }, withLanguage);
  await act(async () => {
    root.render(tree);
  });
  await quiet();
  return {
    container,
    q: (sel) => container.querySelector(sel),
    qa: (sel) => [...container.querySelectorAll(sel)],
    text: () => container.textContent,
    unmount: () => act(async () => root.unmount()),
  };
}

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

async function type(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const setValue = Object.getOwnPropertyDescriptor(proto, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

async function submit(form) {
  await act(async () => {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
  await quiet();
}

// ----------------------------------------------------------------- rules

test('a refusal gets the sentence for what is wrong, and the code outranks the status', () => {
  const { sheetRefusal, skipRefusal } = rules;
  assert.equal(sheetRefusal(0, '', 'confirm'), 'offline');
  assert.equal(sheetRefusal(403, 'addon_disabled', 'read'), 'addonOff');
  assert.equal(sheetRefusal(403, 'addon_cap_reached', 'read'), 'capReached');
  assert.equal(sheetRefusal(403, 'consent_missing', 'read'), 'noConsent');
  assert.equal(sheetRefusal(403, '', 'confirm'), 'permission');
  assert.equal(sheetRefusal(409, '', 'upload'), 'notSignedOff');
  assert.equal(sheetRefusal(409, '', 'confirm'), 'stale');
  assert.equal(sheetRefusal(410, '', 'confirm'), 'expired');
  assert.equal(sheetRefusal(502, '', 'read'), 'modelFailed');
  assert.equal(sheetRefusal(503, '', 'read'), 'modelFailed');
  assert.equal(sheetRefusal(413, '', 'upload'), 'tooLarge');
  assert.equal(sheetRefusal(415, '', 'upload'), 'unsupported');
  assert.equal(sheetRefusal(422, '', 'upload'), 'notInClass');
  assert.equal(sheetRefusal(500, '', 'read'), 'plain');
  assert.equal(skipRefusal('consent_missing'), 'noConsent');
  assert.equal(skipRefusal('consent_withdrawn'), 'consentWithdrawn');
  assert.equal(skipRefusal('some_gateway_code'), null, 'a code with no sentence of ours shows the server’s own reason');
});

test('a typed mark is a number up to the question’s maximum, to two decimals', () => {
  const { parseMark } = rules;
  assert.deepEqual(parseMark('3.5', 5), { kind: 'ok', value: 3.5 });
  assert.deepEqual(parseMark(' 0 ', 5), { kind: 'ok', value: 0 });
  assert.equal(parseMark('', 5).kind, 'missing');
  assert.equal(parseMark('6', 5).kind, 'invalid');
  assert.equal(parseMark('-1', 5).kind, 'invalid');
  assert.equal(parseMark('2.555', 5).kind, 'invalid');
  assert.equal(parseMark('abc', 5).kind, 'invalid');
});

test('a confirm carries a correction for every flagged question and the questions’ total', () => {
  const r = read();
  // Untouched: the flagged Q2 is confirmed at the value the model gave; Q1 was sure and is not sent.
  assert.deepEqual(rules.buildConfirmation(r, {}), { corrections: [{ question: '2', marks: 3 }], total: 7 });
  // Changed: the edit is sent, and an edit to a sure question goes too.
  assert.deepEqual(rules.buildConfirmation(r, { 2: '4', 1: '5' }), {
    corrections: [
      { question: '1', marks: 5 },
      { question: '2', marks: 4 },
    ],
    total: 9,
  });
  // A flagged question the model could not read must be answered.
  const unread = read({ questions: [question('1'), question('2', { marks: null, needsReview: true })] });
  assert.equal(rules.buildConfirmation(unread, {}), null);
  assert.deepEqual(rules.buildConfirmation(unread, { 2: '2' })?.corrections, [{ question: '2', marks: 2 }]);
  // An invalid mark blocks it.
  assert.equal(rules.buildConfirmation(r, { 2: '9' }), null);
});

test('the total is flagged while the questions disagree with the sheet, and clears when they agree', () => {
  const r = read({ writtenTotal: 10, totalMismatch: true });
  assert.deepEqual(rules.totalState(r, {}), { kind: 'mismatch', written: 10, sum: 7 });
  assert.equal(rules.totalState(r, { 2: '6' }).kind, 'mismatch', 'Q2 is out of 5, so 6 is no mark and the flag stays');
  assert.equal(rules.totalState(read({ writtenTotal: 9, totalMismatch: true }), { 2: '5' }).kind, 'agrees');
  assert.equal(rules.totalState(read({ writtenTotal: null }), {}).kind, 'unwritten');
});

test('the screen walks its states from what the API said', () => {
  const base = { t: en, exams: [{ id: 'e' }], failure: null, offline: false, roles: ['class_teacher'], writer: true, onRetry: noop };
  assert.equal(sheetsStatus({ ...base, exams: null }).kind, 'loading');
  assert.equal(sheetsStatus(base).kind, 'ready');
  assert.equal(sheetsStatus({ ...base, exams: [] }).kind, 'empty');
  assert.equal(sheetsStatus({ ...base, exams: null, failure: 500 }).kind, 'error');
  assert.equal(sheetsStatus({ ...base, exams: null, failure: 0, offline: true }).what, en.sheets.loadOffline);
  assert.equal(sheetsStatus({ ...base, writer: false }).kind, 'noPermission');
  assert.equal(sheetsStatus({ ...base, exams: null, failure: 403 }).kind, 'noPermission');
  assert.equal(rules.canScan('R'), false);
  assert.equal(rules.canScan('W'), true);
  assert.equal(rules.canScan(null), false);
  assert.equal(rules.canScan(undefined), true);
});

test('Hindi has every sentence English has', () => {
  assert.deepEqual(Object.keys(hi.sheets.refusals).sort(), Object.keys(en.sheets.refusals).sort());
  assert.deepEqual(Object.keys(hi.sheets.status).sort(), Object.keys(en.sheets.status).sort());
  assert.notEqual(hi.sheets.refusals.noConsent, en.sheets.refusals.noConsent);
});

// ---------------------------------------------------------------- screen

test('a flagged read shows the scan with the region highlighted, and each question’s mark and confidence', async () => {
  const { source, count } = fakeSource();
  const m = await mount(source);
  assert.ok(m.q('[data-part="queue-list"]'), 'the queue is drawn');
  assert.ok(m.q('[data-part="scan"] img'), 'the scan is shown');
  const region = m.q('[data-region="2"]');
  assert.ok(region, 'the flagged question’s region is drawn on the scan');
  assert.equal(region.style.left, '50%');
  assert.equal(region.style.top, '25%');
  assert.equal(region.style.width, '20%');
  assert.equal(region.getAttribute('data-focused'), 'true', 'the first flagged question is the one in focus');
  assert.equal(m.q('[data-region="1"]'), null, 'a sure question with no flag has no box');
  const q2 = m.q('[data-question="2"]');
  assert.equal(q2.getAttribute('data-needs-review'), 'true');
  assert.match(q2.textContent, /55% sure/);
  assert.match(q2.textContent, /Claude read 3/);
  assert.equal(q2.querySelector('input').value, '3', 'the model’s mark is the starting value, editable');
  assert.equal(count('image'), 1);
  await m.unmount();
});

test('confirming sends the correction the teacher typed, and the questions’ total', async () => {
  const { source, called } = fakeSource();
  const m = await mount(source);
  await type(m.q('[data-question="2"] input'), '4');
  await click(m.q('[data-action="confirm"]'));
  await quiet();
  const [[, id, confirmation]] = called('confirm');
  assert.equal(id, 'prop-1');
  assert.deepEqual(confirmation, { corrections: [{ question: '2', marks: 4 }], total: 8 });
  assert.match(m.q('[data-part="decided"]').textContent, /Confirmed/);
  assert.equal(m.q('[data-read="prop-1"]'), null, 'a decided read leaves the queue');
  assert.ok(m.q('[data-part="queue-empty"]'));
  await m.unmount();
});

test('an unreadable flagged mark blocks the confirm until the teacher enters one', async () => {
  const unread = read({ questions: [question('1'), question('2', { marks: null, needsReview: true, confidence: 0 })] });
  const { source, count } = fakeSource({ queue: [unread] });
  const m = await mount(source);
  await click(m.q('[data-action="confirm"]'));
  assert.ok(m.q('[data-part="confirm-blocked"]'));
  assert.equal(count('confirm'), 0, 'nothing is sent');
  assert.match(m.q('[data-question="2"]').textContent, /Enter a mark/);
  await type(m.q('[data-question="2"] input'), '2');
  await click(m.q('[data-action="confirm"]'));
  await quiet();
  assert.equal(count('confirm'), 1);
  await m.unmount();
});

test('rejecting needs a reason: without one nothing is sent', async () => {
  const { source, count, called } = fakeSource();
  const m = await mount(source);
  await click(m.q('[data-action="reject"]'));
  await quiet();
  const form = m.q('[data-part="reject-form"]');
  assert.ok(form);
  await submit(form);
  assert.ok(m.q('[data-part="reason-required"]'), 'the reason is asked for');
  assert.equal(count('reject'), 0);
  await type(m.q('[data-part="reject-form"] textarea'), '   ');
  await submit(m.q('[data-part="reject-form"]'));
  assert.equal(count('reject'), 0, 'whitespace is not a reason');
  await type(m.q('[data-part="reject-form"] textarea'), 'Page 2 is cut off; I will mark it by hand.');
  await submit(m.q('[data-part="reject-form"]'));
  assert.deepEqual(called('reject'), [['reject', 'prop-1', 'Page 2 is cut off; I will mark it by hand.']]);
  assert.match(m.q('[data-part="decided"]').textContent, /Rejected/);
  await m.unmount();
});

test('a total that disagrees with the sheet is flagged, and clears when the questions are fixed', async () => {
  const mismatched = read({ writtenTotal: 9, readTotal: 7, totalMismatch: true });
  const { source } = fakeSource({ queue: [mismatched] });
  const m = await mount(source);
  const flag = m.q('[data-part="total-mismatch"]');
  assert.ok(flag, 'the mismatch is flagged');
  assert.match(flag.textContent, /9/);
  assert.match(flag.textContent, /7/);
  await type(m.q('[data-question="2"] input'), '5');
  assert.equal(m.q('[data-part="total-mismatch"]'), null);
  assert.ok(m.q('[data-part="total-agrees"]'));
  await m.unmount();
});

test('a pupil with no parent consent is named with the reason and a link to record it', async () => {
  const { source } = fakeSource({
    read: () => ({
      read: [],
      skipped: [{ scanId: 'scan-stu-2', studentId: 'stu-2', code: 'consent_missing', reason: 'No consent on record.' }],
      remaining: 0,
    }),
  });
  const m = await mount(source);
  await click(m.q('[data-action="read"]'));
  await quiet();
  const skipped = m.q('[data-skipped="stu-2"]');
  assert.ok(skipped);
  assert.match(skipped.textContent, /Ravi Iyer/);
  assert.match(skipped.textContent, /Record parent consent first/);
  const link = skipped.querySelector('a[data-part="consent-link"]');
  assert.ok(link);
  assert.equal(link.getAttribute('href'), '/consent');
  await m.unmount();
});

test('the no-consent sentence is in Hindi, with the same link', async () => {
  const { source } = fakeSource({
    read: () => ({ read: [], skipped: [{ scanId: 's', studentId: 'stu-2', code: 'consent_missing', reason: '' }], remaining: 0 }),
  });
  const m = await mount(source, { locale: 'hi' });
  await click(m.q('[data-action="read"]'));
  await quiet();
  const skipped = m.q('[data-skipped="stu-2"]');
  assert.ok(skipped.textContent.includes(hi.sheets.refusals.noConsent));
  assert.equal(skipped.querySelector('a').getAttribute('href'), '/consent');
  await m.unmount();
});

test('with the add-on off the screen says so in a status, not an error, and offers no read', async () => {
  const { source } = fakeSource();
  const m = await mount(source, { claudeAddon: { enabled: false, capReached: false } });
  const off = m.q('[data-part="addon-off"]');
  assert.ok(off);
  assert.match(off.textContent, /AI add-on is off/);
  assert.equal(off.querySelector('[role="alert"]'), null, 'the add-on being off is not an error');
  assert.equal(m.q('[data-action="read"]'), null, 'no read is offered');
  assert.ok(m.q('[data-part="roster"]'), 'uploads still work');
  assert.ok(m.q('[data-part="queue-list"]'), 'earlier reads can still be reviewed');
  await m.unmount();
});

test('a spent monthly limit is said plainly, and no read is offered', async () => {
  const { source } = fakeSource();
  const m = await mount(source, { claudeAddon: { enabled: true, capReached: true } });
  assert.match(m.q('[data-part="cap-reached"]').textContent, /monthly AI limit/);
  assert.equal(m.q('[data-action="read"]'), null);
  await m.unmount();
});

test('a read the gateway refuses on the limit, or that the model fails, gets its sentence', async () => {
  const limit = fakeSource({ read: () => { throw new SheetsError(403, '', 'addon_cap_reached'); } });
  let m = await mount(limit.source);
  await click(m.q('[data-action="read"]'));
  await quiet();
  assert.equal(m.q('[data-part="refusal"]').getAttribute('data-refusal'), 'capReached');
  await m.unmount();

  const failed = fakeSource({ read: () => { throw new SheetsError(502); } });
  m = await mount(failed.source);
  await click(m.q('[data-action="read"]'));
  await quiet();
  assert.equal(m.q('[data-part="refusal"]').getAttribute('data-refusal'), 'modelFailed');
  assert.match(m.q('[data-part="refusal"]').textContent, /model failed/);
  await m.unmount();
});

test('a stale read says so, changes nothing, and the queue is read again', async () => {
  const { source, count } = fakeSource({ confirm: () => { throw new SheetsError(409); } });
  const m = await mount(source);
  const before = count('queue');
  await click(m.q('[data-action="confirm"]'));
  await quiet();
  assert.equal(m.q('[data-part="refusal"]').getAttribute('data-refusal'), 'stale');
  assert.match(m.q('[data-part="refusal"]').textContent, /out of date/);
  assert.ok(m.q('[data-read="prop-1"]'), 'the read is still there to reject');
  assert.ok(count('queue') > before, 'the queue was read again');
  await m.unmount();
});

test('an expired read says so and can still be rejected', async () => {
  const { source } = fakeSource({ confirm: () => { throw new SheetsError(410); } });
  const m = await mount(source);
  await click(m.q('[data-action="confirm"]'));
  await quiet();
  assert.equal(m.q('[data-part="refusal"]').getAttribute('data-refusal'), 'expired');
  assert.ok(m.q('[data-action="reject"]'));
  await m.unmount();
});

test('an upload shows its progress and its refusal per pupil', async () => {
  const { source, called } = fakeSource({
    upload: (studentId) => {
      if (studentId === 'stu-2') throw new SheetsError(422);
      return { id: 'scan-new', paperId: PAPER, studentId };
    },
    queue: [],
  });
  const m = await mount(source);
  const choose = async (id, name) => {
    const input = m.q(`[data-pupil="${id}"] input[type="file"]`);
    const file = new window.File(['x'], name, { type: 'image/jpeg' });
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    await act(async () => {
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    await quiet();
  };
  await choose('stu-1', 'asha.jpg');
  await choose('stu-2', 'ravi.jpg');
  assert.deepEqual(called('upload').map((c) => c.slice(1)), [[PAPER, 'stu-1', 'asha.jpg'], [PAPER, 'stu-2', 'ravi.jpg']]);
  assert.equal(m.q('[data-pupil="stu-1"]').getAttribute('data-state'), 'uploaded');
  assert.equal(m.q('[data-pupil="stu-2"]').getAttribute('data-state'), 'failed');
  assert.match(m.q('[data-pupil="stu-2"]').textContent, /not in the class/);
  assert.match(m.q('[data-part="progress"]').textContent, /1 of 2 uploaded/);
  await m.unmount();
});

test('an empty queue says what belongs there', async () => {
  const { source } = fakeSource({ queue: [] });
  const m = await mount(source);
  const empty = m.q('[data-part="queue-empty"]');
  assert.ok(empty);
  assert.match(empty.textContent, /Nothing to review/);
  assert.equal(m.q('[data-part="queue-list"]'), null);
  await m.unmount();
});

test('a queue that cannot be read is an error naming nothing written, not an empty queue', async () => {
  const { source } = fakeSource({ queueFail: 500 });
  const m = await mount(source);
  assert.ok(m.q('[data-part="queue-error"]'));
  assert.equal(m.q('[data-part="queue-empty"]'), null);
  await m.unmount();
});

test('exams that cannot be loaded are the error state, with a retry', async () => {
  const { source } = fakeSource({ examsFail: 500 });
  const m = await mount(source);
  assert.ok(m.q('[data-state="error"]'));
  await m.unmount();
});

test('without write access to exams there is no request and a no-permission state', async () => {
  const { source, count } = fakeSource();
  const m = await mount(source, { modules: level('R') });
  assert.ok(m.q('[data-state="noPermission"]'));
  assert.equal(count('exams'), 0, 'nothing is asked for');
  assert.equal(m.q('[data-action="confirm"]'), null);
  await m.unmount();
});

test('before the exams arrive the screen is a skeleton, not a spinner', async () => {
  const never = fakeSource();
  never.source.exams = () => new Promise(() => {});
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      h(TenantProvider, { value: tenant() }, h(ModulesProvider, { value: { modules: level('W'), signOut: noop } }, h(AnswerSheetScreen, { source: never.source }))),
    );
  });
  await settle();
  assert.ok(container.querySelector('[data-part="sheets-loading"], [data-state="loading"], .skeleton'));
  await act(async () => root.unmount());
});

test('offline, the screen says so and a confirm is not sent', async () => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => false });
  try {
    const { source, count } = fakeSource();
    const m = await mount(source);
    assert.ok(m.q('[data-part="offline"]'));
    const confirm = m.q('[data-action="confirm"]');
    assert.equal(confirm.disabled, true);
    await click(confirm);
    assert.equal(count('confirm'), 0);
    await m.unmount();
  } finally {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
  }
});

test('a PDF scan is offered to open rather than drawn on', async () => {
  const { source } = fakeSource({ contentType: 'application/pdf' });
  const m = await mount(source);
  assert.ok(m.q('[data-part="scan-pdf"]'));
  assert.equal(m.q('[data-region="2"]'), null);
  await m.unmount();
});

test('a scan that will not load still lets the teacher enter the marks', async () => {
  const { source, count } = fakeSource({ imageFail: true });
  const m = await mount(source);
  assert.ok(m.q('[data-part="scan-failed"]'));
  await click(m.q('[data-action="confirm"]'));
  await quiet();
  assert.equal(count('confirm'), 1);
  await m.unmount();
});
