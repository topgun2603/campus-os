import test from 'node:test';
import assert from 'node:assert/strict';

/* Message usage (S4-PLT-30): an allowance prorated to the range, and only what is beyond it is overage. */
const { prorate, overageOf } = await import('../dist/platform/messages.js');

test('a monthly allowance for a range of days; unlimited stays unlimited', () => {
  assert.equal(prorate(3000, 30), 3000);
  assert.equal(prorate(3000, 2), 200);
  assert.equal(prorate(1000, 7), 233, 'rounded down: a school is never charged for a part-message');
  assert.equal(prorate(null, 30), null);
});

test('overage is only what is beyond the allowance', () => {
  assert.equal(overageOf(250, 200), 50);
  assert.equal(overageOf(150, 200), 0);
  assert.equal(overageOf(10_000, null), 0, 'no allowance, no overage');
  assert.equal(overageOf(1, 0), 1, 'a zero allowance charges every message');
});
