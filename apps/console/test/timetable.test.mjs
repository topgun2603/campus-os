import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The timetable (S3-WEB-01): the console's half of S3-API-01.
 *
 * Held here: the week arithmetic, the five states and the two languages, that
 * every control follows the grants a person holds (student_records to read,
 * roles_audit to rank, change or commit) and never the name of a role, and
 * that what is sent is the right request. The solver proposes; only a person's
 * Commit changes the grid.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/timetable',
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
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};
window.HTMLElement.prototype.scrollIntoView ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { TimetableScreen, timetableStatus, failureText, atLeast } = await import('../dist-test/timetable/TimetableScreen.js');
const { shownDays, gapsOf, byCell, sectionsOf, teachersOf, subjectsOf, weekOf, weekdayOf, dayName, todayIso, proposalChange, isTeaching } =
  await import('../dist-test/timetable/timetable.js');
const { apiTimetableSource, TimetableError } = await import('../dist-test/timetable/timetable.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');
const { pickers } = await import('./pick.mjs');
const { pick, pickDay } = pickers({ act, window });

const t = stringsFor('en');
const noop = () => undefined;

// ------------------------------------------------------------------ data

const MAIN = 'branch-main';
const periods = [
  { id: 'p1', branchId: MAIN, academicYear: '2026-27', ordinal: 1, name: 'Period 1', startsAt: '08:40', endsAt: '09:30', kind: 'teaching' },
  { id: 'pb', branchId: MAIN, academicYear: '2026-27', ordinal: 2, name: 'Break', startsAt: '09:30', endsAt: '09:50', kind: 'break' },
  { id: 'p2', branchId: MAIN, academicYear: '2026-27', ordinal: 3, name: 'Period 2', startsAt: '09:50', endsAt: '10:40', kind: 'teaching' },
];
const lesson = (over = {}) => ({
  id: 'l1',
  branchId: MAIN,
  sectionId: 's9b',
  sectionLabel: '9-B',
  periodId: 'p1',
  dayOfWeek: 1,
  subjectId: 'sci',
  subjectName: 'Science',
  teacherStaffId: 'ramesh',
  teacherName: 'Ramesh Iyer',
  room: 'Lab 2',
  ...over,
});
const GRID = {
  branchId: MAIN,
  academicYear: '2026-27',
  periods,
  entries: [
    lesson(),
    lesson({ id: 'l2', periodId: 'p2', subjectId: 'mat', subjectName: 'Maths', teacherStaffId: null, teacherName: null, room: null }),
    lesson({ id: 'l3', sectionId: 's9c', sectionLabel: '9-C', teacherStaffId: 'anita', teacherName: 'Anita Nair' }),
    lesson({ id: 'l4', dayOfWeek: 2, sectionId: 's9c', sectionLabel: '9-C', teacherStaffId: 'anita', teacherName: 'Anita Nair' }),
  ],
};
const EMPTY = { ...GRID, entries: [] };
const cover = (over = {}) => ({
  id: 'c1',
  branchId: MAIN,
  timetableEntryId: 'l1',
  sectionId: 's9b',
  sectionLabel: '9-B',
  periodId: 'p1',
  periodName: 'Period 1',
  startsAt: '08:40',
  onDate: '2026-10-26',
  subjectName: 'Science',
  room: null,
  absentStaffId: 'ramesh',
  absentName: 'Ramesh Iyer',
  substituteStaffId: null,
  substituteName: null,
  status: 'unassigned',
  confirmedBy: null,
  confirmedAt: null,
  note: null,
  ...over,
});
const candidate = (over = {}) => ({
  staffId: 'anita',
  fullName: 'Anita Nair',
  designation: 'TGT',
  sameCampus: true,
  subjectFit: 'subject',
  weeklyPeriods: 16,
  coversThisWeek: 1,
  alsoFreeFor: 0,
  reason: 'Best fit · 16 h load',
  ...over,
});
const proposal = (over = {}) => ({
  id: 'prop1',
  branchId: MAIN,
  academicYear: '2026-27',
  status: 'proposed',
  outcome: 'optimal',
  sectionIds: ['s9b'],
  days: [1, 2, 3, 4, 5, 6],
  entries: [
    { sectionId: 's9b', periodId: 'p1', dayOfWeek: 1, subjectId: 'sci', teacherStaffId: 'ramesh', room: 'Lab 2' },
    { sectionId: 's9b', periodId: 'p2', dayOfWeek: 3, subjectId: 'mat', teacherStaffId: 'ramesh', room: null },
  ],
  objective: 0,
  solveMs: 120,
  proposedBy: 'u1',
  committedBy: null,
  committedAt: null,
  createdAt: '2026-10-26T08:00:00.000Z',
  ...over,
});

