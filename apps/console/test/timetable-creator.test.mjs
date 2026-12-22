import test from 'node:test';
import assert from 'node:assert/strict';
import { act, click, failing, h, mount, settle, type, window } from './platform-harness.mjs';

/**
 * The timetable creator (S4-WEB-51): the day drawn from a few numbers, the
 * curriculum against the week it has to fit in, who teaches what under their
 * caps, a plan the solver is handed, and a week a person publishes. The source
 * is faked; the API's own tests hold its half.
 */
const { buildDay, specOf, plan, subjectBalance, classTotals, classWeek, sectionPeriods, suggestSubjects } = await import('../dist-test/timetable/creator.js');
const { CreatorScreen } = await import('../dist-test/timetable/CreatorScreen.js');
const { TimetableError } = await import('../dist-test/timetable/timetable.source.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');

const name = (n) => `Period ${n}`;

// ------------------------------------------------------------- the arithmetic

test('a day is drawn from its start, its periods and its breaks', () => {
  const day = buildDay(
    { start: '08:30', periods: 4, periodMinutes: 40, breaks: [{ after: 2, minutes: 15, name: 'Short break' }, { after: 4, minutes: 30, name: 'After school' }] },
    name,
  );
  assert.deepEqual(
    day.map((r) => [r.name, r.startsAt, r.endsAt, r.kind]),
    [
      ['Period 1', '08:30', '09:10', 'teaching'],
      ['Period 2', '09:10', '09:50', 'teaching'],
      ['Short break', '09:50', '10:05', 'break'],
      ['Period 3', '10:05', '10:45', 'teaching'],
      ['Period 4', '10:45', '11:25', 'teaching'],
    ],
    'a break after the last period is not part of the day',
  );
  const back = specOf(day, { start: '07:00', periods: 1, periodMinutes: 30, breaks: [] });
  assert.deepEqual(back, { start: '08:30', periods: 4, periodMinutes: 40, breaks: [{ after: 2, minutes: 15, name: 'Short break' }] });
});

test('teachers are chosen hardest first, inside their caps, and a lesson nobody can take is said', () => {
  const sections = [
    { id: 's-a', classId: 'c8', label: '8-A' },
    { id: 's-b', classId: 'c8', label: '8-B' },
  ];
  const cells = [
    { classId: 'c8', subjectId: 'phy', periodsPerWeek: 4 },
    { classId: 'c8', subjectId: 'eng', periodsPerWeek: 5 },
    { classId: 'c8', subjectId: 'art', periodsPerWeek: null },
  ];
  const teachers = [
    { staffId: 'rao', name: 'Rao', subjectIds: ['phy', 'eng'], classIds: [], maxPerWeek: 7 },
    { staffId: 'iyer', name: 'Iyer', subjectIds: ['eng'], classIds: [], maxPerWeek: null },
  ];
  const p = plan(sections, cells, teachers, 30);
  const who = Object.fromEntries(p.lessons.map((l) => [`${l.sectionId}:${l.subjectId}`, l.teacherStaffId]));
  // Physics has one teacher, so it is placed first and uses Rao's room.
  assert.equal(who['s-a:phy'], 'rao');
  assert.equal(who['s-b:phy'], null, 'Rao is capped at 7 and 8-B physics would make 8');
  assert.equal(who['s-a:eng'], 'iyer', 'Rao has 3 left, too few for English’s 5');
  assert.equal(who['s-b:eng'], 'iyer');
  assert.deepEqual(p.unstaffed.map((l) => `${l.sectionId}:${l.subjectId}`), ['s-b:phy']);
  assert.equal(p.load.get('rao'), 4);
  assert.equal(p.load.get('iyer'), 10);
  assert.ok(!p.lessons.some((l) => l.subjectId === 'art'), 'a subject with no count is not planned');

  assert.deepEqual(subjectBalance(sections, cells, teachers, 'phy', 30), { need: 8, supply: 7, uncovered: [] });
  assert.equal(classTotals(cells).get('c8'), 9);
});

test('a class with stream sections is as full as its busiest section, not every subject added up (S4-WEB-138)', () => {
  const cells = ['eng', 'phy', 'acc', 'his'].map((subjectId) => ({ classId: 'c11', subjectId, periodsPerWeek: 10 }));
  const sections = [
    { id: 'sci', classId: 'c11', label: 'Science' },
    { id: 'com', classId: 'c11', label: 'Commerce' },
    { id: 'art', classId: 'c11', label: 'Arts' },
  ];
  const not = (sectionId, subjectId) => ({ sectionId, subjectId, taken: false, periodsPerWeek: null });
  const streams = [not('sci', 'acc'), not('sci', 'his'), not('com', 'phy'), not('com', 'his'), not('art', 'phy'), not('art', 'acc')];
  assert.deepEqual(classWeek('c11', cells, sections, streams), { total: 20, busiest: null }, 'every stream takes two subjects: 20, not 40');
  const longer = [...streams.filter((x) => !(x.sectionId === 'art' && x.subjectId === 'acc'))];
  assert.deepEqual(classWeek('c11', cells, sections, longer), { total: 30, busiest: 'art' }, 'Arts takes a third subject, so Arts sets the week');
  const ownCount = [...streams, { sectionId: 'com', subjectId: 'eng', taken: true, periodsPerWeek: 4 }];
  assert.deepEqual(classWeek('c11', cells, sections, ownCount), { total: 20, busiest: 'sci' }, 'a section’s own count is used');
  assert.deepEqual(classWeek('c11', cells, [], streams), { total: 40, busiest: null }, 'with no sections the class adds up its subjects');
  assert.deepEqual(classWeek('c11', cells, sections), { total: 40, busiest: null }, 'sections that follow the class take all of it');
});

// ------------------------------------------------------------------ the screen

const PERIODS = [
  { id: 'p1', branchId: 'branch-main', academicYear: '2026-27', ordinal: 1, name: 'Period 1', startsAt: '08:30', endsAt: '09:10', kind: 'teaching' },
  { id: 'p2', branchId: 'branch-main', academicYear: '2026-27', ordinal: 2, name: 'Period 2', startsAt: '09:10', endsAt: '09:50', kind: 'teaching' },
  { id: 'lunch', branchId: 'branch-main', academicYear: '2026-27', ordinal: 3, name: 'Lunch', startsAt: '09:50', endsAt: '10:20', kind: 'break' },
  { id: 'p3', branchId: 'branch-main', academicYear: '2026-27', ordinal: 4, name: 'Period 3', startsAt: '10:20', endsAt: '11:00', kind: 'teaching' },
];

