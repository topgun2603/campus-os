import test from 'node:test';
import assert from 'node:assert/strict';
import { shortfalls, strongest, why } from '../dist/people/escalation.js';

/**
 * Never above the giver's own (S4-API-63), as a pure rule: a role may be given
 * only when every module level it carries is at most the giver's own.
 */

const giver = strongest([
  { module: 'attendance', level: 'W' },
  { module: 'student_records', level: 'R' },
  // Two roles on one module: the stronger counts.
  { module: 'student_records', level: 'A' },
  { module: 'roles_audit', level: 'W' },
]);

test('the strongest level per module counts, across roles', () => {
  assert.equal(giver.get('student_records'), 'A');
  assert.equal(giver.get('attendance'), 'W');
});

test('a role at or below every one of the giver’s levels may be given', () => {
  assert.deepEqual(
    shortfalls(giver, [
      { module: 'attendance', level: 'W' },
      { module: 'student_records', level: 'R' },
    ]),
    [],
  );
});

test('A covers W covers R', () => {
  assert.deepEqual(shortfalls(giver, [{ module: 'student_records', level: 'W' }]), []);
  assert.deepEqual(shortfalls(giver, [{ module: 'attendance', level: 'R' }]), []);
});

test('one level above the giver’s own on one module is refused, and says which', () => {
  const missing = shortfalls(giver, [
    { module: 'attendance', level: 'A' },
    { module: 'student_records', level: 'R' },
  ]);
  assert.deepEqual(missing, [{ module: 'attendance', gives: 'A', holds: 'W' }]);
  assert.equal(why(missing), 'It gives approve on attendance; you hold write.');
});

test('a module the giver holds nothing on is refused', () => {
  const missing = shortfalls(giver, [{ module: 'fee_payments', level: 'R' }]);
  assert.deepEqual(missing, [{ module: 'fee_payments', gives: 'R', holds: null }]);
  assert.equal(why(missing), 'It gives read on fee_payments; you hold nothing.');
});

test('several shortfalls are counted in the sentence', () => {
  const missing = shortfalls(giver, [
    { module: 'fee_payments', level: 'R' },
    { module: 'transport', level: 'W' },
  ]);
  assert.equal(missing.length, 2);
  assert.match(why(missing), /and 1 more module/);
});

test('a role with no permissions at all may be given by anybody', () => {
  assert.deepEqual(shortfalls(new Map(), []), []);
  assert.equal(why([]), null);
});

test('a level nobody defined can never be given', () => {
  // Fails closed: an unknown value is treated as above everybody's.
  assert.equal(shortfalls(giver, [{ module: 'attendance', level: 'N' }]).length, 1);
  assert.equal(shortfalls(strongest([{ module: 'x', level: 'Z' }]), [{ module: 'x', level: 'R' }]).length, 1);
});
