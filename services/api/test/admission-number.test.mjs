import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * The admission number pattern rules (S4-API-141, S4-API-142), without a
 * school: which shape a number has, and what follows a school's numbers.
 */
const { readShape, following } = await import('../dist/admissions/admission-number.js');

const next = (latest, taken, year = '2026') => following(readShape(latest), year, taken);

test('a plain serial continues past the highest, at the same width', () => {
  assert.deepEqual(readShape('ADM-0156'), { kind: 'serial', prefix: 'ADM-', width: 4 });
  assert.equal(next('ADM-0156', ['ADM-0156', 'ADM-0101', 'ADM-0160', 'OTHER-9999']), 'ADM-0161');
  assert.equal(next('GPS/1187', ['GPS/1187']), 'GPS/1188');
  assert.equal(next('5523', ['5523', '17']), '5524');
  assert.equal(next('ADM-9', ['ADM-9']), 'ADM-10');
});

test('a year run into the serial: this year, and the serial runs on across years', () => {
  // KR School: KR + year admitted + a serial that never repeats.
  assert.deepEqual(readShape('KR20211505'), { kind: 'year', prefix: 'KR', separator: '', width: 4 });
  const kr = ['KR20101297', 'KR20211505', 'KR20230001', 'KR20231471', 'KR20101504'];
  assert.equal(next('KR20211505', kr), 'KR20261506');
});

test('a year with a separator, restarting each year, starts this year again', () => {
  // 0001 and 0002 under two years: the series restarts every year.
  const taken = ['ADM-2025-0001', 'ADM-2025-0002', 'ADM-2025-0003', 'ADM-2026-0001', 'ADM-2026-0002'];
  assert.equal(next('ADM-2026-0002', taken), 'ADM-2026-0003');
  // On the first admission of a new year, back to one.
  assert.equal(next('ADM-2026-0002', taken, '2027'), 'ADM-2027-0001');
});

test('a year with a separator that never repeats a serial runs on', () => {
  const taken = ['GW/2024/117', 'GW/2023/120', 'GW/2022/045'];
  assert.equal(next('GW/2024/117', taken), 'GW/2026/121');
});

test('numbers that only look like a year are a plain serial', () => {
  // A four-digit serial that happens to be 2015, and short tails run on.
  assert.deepEqual(readShape('ADM-2015'), { kind: 'serial', prefix: 'ADM-', width: 4 });
  assert.equal(readShape('ADM-20150').kind, 'serial');
  assert.equal(readShape('200123').kind, 'serial');
  assert.equal(next('ADM-2015', ['ADM-2015', 'ADM-2014']), 'ADM-2016');
});

test('a number that does not end in digits has no shape to continue', () => {
  assert.equal(readShape('LEGACY-A'), null);
  assert.equal(readShape(''), null);
});