function fakeSource(over = {}) {
  const calls = { setDay: [], setClass: [], setSection: [], setTeacher: [], solve: [], commit: [] };
  const curriculum = {
    classes: [
      { id: 'c8', name: 'Grade 8', sections: 2 },
      { id: 'c9', name: 'Grade 9', sections: 1 },
    ],
    sections: [
      { id: 's8a', classId: 'c8', name: 'A' },
      { id: 's8b', classId: 'c8', name: 'B' },
      { id: 's9a', classId: 'c9', name: 'A' },
    ],
    sectionCells: [],
    subjects: [
      { id: 'math', code: 'MATH', name: 'Mathematics' },
      { id: 'eng', code: 'ENG', name: 'English' },
    ],
    cells: [
      { classId: 'c8', subjectId: 'math', periodsPerWeek: 3 },
      { classId: 'c8', subjectId: 'eng', periodsPerWeek: 2 },
      { classId: 'c9', subjectId: 'math', periodsPerWeek: 12 },
      { classId: 'c9', subjectId: 'eng', periodsPerWeek: 6 },
    ],
  };
  const teachers = {
    subjects: curriculum.subjects,
    classes: [
      { id: 'c-lkg', name: 'LKG', ordinal: 1 },
      { id: 'c8', name: 'Grade 8', ordinal: 8 },
      { id: 'c9', name: 'Grade 9', ordinal: 9 },
      { id: 'c10', name: 'Grade 10', ordinal: 10 },
      { id: 'c11', name: 'Grade 11', ordinal: 11 },
    ],
    items: [
      { staffId: 't-rao', name: 'Meena Rao', designation: 'PGT', category: 'teaching', subjectIds: ['math'], classIds: [], maxPerWeek: 18, maxPerDay: null, maxConsecutive: null, scheduledPerWeek: 0 },
      { staffId: 't-iyer', name: 'Ramesh Iyer', designation: null, category: 'teaching', subjectIds: ['eng'], classIds: [], maxPerWeek: null, maxPerDay: null, maxConsecutive: null, scheduledPerWeek: 0 },
      { staffId: 't-ops', name: 'Office Clerk', designation: 'Accounts', category: 'administration', subjectIds: [], classIds: [], maxPerWeek: null, maxPerDay: null, maxConsecutive: null, scheduledPerWeek: 0 },
    ],
  };
  const source = {
    calls,
    day: async () => PERIODS,
    setDay: async (_scope, rows) => (calls.setDay.push(rows), PERIODS),
    curriculum: async () => curriculum,
    setClass: async (_scope, classId, cells, applyToAllSections) => (calls.setClass.push({ classId, cells, applyToAllSections }), curriculum),
    setSection: async (_scope, sectionId, cells) => (calls.setSection.push({ sectionId, cells }), curriculum),
    sections: async () => [
      { id: 's8a', classId: 'c8', label: 'Grade 8-A' },
      { id: 's9a', classId: 'c9', label: 'Grade 9-A' },
    ],
    teachers: async () => teachers,
    roster: teachers,
    setTeacher: async (_scope, staffId, caps) => (calls.setTeacher.push({ staffId, caps }), { ...teachers.items.find((x) => x.staffId === staffId), ...caps }),
    offDays: async () => [6, 7],
    solve: async (_scope, days, lessons) => {
      calls.solve.push({ days, lessons });
      return {
        id: 'prop-1',
        outcome: 'optimal',
        solveMs: 840,
        entries: [
          { dayOfWeek: 1, periodId: 'p1', sectionId: 's8a', subjectId: 'math', teacherStaffId: 't-rao', room: null },
          { dayOfWeek: 2, periodId: 'p3', sectionId: 's8a', subjectId: 'eng', teacherStaffId: 't-iyer', room: null },
        ],
      };
    },
    commit: async (id) => (calls.commit.push(id), {}),
    discard: async () => ({}),
    ...over,
  };
  return source;
}

/** Steps swap through AnimatePresence, whose exit has to run out in jsdom. */
const go = async (m, step) => {
  await click(m.q(`[data-step="${step}"]`));
  await settle();
  await new Promise((r) => setTimeout(r, 700));
  await settle();
};

test('the day: drawn from the school’s current bells, previewed, and applied whole', async () => {
  const source = fakeSource();
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  assert.equal(m.all('[data-part="stepper"] [data-step]').length, 5);
  assert.equal(m.q('[data-field="periods"]').value, '3', 'opens on the three teaching periods there are');
  assert.equal(m.all('[data-panel="day-preview"] [data-row="break"]').length, 1);

  await type(m.q('[data-field="periods"]'), '6');
  await settle();
  assert.equal(m.all('[data-panel="day-preview"] [data-row="teaching"]').length, 6);
  assert.match(m.container.textContent, /6 a day × 5 days/, 'Saturday and Sunday are off in the calendar');

  await click(m.q('[data-action="apply-day"]'));
  await settle();
  const sent = source.calls.setDay[0];
  assert.equal(sent.filter((r) => r.kind === 'teaching').length, 6);
  assert.deepEqual(sent.find((r) => r.kind === 'break'), { name: 'Lunch', startsAt: '09:50', endsAt: '10:20', kind: 'break' });
  assert.match(m.container.textContent, /The day is saved/);
  await m.unmount();
});

test('a day the API refuses says so in its own words, and nothing claims to be saved', async () => {
  const source = fakeSource({
    setDay: async () => {
      throw new TimetableError(409, 'Period 3 has 12 classes in it, and a day of 2 teaching periods has no place for it. Move them first, or keep the period.');
    },
  });
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await click(m.q('[data-action="apply-day"]'));
  await settle();
  assert.match(m.q('[data-part="day-error"]').textContent, /Period 3 has 12 classes in it/);
  assert.doesNotMatch(m.container.textContent, /The day is saved/);
  await m.unmount();
});

// S4-WEB-54: the owner typed a day and could not save it.
test('typing a number is not corrected half way: clearing the box and typing 45 gives 45', async () => {
  const source = fakeSource();
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  const box = m.q('[data-field="period-minutes"]');
  await type(box, '');
  assert.equal(box.value, '', 'an empty box stays empty');
  await type(box, '4');
  assert.equal(box.value, '4', 'the 4 on the way to 45 stays a 4');
  await type(box, '45');
  assert.equal(box.value, '45');
  await settle();
  assert.match(m.q('[data-panel="day-preview"] [data-row="teaching"]').textContent, /08:30–09:15/);
  await m.unmount();
});

test('a day past midnight is said before saving, and goes nowhere', async () => {
  const source = fakeSource();
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await type(m.q('[data-field="periods"]'), '14');
  await type(m.q('[data-field="period-minutes"]'), '120');
  await settle();
  assert.match(m.q('[data-part="day-too-long"]').textContent, /past midnight/);
  assert.equal(m.q('[data-action="apply-day"]').disabled, true);
  await click(m.q('[data-action="next"]'));
  await settle();
  assert.equal(source.calls.setDay.length, 0);
  assert.ok(m.q('[data-panel="day-form"]'), 'it stays on the day');
  await m.unmount();
});

