import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * AI Exam Studio: the five-step wizard, lock and swap (S3-WEB-02).
 *
 * The arithmetic - states, tags, the difficulty mix, the sign-off gate, the
 * blueprint's rules - is held directly. The rest is the screen mounted in
 * jsdom against a fake source, so what is asserted is what a teacher or an
 * HOD sees once the answers land: which controls each grant is offered, that
 * lock and swap say which item connects them while the API cannot, that a
 * refusal is shown in the server's own words, and that there is no way from
 * this screen to put a model's words on a paper.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/exams/studio',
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
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { pickers } = await import('./pick.mjs');
const { pickDay } = pickers({ act, window });
const { renderToStaticMarkup } = await import('react-dom/server');
const { ExamStudioScreen, stepRows } = await import('../dist-test/exams/ExamStudioScreen.js');
const { StepRail, ItemRow, MixCard, PaperItems } = await import('../dist-test/exams/StudioParts.js');
const studio = await import('../dist-test/exams/studio.js');
const draftRules = await import('../dist-test/exams/draft.js');
const { apiExamsSource, ExamsError, ExamsWriteError, LOCK_AND_SWAP_ITEM } = await import(
  '../dist-test/exams/exams.source.js'
);
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const hi = stringsFor('hi');
const noop = () => undefined;

// ------------------------------------------------------------------ data

const exam = (over = {}) => ({
  id: 'exam-1',
  classId: 'class-9',
  className: 'Grade 9',
  branchId: 'branch-main',
  academicYear: '2026-27',
  termLabel: 'Term 2',
  name: 'Term 2',
  startsOn: '2026-11-18',
  endsOn: '2026-11-26',
  marksPostedAt: null,
  marksPostedBy: null,
  ...over,
});

const summary = (over = {}) => ({
  id: 'paper-1',
  examId: 'exam-1',
  subjectId: 'sub-math',
  subjectName: 'Mathematics',
  setLabel: 'A',
  version: 1,
  supersedesId: null,
  status: 'draft',
  totalMarks: 10,
  durationMinutes: 60,
  signedOffBy: null,
  signedOffAt: null,
  sealedUntil: null,
  marksStatus: null,
  ...over,
});

const item = (over = {}) => ({
  id: 'item-1',
  ordinal: 1,
  origin: 'bank',
  bankItemId: 'bank-1',
  prompt: 'Solve for x: 2x² − 7x + 3 = 0.',
  answerKey: 'x = 3 or x = ½',
  marks: 3,
  locked: false,
  swappedFromBankItemId: null,
  confirmedBy: null,
  ...over,
});

const ITEMS = [
  item(),
  item({ id: 'item-2', ordinal: 2, origin: 'teacher_written', bankItemId: null, prompt: 'Prove that the diagonals of a rhombus bisect each other.', marks: 4, locked: true }),
  item({ id: 'item-3', ordinal: 3, origin: 'bank', bankItemId: 'bank-3', prompt: 'Find the mean of the grouped data.', marks: 3 }),
];

const detail = (over = {}) => {
  const items = over.items ?? ITEMS;
  return {
    ...summary(over),
    easyPct: 30,
    mediumPct: 50,
    hardPct: 20,
    chapterWeightage: {},
    questionTypes: ['mcq', 'short', 'long', 'case'],
    itemMarks: items.reduce((a, i) => a + i.marks, 0),
    items,
    ...over,
  };
};

const bankItem = (over = {}) => ({
  id: 'bank-1',
  subjectId: 'sub-math',
  branchId: null,
  chapter: 'Quadratics',
  topic: null,
  questionType: 'short',
  difficulty: 'easy',
  bloomLevel: 3,
  marks: 3,
  medium: 'en',
  prompt: 'Solve for x: 2x² − 7x + 3 = 0.',
  options: null,
  answerKey: 'x = 3 or x = ½',
  origin: 'school_authored',
  reviewState: 'approved',
  approvedBy: 'R. Iyer',
  retiredReason: null,
  ...over,
});

const BANK = [
  bankItem(),
  bankItem({ id: 'bank-2', chapter: 'Quadratics', difficulty: 'hard', prompt: 'A plot’s length exceeds its breadth by 4 m; its area is 96 m². Find the sides.', reviewState: 'draft', approvedBy: null }),
  bankItem({ id: 'bank-3', chapter: 'Statistics', difficulty: 'medium', questionType: 'case', prompt: 'Find the mean of the grouped data.', marks: 3 }),
  bankItem({ id: 'bank-4', chapter: 'Quadratics', difficulty: 'easy', prompt: 'Find the roots of 3x² − 5x − 2 = 0.' }),
  bankItem({ id: 'bank-5', chapter: 'Quadratics', difficulty: 'easy', prompt: 'A retired one.', reviewState: 'retired' }),
];

const ACADEMIC = {
  academicYear: '2026-27',
  branches: [],
  years: ['2026-27'],
  classes: [{ id: 'class-9', name: 'Grade 9', academicYear: '2026-27', branchId: 'branch-main', active: true, ordinal: 1, sections: [] }],
  subjects: [
    { id: 'sub-math', code: 'MAT', name: 'Mathematics', academicYear: '2026-27', branchId: 'branch-main', classIds: ['class-9'], active: true, ordinal: 1 },
    { id: 'sub-other', code: 'SCI', name: 'Science', academicYear: '2026-27', branchId: 'branch-north', classIds: ['class-9'], active: true, ordinal: 2 },
  ],
};

/** A source that answers from memory and records what it was asked. */
function fakeSource(over = {}) {
  const calls = [];
  let current = over.paper ?? detail();
  const record = (name, ...args) => calls.push([name, ...args]);
  const source = {
    exams: async () => (over.exams ? over.exams() : [exam()]),
    exam: async (id) => ({ ...exam({ id }), papers: over.papers ?? [summary({ status: current.status })] }),
    scheduleExam: async (body) => {
      record('scheduleExam', body);
      return exam({ id: 'exam-new', name: body.name });
    },
    academic: async () => ACADEMIC,
    createPaper: async (examId, body) => {
      record('createPaper', examId, body);
      if (over.createPaper) return over.createPaper(examId, body);
      return summary({ id: 'paper-new' });
    },
    paper: async (id) => {
      record('paper', id);
      if (over.paperFails) throw new ExamsError(over.paperFails);
      return current;
    },
    addItem: async (paperId, body) => {
      record('addItem', paperId, body);
      current = detail({ ...current, items: [...current.items, item({ id: 'item-added', ordinal: 4, bankItemId: body.bankItemId ?? null, prompt: body.prompt ?? 'Added' })] });
      return current;
    },
    removeItem: async (paperId, itemId) => {
      record('removeItem', paperId, itemId);
      if (over.removeItem) return over.removeItem();
      current = detail({ ...current, items: current.items.filter((i) => i.id !== itemId) });
      return current;
    },
    bank: async (subjectId) => {
      record('bank', subjectId);
      if (over.bankFails) throw new ExamsError(403);
      return BANK;
    },
    approveBankItem: async (id) => {
      record('approveBankItem', id);
      return { ...BANK.find((b) => b.id === id), reviewState: 'approved', approvedBy: 'Lakshmi Raghavan' };
    },
    submit: async (id) => {
      record('submit', id);
      current = { ...current, status: 'in_review' };
      return summary({ status: 'in_review' });
    },
    returnPaper: async (id, reason) => {
      record('returnPaper', id, reason);
      return summary();
    },
    signOff: async (id, sealedUntil) => {
      record('signOff', id, sealedUntil);
      if (over.signOff) return over.signOff();
      return summary({ status: 'signed_off' });
    },
    markSheet: async (id) => {
      record('markSheet', id);
      return { paperId: id, totalMarks: 10, status: 'entering', open: true, submittedBy: null, signedOffBy: null, signedOffAt: null, publishedAt: null, reopenedBy: null, reopenReason: null, reopenCount: 0, gradingScale: null, gradingScalePinned: false, rows: [{ entered: true }, { entered: false }] };
    },
  };
  if (over.ai) {
    source.generate = async (paperId) => {
      record('generate', paperId);
      return over.ai.generate(paperId);
    };
    source.confirmDraft = async (id) => {
      record('confirmDraft', id);
      return over.ai.confirm ? over.ai.confirm(id) : undefined;
    };
    source.rejectDraft = async (id, reason) => {
      record('rejectDraft', id, reason);
      return over.ai.reject ? over.ai.reject(id, reason) : undefined;
    };
  }
  if (over.lockAndSwap) {
    source.lock = async (paperId, itemId, locked) => {
      record('lock', paperId, itemId, locked);
      current = detail({ ...current, items: current.items.map((i) => (i.id === itemId ? { ...i, locked } : i)) });
      return current;
    };
    source.swap = async (paperId, itemId, bankItemId) => {
      record('swap', paperId, itemId, bankItemId);
      const replacement = BANK.find((b) => b.id === bankItemId);
      // As the API does: in place, and the bank item it replaced remembered.
      current = detail({
        ...current,
        items: current.items.map((i) =>
          i.id === itemId
            ? { ...i, origin: 'bank', bankItemId, swappedFromBankItemId: i.bankItemId, prompt: replacement.prompt }
            : i,
        ),
      });
      return current;
    };
  }
  return { source, calls };
}

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

