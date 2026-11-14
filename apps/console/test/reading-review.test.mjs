import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * AI readings to review (S4-WEB-96): the teacher's queue, and the decisions
 * on the profile's AI reading card.
 *
 * Held here: each draft shows the pupil, class, as-of, strengths, concerns,
 * next steps and what changed since the previous reading; Approve; Edit then
 * approve and Drop open dialogs, Drop needs a reason, an edit keeps each
 * point's cited figures; Approve all names the class and the count and sends
 * only the drafts on the screen; 409 says it was decided and reloads; the five
 * states; Hindi; the rail entry; the card's statuses and actions for an
 * approver only; and no role names in the source.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/ai-readings',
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
window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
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
const { ReadingReviewScreen } = await import('../dist-test/readings/ReadingReviewScreen.js');
const { ReadingReviewError } = await import('../dist-test/readings/reading-review.source.js');
const { AiReadingCard } = await import('../dist-test/students/profile/AiReadingCard.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const en = stringsFor('en').readingReview;
const noop = () => undefined;

const figure = (key, label, value, area = 'attendance') => ({ key, area, label, value });
const reading = (over = {}) => ({
  id: 'r-1',
  studentId: 's-1',
  status: 'draft',
  writtenWithAi: true,
  asOf: '2026-11-13T15:30:00.000Z',
  createdAt: '2026-11-13T16:10:00.000Z',
  mode: 'nightly',
  summary: 'Steady attendance and strong mathematics; homework is slipping.',
  strengths: [{ point: 'Mathematics is well above the class.', figures: [figure('result_1', 'Half yearly, Mathematics', '88%', 'results')] }],
  concerns: [{ point: 'Two homework tasks were not handed in.', figures: [figure('homework_60d', 'Homework, 60 days', '6 of 8', 'homework')] }],
  nextSteps: [{ step: 'Agree a homework routine at home.' }],
  figures: [figure('result_1', 'Half yearly, Mathematics', '88%', 'results'), figure('homework_60d', 'Homework, 60 days', '6 of 8', 'homework')],
  model: 'anthropic/claude-sonnet-5-5',
  decidedBy: null,
  decidedAt: null,
  decisionReason: null,
  approved: null,
  ...over,
});
const item = (over = {}, readingOver = {}) => ({
  reading: reading(readingOver),
  studentName: 'Asha Menon',
  admissionNo: 'ADM-1',
  sectionId: 'sec-a',
  className: 'Grade 8',
  sectionName: 'A',
  previousAsOf: '2026-11-01T15:30:00.000Z',
  changes: [
    { key: 'attendance_30d', area: 'attendance', label: 'Attendance, 30 days', change: 'changed', was: '95%', now: '88%' },
    { key: 'award_1', area: 'awards', label: 'Science fair', change: 'new', was: null, now: 'first' },
    { key: 'homework_old', area: 'homework', label: 'Old homework', change: 'gone', was: '3 of 3', now: null },
  ],
  ...over,
});
const QUEUE = () => ({
  items: [
    item(),
    item({ studentName: 'Chen Li', admissionNo: 'ADM-2', previousAsOf: null, changes: [] }, { id: 'r-2', studentId: 's-2' }),
    item({ studentName: 'Bina Rao', admissionNo: 'ADM-9', sectionId: 'sec-b', sectionName: 'B' }, { id: 'r-3', studentId: 's-3' }),
  ],
  sections: [
    { sectionId: 'sec-a', className: 'Grade 8', sectionName: 'A', drafts: 2 },
    { sectionId: 'sec-b', className: 'Grade 8', sectionName: 'B', drafts: 1 },
  ],
});

function fakeSource(over = {}) {
  const calls = { queue: 0, approve: [], approveEdited: [], drop: [], approveClass: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    async queue() {
      calls.queue += 1;
      if (over.hang) return new Promise(() => undefined);
      fail('queue');
      return over.queue ? structuredClone(over.queue) : QUEUE();
    },
    async approve(id) {
      calls.approve.push(id);
      fail('approve');
      return reading({ id, status: 'approved' });
    },
    async approveEdited(id, body) {
      calls.approveEdited.push([id, body]);
      fail('approveEdited');
      return reading({ id, status: 'edited_and_approved', approved: { edited: true, ...body, strengths: [], concerns: [], approvedBy: 'Ms Rao', approvedAt: '2026-11-14T03:00:00.000Z' } });
    },
    async drop(id, reason) {
      calls.drop.push([id, reason]);
      fail('drop');
      return reading({ id, status: 'dropped', decisionReason: reason });
    },
    async approveClass(sectionId, ids) {
      calls.approveClass.push([sectionId, [...ids]]);
      fail('approveClass');
      return { sectionId, approved: ids.length, skipped: 0, approvedIds: [...ids] };
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 300))));