test('next saves a day that was typed, and stays when the API refuses it', async () => {
  const source = fakeSource();
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await type(m.q('[data-field="periods"]'), '6');
  await settle();
  await click(m.q('[data-action="next"]'));
  await settle();
  await new Promise((r) => setTimeout(r, 700));
  await settle();
  assert.equal(source.calls.setDay.length, 1, 'what was typed was saved');
  assert.equal(source.calls.setDay[0].filter((r) => r.kind === 'teaching').length, 6);
  assert.ok(m.q('[data-panel="curriculum"]'));
  await m.unmount();

  const refused = fakeSource({
    setDay: async () => {
      throw new TimetableError(400, 'Period 2 starts before Period 1 ends.');
    },
  });
  const n = await mount(h(CreatorScreen, { source: refused, onBack() {}, onPublished() {} }));
  await type(n.q('[data-field="periods"]'), '6');
  await settle();
  await click(n.q('[data-action="next"]'));
  await settle();
  assert.match(n.q('[data-part="day-error"]').textContent, /Period 2 starts before/);
  assert.ok(n.q('[data-panel="day-form"]'), 'a refused day keeps you on it, with what you typed');
  assert.equal(n.q('[data-field="periods"]').value, '6');
  await n.unmount();
});

test('next on a day nobody touched saves nothing; on a campus with no day it accepts the suggestion', async () => {
  const source = fakeSource();
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await click(m.q('[data-action="next"]'));
  await settle();
  assert.equal(source.calls.setDay.length, 0, 'a school’s own bells are not rewritten by walking past them');
  await m.unmount();

  const empty = fakeSource({ day: async () => [] });
  const n = await mount(h(CreatorScreen, { source: empty, onBack() {}, onPublished() {} }));
  await click(n.q('[data-action="next"]'));
  await settle();
  assert.equal(empty.calls.setDay.length, 1);
  assert.equal(empty.calls.setDay[0].filter((r) => r.kind === 'teaching').length, 8);
  await n.unmount();
});

test('the curriculum: a class over its week turns red, and a save sends only what changed', async () => {
  const source = fakeSource();
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'curriculum');
  const total = (classId) => m.q(`[data-class="${classId}"] [data-part="class-total"]`).textContent;
  assert.equal(total('c8'), '5 of 15');
  assert.match(total('c9'), /18 of 15: too many/);

  await type(m.q('[data-cell="c8:eng"]'), '4');
  await settle();
  assert.equal(total('c8'), '7 of 15');
  await click(m.q('[data-class="c8"] [data-action="save-class"]'));
  await settle();
  assert.deepEqual(source.calls.setClass, [{ classId: 'c8', cells: [{ subjectId: 'eng', periodsPerWeek: 4 }], applyToAllSections: true }]);
  assert.ok(!window.document.querySelector('[data-dialog="apply-to-sections"]'), 'no section differs, so nothing to ask');
  await m.unmount();
});

test('the curriculum: a subject a class does not take is not offered, and stays out of the save (S4-WEB-84)', async () => {
  const source = fakeSource();
  const curriculum = await source.curriculum();
  curriculum.subjects.push({ id: 'sci', code: 'SCI', name: 'Science' });
  curriculum.cells.push({ classId: 'c9', subjectId: 'sci', periodsPerWeek: null });
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'curriculum');
  const notTaken = m.q('[data-cell="c8:sci"]');
  assert.ok(notTaken.hasAttribute('data-not-taken'), 'Grade 8 does not take Science');
  assert.equal(notTaken.tagName, 'SPAN', 'nothing to type into');
  assert.match(notTaken.getAttribute('title'), /Grade 8 does not take Science.*Academic settings/);
  // One class at a time: Grade 9 is chosen from the rail.
  await click(m.q('[data-action="pick-class"][data-class="c9"]'));
  await settle();
  const taken = m.q('[data-cell="c9:sci"]');
  assert.equal(taken.tagName, 'INPUT', 'Grade 9 takes it, with no periods yet');
  assert.equal(taken.value, '');
  await m.unmount();
});

test('the curriculum, one class at a time: the rail keeps every total, + and − change a count, unsaved work is marked', async () => {
  const source = fakeSource();
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'curriculum');
  assert.ok(m.q('[data-part="class-editor"][data-class="c8"]'), 'the first class is open');
  assert.ok(!m.q('[data-cell="c9:math"]'), 'only the chosen class has boxes');
  assert.equal(m.all('[data-action="pick-class"]').length, 2, 'every class is in the rail');

  await click(m.q('[aria-label="One period more of Mathematics"]'));
  assert.equal(m.q('[data-cell="c8:math"]').value, '4');
  assert.ok(m.q('[data-action="pick-class"][data-class="c8"] [data-part="unsaved"]'), 'the rail says it is not saved');
  await click(m.q('[aria-label="One period fewer of English"]'));
  assert.equal(m.q('[data-cell="c8:eng"]').value, '1');

  // Moving to another class and back keeps what was typed.
  await click(m.q('[data-action="pick-class"][data-class="c9"]'));
  await click(m.q('[data-action="pick-class"][data-class="c8"]'));
  await settle();
  assert.equal(m.q('[data-cell="c8:math"]').value, '4');
  await click(m.q('[data-class="c8"] [data-action="save-class"]'));
  await settle();
  assert.deepEqual(source.calls.setClass, [
    { classId: 'c8', cells: [{ subjectId: 'math', periodsPerWeek: 4 }, { subjectId: 'eng', periodsPerWeek: 1 }], applyToAllSections: true },
  ]);
  await m.unmount();
});

test('the curriculum: copy one class to others sends each only what differs, for the subjects it takes', async () => {
  const source = fakeSource();
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'curriculum');
  await click(m.q('[data-action="copy-class"]'));
  await settle();
  assert.ok(window.document.querySelector('[data-dialog="copy-class"]'), 'the choice opens in a dialog');
  assert.ok(m.q('[data-action="copy-confirm"]').disabled, 'nothing chosen yet');
  await click(m.q('[data-copy-target="c9"]'));
  await click(m.q('[data-action="copy-confirm"]'));
  await settle();
  assert.deepEqual(source.calls.setClass, [
    { classId: 'c9', cells: [{ subjectId: 'math', periodsPerWeek: 3 }, { subjectId: 'eng', periodsPerWeek: 2 }], applyToAllSections: true },
  ]);
  await m.unmount();
});