/**
 * Until the page stops changing.
 *
 * The studio's reads are a chain - the exams, then the exam, then its paper,
 * then the bank - so a fixed number of ticks is a race with the machine's
 * load. This waits for two quiet ticks in a row instead, with a ceiling so a
 * source that never answers still lets the test look at the skeleton.
 */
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

const level = (l) => [{ key: 'exams_grading', level: l }, { key: 'student_records', level: 'R' }];

async function mount(source, { modules, initialPaperId, loading = false, claudeAddon } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(ExamStudioScreen, { source, initialPaperId });
  const tree = h(
    TenantProvider,
    { value: tenant({ user: { id: 'user-t', name: 'Lakshmi Raghavan', roles: ['class_teacher'] } }) },
    modules ? h(ModulesProvider, { value: { modules, claudeAddon, signOut: noop } }, screen) : screen,
  );
  await act(async () => {
    root.render(tree);
  });
  // A skeleton shimmers forever, so a source that never answers is looked at after one tick.
  if (loading) await settle();
  else await quiet();
  const q = (sel) => container.querySelector(sel);
  // Dialogs portal into the document body, outside the container.
  const dialog = (name) => window.document.querySelector(`[data-dialog="${name}"]`);
  return { container, q, dialog, unmount: () => act(async () => root.unmount()) };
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

async function goToStep(q, n) {
  await click(q(`[data-step="${studio.STEPS[n - 1]}"]`));
  await quiet();
}

function setOnline(online) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
}

// ------------------------------------------------------- the five states

test('the studio walks its five states from the exam list', () => {
  const base = { t, failure: null, offline: false, roles: ['class_teacher'], setter: true, onRetry: noop, onSchedule: noop };
  assert.equal(studio.studioStatus({ ...base, exams: null }).kind, 'loading');
  assert.equal(studio.studioStatus({ ...base, exams: [exam()] }).kind, 'ready');

  const empty = studio.studioStatus({ ...base, exams: [] });
  assert.equal(empty.kind, 'empty');
  assert.equal(empty.action, 'Schedule an exam', 'somebody who sets papers is offered the first step');
  const readerEmpty = studio.studioStatus({ ...base, exams: [], setter: false });
  assert.equal(readerEmpty.action, 'Refresh', 'a reader is not offered a write they would be refused');

  const refused = studio.studioStatus({ ...base, exams: null, failure: 403 });
  assert.equal(refused.kind, 'noPermission');
  assert.equal(refused.module, 'Exams and grading');
  assert.deepEqual(refused.roles, ['class_teacher']);

  const failed = studio.studioStatus({ ...base, exams: null, failure: 500 });
  assert.equal(failed.kind, 'error');
  assert.equal(failed.wrote, 'nothing', 'a failed read wrote nothing, and says so');
  assert.equal(failed.what, t.exams.listFailed);
  assert.equal(studio.studioStatus({ ...base, exams: null, failure: 0, offline: true }).what, t.exams.listOffline);
});

test('one paper has its own states: a teacher may reach the exam and not this subject', () => {
  const base = { t, failure: null, offline: false, roles: ['class_teacher'], onRetry: noop };
  assert.equal(studio.paperStatus({ ...base, paper: null }).kind, 'loading');
  assert.equal(studio.paperStatus({ ...base, paper: detail() }).kind, 'ready');
  const refused = studio.paperStatus({ ...base, paper: null, failure: 403 });
  assert.equal(refused.kind, 'noPermission');
  assert.equal(refused.module, t.exams.paperModule);
  assert.equal(studio.paperStatus({ ...base, paper: null, failure: 500 }).kind, 'error');
  assert.equal(studio.paperStatus({ ...base, paper: null, failure: 0 }).what, t.exams.paperOffline);
});

// ------------------------------------------------------------ the rules

test('a question’s tags are the bank’s, and a typed one invents none', () => {
  const tagged = studio.tagItems(ITEMS, BANK);
  assert.equal(tagged[0].chapter, 'Quadratics');
  assert.equal(tagged[0].difficulty, 'easy');
  assert.equal(tagged[0].questionType, 'short');
  assert.equal(tagged[0].bloomLevel, 3);
  assert.equal(tagged[0].source, 'bank');
  assert.equal(tagged[1].source, 'teacher_written');
  assert.equal(tagged[1].difficulty, null, 'no invented "Medium" for a typed question');
  assert.equal(tagged[1].chapter, null);

  // An unreadable bank leaves the tags blank rather than failing.
  const blind = studio.tagItems(ITEMS, null);
  assert.ok(blind.every((i) => i.difficulty === null && i.bank === null));
});

test('a model’s question nobody confirmed, and a bank question nobody approved, are both flagged', () => {
  const items = [
    item({ id: 'ai-1', origin: 'ai_drafted', bankItemId: null, confirmedBy: null }),
    item({ id: 'ai-2', origin: 'ai_drafted', bankItemId: null, confirmedBy: 'S. Bhatia' }),
    item({ id: 'b-2', bankItemId: 'bank-2' }),
  ];
  const tagged = studio.tagItems(items, BANK);
  assert.deepEqual(tagged.map((i) => i.unconfirmed), [true, false, false]);
  assert.deepEqual(tagged.map((i) => i.awaitingApproval), [false, false, true]);
  const gate = studio.signOffGate({ totalMarks: 10, itemMarks: 9 }, tagged);
  assert.deepEqual(gate, { unconfirmed: 1, unapproved: 1, marksGap: 1, clear: false });
  assert.equal(studio.signOffGate({ totalMarks: 3, itemMarks: 3 }, studio.tagItems([item()], BANK)).clear, true);
});