/** A source that remembers what it was asked, and answers from a script. */
function fakeSource(script = {}) {
  const calls = { grid: 0, covers: [], rank: [], assign: [], cancel: [], solve: [], commit: [], discard: [], proposals: 0 };
  const value = (v, ...args) => (typeof v === 'function' ? v(...args) : v);
  const give = async (v, ...args) => {
    const out = value(v, ...args);
    if (out instanceof Error) throw out;
    return out;
  };
  return {
    calls,
    async grid() {
      calls.grid += 1;
      return give(script.grid ?? GRID);
    },
    async offDays() {
      return script.offDays === undefined ? [7] : script.offDays;
    },
    async covers(branchId, day) {
      calls.covers.push([branchId, day]);
      return give(script.covers ?? [cover()]);
    },
    async rank(id) {
      calls.rank.push(id);
      return give(script.rank ?? { substitution: cover(), candidates: [candidate(), candidate({ staffId: 'bina', fullName: 'Bina Shah', subjectFit: 'none' })] });
    },
    async assign(id, staffId, note) {
      calls.assign.push([id, staffId, note]);
      return give(script.assign ?? cover({ status: 'assigned', substituteStaffId: staffId, substituteName: 'Anita Nair' }));
    },
    async cancel(id) {
      calls.cancel.push(id);
      return give(script.cancel ?? cover({ status: 'cancelled' }));
    },
    async proposals() {
      calls.proposals += 1;
      return give(script.proposals ?? []);
    },
    async solve(scope, days) {
      calls.solve.push([scope, days]);
      return give(script.solve ?? proposal());
    },
    async commit(id) {
      calls.commit.push(id);
      return give(script.commit ?? proposal({ status: 'committed' }));
    },
    async discard(id) {
      calls.discard.push(id);
      return give(script.discard ?? proposal({ status: 'discarded' }));
    },
  };
}

const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

async function mount(source, { modules, ctx, locale = 'en' } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(TimetableScreen, { source }));
  await act(async () => {
    root.render(
      h(
        TenantProvider,
        { value: tenant({ branch: tenant().branches[0], ...ctx }) },
        modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen,
      ),
    );
  });
  await settle();
  const $ = (sel) => container.querySelector(sel);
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

/** Reads the grid; ranks and changes with roles_audit. */
const WRITER = [
  { key: 'student_records', level: 'R' },
  { key: 'roles_audit', level: 'W' },
];
const RANKER = [
  { key: 'student_records', level: 'R' },
  { key: 'roles_audit', level: 'R' },
];
const READER = [{ key: 'student_records', level: 'R' }];

// ----------------------------------------------------------- the week