test('teachers: the staffing check, subjects and caps saved per teacher', async () => {
  const source = fakeSource();
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'teachers');
  // Maths needs 3 + 12 = 15 and Rao alone can give 15 (her cap 18, the week 15).
  assert.match(m.q('[data-balance="math"]').textContent, /needs 15 · teachers can give 15/);
  assert.match(m.q('[data-balance="math"]').textContent, /Enough/);

  assert.ok(!m.q('[data-teacher="t-ops"]'), 'staff who do not teach are not offered at first');
  await click(m.q('[data-action="toggle-staff"]'));
  assert.ok(m.q('[data-teacher="t-ops"]'), 'and are one click away');

  const rao = '[data-teacher="t-rao"]';
  // Each box says what to enter: periods, as a most, empty for no limit (S4-WEB-139).
  const card = m.q(`${rao}[data-part="teacher-editor"]`).textContent;
  for (const words of ['Most periods a week', 'Most periods a day', 'Most periods in a row', 'Leave empty for no limit', 'back to back before a break', 'Tap each subject', 'None picked means every class']) {
    assert.ok(card.includes(words), `the teacher card says "${words}"`);
  }
  await click(m.q(`${rao} [data-subject="eng"]`));
  await type(m.q(`${rao} [data-field="per-week"]`), '20');
  await type(m.q(`${rao} [data-field="per-day"]`), '5');
  await click(m.q(`${rao} [data-action="save-teacher"]`));
  await settle();
  assert.deepEqual(source.calls.setTeacher, [
    { staffId: 't-rao', caps: { subjectIds: ['math', 'eng'], classIds: [], maxPerWeek: 20, maxPerDay: 5, maxConsecutive: null } },
  ]);
  await m.unmount();
});

test('generate hands the solver every lesson with its teacher; review shows the week and publishes it', async () => {
  const source = fakeSource();
  let published = 0;
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished: () => (published += 1) }));
  assert.ok(m.q('[data-step="review"]').disabled, 'nothing to review before a week is generated');
  await go(m, 'generate');
  await click(m.q('[data-action="generate"]'));
  await settle();
  await new Promise((r) => setTimeout(r, 700));
  await settle();
  const { days, lessons } = source.calls.solve[0];
  assert.deepEqual(days, [1, 2, 3, 4, 5]);
  assert.deepEqual(
    lessons.map((l) => [l.sectionId, l.subjectId, l.periodsPerWeek, l.teacherStaffId]).sort(),
    [
      ['s8a', 'eng', 2, 't-iyer'],
      ['s8a', 'math', 3, 't-rao'],
      ['s9a', 'eng', 6, 't-iyer'],
      ['s9a', 'math', 12, 't-rao'],
    ],
  );

  assert.ok(m.q('[data-panel="review"]'), 'a generated week opens the review');
  assert.match(m.container.textContent, /Best possible balance/);
  assert.match(m.q('[data-cell="1:p1"]').textContent, /Mathematics.*Meena Rao/);
  assert.match(m.q('[data-cell="3:p1"]').textContent, /Free/);
  await click(m.q('[data-action="publish"]'));
  await settle();
  assert.deepEqual(source.calls.commit, ['prop-1']);
  assert.equal(published, 1);
  await m.unmount();
});

test('a week the rules cannot hold is said; a refused read is the no-permission state', async () => {
  const source = fakeSource({
    solve: async () => {
      throw new TimetableError(422, '', [], 'infeasible');
    },
  });
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'generate');
  await click(m.q('[data-action="generate"]'));
  await settle();
  assert.match(m.q('[data-part="solve-error"]').textContent, /No week fits all of these rules/);
  assert.ok(!m.q('[data-panel="review"]'));
  await m.unmount();

  const refused = await mount(
    h(CreatorScreen, {
      source: fakeSource({
        curriculum: async () => {
          throw new TimetableError(403);
        },
      }),
      onBack() {},
      onPublished() {},
    }),
  );
  assert.ok(!refused.q('[data-part="stepper"]'));
  assert.match(refused.container.textContent, /timetable/i);
  await refused.unmount();
});

test('fewer periods: the refusal offers the way out, and only that press removes lessons', async () => {
  const { DayRefused } = await import('../dist-test/timetable/creator.source.js');
  const sent = [];
  const source = fakeSource({
    setDay: async (_scope, rows, dropLessons) => {
      sent.push(dropLessons === true);
      if (!dropLessons) throw new DayRefused(409, 'Period 5 has 58 classes in it, and a day of 4 teaching periods has no place for it.', 58);
      return PERIODS;
    },
  });
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  assert.equal(m.q('[data-action="drop-lessons"]'), null);
  await click(m.q('[data-action="apply-day"]'));
  await settle();
  assert.match(m.q('[data-part="day-error"]').textContent, /Period 5 has 58 classes/);
  assert.match(m.q('[data-part="drop-lessons"]').textContent, /58 classes/);
  assert.deepEqual(sent, [false], 'nothing removed yet');
  await click(m.q('[data-action="drop-lessons"]'));
  await settle();
  assert.deepEqual(sent, [false, true]);
  assert.equal(m.q('[data-part="drop-lessons"]'), null);
  assert.match(m.container.textContent, /The day is saved/);
  await m.unmount();
});

test('a refusal for another reason offers no removing of lessons', async () => {
  const { DayRefused } = await import('../dist-test/timetable/creator.source.js');
  const source = fakeSource({
    setDay: async () => {
      throw new DayRefused(400, 'The periods overlap.', 0);
    },
  });
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await click(m.q('[data-action="apply-day"]'));
  await settle();
  assert.match(m.q('[data-part="day-error"]').textContent, /overlap/);
  assert.equal(m.q('[data-part="drop-lessons"]'), null);
  await m.unmount();
});

// ---------------------------------------- the classes a teacher takes (S4-WEB-85)

const { classSummary } = await import('../dist-test/timetable/creator.js');

const bands = {
  sections: [
    { id: 's3', classId: 'c3', label: 'Grade 3-A' },
    { id: 's11', classId: 'c11', label: 'Grade 11-A' },
    { id: 's12', classId: 'c12', label: 'Grade 12-A' },
  ],
  cells: [
    { classId: 'c3', subjectId: 'math', periodsPerWeek: 5 },
    { classId: 'c11', subjectId: 'math', periodsPerWeek: 6 },
    { classId: 'c12', subjectId: 'math', periodsPerWeek: 6 },
  ],
};
const senior = { staffId: 'senior', name: 'Senior Maths', subjectIds: ['math'], classIds: ['c11', 'c12'], maxPerWeek: 30 };
const junior = { staffId: 'junior', name: 'Junior Maths', subjectIds: ['math'], classIds: ['c3'], maxPerWeek: 30 };
const anyone = { staffId: 'anyone', name: 'Anyone', subjectIds: ['math'], classIds: [], maxPerWeek: 30 };
const whoTeaches = (p) => Object.fromEntries(p.lessons.map((l) => [l.sectionId, l.teacherStaffId]));

