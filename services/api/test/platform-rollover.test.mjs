import test from 'node:test';
import assert from 'node:assert/strict';

/*
 * Rollover (S4-PLT-28): the year a day falls in (April to March, India), and
 * a school's state from how many children sit in next year's sections.
 */
const { academicYearOf, nextYearOf, rolloverFor } = await import('../dist/platform/rollover.js');

test('years: April to March in India; the next one; a century turns', () => {
  assert.equal(academicYearOf(new Date('2026-11-02T00:00:00Z')), '2026-27');
  assert.equal(academicYearOf(new Date('2027-03-31T18:00:00Z')), '2026-27', '11.30 pm on 31 March');
  assert.equal(academicYearOf(new Date('2027-03-31T18:31:00Z')), '2027-28', 'just past midnight on 1 April, India');
  assert.equal(nextYearOf('2026-27'), '2027-28');
  assert.equal(nextYearOf('2099-00'), '2100-01');
});

const row = (over = {}) => ({
  id: 's', name: 'S', classes_now: '10', classes_next: '0', sections_next: '0',
  enrolled: '200', in_next: '0', in_now: '200', unplaced: '0', owing: '0', first_next_class_at: null, ...over,
});

test('states and what blocks each', () => {
  const none = rolloverFor(row({ unplaced: '3', owing: '12' }), '2027-28', '2026-27');
  assert.equal(none.state, 'not_started');
  assert.deepEqual(none.blockers, ['No classes made for 2027-28', '3 children in no section', '12 children owe fees for 2026-27']);
  const shell = rolloverFor(row({ classes_next: '10' }), '2027-28', '2026-27');
  assert.equal(shell.state, 'classes_ready');
  assert.deepEqual(shell.blockers, ['2027-28 has classes but no sections']);
  assert.equal(rolloverFor(row({ classes_next: '10', sections_next: '20', in_next: '120', in_now: '80' }), '2027-28', '2026-27').state, 'in_progress');
  const done = rolloverFor(row({ classes_next: '10', sections_next: '20', in_next: '190', in_now: '10', owing: '4' }), '2027-28', '2026-27');
  assert.equal(done.state, 'done', '95% moved is done');
  assert.deepEqual(done.blockers, [], 'a finished school has nothing holding it');
  assert.equal(rolloverFor(row({ enrolled: '0', in_now: '0' }), '2027-28', '2026-27').state, 'no_students');
});
