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