test('a teacher limited to Grades 11 and 12 is never given Grade 3, and Grade 3 is said to be unstaffed', () => {
  const p = plan(bands.sections, bands.cells, [senior], 30);
  assert.deepEqual(whoTeaches(p), { s3: null, s11: 'senior', s12: 'senior' });
  assert.deepEqual(p.unstaffed.map((l) => l.sectionId), ['s3'], 'the lesson nobody may take is said, not hidden');

  const both = plan(bands.sections, bands.cells, [senior, junior], 30);
  assert.deepEqual(whoTeaches(both), { s3: 'junior', s11: 'senior', s12: 'senior' }, 'each band to the teacher who takes it');
  assert.equal(both.unstaffed.length, 0);
});

test('a teacher with no classes still means any class, and a limit narrows the choice only', () => {
  const p = plan(bands.sections, bands.cells, [anyone], 30);
  assert.deepEqual(whoTeaches(p), { s3: 'anyone', s11: 'anyone', s12: 'anyone' });

  // Both able to take Grade 11: the one who may be given more room is chosen, as before; Grade 3 goes only to the one allowed.
  const mixed = plan(bands.sections, bands.cells, [senior, anyone], 30);
  assert.equal(mixed.lessons.find((l) => l.sectionId === 's3').teacherStaffId, 'anyone');
  assert.equal(mixed.unstaffed.length, 0);
});

test('the staffing check counts only teachers who may take the class, and names the classes left bare', () => {
  assert.deepEqual(subjectBalance(bands.sections, bands.cells, [senior], 'math', 30), { need: 17, supply: 30, uncovered: ['c3'] });
  assert.deepEqual(subjectBalance(bands.sections, bands.cells, [senior, junior], 'math', 30), { need: 17, supply: 60, uncovered: [] });
  // A teacher limited to a class that does not take the subject gives nothing to it.
  const elsewhere = { ...junior, classIds: ['c9'] };
  assert.deepEqual(subjectBalance(bands.sections, bands.cells, [elsewhere], 'math', 30), { need: 17, supply: 0, uncovered: ['c3', 'c11', 'c12'] });
});

test('the classes a teacher takes are said short, in school order', () => {
  const school = ['LKG', 'UKG', 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 8', 'Grade 11', 'Grade 12'].map((n) => ({ id: n, name: n }));
  const say = (...names) => classSummary(names, school);
  assert.equal(say('LKG', 'UKG'), 'LKG, UKG');
  assert.equal(say('Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5'), 'Grade 1-5');
  assert.equal(say('Grade 11', 'Grade 12'), 'Grade 11, 12');
  assert.equal(say('Grade 12', 'Grade 11', 'Grade 1', 'Grade 2', 'Grade 3'), 'Grade 1-3, Grade 11, 12', 'order follows the school, not the ticking');
  assert.equal(say('LKG', 'UKG', 'Grade 1'), 'LKG-Grade 1');
  assert.equal(say(), '');
});

// ------------------------------------------- teachers, one at a time (S4-WEB-123)

const SAIRAM = [
  ['lang1', 'LANG1', 'First language'], ['eng', 'ENG', 'English'], ['math', 'MATH', 'Mathematics'],
  ['evs', 'EVS', 'Environmental Studies'], ['sci', 'SCI', 'Science'], ['ss', 'SS', 'Social Science'],
  ['phy', 'PHY', 'Physics'], ['cs', 'CS', 'Computer Science'], ['com', 'COM', 'Commerce'],
  ['acc', 'ACC', 'Accountancy'], ['pe', 'PE', 'Physical Education'], ['hin', 'HIN', 'Hindi'],
  ['bmath', 'BMATH', 'Business Mathematics'], ['stat', 'STAT', 'Statistics'], ['pol', 'POL', 'Political Science'],
].map(([id, code, name]) => ({ id, code, name }));

test('subjects are suggested from what a designation names, and not from what sits inside a longer name', () => {
  const say = (designation, department = null) => suggestSubjects(designation, department, SAIRAM);
  assert.deepEqual(say('Post Graduate Teacher (PGT) - Physics'), ['phy']);
  assert.deepEqual(say('Post Graduate Teacher (PGT) - Commerce & Accountancy'), ['com', 'acc']);
  assert.deepEqual(say('Post Graduate Teacher (PGT) - Business Maths & Statistics'), ['bmath', 'stat'], 'not plain Mathematics too');
  assert.deepEqual(say('Trained Graduate Teacher (TGT) - Social Science'), ['ss'], 'not Science, which is inside Social Science');
  assert.deepEqual(say('Trained Graduate Teacher (TGT) - Science'), ['sci'], 'not Political Science');
  assert.deepEqual(say('Primary Teacher (PRT) - Environmental Science', 'Science'), ['evs'], 'EVS, and the broader department is not asked');
  assert.deepEqual(say('Primary Teacher (PRT) - Tamil'), ['lang1'], 'a language with no subject of its name is the first language');
  assert.deepEqual(say('Primary Teacher (PRT) - Hindi'), ['hin'], 'a language with its own subject is that subject');
  assert.deepEqual(say('Primary Teacher (PRT) - Mathematics'), ['math']);
  assert.deepEqual(say('Computer Instructor (Primary & Middle)', 'Computer Science'), ['cs'], 'the department when the designation names nothing');
  assert.deepEqual(say('Physical Education Teacher'), ['pe']);
  assert.deepEqual(say('School Counsellor', 'Student Support'), []);
  assert.deepEqual(say(null, null), []);
});

const roster = (source) => source.roster.items;
const addTeacher = (source, x) =>
  roster(source).push({ category: 'teaching', subjectIds: [], classIds: [], maxPerWeek: null, maxPerDay: null, maxConsecutive: null, scheduledPerWeek: 0, department: null, ...x });

test('teachers: a list to search and filter, beside the one being edited', async () => {
  const source = fakeSource();
  addTeacher(source, { staffId: 't-new', name: 'Anitha Suresh', designation: 'TGT - English' });
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'teachers');
  assert.equal(m.all('[data-part="teacher-list"] [data-action="pick-teacher"]').length, 3, 'teaching staff only');
  assert.ok(m.q('[data-part="teacher-editor"][data-teacher="t-rao"]'), 'the first is open');
  assert.ok(m.q('[data-teacher="t-new"] [data-part="not-set-up"]'), 'a teacher with no subjects says so');

  await type(m.q('[data-field="teacher-search"]'), 'anitha');
  assert.deepEqual(m.all('[data-part="teacher-list"] [data-teacher]').map((x) => x.dataset.teacher), ['t-new']);
  await type(m.q('[data-field="teacher-search"]'), '');
  await click(m.q('[data-filter="unset"]'));
  assert.deepEqual(m.all('[data-part="teacher-list"] [data-teacher]').map((x) => x.dataset.teacher), ['t-new']);
  await click(m.q('[data-filter="all"]'));
  await click(m.q('[data-balance="math"]'));
  assert.deepEqual(m.all('[data-part="teacher-list"] [data-teacher]').map((x) => x.dataset.teacher), ['t-rao'], 'a subject in the strip filters the list');
  await click(m.q('[data-action="clear-subject-filter"]'));
  assert.equal(m.all('[data-part="teacher-list"] [data-teacher]').length, 3);
  await m.unmount();
});

