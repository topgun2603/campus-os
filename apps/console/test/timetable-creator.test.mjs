import test from 'node:test';
import assert from 'node:assert/strict';
import { click, h, mount, settle, type } from './platform-harness.mjs';

/**
 * The timetable creator (S4-WEB-51): the day drawn from a few numbers, the
 * curriculum against the week it has to fit in, who teaches what under their
 * caps, a plan the solver is handed, and a week a person publishes. The source
 * is faked; the API's own tests hold its half.
 */
const { buildDay, specOf, plan, subjectBalance, classTotals } = await import('../dist-test/timetable/creator.js');
const { CreatorScreen } = await import('../dist-test/timetable/CreatorScreen.js');
const { TimetableError } = await import('../dist-test/timetable/timetable.source.js');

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
    { staffId: 'rao', name: 'Rao', subjectIds: ['phy', 'eng'], maxPerWeek: 7 },
    { staffId: 'iyer', name: 'Iyer', subjectIds: ['eng'], maxPerWeek: null },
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

  assert.deepEqual(subjectBalance(sections, cells, teachers, 'phy', 30), { need: 8, supply: 7 });
  assert.equal(classTotals(cells).get('c8'), 9);
});

// ------------------------------------------------------------------ the screen

const PERIODS = [
  { id: 'p1', branchId: 'branch-main', academicYear: '2026-27', ordinal: 1, name: 'Period 1', startsAt: '08:30', endsAt: '09:10', kind: 'teaching' },
  { id: 'p2', branchId: 'branch-main', academicYear: '2026-27', ordinal: 2, name: 'Period 2', startsAt: '09:10', endsAt: '09:50', kind: 'teaching' },
  { id: 'lunch', branchId: 'branch-main', academicYear: '2026-27', ordinal: 3, name: 'Lunch', startsAt: '09:50', endsAt: '10:20', kind: 'break' },
  { id: 'p3', branchId: 'branch-main', academicYear: '2026-27', ordinal: 4, name: 'Period 3', startsAt: '10:20', endsAt: '11:00', kind: 'teaching' },
];

function fakeSource(over = {}) {
  const calls = { setDay: [], setClass: [], setTeacher: [], solve: [], commit: [] };
  const curriculum = {
    classes: [
      { id: 'c8', name: 'Grade 8', sections: 1 },
      { id: 'c9', name: 'Grade 9', sections: 1 },
    ],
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
    items: [
      { staffId: 't-rao', name: 'Meena Rao', designation: 'PGT', category: 'teaching', subjectIds: ['math'], maxPerWeek: 18, maxPerDay: null, maxConsecutive: null, scheduledPerWeek: 0 },
      { staffId: 't-iyer', name: 'Ramesh Iyer', designation: null, category: 'teaching', subjectIds: ['eng'], maxPerWeek: null, maxPerDay: null, maxConsecutive: null, scheduledPerWeek: 0 },
      { staffId: 't-ops', name: 'Office Clerk', designation: 'Accounts', category: 'administration', subjectIds: [], maxPerWeek: null, maxPerDay: null, maxConsecutive: null, scheduledPerWeek: 0 },
    ],
  };
  const source = {
    calls,
    day: async () => PERIODS,
    setDay: async (_scope, rows) => (calls.setDay.push(rows), PERIODS),
    curriculum: async () => curriculum,
    setClass: async (_scope, classId, cells) => (calls.setClass.push({ classId, cells }), curriculum),
    sections: async () => [
      { id: 's8a', classId: 'c8', label: 'Grade 8-A' },
      { id: 's9a', classId: 'c9', label: 'Grade 9-A' },
    ],
    teachers: async () => teachers,
    setTeacher: async (_scope, staffId, caps) => (calls.setTeacher.push({ staffId, caps }), { ...teachers.items[0], ...caps }),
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
      throw new TimetableError(409, 'Period 3 has 12 lessons in it, and a day of 2 teaching periods has no place for it. Move them first, or keep the period.');
    },
  });
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  await click(m.q('[data-action="apply-day"]'));
  await settle();
  assert.match(m.q('[data-part="day-error"]').textContent, /Period 3 has 12 lessons in it/);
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
  assert.deepEqual(source.calls.setClass, [{ classId: 'c8', cells: [{ subjectId: 'eng', periodsPerWeek: 4 }] }]);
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
  const taken = m.q('[data-cell="c9:sci"]');
  assert.equal(taken.tagName, 'INPUT', 'Grade 9 takes it, with no periods yet');
  assert.equal(taken.value, '');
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
  await click(m.q(`${rao} [data-subject="eng"]`));
  await type(m.q(`${rao} [data-field="per-week"]`), '20');
  await type(m.q(`${rao} [data-field="per-day"]`), '5');
  await click(m.q(`${rao} [data-action="save-teacher"]`));
  await settle();
  assert.deepEqual(source.calls.setTeacher, [
    { staffId: 't-rao', caps: { subjectIds: ['math', 'eng'], maxPerWeek: 20, maxPerDay: 5, maxConsecutive: null } },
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
      if (!dropLessons) throw new DayRefused(409, 'Period 5 has 58 lessons in it, and a day of 4 teaching periods has no place for it.', 58);
      return PERIODS;
    },
  });
  const m = await mount(h(CreatorScreen, { source, onBack() {}, onPublished() {} }));
  assert.equal(m.q('[data-action="drop-lessons"]'), null);
  await click(m.q('[data-action="apply-day"]'));
  await settle();
  assert.match(m.q('[data-part="day-error"]').textContent, /Period 5 has 58 lessons/);
  assert.match(m.q('[data-part="drop-lessons"]').textContent, /58 lessons/);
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