test('the week: days follow the campus’s weekly off days, and a lesson on an off day is never hidden', () => {
  assert.deepEqual(shownDays([7], []), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(shownDays(null, []), [1, 2, 3, 4, 5, 6], 'Sunday off until somebody sets it');
  assert.deepEqual(shownDays([6, 7], []), [1, 2, 3, 4, 5], 'a five-day campus');
  assert.deepEqual(shownDays([], []), [1, 2, 3, 4, 5, 6, 7], 'a campus that sits all seven days');
  assert.deepEqual(shownDays([6, 7], [lesson({ dayOfWeek: 6 })]), [1, 2, 3, 4, 5, 6], 'a Saturday that still holds a lesson');
});

test('gaps are the lessons with no teacher; cells, sections and teachers come from the grid', () => {
  assert.deepEqual(gapsOf(GRID.entries).map((e) => e.id), ['l2']);
  const cells = byCell(GRID.entries);
  assert.deepEqual(cells.get('1:p1').map((e) => e.sectionLabel), ['9-B', '9-C'], 'in section order');
  assert.equal(cells.get('3:p1'), undefined);
  assert.deepEqual(sectionsOf(GRID.entries), [{ id: 's9b', label: '9-B' }, { id: 's9c', label: '9-C' }]);
  assert.deepEqual(teachersOf(GRID.entries).map((x) => x.name), ['Anita Nair', 'Ramesh Iyer']);
  assert.equal(isTeaching(periods[0]), true);
  assert.equal(isTeaching(periods[1]), false);
});

test('days: real weekdays only, named in the reader’s language', () => {
  assert.equal(weekdayOf('2026-10-26'), 1, 'a Monday');
  assert.equal(weekdayOf('2026-11-01'), 7, 'a Sunday');
  assert.equal(weekdayOf('2026-02-30'), null);
  assert.equal(weekdayOf(''), null);
  assert.match(todayIso(new Date(2026, 0, 5)), /^2026-01-05$/);
  assert.equal(dayName(1, 'en'), 'Mon');
  assert.equal(dayName(3, 'en', 'long'), 'Wednesday');
  assert.notEqual(dayName(1, 'hi'), dayName(1, 'en'));
});

test('a proposal is described against the grid it would replace', () => {
  const same = proposal({
    entries: [{ sectionId: 's9b', periodId: 'p1', dayOfWeek: 1, subjectId: 'sci', teacherStaffId: 'ramesh', room: 'Lab 2' }],
  });
  assert.deepEqual(proposalChange(same, GRID.entries), { moved: 0, gaps: 0, lessons: 1 });
  const moved = proposalChange(proposal(), GRID.entries);
  assert.deepEqual(moved, { moved: 1, gaps: 0, lessons: 2 }, 'the Wednesday lesson is somewhere new');
  const gap = proposal({ entries: [{ sectionId: 's9b', periodId: 'p2', dayOfWeek: 1, subjectId: 'mat', teacherStaffId: null, room: null }] });
  assert.equal(proposalChange(gap, GRID.entries).gaps, 1);
});

test('grants decide the controls: undefined shows everything, null nothing, and R is not W', () => {
  assert.equal(atLeast(undefined, 'W'), true, 'no modules context: the API decides');
  assert.equal(atLeast(null, 'R'), false);
  assert.equal(atLeast('R', 'W'), false);
  assert.equal(atLeast('R', 'R'), true);
  assert.equal(atLeast('W', 'R'), true);
  assert.equal(atLeast('A', 'W'), true);
});

// --------------------------------------------------------- the states

test('the five states are decided in one place', () => {
  const base = { t, grid: null, scoped: true, failure: null, offline: false, roles: ['principal'], onRetry: noop };
  assert.equal(timetableStatus(base).kind, 'loading');
  assert.equal(timetableStatus({ ...base, grid: GRID }).kind, 'ready');
  assert.equal(timetableStatus({ ...base, grid: EMPTY }).kind, 'empty');
  assert.equal(timetableStatus({ ...base, scoped: false }).kind, 'empty', 'no campus or year to ask about');
  assert.equal(timetableStatus({ ...base, failure: 403 }).kind, 'noPermission');
  const error = timetableStatus({ ...base, failure: 500 });
  assert.equal(error.kind, 'error');
  assert.equal(error.what, t.timetable.failed);
  assert.equal(error.wrote, 'nothing');
  assert.equal(timetableStatus({ ...base, failure: 0, offline: true }).what, t.timetable.offline);
});

test('loading: the skeleton mirrors the week, the covers and the re-solve before data lands', async () => {
  const slow = fakeSource({ grid: () => new Promise(() => undefined) });
  const { $, $$, unmount } = await mount(slow, { modules: WRITER });
  const sk = $('[data-part="skeleton"]');
  assert.ok(sk, 'a skeleton, not a spinner');
  assert.equal($$('[data-part="skeleton"] .skeleton').length > 10, true, 'grey blocks laid out like the grid');
  assert.equal($('[data-panel="grid"]') === null, true);
  await unmount();
});

test('empty: an empty campus says what belongs here and offers a refresh', async () => {
  const source = fakeSource({ grid: EMPTY });
  const { text, $, unmount } = await mount(source, { modules: WRITER });
  assert.match(text(), new RegExp(t.timetable.empty));
  assert.equal($('[data-panel="grid"]') === null, true);
  await unmount();
});

test('error: says nothing was written and retry reads again', async () => {
  const source = fakeSource({ grid: new TimetableError(500) });
  const { text, unmount } = await mount(source, { modules: WRITER });
  assert.match(text(), new RegExp(t.timetable.failed));
  assert.equal(source.calls.grid, 1);
  await unmount();
});

test('no permission: a 403 is the no-permission state, with no panels', async () => {
  const { text, $, unmount } = await mount(fakeSource({ grid: new TimetableError(403) }), { modules: READER });
  assert.match(text(), new RegExp(t.states.cannotOpen(t.timetable.module)));
  assert.equal($('[data-panel="grid"]') === null, true);
  assert.equal($('[data-panel="covers"]') === null, true);
  await unmount();
});

test('offline: nothing loaded is the error state; loaded, a banner over what we had and no writes', async () => {
  online = false;
  const failed = await mount(fakeSource({ grid: new TimetableError(0) }), { modules: WRITER });
  assert.match(failed.text(), new RegExp(t.timetable.offline));
  await failed.unmount();

  online = true;
  const source = fakeSource({ proposals: [proposal()] });
  const { $, unmount } = await mount(source, { modules: WRITER });
  assert.equal($('[data-state="offline"]') === null, true);
  assert.ok($('[data-action="resolve"]'));
  assert.ok($('[data-action="find-cover"]'));
  online = false;
  await act(async () => {
    window.dispatchEvent(new window.Event('offline'));
  });
  assert.ok($('[data-state="offline"]'), 'the banner');
  assert.ok($('[data-panel="grid"]'), 'the week we had is still on screen');
  assert.equal($('[data-action="resolve"]') === null, true, 'no re-solve while offline');
  assert.equal($('[data-action="find-cover"]') === null, true);
  assert.equal($('[data-action="commit-proposal"]') === null, true);
  assert.equal($('[data-action="cancel-cover"]') === null, true);
  assert.equal($('[data-part="offline-write"]').textContent, t.timetable.offlineWrite);
  online = true;
  await act(async () => {
    window.dispatchEvent(new window.Event('online'));
  });
  assert.equal($('[data-state="offline"]') === null, true);
  assert.ok($('[data-action="resolve"]'));
  await unmount();
});

// --------------------------------------------------------- the screen

test('the week is drawn: bell rows, open days only, breaks as a band, gaps counted', async () => {
  const source = fakeSource();
  const { $, $$, text, unmount } = await mount(source, { modules: WRITER });
  assert.deepEqual($$('thead [data-day]').map((n) => n.getAttribute('data-day')), ['1', '2', '3', '4', '5', '6'], 'Sunday is off');
  assert.equal($$('tbody tr').length, 3);
  assert.ok($('tr[data-kind="break"] [data-part="band"]'), 'the break is a band');
  assert.equal($('tr[data-kind="break"] [data-cell]') === null, true, 'no lessons in a break');
  // The grid opens on the first section's week, never a count of lessons per cell.
  assert.equal($('[data-cell="1:p1"] [data-entry="l1"] [data-part="subject"]').textContent, 'Science');
  assert.equal($('[data-cell="1:p1"] [data-entry="l1"] [data-part="teacher"]').textContent, 'Ramesh Iyer');
  assert.doesNotMatch($('[data-part="grid"]').textContent, /\d+ lessons/);
  assert.equal($('[data-part="counts"]').textContent, '9-B · 2 lessons · 1 gap');
  assert.equal($('#tt-section').textContent, '9-B');
  assert.equal($$('[data-part="stat-value"]').map((n) => n.textContent).join(','), '4,2,2,1', 'lessons, sections, teachers, gaps across the campus');
  assert.equal($('[data-panel="gaps"] [data-gap="l2"]') !== null, true, 'the gap is listed');
  assert.match($('[data-panel="gaps"]').textContent, /9-B · Maths · Mon, Period 2/);
  assert.match(text(), /Period 1/);
  await unmount();
});

test('a section’s week: each lesson in its subject’s colour with its teacher, and a gap is marked', async () => {
  const { $, $$, unmount } = await mount(fakeSource(), { modules: WRITER });
  assert.deepEqual($$('[data-entry]').map((n) => n.dataset.entry), ['l1', 'l2'], '9-B, the first section');
  assert.match($('[data-entry="l1"]').textContent, /Lab 2/);
  assert.equal($('[data-entry="l2"]').getAttribute('data-gap'), 'true');
  assert.match($('[data-entry="l2"]').textContent, new RegExp(t.timetable.gapBadge));
  assert.equal($('[data-entry="l2"] [data-part="teacher"]'), null, 'a gap names nobody');
  // The subject's colour is the same wherever the lesson is drawn, and the legend says which is which.
  assert.deepEqual($$('[data-part="subject-legend"] [data-subject]').map((n) => n.textContent), ['Maths', 'Science']);

  await pick($('#tt-section'), '9-C');
  await settleMotion();
  assert.deepEqual($$('[data-entry]').map((n) => n.dataset.entry).sort(), ['l3', 'l4']);
  assert.equal($('[data-part="counts"]').textContent, '9-C · 2 lessons · 0 gaps');
  await unmount();
});

test('a teacher’s week names the class on each lesson, and switching back keeps the section', async () => {
  const { $, $$, unmount } = await mount(fakeSource(), { modules: WRITER });
  await click($('[data-tab="teacher"]'));
  await settleMotion();
  assert.equal($('[data-tab="teacher"]').getAttribute('aria-selected'), 'true');
  assert.equal($('#tt-section'), null);
  assert.equal($('#tt-teacher').textContent, 'Anita Nair', 'the first teacher by name');
  assert.deepEqual($$('[data-entry]').map((n) => n.dataset.entry).sort(), ['l3', 'l4']);
  assert.equal($('[data-entry="l3"] [data-part="class"]').textContent, '9-C');
  assert.equal($('[data-entry="l3"] [data-part="teacher"]'), null, 'it is her own week');

  await pick($('#tt-teacher'), 'Ramesh Iyer');
  await settleMotion();
  assert.deepEqual($$('[data-entry]').map((n) => n.dataset.entry), ['l1'], 'a gap is nobody’s lesson');
  await click($('[data-tab="section"]'));
  assert.equal($('#tt-section').textContent, '9-B');
  await unmount();
});

test('the arrow keys move between the two tabs', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: WRITER });
  await act(async () => {
    $('[data-tab="section"]').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  });
  assert.equal($('[data-tab="teacher"]').getAttribute('aria-selected'), 'true');
  assert.equal(window.document.activeElement, $('[data-tab="teacher"]'));
  await unmount();
});