test('the difficulty mix is by marks, over the questions whose difficulty is known', () => {
  const tagged = studio.tagItems(ITEMS, BANK);
  const { bands, unknownMarks } = studio.difficultyMix({ easyPct: 30, mediumPct: 50, hardPct: 20 }, tagged);
  // 3 easy marks and 3 medium marks are known; the typed 4-mark proof is not.
  assert.deepEqual(bands.map((b) => [b.band, b.target, b.actual]), [
    ['easy', 30, 50],
    ['medium', 50, 50],
    ['hard', 20, 0],
  ]);
  assert.equal(unknownMarks, 4);

  const none = studio.difficultyMix({ easyPct: 30, mediumPct: 50, hardPct: 20 }, []);
  assert.ok(none.bands.every((b) => b.actual === null), 'nothing on the paper is not 0%');
});

test('blueprint match is half the gap from the blueprint, and not a number before there is anything', () => {
  const paper = detail();
  assert.equal(studio.blueprintMatch(paper, []), null);
  const tagged = studio.tagItems(ITEMS, BANK);
  // |50-30| + |50-50| + |0-20| = 40, half of it is 20.
  assert.equal(studio.blueprintMatch(paper, tagged), 80);

  // With chapters in the blueprint, the chapter gap is averaged in.
  const weighted = { ...paper, chapterWeightage: { Quadratics: 50, Statistics: 50 } };
  assert.equal(studio.blueprintMatch(weighted, tagged), 90, 'chapters match exactly: (80 + 100) / 2');
  assert.deepEqual(studio.chapterMix(weighted, tagged).map((c) => [c.chapter, c.target, c.actual]), [
    ['Quadratics', 50, 50],
    ['Statistics', 50, 50],
  ]);
});

test('the blueprint’s own arithmetic is said before the press, as the database would refuse it', () => {
  const ok = { ...studio.EMPTY_BLUEPRINT, subjectId: 'sub-math' };
  assert.deepEqual(studio.blueprintProblems(ok), []);
  assert.deepEqual(studio.blueprintProblems(studio.EMPTY_BLUEPRINT), ['subject']);
  assert.deepEqual(studio.blueprintProblems({ ...ok, easyPct: '40' }), ['mixSum']);
  assert.deepEqual(studio.blueprintProblems({ ...ok, hardPct: 'lots' }), ['mixRange']);
  assert.deepEqual(studio.blueprintProblems({ ...ok, totalMarks: '0', durationMinutes: '601' }), ['marks', 'duration']);
  assert.deepEqual(studio.blueprintProblems({ ...ok, questionTypes: [] }), ['types']);
  assert.deepEqual(studio.blueprintProblems({ ...ok, chapters: [{ name: 'Quadratics', pct: '60' }] }), ['chapterSum']);
  assert.deepEqual(studio.blueprintProblems({ ...ok, chapters: [{ name: '', pct: '100' }] }), ['chapterName']);
  // A blank row is a row nobody filled in, not a chapter.
  assert.deepEqual(studio.blueprintProblems({ ...ok, chapters: [{ name: '', pct: '' }] }), []);

  const body = studio.blueprintBody({ ...ok, chapters: [{ name: ' Quadratics ', pct: '60' }, { name: 'Statistics', pct: '40' }, { name: '', pct: '' }] });
  assert.deepEqual(body.chapterWeightage, { Quadratics: 60, Statistics: 40 });
  assert.equal(body.totalMarks, 80);
  assert.equal(studio.blueprintBody(ok).chapterWeightage, undefined, 'no chapters is the empty blueprint, not {}');
});

test('the four chips filter the paper the way the prototype’s do', () => {
  const tagged = studio.tagItems([...ITEMS, item({ id: 'ai', origin: 'ai_drafted', bankItemId: null }), item({ id: 'h', bankItemId: 'bank-2' })], BANK);
  assert.equal(studio.filterItems(tagged, 'all').length, 5);
  assert.deepEqual(studio.filterItems(tagged, 'model').map((i) => i.item.id), ['ai']);
  assert.deepEqual(studio.filterItems(tagged, 'hard').map((i) => i.item.id), ['h']);
  assert.deepEqual(studio.filterItems(tagged, 'locked').map((i) => i.item.id), ['item-2']);
});

test('the swaps counted are the questions that remember a bank item they replaced, over the whole paper', () => {
  assert.equal(studio.swappedCount(studio.tagItems(ITEMS, BANK)), 0);
  const tagged = studio.tagItems(
    [
      item({ id: 'one', bankItemId: 'bank-4', swappedFromBankItemId: 'bank-1' }),
      item({ id: 'two', ordinal: 2, bankItemId: 'bank-2', swappedFromBankItemId: 'bank-3', locked: true }),
      // A typed question swapped for a bank item replaced no bank item: the
      // column has nothing to say about it, and neither does the count.
      item({ id: 'three', ordinal: 3, bankItemId: 'bank-3', swappedFromBankItemId: null }),
    ],
    BANK,
  );
  assert.equal(studio.swappedCount(tagged), 2);
  // The paper's count, not the chip's: the filter narrows the list, not the summary.
  assert.equal(studio.swappedCount(studio.filterItems(tagged, 'locked')), 1);
});

test('the paper summary counts swaps beside locks, as the prototype does, in English and in Hindi', () => {
  const items = [
    item({ id: 'one', bankItemId: 'bank-4', swappedFromBankItemId: 'bank-1' }),
    item({ id: 'two', ordinal: 2, origin: 'teacher_written', bankItemId: null, locked: true }),
    item({ id: 'three', ordinal: 3, bankItemId: 'bank-3' }),
  ];
  const draw = (strings, filter) =>
    renderToStaticMarkup(
      h(PaperItems, {
        paper: detail({ items }),
        className: 'Grade 9',
        items: studio.tagItems(items, BANK),
        filter,
        onFilter: noop,
        controls: { editable: false, signer: false, busy: false, lockable: true, swappable: true, onLock: noop, onSwap: noop, onRemove: noop, onApprove: noop },
        t: strings,
        unconnected: null,
        footer: null,
      }),
    );
  const summary = (html) => html.match(/data-part="paper-summary"[^>]*>([^<]*)</)[1];
  assert.equal(summary(draw(t, 'all')), '1 locked · 1 swapped · 3 of 3 items shown');
  // Narrowed to the locked one, the swap is still the paper's.
  assert.equal(summary(draw(t, 'locked')), '1 locked · 1 swapped · 1 of 3 items shown');
  assert.equal(summary(draw(hi, 'all')), '1 लॉक · 1 बदले गए · 3 में से 3 प्रश्न दिखाए');
  assert.equal(t.exams.paperSummary(0, 0, 0, 0), '0 locked · 0 swapped · 0 of 0 items shown');
});

test('a swap is offered only bank questions not already on the paper, of the same chapter, nearest first', () => {
  const tagged = studio.tagItems(ITEMS, BANK);
  const ids = studio.swapCandidates(tagged[0], BANK, tagged).map((b) => b.id);
  // bank-1 is on the paper, bank-5 is retired, bank-3 is another chapter.
  assert.deepEqual(ids, ['bank-4', 'bank-2'], 'same difficulty first');
  assert.deepEqual(studio.addCandidates(BANK, tagged).map((b) => b.id), ['bank-2', 'bank-4']);
});

test('the grant decides which controls are offered, and no context offers everything', () => {
  assert.equal(studio.levelOf(null), undefined);
  assert.equal(studio.levelOf({ modules: [] }), null);
  assert.equal(studio.levelOf({ modules: level('W') }), 'W');
  assert.deepEqual(['R', 'W', 'A', null, undefined].map(studio.canSet), [false, true, true, false, true]);
  assert.deepEqual(['R', 'W', 'A', null, undefined].map(studio.canSign), [false, false, true, false, true]);
  assert.equal(studio.stepAt(0), 'blueprint');
  assert.equal(studio.stepAt(9), 'grade');
});