test('teachers: Suggest subjects ticks them as drafts, and Save changes saves each', async () => {
  const source = fakeSource();
  addTeacher(source, { staffId: 't-new', name: 'Anitha Suresh', designation: 'TGT - English' });
  addTeacher(source, { staffId: 't-maths', name: 'Babu Kumar', designation: 'PRT - Maths' });
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'teachers');
  await click(m.q('[data-action="suggest-subjects"]'));
  assert.equal(source.calls.setTeacher.length, 0, 'suggesting is not saving');
  assert.ok(m.q('[data-teacher="t-new"] [data-part="unsaved"]'));
  await click(m.q('[data-teacher="t-new"] [data-action="pick-teacher"]'));
  await settle();
  assert.ok(m.q('[data-part="suggested-note"]'), 'the editor says these were read from the designation');
  assert.equal(m.q('[data-teacher="t-new"] [data-subject="eng"]').getAttribute('aria-pressed'), 'true');

  await click(m.q('[data-action="save-all-teachers"]'));
  await settle();
  assert.deepEqual(
    source.calls.setTeacher.map((x) => [x.staffId, x.caps.subjectIds]),
    [['t-new', ['eng']], ['t-maths', ['math']]],
  );
  assert.ok(!m.q('[data-action="save-all-teachers"]'), 'nothing left to save');
  await m.unmount();
});

test('teachers: the same caps for many are drafts on each, and blank boxes keep what each has', async () => {
  const source = fakeSource();
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'teachers');
  await click(m.q('[data-select-teacher="t-rao"]'));
  await click(m.q('[data-select-teacher="t-iyer"]'));
  assert.match(m.q('[data-part="bulk-caps"]').textContent, /Same caps for 2 teachers/);
  await type(m.q('[data-field="bulk-day"]'), '5');
  await click(m.q('[data-action="apply-bulk"]'));
  assert.ok(!m.q('[data-part="bulk-caps"]'), 'applied, so the selection clears');
  await click(m.q('[data-action="save-all-teachers"]'));
  await settle();
  assert.deepEqual(source.calls.setTeacher, [
    { staffId: 't-rao', caps: { subjectIds: ['math'], classIds: [], maxPerWeek: 18, maxPerDay: 5, maxConsecutive: null } },
    { staffId: 't-iyer', caps: { subjectIds: ['eng'], classIds: [], maxPerWeek: null, maxPerDay: 5, maxConsecutive: null } },
  ]);
  await m.unmount();
});

test('teachers: the staffing check counts what is short, says once when nobody is set up, and names classes as ranges', async () => {
  const source = fakeSource();
  for (const x of roster(source)) x.subjectIds = [];
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'teachers');
  assert.equal(m.q('[data-part="balance-summary"] span').textContent, '2 of 2 subjects short');
  assert.ok(m.q('[data-part="nobody-set-up"]'), 'said once, not on every subject');
  assert.equal(m.q('[data-balance="math"] [data-part="uncovered"]').textContent, 'No teacher of this takes: Grade 8, 9');
  await m.unmount();
});

const open = async (m, staff) => {
  // One teacher at a time: chosen from the list, then edited beside it.
  await click(m.q(`[data-teacher="${staff}"] [data-action="pick-teacher"]`));
  await settle();
  await click(m.q(`[data-teacher="${staff}"] [data-action="edit-classes"]`));
  await settle();
};
const shiftClick = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, shiftKey: true }));
  });

test('teachers: each row says its classes; a teacher with none is on All classes', async () => {
  const source = fakeSource();
  source.roster.items[0].classIds = ['c8', 'c9'];
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'teachers');
  assert.equal(m.q('[data-teacher="t-rao"] [data-part="classes-summary"]').textContent, 'Grade 8, 9');
  assert.equal(m.q('[data-teacher="t-iyer"] [data-part="classes-summary"]').textContent, 'All classes');
  await m.unmount();
});

test('teachers: the Classes dialog ticks a range with shift, saves with the teacher, and everything ticked means any class', async () => {
  const source = fakeSource();
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'teachers');

  await open(m, 't-iyer');
  assert.ok(window.document.querySelector('[data-dialog="teacher-classes"]'), 'a form opens in a dialog');
  assert.deepEqual(m.all('input[type="checkbox"]').map((x) => x.dataset.class), ['c-lkg', 'c8', 'c9', 'c10', 'c11'], 'one box per class, in school order');
  assert.match(m.q('[data-part="classes-hint"]').textContent, /any class can be given/);

  await click(m.q('[data-class="c8"]'));
  await shiftClick(m.q('[data-class="c11"]'));
  assert.deepEqual(m.all('input:checked').map((x) => x.dataset.class), ['c8', 'c9', 'c10', 'c11'], 'shift-click ticks everything between');
  await click(m.q('[data-action="classes-apply"]'));
  await settle();
  assert.equal(m.q('[data-teacher="t-iyer"] [data-part="classes-summary"]').textContent, 'Grade 8-11');
  assert.equal(source.calls.setTeacher.length, 0, 'choosing is not saving');

  await click(m.q('[data-teacher="t-iyer"] [data-action="save-teacher"]'));
  await settle();
  assert.deepEqual(source.calls.setTeacher, [
    { staffId: 't-iyer', caps: { subjectIds: ['eng'], classIds: ['c8', 'c9', 'c10', 'c11'], maxPerWeek: null, maxPerDay: null, maxConsecutive: null } },
  ]);

  // Select all, then apply: every class is any class, kept as nothing so a new class is covered too.
  await open(m, 't-iyer');
  await click(m.q('[data-action="classes-clear"]'));
  assert.equal(m.all('input:checked').length, 0);
  await click(m.q('[data-action="classes-all"]'));
  assert.equal(m.all('input:checked').length, 5);
  await click(m.q('[data-action="classes-apply"]'));
  await settle();
  assert.equal(m.q('[data-teacher="t-iyer"] [data-part="classes-summary"]').textContent, 'All classes');
  await click(m.q('[data-teacher="t-iyer"] [data-action="save-teacher"]'));
  await settle();
  assert.deepEqual(source.calls.setTeacher.at(-1).caps.classIds, []);

  // Cancelling leaves the draft alone.
  await open(m, 't-iyer');
  await click(m.q('[data-class="c9"]'));
  await click(m.q('[data-action="classes-cancel"]'));
  await settle();
  assert.equal(m.q('[data-teacher="t-iyer"] [data-part="classes-summary"]').textContent, 'All classes');
  await m.unmount();
});