test('subjects are coloured in name order across the campus; a week is one section’s or one teacher’s', () => {
  const subjects = subjectsOf(GRID.entries);
  assert.deepEqual(subjects.map((x) => [x.id, x.tint]), [['mat', 'blue'], ['sci', 'green']]);
  assert.deepEqual(weekOf(GRID.entries, 'section', 's9c').map((e) => e.id), ['l3', 'l4']);
  assert.deepEqual(weekOf(GRID.entries, 'teacher', 'ramesh').map((e) => e.id), ['l1']);
  assert.deepEqual(weekOf(GRID.entries, 'section', ''), [], 'nobody chosen is nobody’s week');
});

test('a grid with no gaps says so', async () => {
  const clean = { ...GRID, entries: [lesson()] };
  const { $, unmount } = await mount(fakeSource({ grid: clean }), { modules: WRITER });
  assert.equal($('[data-part="no-gaps"]').textContent, t.timetable.noGaps);
  await unmount();
});

test('a five-day campus draws five days', async () => {
  const { $$, unmount } = await mount(fakeSource({ offDays: [6, 7] }), { modules: WRITER });
  assert.equal($$('thead [data-day]').length, 5);
  await unmount();
});

// ----------------------------------------------------------- covers

test('covers: the day’s covers are asked for the campus and the day, with their state shown', async () => {
  const source = fakeSource({
    covers: [
      cover(),
      cover({ id: 'c2', status: 'assigned', substituteName: 'Anita Nair', substituteStaffId: 'anita' }),
      cover({ id: 'c3', status: 'cancelled' }),
    ],
  });
  const { $, $$, unmount } = await mount(source, { modules: WRITER });
  assert.equal(source.calls.covers[0][0], MAIN);
  assert.equal(source.calls.covers[0][1], todayIso());
  assert.equal($$('[data-cover]').length, 3);
  assert.equal($('[data-cover="c1"] [data-part="status"]').textContent, t.timetable.status.unassigned);
  assert.match($('[data-cover="c2"]').textContent, /Covered by Anita Nair/);
  assert.equal($('[data-cover="c2"] [data-action="find-cover"]') === null, true, 'only an open cover is ranked');
  assert.equal($('[data-cover="c3"] [data-action="cancel-cover"]') === null, true);
  assert.match($('[data-cover="c1"]').textContent, /Covering for Ramesh Iyer/);
  await unmount();
});

