import test from 'node:test';
import assert from 'node:assert/strict';

/*
 * Board templates (S4-PLT-38): every built-in template is sound; a template
 * with a duplicate, a dangling subject or a gap in its bands is refused; the
 * plan adds only what a campus lacks and keeps the rest; terms are applied.
 */
const { DEFAULT_TEMPLATES, templateProblem, planFor, nationalHolidays, academicYearNow } = await import('../dist/platform/templates.js');

test('every built-in template is sound', () => {
  for (const [board, t] of Object.entries(DEFAULT_TEMPLATES)) assert.equal(templateProblem(t), null, board);
  assert.equal(DEFAULT_TEMPLATES.cbse.grading.bands[0].label, 'A1');
  assert.deepEqual(DEFAULT_TEMPLATES.cbse.classes.map((c) => c.name).slice(0, 3), ['LKG', 'UKG', 'Class 1']);
});

test('a broken template says what is wrong', () => {
  const t = structuredClone(DEFAULT_TEMPLATES.other);
  assert.match(templateProblem({ ...t, subjects: [...t.subjects, { code: 'ENG', name: 'Again' }] }), /Two subjects are coded ENG/);
  assert.match(templateProblem({ ...t, classes: [{ name: 'Class 1', ordinal: 1, subjects: ['LATIN'] }] }), /takes LATIN/);
  assert.match(templateProblem({ ...t, classes: [{ name: 'A', ordinal: 1, subjects: [] }, { name: 'B', ordinal: 1, subjects: [] }] }), /share position 1/);
  const gap = t.grading.bands.filter((b) => b.label !== 'C');
  assert.match(templateProblem({ ...t, grading: { name: 'X', bands: gap } }), /gap/);
  assert.match(templateProblem({ ...t, subjects: [{ code: 'math', name: 'Maths' }] }), /not a code/);
});

test('national holidays fall in the academic year; the year turns in April, in India', () => {
  assert.deepEqual(nationalHolidays('2026-27').map((h) => h.date), ['2026-08-15', '2026-10-02', '2027-01-26']);
  assert.equal(academicYearNow(new Date('2026-03-31T17:00:00Z')), '2025-26');
  assert.equal(academicYearNow(new Date('2026-03-31T19:00:00Z')), '2026-27', 'already 1 April in India');
});

test('the plan adds what a campus lacks, keeps what every campus has, and leaves terms out', () => {
  const t = {
    subjects: [{ code: 'ENG', name: 'English' }, { code: 'MATH', name: 'Maths' }],
    classes: [{ name: 'Class 1', ordinal: 1, subjects: ['ENG', 'MATH'] }, { name: 'Class 2', ordinal: 2, subjects: ['ENG'] }],
    grading: { name: 'Five', bands: DEFAULT_TEMPLATES.other.grading.bands },
    terms: ['Term 1', 'Term 2'],
  };
  const holidays = [{ date: '2027-01-26', title: 'Republic Day' }, { date: '2026-08-15', title: 'Independence Day' }];
  const campus = (over = {}) => ({ id: 'b', classes: new Set(), subjects: new Set(), links: new Set(), closedDays: new Set(), sectioned: new Set(), terms: new Set(), ...over });
  const input = { schoolId: 's', board: 'other', stateCode: null, academicYear: '2026-27' };

  const blank = planFor(input, t, holidays, { campuses: [campus()], hasSchoolWideScale: false });
  assert.deepEqual(blank.classes, { add: ['Class 1', 'Class 2'], kept: [] });
  assert.equal(blank.links, 3);
  assert.equal(blank.grading, 'add');
  assert.deepEqual(blank.holidaysToAdd.map((h) => h.date), ['2026-08-15', '2027-01-26'], 'earliest first');
  assert.deepEqual(blank.terms, { add: ['Term 1', 'Term 2'], kept: [] });
  assert.equal(blank.sectionsToAdd, 2, 'a section A per class');
  assert.deepEqual(blank.termsNotApplied, [], 'terms are applied now');
  assert.equal(blank.applied, false);

  const main = campus({ classes: new Set(['Class 1', 'Class 2']), subjects: new Set(['ENG', 'MATH']), links: new Set(['Class 1|ENG', 'Class 1|MATH', 'Class 2|ENG']), closedDays: new Set(['2026-08-15']), sectioned: new Set(['Class 1', 'Class 2']), terms: new Set(['Term 1', 'Term 2']) });
  const half = planFor(input, t, holidays, { campuses: [main, campus({ classes: new Set(['Class 1']) })], hasSchoolWideScale: true });
  assert.deepEqual(half.classes, { add: ['Class 2'], kept: ['Class 1'] }, 'Class 2 is missing on the second campus');
  assert.equal(half.links, 3, 'only the second campus lacks links');
  assert.equal(half.grading, 'kept');
  assert.deepEqual(half.holidaysKept, []);

  const done = planFor(input, t, holidays, { campuses: [main], hasSchoolWideScale: true });
  assert.deepEqual(done.classes.add, []);
  assert.equal(done.links, 0);
  assert.equal(done.sectionsToAdd, 0);
  assert.deepEqual(done.terms, { add: [], kept: ['Term 1', 'Term 2'] });
  assert.deepEqual(done.holidaysKept.map((h) => h.title), ['Independence Day']);
});