async function mount(source, { modules = WRITER, locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(ReadingReviewScreen, { source }));
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant() }, h(ModulesProvider, { value: { modules, signOut: noop } }, screen)));
  });
  await settle();
  return {
    container,
    $: (sel) => container.querySelector(sel),
    $$: (sel) => [...container.querySelectorAll(sel)],
    doc: (sel) => window.document.querySelector(sel),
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
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

const WRITER = [{ key: 'exams_grading', level: 'W' }];
const READER = [{ key: 'exams_grading', level: 'R' }];
const draft = (m, id) => m.$(`[data-reading="${id}"]`);

// -------------------------------------------------------------- the queue

test('each draft: pupil, class, as-of, written with AI, strengths, concerns, next steps and what changed', async () => {
  const m = await mount(fakeSource());
  const d = draft(m, 'r-1');
  assert.match(d.querySelector('[data-part="pupil"]').textContent, /Asha Menon/);
  assert.match(d.textContent, /ADM-1 · Grade 8 A/);
  assert.match(d.querySelector('[data-part="as-of"]').textContent, /From the figures as of .*2026/);
  assert.equal(d.querySelector('[data-part="written-with-ai"]').textContent, en.writtenWithAi);
  assert.match(d.querySelector('[data-part="strengths"] [data-figure="result_1"]').textContent, /88%/);
  assert.match(d.querySelector('[data-part="concerns"]').textContent, /homework tasks/);
  assert.match(d.querySelector('[data-part="next-steps"]').textContent, /homework routine/);
  const changes = d.querySelector('[data-part="changes"]');
  assert.match(changes.textContent, /What changed since the reading of/);
  assert.equal(changes.querySelector('[data-change="changed"]').textContent, 'Attendance, 30 days: 95% → 88%');
  assert.equal(changes.querySelector('[data-change="new"]').textContent, 'Science fair: first (new)');
  assert.match(changes.querySelector('[data-change="gone"]').textContent, /no longer recorded \(was 3 of 3\)/);
  assert.equal(draft(m, 'r-2').querySelector('[data-part="changes"]').textContent, en.firstReading);
  // Grouped by class, each with its own Approve all.
  assert.deepEqual(m.$$('[data-section]').map((s) => s.dataset.section), ['sec-a', 'sec-b']);
  assert.equal(m.$('[data-section="sec-a"] [data-action="approve-all"]').textContent, en.approveAll(2));
  assert.equal(m.$('[data-part="count"]').textContent, en.count(3));
  await m.unmount();
});

test('the class filter narrows the queue to one class', async () => {
  const m = await mount(fakeSource());
  await click(m.$('[data-class="sec-b"]'));
  await settleMotion();
  assert.deepEqual(m.$$('[data-section]').map((s) => s.dataset.section), ['sec-b']);
  await m.unmount();
});

test('Approve decides one draft, takes it off the list, and says the family can see it', async () => {
  const fake = fakeSource();
  const m = await mount(fake);
  await click(draft(m, 'r-1').querySelector('[data-action="approve"]'));
  await settleMotion();
  assert.deepEqual(fake.calls.approve, ['r-1']);
  assert.equal(draft(m, 'r-1'), null);
  assert.equal(m.$('[data-part="notice"]').textContent, en.approved('Asha Menon'));
  assert.equal(m.$('[data-section="sec-a"] [data-action="approve-all"]').textContent, en.approveAll(1));
  await m.unmount();
});

test('Edit then approve opens a dialog, keeps each point’s cited figures, and sends the teacher’s words', async () => {
  const fake = fakeSource();
  const m = await mount(fake);
  await click(draft(m, 'r-1').querySelector('[data-action="edit"]'));
  await settle();
  const dialog = m.doc('[data-dialog="edit-reading"]');
  assert.ok(dialog, 'the edit opens over the page, in a dialog');
  assert.match(dialog.textContent, /Edit Asha Menon’s reading/);
  const summary = dialog.querySelector('#reading-summary');
  assert.equal(summary.value, reading().summary);
  assert.match(dialog.querySelector('[data-part="edit-strengths"] [data-part="cites"]').textContent, /Half yearly, Mathematics/);

  // An empty summary is refused before anything is sent.
  await type(summary, '   ');
  await click(dialog.querySelector('[data-action="save-edit"]'));
  assert.ok(dialog.querySelector('[data-part="summary-required"]'));
  assert.equal(fake.calls.approveEdited.length, 0);

  await type(summary, 'Asha is doing well in mathematics.');
  await click(dialog.querySelector('[data-action="add-step"]'));
  const steps = dialog.querySelectorAll('[data-part="edit-steps"] textarea');
  await type(steps[steps.length - 1], 'Read for twenty minutes a day.');
  await click(dialog.querySelector('[data-action="save-edit"]'));
  await settleMotion();
  assert.equal(fake.calls.approveEdited.length, 1);
  const [id, body] = fake.calls.approveEdited[0];
  assert.equal(id, 'r-1');
  assert.equal(body.summary, 'Asha is doing well in mathematics.');
  assert.deepEqual(body.strengths, [{ point: 'Mathematics is well above the class.', figureKeys: ['result_1'] }]);
  assert.deepEqual(body.concerns, [{ point: 'Two homework tasks were not handed in.', figureKeys: ['homework_60d'] }]);
  assert.deepEqual(body.nextSteps.map((s) => s.step), ['Agree a homework routine at home.', 'Read for twenty minutes a day.']);
  assert.equal(m.doc('[data-dialog="edit-reading"]'), null, 'the dialog closes once saved');
  assert.equal(m.$('[data-part="notice"]').textContent, en.edited('Asha Menon'));
  await m.unmount();
});

test('Drop opens a dialog and needs a reason', async () => {
  const fake = fakeSource();
  const m = await mount(fake);
  await click(draft(m, 'r-2').querySelector('[data-action="drop"]'));
  await settle();
  const dialog = m.doc('[data-dialog="drop-reading"]');
  assert.ok(dialog);
  await click(dialog.querySelector('[data-action="save-drop"]'));
  assert.equal(dialog.querySelector('[data-part="reason-required"]').textContent, en.dropDialog.reasonRequired);
  assert.equal(fake.calls.drop.length, 0);
  await type(dialog.querySelector('#drop-reason'), 'He was on a school trip that week.');
  await click(dialog.querySelector('[data-action="save-drop"]'));
  await settleMotion();
  assert.deepEqual(fake.calls.drop, [['r-2', 'He was on a school trip that week.']]);
  assert.equal(m.$('[data-part="notice"]').textContent, en.dropped('Chen Li'));
  await m.unmount();
});

test('Approve all names the class and the count, and sends only the drafts on the screen', async () => {
  const fake = fakeSource();
  const m = await mount(fake);
  await click(m.$('[data-section="sec-a"] [data-action="approve-all"]'));
  await settle();
  const dialog = m.doc('[data-dialog="approve-class"]');
  assert.ok(dialog);
  assert.match(dialog.textContent, /Approve all readings for Grade 8 A/);
  assert.match(dialog.textContent, /2 readings for Grade 8 A/);
  await click(dialog.querySelector('[data-action="confirm-approve-all"]'));
  await settleMotion();
  assert.deepEqual(fake.calls.approveClass, [['sec-a', ['r-1', 'r-2']]]);
  assert.equal(m.$('[data-part="notice"]').textContent, en.classApproved('Grade 8 A', 2, 0));
  assert.deepEqual(m.$$('[data-section]').map((s) => s.dataset.section), ['sec-b']);
  await m.unmount();
});

test('decided elsewhere (409): says so and reloads; the draft stays until the reload says otherwise', async () => {
  const fake = fakeSource({ approve: new ReadingReviewError(409, 'already accepted') });
  const m = await mount(fake);
  const before = fake.calls.queue;
  await click(draft(m, 'r-1').querySelector('[data-action="approve"]'));
  await settle();
  assert.equal(draft(m, 'r-1').querySelector('[data-part="decision-problem"]').textContent, en.problem.decided);
  assert.equal(fake.calls.queue, before + 1);
  await m.unmount();
});

// ----------------------------------------------------------- five states

test('loading, empty, failed, offline and no permission', async () => {
  const loading = await mount(fakeSource({ hang: true }));
  assert.ok(loading.$('[data-part="skeleton"]'));
  await loading.unmount();

  const empty = await mount(fakeSource({ queue: { items: [], sections: [] } }));
  assert.match(empty.text(), new RegExp(en.empty.slice(0, 25)));
  await empty.unmount();

  const fake = fakeSource({ queue: null });
  fake.queue = async () => {
    fake.calls.queue += 1;
    throw new ReadingReviewError(500);
  };
  const failed = await mount(fake);
  assert.match(failed.text(), new RegExp(en.failed.slice(0, 30)));
  await failed.unmount();

  online = false;
  const off = fakeSource();
  off.queue = async () => {
    throw new ReadingReviewError(0);
  };
  const offline = await mount(off);
  assert.match(offline.text(), new RegExp(en.offline.slice(0, 30)));
  online = true;
  await offline.unmount();

  const reader = fakeSource();
  const denied = await mount(reader, { modules: READER });
  assert.equal(reader.calls.queue, 0, 'a reader of marks is not asked to decide anything');
  assert.equal(denied.$('[data-action="approve"]'), null);
  assert.equal(denied.$('[data-reading]'), null);
  await denied.unmount();

  const refused = fakeSource();
  refused.queue = async () => {
    throw new ReadingReviewError(403);
  };
  const r403 = await mount(refused);
  assert.equal(r403.$('[data-reading]'), null);
  await r403.unmount();
});

// ------------------------------------------------------------------ Hindi

test('Hindi: the queue and its dialogs are in Hindi, and every key has both', async () => {
  const hi = stringsFor('hi').readingReview;
  const m = await mount(fakeSource(), { locale: 'hi' });
  assert.match(m.text(), new RegExp(hi.title));
  assert.equal(draft(m, 'r-1').querySelector('[data-action="approve"]').textContent, hi.approve);
  await click(draft(m, 'r-1').querySelector('[data-action="drop"]'));
  await settle();
  assert.match(m.doc('[data-dialog="drop-reading"]').textContent, new RegExp(hi.dropDialog.reason));
  await m.unmount();
  const walk = (a, b, path) => {
    for (const [k, v] of Object.entries(a)) {
      assert.equal(typeof b[k], typeof v, `${path}.${k}`);
      if (v && typeof v === 'object') walk(v, b[k], `${path}.${k}`);
    }
  };
  walk(en, hi, 'readingReview');
  for (const locale of ['en', 'hi']) {
    const t = stringsFor(locale);
    assert.ok(t.nav.items['AI readings to review'], `${locale} rail label`);
    assert.ok(t.profile.aiReading.thisPupil, `${locale} card name`);
  }
});

// ------------------------------------------------------------------ rail

test('the rail: under Academics, beside Attendance, on exams_grading, a decision waiting on a human', () => {
  const academics = NAV.find((g) => g.pillar === 'Academics');
  const labels = academics.items.map((i) => i.label);
  assert.equal(labels[labels.indexOf('Attendance') + 1], 'AI readings to review');
  const entry = academics.items.find((i) => i.to === '/ai-readings');
  assert.equal(entry.module, 'exams_grading');
  assert.equal(entry.canAwait, true);
  assert.equal(entry.writes, true);
  const routes = readFileSync(join(HERE, '..', 'src', 'app', 'routes.tsx'), 'utf8');
  assert.match(routes, /<Gated path="\/ai-readings">\s*<ReadingReviewScreen source=\{readingReviewSource\} \/>/);
});

// ------------------------------------------------------- the profile card

function cardSource(page, over = {}) {
  const fake = fakeSource(over);
  return {
    fake,
    source: {
      list: async () => structuredClone(page),
      readNow: async () => reading({ id: 'r-9' }),
      approve: fake.approve,
      approveEdited: fake.approveEdited,
      drop: fake.drop,
    },
  };
}
const cardPage = (over = {}) => ({
  studentId: 's-1',
  consent: 'granted',
  addon: { enabled: true, capReached: false },
  canRead: true,
  canDecide: true,
  items: [reading()],
  ...over,
});

async function mountCard(source, locale = 'en') {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(LanguageProvider, { locale, setLocale: noop }, h(AiReadingCard, { studentId: 's-1', source })));
  });
  await settle();
  return {
    $: (sel) => container.querySelector(sel),
    text: () => container.textContent,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

test('the card: an approver may approve a draft there, and the status follows', async () => {
  const { fake, source } = cardSource(cardPage());
  const m = await mountCard(source);
  await click(m.$('[data-action="approve"]'));
  await settle();
  assert.deepEqual(fake.calls.approve, ['r-1']);
  assert.equal(m.$('[data-part="status"]').textContent, stringsFor('en').profile.aiReading.status.approved);
  assert.equal(m.$('[data-action="approve"]'), null, 'a decided reading has no actions');
  await m.unmount();

  const notMine = await mountCard(cardSource(cardPage({ canDecide: false })).source);
  assert.equal(notMine.$('[data-action="approve"]'), null);
  assert.equal(notMine.$('[data-action="drop"]'), null);
  await notMine.unmount();
});

test('the card: edited and approved shows what the family sees beside the AI draft; dropped says why', async () => {
  const p = stringsFor('en').profile.aiReading;
  const edited = reading({
    status: 'edited_and_approved',
    decidedBy: 'Ms Rao',
    decidedAt: '2026-11-14T03:00:00.000Z',
    approved: {
      edited: true,
      summary: 'In the teacher’s words.',
      strengths: [],
      concerns: [],
      nextSteps: [{ step: 'Read daily.' }],
      approvedBy: 'Ms Rao',
      approvedAt: '2026-11-14T03:00:00.000Z',
    },
  });
  const m = await mountCard(cardSource(cardPage({ items: [edited] })).source);
  assert.equal(m.$('[data-part="status"]').textContent, p.status.edited_and_approved);
  assert.equal(m.$('[data-part="approved-summary"]').textContent, 'In the teacher’s words.');
  assert.match(m.$('[data-part="summary"]').textContent, /Steady attendance/, 'the AI draft stays visible to staff');
  assert.match(m.$('[data-part="decided-by"]').textContent, /Ms Rao/);
  await m.unmount();

  const dropped = await mountCard(
    cardSource(cardPage({ items: [reading({ status: 'dropped', decisionReason: 'Wrong week.', decidedBy: 'Ms Rao', decidedAt: '2026-11-14T03:00:00.000Z' })] })).source,
  );
  assert.equal(dropped.$('[data-part="dropped-because"]').textContent, en.droppedBecause('Wrong week.'));
  await dropped.unmount();
});

test('no role names and no hand-rolled transitions in the source', () => {
  const files = [
    ['readings', 'ReadingReviewScreen.tsx'],
    ['readings', 'ReadingDecisions.tsx'],
    ['readings', 'reading-review.source.ts'],
    ['students', 'profile', 'AiReadingCard.tsx'],
  ];
  for (const parts of files) {
    const src = readFileSync(join(HERE, '..', 'src', ...parts), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const file = parts.join('/');
    assert.ok(!/role\s*===|roles\.(includes|some)|\.roles\[|'(teacher|principal|accountant|parent|admin|class_teacher)'/.test(src), file);
    assert.ok(!/transition-|animate-|@keyframes/.test(src), file);
  }
});