// ------------------------------------------------------------- the source

function fakeClient(answer) {
  const handler = (method) => async (path, init) => answer(method, path, init);
  return { GET: handler('GET'), POST: handler('POST'), PATCH: handler('PATCH'), DELETE: handler('DELETE') };
}

test('the API source carries the status through, and a refusal in the server’s words', async () => {
  const offline = apiExamsSource(fakeClient(() => Promise.reject(new TypeError('Failed to fetch'))));
  await assert.rejects(offline.exams(), (e) => e instanceof ExamsError && e.status === 0);

  const sealed = apiExamsSource(
    fakeClient(() => ({
      response: new Response(null, { status: 422 }),
      error: { message: 'An exam paper cannot be signed off with 2 question(s) a model wrote and nobody confirmed' },
    })),
  );
  await assert.rejects(sealed.signOff('p', '2026-11-18'), (e) => {
    assert.ok(e instanceof ExamsWriteError);
    assert.equal(e.status, 422);
    assert.match(e.said, /a model wrote and nobody confirmed/);
    return true;
  });

  const asked = [];
  const ok = apiExamsSource(
    fakeClient((method, path, init) => {
      asked.push([method, path, init?.body]);
      return { response: new Response(null, { status: 200 }), data: {} };
    }),
  );
  await ok.addItem('p', { bankItemId: 'b' });
  await ok.createPaper('e', studio.blueprintBody({ ...studio.EMPTY_BLUEPRINT, subjectId: 's' }));
  assert.deepEqual(asked[0], ['POST', '/v1/exams/papers/{paperId}/items', { bankItemId: 'b' }]);
  assert.equal(asked[1][1], '/v1/exams/{examId}/papers');
  assert.equal('chapterWeightage' in asked[1][2], false, 'an empty weightage is not sent');
});

test('lock and swap are the server’s routes, and a refusal comes back in its words', async () => {
  const asked = [];
  const ok = apiExamsSource(
    fakeClient((method, path, init) => {
      asked.push([method, path, init?.params?.path, init?.body]);
      return { response: new Response(null, { status: 200 }), data: {} };
    }),
  );
  // The column, not the browser: lock is a PATCH of the state wanted.
  await ok.lock('p', 'i', true);
  await ok.swap('p', 'i', 'b');
  assert.deepEqual(asked, [
    ['PATCH', '/v1/exams/papers/{paperId}/items/{itemId}', { paperId: 'p', itemId: 'i' }, { locked: true }],
    ['POST', '/v1/exams/papers/{paperId}/items/{itemId}/swap', { paperId: 'p', itemId: 'i' }, { bankItemId: 'b' }],
  ]);

  const locked = apiExamsSource(
    fakeClient(() => ({
      response: new Response(null, { status: 409 }),
      error: { message: 'Q2 is locked. Unlock it to swap it.' },
    })),
  );
  await assert.rejects(locked.swap('p', 'i', 'b'), (e) => {
    assert.ok(e instanceof ExamsWriteError);
    assert.equal(e.status, 409);
    assert.match(e.said, /Unlock it to swap it/);
    return true;
  });
  const offline = apiExamsSource(fakeClient(() => Promise.reject(new TypeError('Failed to fetch'))));
  await assert.rejects(offline.lock('p', 'i', false), (e) => e instanceof ExamsError && e.status === 0);
});

test('the only routes to a model are the draft request and a person’s confirm or reject', async () => {
  const seen = [];
  const source = apiExamsSource(
    fakeClient((method, path, init) => {
      seen.push([method, path, init?.body]);
      return { response: new Response(null, { status: 200 }), data: { proposalId: 'p1' } };
    }),
  );
  assert.equal(typeof source.lock, 'function');
  assert.equal(LOCK_AND_SWAP_ITEM, 'S3-API-14');
  // AI proposes, a human commits: the model's names are these three and no others.
  const modelNames = Object.keys(source).filter((name) => /generat|confirm|reject|propos/i.test(name));
  assert.deepEqual(modelNames.sort(), ['confirmDraft', 'generate', 'rejectDraft']);

  await source.generate('paper-1');
  await source.confirmDraft('prop-1');
  await source.rejectDraft('prop-1', 'Too hard.');
  assert.deepEqual(seen, [
    ['POST', '/v1/exams/papers/{paperId}/generate', {}],
    ['PATCH', '/v1/ai/proposals/{id}/confirm', {}],
    ['PATCH', '/v1/ai/proposals/{id}/reject', { reason: 'Too hard.' }],
  ]);

  const capped = apiExamsSource(
    fakeClient(() => ({ response: new Response(null, { status: 403 }), error: { code: 'addon_cap_reached', message: 'cap' } })),
  );
  await assert.rejects(capped.generate('paper-1'), (e) => e instanceof ExamsWriteError && e.status === 403 && e.code === 'addon_cap_reached');
});

// ------------------------------------------------------------ the pieces

test('the step rail is the handoff’s five, in its order, in English and in Hindi', () => {
  const html = renderToStaticMarkup(h(StepRail, { step: 3, t, onStep: noop }));
  assert.deepEqual([...html.matchAll(/data-step="(\w+)"/g)].map((m) => m[1]), ['blueprint', 'draft', 'review', 'approve', 'grade']);
  assert.match(html, /Set the blueprint/);
  assert.match(html, /AI drafts the paper/);
  assert.match(html, /data-step="review" aria-current="step"/);
  assert.equal((html.match(/aria-current/g) ?? []).length, 1);
  const hindi = renderToStaticMarkup(h(StepRail, { step: 1, t: hi, onStep: noop }));
  assert.match(hindi, /ब्लूप्रिंट तय करें/);
});

test('a locked question cannot be swapped, and an unconnected control says which item connects it', () => {
  const [locked] = studio.tagItems([item({ locked: true })], BANK);
  const controls = { editable: true, signer: false, busy: false, lockable: true, swappable: true, onLock: noop, onSwap: noop, onRemove: noop, onApprove: noop };
  const html = renderToStaticMarkup(h(ItemRow, { tagged: locked, controls, t }));
  assert.match(html, /data-locked="true"/);
  assert.match(html, /<button[^>]*data-action="swap"[^>]*disabled/);
  assert.ok(!html.includes('data-action="remove"'), 'a locked question is kept, so it is not offered for removal');

  const [open] = studio.tagItems([item()], BANK);
  const unconnected = renderToStaticMarkup(h(ItemRow, { tagged: open, controls: { ...controls, lockable: false, swappable: false }, t }));
  assert.match(unconnected, /data-action="lock"[^>]*disabled|disabled[^>]*data-action="lock"/);
  assert.match(unconnected, /title="Not connected yet: S3-API-14"/);
});

test('the mix card draws the blueprint being typed before there is a paper', () => {
  const html = renderToStaticMarkup(h(MixCard, { paper: null, items: [], target: { easyPct: 20, mediumPct: 60, hardPct: 20 }, t }));
  assert.match(html, /60% wanted/);
  assert.equal((html.match(/data-part="target-tick"/g) ?? []).length, 3);
});

