import test from 'node:test';
import assert from 'node:assert/strict';

/* The staff import's reading of a spreadsheet's dates (S4-PLT-29): ISO, or the Indian day-first order; never a day that does not exist. */
const { dayFrom } = await import('../dist/staff/staff-import.js');

test('days as a school writes them, and impossible ones refused', () => {
  assert.equal(dayFrom('2020-06-01'), '2020-06-01');
  assert.equal(dayFrom('01/06/2020'), '2020-06-01', 'day first, as in India');
  assert.equal(dayFrom('1-6-2020'), '2020-06-01');
  assert.equal(dayFrom('1.6.2020'), '2020-06-01');
  assert.equal(dayFrom('31/02/2020'), null);
  assert.equal(dayFrom('2020-13-01'), null);
  assert.equal(dayFrom('June 1'), null);
});

/* S4-PLT-34: a refusal for a place that does not exist names the ones that do. */
const { withWhatExists, placesFrom } = await import('../dist/platform/imports.js');

test('places grouped by campus and class; refusals completed with what exists', () => {
  const places = placesFrom([
    { campus_code: 'MAIN', campus_name: 'Saibaba Colony Campus', academic_year: '2026-27', class_name: 'Grade 6', section_name: 'A' },
    { campus_code: 'MAIN', campus_name: 'Saibaba Colony Campus', academic_year: '2026-27', class_name: 'Grade 6', section_name: 'B' },
    { campus_code: 'NORTH', campus_name: 'North Campus', academic_year: '2026-27', class_name: null, section_name: null },
  ]);
  assert.deepEqual(places, {
    academicYear: '2026-27',
    campuses: [
      { code: 'MAIN', name: 'Saibaba Colony Campus', classes: [{ name: 'Grade 6', sections: ['A', 'B'] }] },
      { code: 'NORTH', name: 'North Campus', classes: [] },
    ],
  });
  assert.equal(
    withWhatExists('This school has no campus called "Main Campus".', places),
    'This school has no campus called "Main Campus". This school has: Saibaba Colony Campus (MAIN), North Campus (NORTH).',
  );
  assert.match(withWhatExists('There is no class called "Grade 9" this year.', places), /Classes this year: Grade 6 \(A, B\)\./);
  const empty = placesFrom([{ campus_code: 'MAIN', campus_name: 'Only', academic_year: null, class_name: null, section_name: null }]);
  assert.match(withWhatExists('There is no class called "Grade 6" this year.', empty), /no classes yet: leave Class and Section empty/);
  assert.equal(withWhatExists('LV-1 appears twice in this file.', places), 'LV-1 appears twice in this file.', 'other problems untouched');
});