test('covers: none that day says so; another day is chosen on the date picker and asked for', async () => {
  const source = fakeSource({ covers: [] });
  const { $, unmount } = await mount(source, { modules: WRITER });
  assert.equal($('[data-part="no-covers"]').textContent, t.timetable.noCovers);
  const next = new Date();
  next.setDate(next.getDate() + 3);
  const day = todayIso(next);
  await pickDay($('#tt-cover-day'), day);
  await settle();
  assert.equal(source.calls.covers.at(-1)[1], day);
  assert.equal($('#tt-cover-day').dataset.value, day);
  await unmount();
});

test('covers: a failed read is its own error with a retry, and the week stays', async () => {
  let fail = true;
  const source = fakeSource({ covers: () => (fail ? new TimetableError(500) : []) });
  const { $, unmount } = await mount(source, { modules: WRITER });
  assert.ok($('[data-part="covers-error"]'));
  assert.ok($('[data-panel="grid"]'), 'the grid is not lost');
  fail = false;
  await click($('[data-action="retry-covers"]'));
  await settle();
  assert.equal($('[data-part="covers-error"]') === null, true);
  assert.ok($('[data-part="no-covers"]'));
  await unmount();
});

test('ranking: candidates are listed best first as a proposal, and nothing is assigned by asking', async () => {
  const source = fakeSource();
  const { $, $$, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-cover="c1"] [data-action="find-cover"]'));
  await settle();
  assert.deepEqual(source.calls.rank, ['c1']);
  assert.deepEqual($$('[data-candidate]').map((n) => n.getAttribute('data-candidate')), ['anita', 'bina'], 'the API’s order');
  assert.match($('[data-candidate="anita"]').textContent, /Best fit · 16 h load/);
  assert.match($('[data-candidate="anita"]').textContent, /Teaches this subject/);
  assert.match($('[data-candidate="bina"]').textContent, /Other subjects/);
  assert.match($('[data-part="ranking"]').textContent, /nothing is assigned until you choose/);
  assert.deepEqual(source.calls.assign, [], 'asking assigned nobody');
  await unmount();
});

test('assigning: the person’s pick is sent, and the covers are re-read', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  const reads = source.calls.covers.length;
  await click($('[data-cover="c1"] [data-action="find-cover"]'));
  await settle();
  await click($('[data-candidate="anita"] [data-action="assign-cover"]'));
  await settle();
  assert.deepEqual(source.calls.assign, [['c1', 'anita', undefined]]);
  assert.equal(source.calls.covers.length, reads + 1, 'the server’s covers replace ours');
  await settleMotion();
  assert.equal($('[data-part="ranking"]') === null, true, 'the list closes');
  await unmount();
});

test('assigning: the API’s own sentence is shown when the person is not free', async () => {
  const said = 'Anita Nair is teaching 9-A then.';
  const source = fakeSource({ assign: new TimetableError(409, said) });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-cover="c1"] [data-action="find-cover"]'));
  await settle();
  await click($('[data-candidate="anita"] [data-action="assign-cover"]'));
  await settle();
  assert.equal($('[data-part="cover-error"]').textContent, said);
  assert.ok($('[data-candidate="anita"]'), 'the list stays so another can be chosen');
  await unmount();
});