test('step rows name the item for what is not built, rather than printing the prototype’s number', () => {
  const paper = detail({ status: 'signed_off', signedOffBy: 'R. Iyer', sealedUntil: '2026-11-18', marksStatus: 'entering' });
  const tagged = studio.tagItems(paper.items, BANK);
  const examDetail = { ...exam(), papers: [summary(), summary({ id: 'p-b', setLabel: 'B' })] };
  const grade = stepRows('grade', { t, exam: examDetail, paper, tagged, sheet: { rows: [{ entered: true }, { entered: false }], signedOffBy: null, publishedAt: null } });
  assert.ok(grade.some((r) => r.v === 'Scan and review' && /Claude reads them/.test(r.note)), 'the OCR row is built: S4-WEB-18');
  assert.ok(grade.some((r) => r.note === '1 of 2 children entered'));
  const draft = stepRows('draft', { t, exam: examDetail, paper, tagged, sheet: null });
  assert.ok(draft.some((r) => /S4-AI-04/.test(r.note)), 'no model drafts until generation exists');
  const approve = stepRows('approve', { t, exam: examDetail, paper, tagged, sheet: null });
  assert.ok(approve.some((r) => r.v === 'A / B'));
  assert.ok(approve.some((r) => r.v === '2026-11-18'));
});

// --------------------------------------------------------- the screen

test('the studio opens the exam’s first live paper, and step one reads its blueprint', async () => {
  const { source, calls } = fakeSource();
  const { q, container, unmount } = await mount(source, { modules: level('W') });
  assert.ok(q('[data-screen="exam-studio"]'));
  assert.equal(container.querySelectorAll('[data-step]').length, 5);
  assert.match(q('[data-part="step-count"]').textContent, /STEP 1 OF 5/);
  assert.match(q('[data-part="step-rows"]').textContent, /Grade 9 · Mathematics/);
  assert.ok(calls.some(([name, id]) => name === 'paper' && id === 'paper-1'));
  assert.ok(calls.some(([name, id]) => name === 'bank' && id === 'sub-math'), 'the bank is read for the tags');
  // The paper itself is drawn from step two, as in the prototype.
  assert.equal(q('[data-part="paper"]'), null);
  await unmount();
});

test('step two draws the model’s place; with the add-on off in /me it is the off state, and a person fills the paper', async () => {
  const { source, calls } = fakeSource();
  const { q, dialog, container, unmount } = await mount(source, { modules: level('W'), claudeAddon: { enabled: false, capReached: false } });
  await click(q('[data-action="next"]'));
  await quiet();
  assert.match(q('[data-part="step-count"]').textContent, /STEP 2 OF 5/);

  const ai = q('[data-part="ai-draft"]');
  assert.ok(ai, 'the AI draft is on the ink surface');
  assert.equal(ai.dataset.state, 'addon-off');
  assert.equal(ai.querySelector('[data-action="generate"]'), null, 'no button to a model that is switched off');

  // Tags, from the bank.
  const first = q('[data-item="item-1"]');
  assert.match(first.textContent, /Quadratics/);
  assert.match(first.textContent, /Easy/);
  assert.match(first.textContent, /From bank/);
  assert.match(q('[data-part="paper-summary"]').textContent, /1 locked · 0 swapped · 3 of 3 items shown/);

  // Add from the bank: the picker leaves out what is on the paper and what is retired.
  await click(q('[data-action="add-from-bank"]'));
  await quiet();
  const picker = dialog('bank-add');
  const offered = [...picker.querySelectorAll('[data-bank]')].map((b) => b.dataset.bank);
  assert.deepEqual(offered, ['bank-2', 'bank-4']);
  await click(picker.querySelector('[data-bank="bank-4"]'));
  await submit(picker.querySelector('form'));
  assert.deepEqual(calls.find(([name]) => name === 'addItem'), ['addItem', 'paper-1', { bankItemId: 'bank-4' }]);
  assert.ok(container.querySelector('[data-item="item-added"]'));
  await unmount();
});

test('lock and swap are drawn on every question and say they are not connected while the API cannot', async () => {
  const { source, calls } = fakeSource();
  const { q, unmount } = await mount(source, { modules: level('W') });
  await goToStep(q, 3);
  assert.match(q('[data-part="unconnected"]').textContent, new RegExp(LOCK_AND_SWAP_ITEM));
  const lock = q('[data-item="item-1"] [data-action="lock"]');
  const swap = q('[data-item="item-1"] [data-action="swap"]');
  assert.ok(lock.disabled && swap.disabled);
  await click(lock);
  assert.ok(!calls.some(([name]) => name === 'lock'), 'nothing is kept in the browser in place of the column');
  await unmount();
});

test('with a source that can, lock writes the column and a locked question is kept from a swap', async () => {
  const { source, calls } = fakeSource({ lockAndSwap: true });
  const { q, dialog, unmount } = await mount(source, { modules: level('W') });
  await goToStep(q, 3);
  assert.equal(q('[data-part="unconnected"]'), null);

  await click(q('[data-item="item-1"] [data-action="lock"]'));
  await quiet();
  assert.deepEqual(calls.find(([name]) => name === 'lock'), ['lock', 'paper-1', 'item-1', true]);
  assert.equal(q('[data-item="item-1"]').dataset.locked, 'true');
  assert.ok(q('[data-item="item-1"] [data-action="swap"]').disabled, 'locked means kept');
  assert.match(q('[data-part="paper-summary"]').textContent, /2 locked/);

  // Swap the third: same chapter, nothing on the paper already.
  await click(q('[data-item="item-3"] [data-action="swap"]'));
  await quiet();
  const picker = dialog('bank-swap');
  assert.match(picker.textContent, /Swap Q3/);
  const offered = [...picker.querySelectorAll('[data-bank]')].map((b) => b.dataset.bank);
  assert.deepEqual(offered, [], 'Statistics has nothing else in the bank');
  assert.match(picker.querySelector('[data-part="bank-empty"]').textContent, /no question that is not already on the paper/);
  await unmount();
});

test('a swap replaces the question in place and the paper shows the new one', async () => {
  const { source, calls } = fakeSource({ lockAndSwap: true });
  const { q, dialog, unmount } = await mount(source, { modules: level('W') });
  await goToStep(q, 3);
  await click(q('[data-item="item-1"] [data-action="swap"]'));
  await quiet();
  const picker = dialog('bank-swap');
  await click(picker.querySelector('[data-bank="bank-4"]'));
  await submit(picker.querySelector('form'));
  assert.deepEqual(calls.find(([name]) => name === 'swap'), ['swap', 'paper-1', 'item-1', 'bank-4']);
  assert.match(q('[data-item="item-1"]').textContent, /Find the roots of 3x²/);
  // The paper's summary counts it, from the swappedFromBankItemId the answer carries.
  assert.match(q('[data-part="paper-summary"]').textContent, /1 locked · 1 swapped · 3 of 3 items shown/);
  await unmount();
});

test('a refused removal is shown in the server’s words, and the question stays', async () => {
  const { source } = fakeSource({
    removeItem: () => {
      throw new ExamsWriteError(409, 'This paper is in_review. Questions change while it is a draft.');
    },
  });
  const { q, unmount } = await mount(source, { modules: level('W') });
  await goToStep(q, 3);
  await click(q('[data-item="item-1"] [data-action="remove"]'));
  await quiet();
  assert.match(q('[data-part="refusal"]').textContent, /Not done\. This paper is in_review/);
  assert.ok(q('[data-item="item-1"]'));
  await unmount();
});