test('teachers: the staffing check names a class no teacher of the subject may take', async () => {
  const source = fakeSource();
  source.roster.items[0].classIds = ['c9']; // the only maths teacher takes Grade 9 alone
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'teachers');
  const maths = m.q('[data-balance="math"]').textContent;
  assert.match(maths, /Short/);
  assert.match(maths, /No teacher of this takes: Grade 8/);
  assert.match(m.q('[data-balance="eng"]').textContent, /Enough/, 'a subject whose teacher takes any class is unaffected');
  await m.unmount();
});

test('generate sends only teachers who may take the class; a view-only person sees the classes and cannot change them', async () => {
  const source = fakeSource();
  source.roster.items[0].classIds = ['c9']; // Grade 8 maths has nobody
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'generate');
  await click(m.q('[data-action="generate"]'));
  await settle();
  await new Promise((r) => setTimeout(r, 700));
  await settle();
  const sent = Object.fromEntries(source.calls.solve[0].lessons.filter((l) => l.subjectId === 'math').map((l) => [l.sectionId, l.teacherStaffId ?? null]));
  assert.deepEqual(sent, { s9a: 't-rao', s8a: null }, 'Grade 8 maths goes without a teacher rather than to one who does not take Grade 8');
  await m.unmount();

  const readOnly = [{ key: 'student_records', level: 'R' }, { key: 'roles_audit', level: 'R' }];
  const ro = fakeSource();
  ro.roster.items[0].classIds = ['c8', 'c9'];
  const view = await mount(h(ModulesProvider, { value: { modules: readOnly, signOut() {} } }, h(CreatorScreen, { source: ro, onBack() {}, onPublished() {} })));
  await go(view, 'teachers');
  assert.equal(view.q('[data-teacher="t-rao"] [data-part="classes-summary"]').textContent, 'Grade 8, 9');
  assert.ok(!view.q('[data-action="edit-classes"]'), 'no Classes button without write access');
  await view.unmount();
});

// ------------------------------------------------- sections (S4-WEB-108)

const SEC = [
  { id: 's8a', classId: 'c8', label: 'Grade 8-A' },
  { id: 's8b', classId: 'c8', label: 'Grade 8-B' },
];
const CELLS = [
  { classId: 'c8', subjectId: 'math', periodsPerWeek: 3 },
  { classId: 'c8', subjectId: 'eng', periodsPerWeek: 2 },
];
const TEACHERS = [
  { staffId: 'rao', name: 'Rao', subjectIds: ['math', 'eng'], classIds: [], maxPerWeek: null },
];

test('a section that does not take a subject gets no lesson, and one with its own count gets that count', () => {
  const exceptions = [
    { sectionId: 's8b', subjectId: 'eng', taken: false, periodsPerWeek: null },
    { sectionId: 's8a', subjectId: 'math', taken: true, periodsPerWeek: 5 },
  ];
  const p = plan(SEC, CELLS, TEACHERS, 30, exceptions);
  const got = Object.fromEntries(p.lessons.map((l) => [`${l.sectionId}:${l.subjectId}`, l.periodsPerWeek]));
  assert.deepEqual(got, { 's8a:math': 5, 's8a:eng': 2, 's8b:math': 3 }, 'no English for 8-B, five maths for 8-A, the class count for the rest');
  assert.equal(p.load.get('rao'), 10, 'the teacher is given only the lessons that exist');
  assert.equal(sectionPeriods(SEC[1], 'eng', CELLS, exceptions), 0);
  assert.equal(sectionPeriods(SEC[1], 'math', CELLS, exceptions), 3);
  // Without exceptions every section follows its class, as before.
  assert.equal(plan(SEC, CELLS, TEACHERS, 30).lessons.length, 4);
});

test('the subject balance counts a section the same way', () => {
  const exceptions = [
    { sectionId: 's8b', subjectId: 'eng', taken: false, periodsPerWeek: null },
    { sectionId: 's8a', subjectId: 'math', taken: true, periodsPerWeek: 5 },
  ];
  assert.equal(subjectBalance(SEC, CELLS, TEACHERS, 'eng', 30, exceptions).need, 2);
  assert.equal(subjectBalance(SEC, CELLS, TEACHERS, 'math', 30, exceptions).need, 8);
  assert.equal(subjectBalance(SEC, CELLS, TEACHERS, 'math', 30).need, 6);
});

const withSections = (extra = {}) => {
  const source = fakeSource(extra);
  return source;
};
const differing = async (source) => {
  const curriculum = await source.curriculum();
  curriculum.sectionCells = [{ sectionId: 's8b', subjectId: 'eng', taken: false, periodsPerWeek: null }];
  return curriculum;
};

test('sections: a class with sections that differ says how many, and the others say nothing', async () => {
  const source = withSections();
  await differing(source);
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'curriculum');
  assert.equal(m.q('[data-class="c8"] [data-part="sections-differ"]').textContent, '1 section differs');
  assert.ok(!m.q('[data-class="c9"] [data-part="sections-differ"]'));
  await click(m.q('[data-action="pick-class"][data-class="c9"]'));
  await settle();
  assert.ok(m.q('[data-class="c9"] [data-action="sections"]'), 'every class with a section has the button');
  await m.unmount();
});

test('sections: a class whose sections drop subjects is measured by its busiest section, and says so (S4-WEB-138)', async () => {
  const source = withSections();
  const curriculum = await source.curriculum();
  // Grade 9 asks 18 of 15; its only section drops English, so it takes 18 minus English.
  const eng = curriculum.cells.find((x) => x.classId === 'c9' && x.subjectId === 'eng').periodsPerWeek;
  curriculum.sectionCells = [{ sectionId: 's9a', subjectId: 'eng', taken: false, periodsPerWeek: null }];
  // Grade 8: section B drops English, so A is the busiest and is named.
  curriculum.sectionCells.push({ sectionId: 's8b', subjectId: 'eng', taken: false, periodsPerWeek: null });
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'curriculum');
  const total = (classId) => m.q(`[data-class="${classId}"] [data-part="class-total"]`).textContent;
  assert.equal(total('c8'), '5 of 15', 'section A takes everything, as the class does');
  assert.equal(total('c9'), `${18 - eng} of 15`);
  assert.ok(!/too many/.test(total('c9')), 'not red: the one section fits its week');
  assert.match(m.q('[data-part="busiest-section"]').textContent, /busiest one, A\.$/);
  await click(m.q('[data-action="pick-class"][data-class="c9"]'));
  await settle();
  assert.ok(!m.q('[data-part="busiest-section"]'), 'one section: nothing to compare, nothing said');
  await m.unmount();
});