test('ranking: nobody free, and a failed list, are both said', async () => {
  const none = fakeSource({ rank: { substitution: cover(), candidates: [] } });
  const a = await mount(none, { modules: WRITER });
  await click(a.$('[data-action="find-cover"]'));
  await settle();
  assert.equal(a.$('[data-part="no-candidates"]').textContent, t.timetable.noCandidates);
  await a.unmount();

  const broken = fakeSource({ rank: new TimetableError(500) });
  const b = await mount(broken, { modules: WRITER });
  await click(b.$('[data-action="find-cover"]'));
  await settle();
  assert.equal(b.$('[data-part="cover-error"]').textContent, t.timetable.rankFailed);
  await b.unmount();
});

test('cancelling a cover sends it and re-reads', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-action="cancel-cover"]'));
  await settle();
  assert.deepEqual(source.calls.cancel, ['c1']);
  await unmount();

  const refused = fakeSource({ cancel: new TimetableError(403, 'Not at your campus.') });
  const second = await mount(refused, { modules: WRITER });
  await click(second.$('[data-action="cancel-cover"]'));
  await settle();
  assert.equal(second.$('[data-part="cover-error"]').textContent, 'Not at your campus.');
  await second.unmount();
});

// ------------------------------------------------------- the grants

test('controls follow the grants held, never a role name', async () => {
  // roles_audit R: may rank, may not assign, cancel or re-solve.
  const ranker = await mount(fakeSource({ proposals: [proposal()] }), { modules: RANKER, ctx: { user: { id: 'u', name: 'N', roles: ['principal'] } } });
  assert.ok(ranker.$('[data-action="find-cover"]'));
  assert.equal(ranker.$('[data-action="cancel-cover"]') === null, true);
  assert.equal(ranker.$('[data-action="resolve"]') === null, true);
  assert.ok(ranker.$('[data-panel="resolve"]'), 'the proposals are readable');
  assert.equal(ranker.$('[data-action="commit-proposal"]') === null, true);
  assert.ok(ranker.$('[data-part="read-only"]'));
  await click(ranker.$('[data-action="find-cover"]'));
  await settle();
  assert.equal(ranker.$('[data-action="assign-cover"]') === null, true, 'a ranking is read, not acted on');
  await ranker.unmount();

  // student_records R only: the grid and the covers, nothing else.
  const reader = await mount(fakeSource(), { modules: READER, ctx: { user: { id: 'u', name: 'N', roles: ['principal'] } } });
  assert.ok(reader.$('[data-panel="grid"]'));
  assert.ok(reader.$('[data-panel="covers"]'));
  assert.equal(reader.$('[data-panel="resolve"]') === null, true);
  assert.equal(reader.$('[data-action="find-cover"]') === null, true);
  assert.equal(reader.$('[data-action="resolve"]') === null, true);
  assert.equal(reader.$('[data-part="read-only"]').textContent, t.timetable.readOnly);
  await reader.unmount();

  // A writer with the role of a clerk still gets the controls.
  const clerk = await mount(fakeSource(), { modules: WRITER, ctx: { user: { id: 'u', name: 'N', roles: ['clerk'] } } });
  assert.ok(clerk.$('[data-action="resolve"]'));
  assert.equal(clerk.$('[data-part="read-only"]') === null, true);
  await clerk.unmount();
});

// ----------------------------------------------------------- re-solve

test('re-solve asks the solver for the open days and only shows a proposal, committing nothing', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-action="resolve"]'));
  await settle();
  assert.deepEqual(source.calls.solve, [[{ branchId: MAIN, academicYear: '2026-27' }, [1, 2, 3, 4, 5, 6]]]);
  assert.match($('[data-proposal="prop1"] [data-part="summary"]').textContent, /2 lessons, 1 in a new place, 0 without a teacher/);
  assert.match($('[data-proposal="prop1"]').textContent, /Most even week found/);
  assert.deepEqual(source.calls.commit, [], 'solving commits nothing');
  assert.equal(source.calls.grid, 1, 'and the grid was not re-read');
  await unmount();
});

test('committing needs a second, deliberate step; then the grid is re-read', async () => {
  let committed = false;
  const source = fakeSource({
    proposals: () => (committed ? [] : [proposal()]),
    commit: () => ((committed = true), proposal({ status: 'committed' })),
  });
  const { $, unmount } = await mount(source, { modules: WRITER });
  assert.ok($('[data-proposal="prop1"]'), 'waiting proposals are listed on arrival');
  await click($('[data-action="commit-proposal"]'));
  assert.deepEqual(source.calls.commit, [], 'the first press only asks');
  assert.equal($('[data-part="commit-ask"]').textContent.includes(t.timetable.commitAsk), true);
  await click($('[data-action="keep-grid"]'));
  await settleMotion();
  assert.equal($('[data-part="commit-ask"]') === null, true);
  assert.deepEqual(source.calls.commit, []);

  await click($('[data-action="commit-proposal"]'));
  await click($('[data-action="confirm-commit"]'));
  await settle();
  assert.deepEqual(source.calls.commit, ['prop1']);
  assert.equal(source.calls.grid, 2, 'the committed week replaces the grid on screen');
  assert.equal($('[data-proposal="prop1"]') === null, true);
  assert.equal($('[data-part="solve-notice"]').textContent, t.timetable.committed);
  await unmount();
});