test('offline, nothing is sent and the screen says so', async () => {
  const { source, calls } = fakeSource();
  const { q, unmount } = await mount(source, { modules: level('W') });
  await goToStep(q, 3);
  setOnline(false);
  await act(async () => window.dispatchEvent(new window.Event('offline')));
  await quiet();
  await click(q('[data-item="item-1"] [data-action="remove"]'));
  await quiet();
  assert.ok(!calls.some(([name]) => name === 'removeItem'));
  assert.match(q('[data-part="refusal"]').textContent, /offline/i);
  // Readable underneath, with the banner above: the paper is still there.
  assert.ok(q('[data-state="offline"]'));
  assert.ok(q('[data-item="item-1"]'));
  setOnline(true);
  await act(async () => window.dispatchEvent(new window.Event('online')));
  await unmount();
});

test('read-only: a grant at R sees the paper and is offered nothing that writes', async () => {
  const { source } = fakeSource();
  const { q, container, unmount } = await mount(source, { modules: level('R') });
  assert.equal(q('[data-action="new-paper"]'), null);
  assert.equal(q('[data-action="schedule"]'), null);
  await goToStep(q, 2);
  assert.ok(q('[data-item="item-1"]'));
  assert.equal(container.querySelectorAll('[data-part="item-actions"]').length, 0);
  assert.equal(q('[data-action="add-from-bank"]'), null);
  await goToStep(q, 4);
  assert.equal(q('[data-action="submit"]'), null);
  assert.equal(q('[data-action="sign-off"]'), null);
  await unmount();
});

test('a teacher sends a draft for sign-off; only an HOD is offered the seal', async () => {
  const { source, calls } = fakeSource();
  const teacher = await mount(source, { modules: level('W') });
  await goToStep(teacher.q, 4);
  await click(teacher.q('[data-action="submit"]'));
  await quiet();
  assert.ok(calls.some(([name]) => name === 'submit'));
  assert.equal(teacher.q('[data-action="sign-off"]'), null, 'W does not sign off');
  assert.match(teacher.q('[data-part="approve-actions"]').textContent, /With the HOD/);
  await teacher.unmount();
});

test('the HOD’s sign-off lists what stands in the way and shows the database’s refusal as written', async () => {
  const { source, calls } = fakeSource({
    paper: detail({ status: 'in_review', items: [item({ bankItemId: 'bank-2' })] }),
    signOff: () => {
      throw new ExamsWriteError(422, 'An exam paper cannot be signed off with 1 bank question(s) that are not approved');
    },
  });
  const { q, dialog, unmount } = await mount(source, { modules: level('A') });
  await goToStep(q, 4);
  assert.ok(q('[data-action="return"]'));
  await click(q('[data-action="sign-off"]'));
  await quiet();
  const signing = dialog('sign-off');
  assert.equal(signing.querySelector('#sealed-until').dataset.value, '2026-11-18', 'the exam date by default');
  const gate = signing.querySelector('[data-part="gate"]').textContent;
  assert.match(gate, /1 bank question not yet approved/);
  assert.match(gate, /7 marks short of the blueprint/);
  await submit(signing.querySelector('form'));
  assert.deepEqual(calls.find(([name]) => name === 'signOff'), ['signOff', 'paper-1', '2026-11-18']);
  assert.match(dialog('sign-off').querySelector('[data-part="refusal"]').textContent, /that are not approved/);
  await unmount();
});

test('an HOD approves a bank question in draft from the paper', async () => {
  const { source, calls } = fakeSource({ paper: detail({ status: 'in_review', items: [item({ bankItemId: 'bank-2' })] }) });
  const { q, unmount } = await mount(source, { modules: level('A') });
  await goToStep(q, 3);
  assert.match(q('[data-item="item-1"]').textContent, /Awaiting approval/);
  await click(q('[data-item="item-1"] [data-action="approve"]'));
  await quiet();
  assert.deepEqual(calls.find(([name]) => name === 'approveBankItem'), ['approveBankItem', 'bank-2']);
  assert.ok(!/Awaiting approval/.test(q('[data-item="item-1"]').textContent));
  await unmount();
});

test('a paper the caller does not set or sign is refused in its panel, naming what was refused', async () => {
  const { source } = fakeSource({ paperFails: 403 });
  const { q, unmount } = await mount(source, { modules: level('W') });
  const refused = q('[data-panel="step"] [data-state="noPermission"]');
  assert.ok(refused);
  assert.match(refused.textContent, /this subject’s papers/);
  await unmount();
});

test('a bank the caller cannot read leaves the tags blank and the paper standing', async () => {
  const { source } = fakeSource({ bankFails: true });
  const { q, unmount } = await mount(source, { modules: level('W') });
  await goToStep(q, 2);
  assert.ok(q('[data-item="item-1"]'));
  assert.ok(!/Quadratics/.test(q('[data-item="item-1"]').textContent));
  await unmount();
});

test('no exams: the empty state schedules one, and the dialog sends it', async () => {
  const { source, calls } = fakeSource({ exams: async () => [] });
  const { q, dialog, unmount } = await mount(source, { modules: level('W') });
  const empty = q('[data-state="empty"]');
  assert.match(empty.textContent, /No exam is scheduled yet/);
  await click(empty.querySelector('button'));
  await quiet();
  const form = dialog('schedule').querySelector('form');
  await type(form.querySelector('input[name="exam-name"]'), 'Unit Test 1');
  await submit(form);
  assert.equal(calls.find(([name]) => name === 'scheduleExam'), undefined, 'no dates, nothing sent');
  await pickDay(form.querySelector('#exam-starts-on'), '2026-12-01');
  await pickDay(form.querySelector('#exam-ends-on'), '2026-12-01');
  await submit(form);
  assert.deepEqual(calls.find(([name]) => name === 'scheduleExam'), [
    'scheduleExam',
    { classId: 'class-9', name: 'Unit Test 1', termLabel: undefined, startsOn: '2026-12-01', endsOn: '2026-12-01' },
  ]);
  await unmount();
});

test('the exam list refused draws the no-permission state, not an empty studio', async () => {
  const { source } = fakeSource({ exams: async () => { throw new ExamsError(403); } });
  const { q, unmount } = await mount(source, { modules: level('W') });
  assert.match(q('[data-state="noPermission"]').textContent, /Exams and grading/);
  await unmount();
});

test('while the exams load, the skeleton mirrors the studio: the bar, five steps, the panel and the mix', async () => {
  const { source } = fakeSource({ exams: () => new Promise(() => {}) });
  const { q, container, unmount } = await mount(source, { modules: level('W'), loading: true });
  assert.ok(q('[data-skeleton="studio"]'));
  assert.equal(container.querySelectorAll('[data-skeleton="studio"] > div:nth-child(2) > div').length, 5);
  assert.ok(q('[data-skeleton="panel"]'));
  await unmount();
});

test('a new paper: the blueprint form says what is wrong, and sends only a valid blueprint', async () => {
  const { source, calls } = fakeSource({ papers: [] });
  const { q, unmount } = await mount(source, { modules: level('W') });
  await quiet();
  const form = q('[data-part="blueprint-form"]');
  assert.ok(form, 'an exam with no paper opens on the blueprint');
  // One subject is taught in Grade 9 at this campus, so it is chosen.
  assert.equal(form.querySelector('[data-part="problems"]'), null);

  await type(form.querySelector('input[name="easyPct"]'), '40');
  assert.match(form.querySelector('[data-part="mix-total"]').textContent, /110%/);
  assert.match(form.querySelector('[data-part="problems"]').textContent, /must add up to 100%/);
  assert.ok(form.querySelector('[data-action="create-paper"]').disabled);
  await submit(form);
  assert.ok(!calls.some(([name]) => name === 'createPaper'), 'an invalid blueprint is not sent');

  await type(form.querySelector('input[name="easyPct"]'), '30');
  await submit(form);
  const sent = calls.find(([name]) => name === 'createPaper');
  assert.equal(sent[1], 'exam-1');
  assert.deepEqual(sent[2], {
    subjectId: 'sub-math',
    setLabel: 'A',
    totalMarks: 80,
    durationMinutes: 180,
    easyPct: 30,
    mediumPct: 50,
    hardPct: 20,
    chapterWeightage: undefined,
    questionTypes: ['mcq', 'short', 'long', 'case'],
  });
  await quiet();
  assert.match(q('[data-part="step-count"]').textContent, /STEP 2 OF 5/, 'a set paper moves on to the draft');
  await unmount();
});