test('sections: the dialog saves one call per changed section, with only the cells that changed', async () => {
  const source = withSections();
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'curriculum');
  await click(m.q('[data-class="c8"] [data-action="sections"]'));
  await settle();
  assert.ok(window.document.querySelector('[data-dialog="curriculum-sections"]'), 'the grid opens in a dialog');
  assert.equal(m.q('[data-cell="s8a:math"] [data-field="periods"]').placeholder, '3', 'a blank box shows the class count');
  assert.equal(m.q('[data-section="s8a"] [data-part="section-total"]').textContent, '5 of 15');
  assert.ok(m.q('[data-action="sections-save"]').disabled, 'nothing to save yet');

  await click(m.q('[data-cell="s8a:eng"] [data-field="takes"]'));
  assert.ok(m.q('[data-cell="s8a:eng"] [data-field="periods"]').disabled, 'a subject not taken has no count to type');
  assert.equal(m.q('[data-section="s8a"] [data-part="section-total"]').textContent, '3 of 15');
  await type(m.q('[data-cell="s8b:math"] [data-field="periods"]'), '5');
  await type(m.q('[data-cell="s8b:eng"] [data-field="periods"]'), '2');
  assert.ok(m.q('[data-cell="s8a:eng"]').hasAttribute('data-differs'), 'a cell that differs is marked');
  assert.ok(m.q('[data-cell="s8b:math"]').hasAttribute('data-differs'));
  assert.ok(!m.q('[data-cell="s8b:eng"]').hasAttribute('data-differs'), 'the class count typed out is the class');
  await click(m.q('[data-action="sections-save"]'));
  await settle();
  assert.deepEqual(source.calls.setSection, [
    { sectionId: 's8a', cells: [{ subjectId: 'eng', taken: false, periodsPerWeek: null }] },
    { sectionId: 's8b', cells: [{ subjectId: 'math', taken: true, periodsPerWeek: 5 }] },
  ]);
  assert.ok(!window.document.querySelector('[data-dialog="curriculum-sections"]'), 'saved, so it closes');
  await m.unmount();
});

test('sections: Same as class for all clears every difference, and saves the return', async () => {
  const source = withSections();
  await differing(source);
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'curriculum');
  await click(m.q('[data-class="c8"] [data-action="sections"]'));
  await settle();
  assert.equal(m.q('[data-cell="s8b:eng"] [data-field="takes"]').checked, false, 'what is stored is what shows');
  await click(m.q('[data-action="sections-reset"]'));
  assert.equal(m.q('[data-cell="s8b:eng"] [data-field="takes"]').checked, true);
  await click(m.q('[data-action="sections-save"]'));
  await settle();
  assert.deepEqual(source.calls.setSection, [{ sectionId: 's8b', cells: [{ subjectId: 'eng', taken: true, periodsPerWeek: null }] }]);
  await m.unmount();
});

test('sections: saving a class asks only when a section has its own say on what changed', async () => {
  const source = withSections();
  await differing(source);
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'curriculum');

  // Maths has no exception, so it saves straight away and applies to every section.
  await type(m.q('[data-cell="c8:math"]'), '4');
  await click(m.q('[data-class="c8"] [data-action="save-class"]'));
  await settle();
  assert.deepEqual(source.calls.setClass, [{ classId: 'c8', cells: [{ subjectId: 'math', periodsPerWeek: 4 }], applyToAllSections: true }]);

  // English does: 8-B does not take it.
  await type(m.q('[data-cell="c8:eng"]'), '4');
  await click(m.q('[data-class="c8"] [data-action="save-class"]'));
  await settle();
  assert.ok(window.document.querySelector('[data-dialog="apply-to-sections"]'), 'the question opens in a dialog');
  assert.equal(source.calls.setClass.length, 1, 'nothing is sent until it is answered');
  await click(m.q('[data-action="ask-cancel"]'));
  await settle();
  assert.equal(source.calls.setClass.length, 1);

  await click(m.q('[data-class="c8"] [data-action="save-class"]'));
  await settle();
  await click(m.q('[data-action="keep-own"]'));
  await settle();
  assert.equal(source.calls.setClass.at(-1).applyToAllSections, false);

  await click(m.q('[data-class="c8"] [data-action="save-class"]'));
  await settle();
  await click(m.q('[data-action="apply-all"]'));
  await settle();
  assert.equal(source.calls.setClass.at(-1).applyToAllSections, true);
  assert.equal(source.calls.setClass.length, 3);
  await m.unmount();
});

test('sections: without write access the grid is only read', async () => {
  const readOnly = [{ key: 'student_records', level: 'R' }, { key: 'roles_audit', level: 'R' }];
  const source = withSections();
  await differing(source);
  const m = await mount(h(ModulesProvider, { value: { modules: readOnly, signOut() {} } }, h(CreatorScreen, { source, onBack() {}, onPublished() {} })));
  await go(m, 'curriculum');
  await click(m.q('[data-class="c8"] [data-action="sections"]'));
  await settle();
  assert.ok(window.document.querySelector('[data-dialog="curriculum-sections"]'));
  assert.ok(m.all('[data-section] input').every((x) => x.disabled), 'every box is locked');
  assert.ok(!m.q('[data-action="sections-save"]'), 'nothing to save');
  assert.ok(!m.q('[data-action="sections-reset"]'));
  await m.unmount();
});

test('sections: a refused save says why and keeps the dialog open', async () => {
  const source = withSections({ setSection: failing(TimetableError, 409, 'Grade 8-A cannot drop English: it is taught.') });
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await go(m, 'curriculum');
  await click(m.q('[data-class="c8"] [data-action="sections"]'));
  await settle();
  await click(m.q('[data-cell="s8a:eng"] [data-field="takes"]'));
  await click(m.q('[data-action="sections-save"]'));
  await settle();
  assert.match(m.q('[data-part="sections-error"]').textContent, /cannot drop English/);
  assert.ok(window.document.querySelector('[data-dialog="curriculum-sections"]'), 'still open, with the draft');
  assert.equal(m.q('[data-cell="s8a:eng"] [data-field="takes"]').checked, false);
  await m.unmount();
});