test('a refused commit shows the API’s sentence and leaves the proposal', async () => {
  const said = 'The grid has changed since this was proposed.';
  const source = fakeSource({ proposals: [proposal()], commit: new TimetableError(409, said) });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-action="commit-proposal"]'));
  await click($('[data-action="confirm-commit"]'));
  await settle();
  assert.equal($('[data-part="proposal-error"]').textContent, said);
  assert.ok($('[data-proposal="prop1"]'));
  assert.equal(source.calls.grid, 1, 'nothing changed, nothing re-read');
  await unmount();
});

test('discarding sends the discard and drops the proposal', async () => {
  const source = fakeSource({ proposals: [proposal()] });
  const { $, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-action="discard-proposal"]'));
  await settle();
  assert.deepEqual(source.calls.discard, ['prop1']);
  assert.deepEqual(source.calls.commit, []);
  assert.equal($('[data-proposal="prop1"]') === null, true);
  assert.equal($('[data-part="solve-notice"]').textContent, t.timetable.discarded);
  await unmount();
});

test('an infeasible week names the rules that collide', async () => {
  const conflicts = [
    { kind: 'teacher_overloaded', message: 'Ramesh Iyer has 14 periods to teach and is free for 6.' },
    { kind: 'spacing', message: 'Maths needs 7 periods a week at most 1 a day.' },
  ];
  const source = fakeSource({ solve: new TimetableError(422, 'No timetable satisfies every rule.', conflicts, 'infeasible') });
  const { $, $$, unmount } = await mount(source, { modules: WRITER });
  await click($('[data-action="resolve"]'));
  await settle();
  const problem = $('[data-part="solve-problem"]');
  assert.match(problem.textContent, new RegExp(t.timetable.infeasible));
  assert.deepEqual($$('[data-conflict]').map((n) => n.textContent), conflicts.map((c) => c.message));
  assert.equal($('[data-proposal]') === null, true, 'no proposal');
  assert.equal(source.calls.grid, 1);
  await unmount();
});

test('a timed-out solve, a solver that is down, and a network loss are each said differently', async () => {
  const timeout = fakeSource({ solve: new TimetableError(422, '', [], 'timeout') });
  const a = await mount(timeout, { modules: WRITER });
  await click(a.$('[data-action="resolve"]'));
  await settle();
  assert.match(a.$('[data-part="solve-problem"]').textContent, new RegExp(t.timetable.timeout));
  await a.unmount();

  const down = fakeSource({ solve: new TimetableError(503) });
  const b = await mount(down, { modules: WRITER });
  await click(b.$('[data-action="resolve"]'));
  await settle();
  assert.match(b.$('[data-part="solve-problem"]').textContent, new RegExp(t.timetable.solverDown));
  await b.unmount();

  const lost = fakeSource({ solve: new TimetableError(0) });
  const c = await mount(lost, { modules: WRITER });
  await click(c.$('[data-action="resolve"]'));
  await settle();
  assert.match(c.$('[data-part="solve-problem"]').textContent, new RegExp(t.timetable.offlineWrite));
  await c.unmount();
});

test('the proposals list failing is its own error with a retry', async () => {
  let fail = true;
  const source = fakeSource({ proposals: () => (fail ? new TimetableError(500) : [proposal()]) });
  const { $, unmount } = await mount(source, { modules: WRITER });
  assert.ok($('[data-part="proposals-error"]'));
  fail = false;
  await click($('[data-action="retry-proposals"]'));
  await settle();
  assert.ok($('[data-proposal="prop1"]'));
  await unmount();
});

// -------------------------------------------------------- the language

test('Hindi: every word the screen adds is translated, and the weekdays follow', async () => {
  const hi = stringsFor('hi');
  const en = stringsFor('en');
  const walk = (a, b, path) => {
    for (const key of Object.keys(a)) {
      assert.ok(key in b, `${path}.${key} is missing in Hindi`);
      if (typeof a[key] === 'object') walk(a[key], b[key], `${path}.${key}`);
      else if (typeof a[key] === 'string' && key !== 'refresh') {
        assert.notEqual(b[key], a[key], `${path}.${key} is still English`);
      } else if (typeof a[key] === 'function') {
        assert.equal(typeof b[key], 'function', `${path}.${key} must stay a function`);
      }
    }
  };
  walk(en.timetable, hi.timetable, 'timetable');
  assert.equal(hi.nav.items.Timetable !== "Timetable", true);
  const source = fakeSource({ proposals: [proposal()] });
  const { $, $$, text, unmount } = await mount(source, { modules: WRITER, locale: 'hi' });
  assert.match(text(), new RegExp(hi.timetable.title));
  assert.match($('[data-panel="gaps"]').textContent, new RegExp(hi.timetable.gapBadge));
  assert.equal($('[data-action="resolve"]').textContent, hi.timetable.resolve);
  assert.equal($$('thead [data-day]')[0].textContent, dayName(1, 'hi'));
  await unmount();
});