// ------------------------------------------------- the AI draft (S4-WEB-09)

const draftItem = (over = {}) => ({
  source: 'bank',
  bankItemId: 'bank-4',
  chapter: 'Quadratics',
  difficulty: 'easy',
  questionType: 'short',
  marks: 3,
  prompt: null,
  options: null,
  answerKey: null,
  similarity: 0.9,
  ...over,
});

const PAPER_DRAFT = {
  proposalId: 'prop-1',
  paperId: 'paper-1',
  status: 'proposed',
  model: 'anthropic/claude-sonnet-5-5',
  createdAt: '2026-10-28T09:00:00Z',
  replayed: false,
  items: [
    draftItem(),
    draftItem({ source: 'generated', bankItemId: null, chapter: 'Statistics', difficulty: 'hard', marks: 4, prompt: 'Find the median of this new grouped data.', answerKey: '42' }),
  ],
  blueprintMatch: { overallPct: 96, difficultyPct: 98, chapterPct: 95, chapterWorstGapPct: 2, totalMarks: 10, itemMarks: 10 },
  fromBank: 1,
  generated: 1,
  retiredSkipped: 2,
  inputTokens: 1200,
  outputTokens: 800,
  costUsd: 0.0123,
  evidence: [{ signal: 'blueprint_match', detail: 'Difficulty within 2% of the blueprint', entityType: null, entityId: null, weight: null }],
  confirmRequired: true,
};

const ON = { enabled: true, capReached: false };
const refuse = (status, said = '', code = '') => () => {
  throw new ExamsWriteError(status, said, code);
};

async function onDraftStep(source, modules = level('W'), claudeAddon = ON) {
  const m = await mount(source, { modules, claudeAddon });
  await click(m.q('[data-action="next"]'));
  await quiet();
  return m;
}

test('draft helpers: the add-on flag is presence in /me, each refusal has its sentence, a reason is not whitespace', () => {
  const { claudeAddonOn, draftRefusal, reasonGiven, costLabel } = draftRules;
  assert.equal(claudeAddonOn({ claudeAddon: { enabled: false, capReached: false } }), false);
  assert.equal(claudeAddonOn({ claudeAddon: { enabled: true, capReached: false } }), true, 'no claude_addon cell needed');
  assert.equal(claudeAddonOn({}), true, 'no flag: left to the gateway');
  assert.equal(draftRules.claudeCapReached({ claudeAddon: { enabled: true, capReached: true } }), true);
  assert.equal(draftRules.claudeCapReached(null), false);
  assert.equal(claudeAddonOn(null), true, 'unknown is left to the API');
  assert.equal(draftRefusal(0, '', 'generate'), 'offline');
  assert.equal(draftRefusal(403, 'addon_disabled', 'generate'), 'addonOff');
  assert.equal(draftRefusal(403, 'addon_cap_reached', 'generate'), 'capReached');
  assert.equal(draftRefusal(403, '', 'confirm'), 'permission');
  assert.equal(draftRefusal(422, '', 'generate'), 'bankTooSmall');
  for (const status of [502, 503, 504]) assert.equal(draftRefusal(status, '', 'generate'), 'modelFailed');
  assert.equal(draftRefusal(409, '', 'generate'), 'notDraft');
  assert.equal(draftRefusal(409, '', 'confirm'), 'stale');
  assert.equal(draftRefusal(410, '', 'confirm'), 'expired');
  assert.equal(reasonGiven('  \n '), false);
  assert.equal(reasonGiven(' too hard '), true);
  assert.equal(costLabel(null), '-');
  assert.equal(costLabel(0.0123), '$0.01');
  assert.equal(costLabel(0.0042), '$0.0042');
});

test('the add-on being off is the off state, not an error, and no request is made', async () => {
  const { source, calls } = fakeSource({ ai: { generate: async () => PAPER_DRAFT } });
  const { q, unmount } = await onDraftStep(source, level('W'), { enabled: false, capReached: false });
  const ai = q('[data-part="ai-draft"]');
  assert.equal(ai.dataset.state, 'addon-off');
  assert.match(ai.textContent, /AI add-on is off for your school — ask the platform/);
  assert.equal(q('[role="alert"]'), null);
  assert.ok(!calls.some(([name]) => name === 'generate'));
  await unmount();
});

test('the add-on off sentence exists in Hindi', () => {
  assert.match(hi.exams.draft.refusals.addonOff, /AI ऐड-ऑन बंद है/);
  assert.notEqual(hi.exams.draft.refusals.capReached, t.exams.draft.refusals.capReached);
});

test('a teacher who does not hold claude_addon still sees the feature when the school has the add-on on', async () => {
  const { source } = fakeSource({ ai: { generate: async () => PAPER_DRAFT } });
  const { q, unmount } = await onDraftStep(source, level('W'), ON);
  assert.ok(!level('W').some((m) => m.key === 'claude_addon'), 'the teacher holds no claude_addon cell');
  assert.equal(q('[data-part="ai-draft"]').dataset.state, 'empty');
  assert.ok(q('[data-action="generate"]'));
  assert.equal(q('[data-part="addon-off"]'), null);
  await unmount();
});

test('this month’s cap reached (the flag in /me) shows the cap message and no generate button', async () => {
  const { source, calls } = fakeSource({ ai: { generate: async () => PAPER_DRAFT } });
  const { q, unmount } = await onDraftStep(source, level('W'), { enabled: true, capReached: true });
  assert.equal(q('[data-part="ai-draft"]').dataset.state, 'cap-reached');
  assert.match(q('[data-part="cap-reached"]').textContent, /monthly AI limit is reached/);
  assert.equal(q('[data-action="generate"]'), null);
  assert.ok(!calls.some(([name]) => name === 'generate'));
  await unmount();
});

test('without write on exams the draft panel is read-only: no-permission', async () => {
  const { source, calls } = fakeSource({ ai: { generate: async () => PAPER_DRAFT } });
  const { q, unmount } = await onDraftStep(source, level('R'));
  assert.equal(q('[data-part="ai-draft"]').dataset.state, 'no-permission');
  assert.ok(q('[data-part="no-permission"]'));
  assert.equal(q('[data-action="generate"]'), null);
  assert.ok(!calls.some(([name]) => name === 'generate'));
  await unmount();
});