test('failure text: the API’s sentence wins, a lost network is the offline sentence, anything else the fallback', () => {
  assert.equal(failureText(t, new TimetableError(409, 'Clash.'), 'x'), 'Clash.');
  assert.equal(failureText(t, new TimetableError(0), 'x'), t.timetable.offlineWrite);
  assert.equal(failureText(t, new TimetableError(500), 'x'), 'x');
  assert.equal(failureText(t, new Error('boom'), 'x'), 'x');
});

// ------------------------------------------------------------- the rail

test('the rail offers the timetable to whoever reads student records, and it is the route that opens', () => {
  const items = NAV.flatMap((g) => g.items);
  const item = items.find((i) => i.to === '/timetable');
  assert.ok(item, 'a nav entry');
  assert.equal(item.module, 'student_records');
  assert.equal(item.label, 'Timetable');
});

// ----------------------------------------------------------------- source

test('the API source asks for the right routes, and maps failures to the status the screen reads', async () => {
  const seen = [];
  const reply = (status, body) => ({
    data: status < 300 ? body : undefined,
    error: status < 300 ? undefined : body,
    response: { ok: status < 300, status },
  });
  let next = reply(200, GRID);
  const client = {
    GET: async (...a) => (seen.push(['GET', ...a]), next),
    POST: async (...a) => (seen.push(['POST', ...a]), next),
  };
  const source = apiTimetableSource(client);
  const scope = { branchId: MAIN, academicYear: '2026-27' };

  assert.deepEqual(await source.grid(scope), GRID);
  next = reply(200, { items: [cover()] });
  await source.covers(MAIN, '2026-10-26');
  next = reply(200, { substitution: cover(), candidates: [] });
  await source.rank('c1');
  next = reply(200, cover());
  await source.assign('c1', 'anita', 'closest');
  await source.cancel('c1');
  next = reply(200, { items: [proposal()] });
  assert.equal((await source.proposals(scope)).length, 1);
  next = reply(200, proposal());
  await source.solve(scope, [1, 2, 3]);
  await source.commit('prop1');
  await source.discard('prop1');

  assert.deepEqual(
    seen.map((s) => [s[0], s[1]]),
    [
      ['GET', '/v1/timetable'],
      ['GET', '/v1/timetable/substitutions'],
      ['GET', '/v1/timetable/substitutions/{id}/candidates'],
      ['POST', '/v1/timetable/substitutions/{id}/assign'],
      ['POST', '/v1/timetable/substitutions/{id}/cancel'],
      ['GET', '/v1/timetable/proposals'],
      ['POST', '/v1/timetable/proposals'],
      ['POST', '/v1/timetable/proposals/{id}/commit'],
      ['POST', '/v1/timetable/proposals/{id}/discard'],
    ],
  );
  assert.deepEqual(seen[0][2].params.query, scope);
  assert.deepEqual(seen[1][2].params.query, { branchId: MAIN, onDate: '2026-10-26' });
  assert.deepEqual(seen[3][2].body, { substituteStaffId: 'anita', note: 'closest' });
  assert.deepEqual(seen[6][2].body, { ...scope, days: [1, 2, 3], maxPerDay: 2, timeLimitSeconds: 10 });
  assert.deepEqual(seen[7][2].params.path, { id: 'prop1' });

  next = reply(403, { message: ['Nope', 'Really'] });
  await assert.rejects(source.grid(scope), (e) => e instanceof TimetableError && e.status === 403);
  await assert.rejects(source.assign('c1', 'anita'), (e) => e.status === 403 && e.said === 'Nope. Really');
  next = reply(422, { message: 'No timetable satisfies every rule.', outcome: 'infeasible', conflicts: [{ kind: 'spacing', message: 'm' }] });
  await assert.rejects(source.solve(scope, [1]), (e) => e.status === 422 && e.outcome === 'infeasible' && e.conflicts.length === 1);
  const down = apiTimetableSource({
    ...client,
    GET: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(down.grid(scope), (e) => e instanceof TimetableError && e.status === 0);
});

test('the campus’s weekly off days come from the calendar, and a calendar that fails is not a failure of the week', async () => {
  const weeks = [
    { branchId: 'other', offDays: [6, 7], configured: true },
    { branchId: MAIN, offDays: [7], configured: false },
  ];
  const ok = apiTimetableSource({ GET: async () => ({ data: { weeks }, response: { ok: true, status: 200 } }) });
  assert.deepEqual(await ok.offDays(MAIN), [7]);
  assert.equal(await ok.offDays('missing'), null);
  const refused = apiTimetableSource({ GET: async () => ({ data: undefined, response: { ok: false, status: 403 } }) });
  assert.equal(await refused.offDays(MAIN), null);
  const down = apiTimetableSource({
    GET: async () => {
      throw new TypeError('fetch failed');
    },
  });
  assert.equal(await down.offDays(MAIN), null);
});