test('requesting a draft shows the blueprint, then every question with its source, cost and tokens', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const { source, calls } = fakeSource({ ai: { generate: async () => (await gate, PAPER_DRAFT) } });
  const { q, container, unmount } = await onDraftStep(source);
  assert.equal(q('[data-part="ai-draft"]').dataset.state, 'empty');
  assert.match(q('[data-part="draft-blueprint"]').textContent, /10 marks · 60 min/);
  assert.match(q('[data-part="draft-blueprint"]').textContent, /Easy 30% · Medium 50% · Hard 20%/);

  await click(q('[data-action="generate"]'));
  assert.equal(q('[data-part="ai-draft"]').dataset.state, 'loading');
  assert.ok(q('[data-part="draft-loading"]'));
  await act(async () => release());
  await quiet();

  assert.deepEqual(calls.find(([n]) => n === 'generate'), ['generate', 'paper-1']);
  const rows = [...container.querySelectorAll('[data-draft-item]')];
  assert.equal(rows.length, 2);
  assert.equal(rows[0].dataset.source, 'bank');
  assert.match(rows[0].textContent, /From the bank/);
  assert.match(rows[0].textContent, /Find the roots of 3x² − 5x − 2 = 0\./, 'a bank question is shown with the bank’s text');
  assert.equal(rows[1].dataset.source, 'generated');
  assert.match(rows[1].textContent, /AI-written/);
  assert.match(rows[1].textContent, /median of this new grouped data/);
  assert.match(q('[data-part="draft-usage"]').textContent, /claude-sonnet-5-5 · cost \$0\.01 · 1200 tokens in, 800 out/);
  assert.match(q('[data-part="draft-summary"]').textContent, /1 from the bank · 1 written by AI · Blueprint match 96%/);
  assert.match(q('[data-part="draft-locked"]').textContent, /1 locked question stays/, 'locked questions stay put');
  // Nothing is on the paper: the draft is a proposal.
  assert.ok(!calls.some(([n]) => n === 'confirmDraft' || n === 'addItem'));
  await unmount();
});

for (const [label, status, code, key] of [
  ['add-on off at the API', 403, 'addon_disabled', 'addonOff'],
  ['monthly cap reached', 403, 'addon_cap_reached', 'capReached'],
  ['bank too small', 422, '', 'bankTooSmall'],
  ['model failed', 502, '', 'modelFailed'],
  ['model timed out', 504, '', 'modelFailed'],
  ['paper no longer a draft', 409, '', 'notDraft'],
]) {
  test(`refusal on request, ${label}: said plainly`, async () => {
    const { source } = fakeSource({ ai: { generate: refuse(status, 'server words that are not shown', code) } });
    const { q, unmount } = await onDraftStep(source);
    await click(q('[data-action="generate"]'));
    await quiet();
    if (key === 'addonOff') {
      assert.equal(q('[data-part="ai-draft"]').dataset.state, 'addon-off');
      assert.match(q('[data-part="ai-draft"]').textContent, /AI add-on is off for your school — ask the platform/);
    } else {
      assert.equal(q('[data-part="draft-refusal"]').textContent, t.exams.draft.refusals[key]);
      assert.equal(q('[data-part="draft-refusal"]').dataset.refusal, key);
    }
    await unmount();
  });
}

test('the refusal sentences say what the handoff asks', () => {
  const r = t.exams.draft.refusals;
  assert.match(r.capReached, /monthly AI limit is reached/);
  assert.match(r.bankTooSmall, /not enough questions in the bank for this blueprint/);
  assert.match(r.modelFailed, /model failed.*Try again/);
  assert.match(r.stale, /out of date/);
  assert.match(r.expired, /expired/);
});

test('confirm sends the proposal, then reads the paper again', async () => {
  const { source, calls } = fakeSource({ ai: { generate: async () => PAPER_DRAFT } });
  const { q, unmount } = await onDraftStep(source);
  await click(q('[data-action="generate"]'));
  await quiet();
  const papersBefore = calls.filter(([n]) => n === 'paper').length;
  await click(q('[data-action="confirm-draft"]'));
  await quiet();
  assert.deepEqual(calls.find(([n]) => n === 'confirmDraft'), ['confirmDraft', 'prop-1']);
  assert.equal(q('[data-part="draft-done"]').textContent, t.exams.draft.confirmed);
  assert.ok(calls.filter(([n]) => n === 'paper').length > papersBefore, 'the committed paper is read back');
  assert.equal(q('[data-part="draft-review"]'), null);
  await unmount();
});

test('reject without a reason is blocked, and a whitespace reason is no reason', async () => {
  const { source, calls } = fakeSource({ ai: { generate: async () => PAPER_DRAFT } });
  const { q, unmount } = await onDraftStep(source);
  await click(q('[data-action="generate"]'));
  await quiet();
  await click(q('[data-action="reject-draft"]'));
  await submit(q('[data-part="reject-form"]'));
  assert.ok(q('[data-part="reason-required"]'));
  assert.ok(!calls.some(([n]) => n === 'rejectDraft'), 'no call without a reason');
  await type(q('#draft-reject-reason'), '   ');
  await submit(q('[data-part="reject-form"]'));
  assert.ok(!calls.some(([n]) => n === 'rejectDraft'));

  await type(q('#draft-reject-reason'), 'Too many hard questions.');
  await submit(q('[data-part="reject-form"]'));
  assert.deepEqual(calls.find(([n]) => n === 'rejectDraft'), ['rejectDraft', 'prop-1', 'Too many hard questions.']);
  assert.equal(q('[data-part="draft-done"]').textContent, t.exams.draft.rejected);
  await unmount();
});

test('a stale 409 on confirm says the draft is out of date and offers a new one; nothing is committed', async () => {
  const { source, calls } = fakeSource({ ai: { generate: async () => PAPER_DRAFT, confirm: refuse(409, 'The paper changed since the model looked.') } });
  const { q, unmount } = await onDraftStep(source);
  await click(q('[data-action="generate"]'));
  await quiet();
  const papersBefore = calls.filter(([n]) => n === 'paper').length;
  await click(q('[data-action="confirm-draft"]'));
  await quiet();
  assert.equal(q('[data-part="draft-refusal"]').dataset.refusal, 'stale');
  assert.equal(q('[data-part="draft-refusal"]').textContent, t.exams.draft.refusals.stale);
  assert.equal(calls.filter(([n]) => n === 'paper').length, papersBefore, 'the paper is not re-read as if committed');
  assert.ok(q('[data-action="generate"]'), 'draft again is offered');
  assert.ok(q('[data-action="reject-draft"]'), 'the old draft can still be turned down');
  await unmount();
});

test('a 410 on confirm says the draft expired', async () => {
  const { source } = fakeSource({ ai: { generate: async () => PAPER_DRAFT, confirm: refuse(410) } });
  const { q, unmount } = await onDraftStep(source);
  await click(q('[data-action="generate"]'));
  await quiet();
  await click(q('[data-action="confirm-draft"]'));
  await quiet();
  assert.equal(q('[data-part="draft-refusal"]').dataset.refusal, 'expired');
  await unmount();
});

test('offline: the draft cannot be requested, and the panel says so', async () => {
  setOnline(false);
  try {
    const { source, calls } = fakeSource({ ai: { generate: async () => PAPER_DRAFT } });
    const { q, unmount } = await onDraftStep(source);
    const ai = q('[data-part="ai-draft"]');
    assert.ok(ai.querySelector('[data-part="offline"]'));
    assert.ok(ai.querySelector('[data-action="generate"]').disabled);
    assert.ok(!calls.some(([n]) => n === 'generate'));
    await unmount();
  } finally {
    setOnline(true);
  }
});

test('a link to a paper opens that paper', async () => {
  const { source, calls } = fakeSource();
  const { unmount } = await mount(source, { modules: level('A'), initialPaperId: 'paper-1' });
  assert.equal(calls.filter(([name]) => name === 'paper')[0][1], 'paper-1');
  await unmount();
});
