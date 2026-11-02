import test from 'node:test';
import assert from 'node:assert/strict';

/*
 * Renewals (S4-PLT-27): a yearly plan renews on the anniversary of the first
 * plan; risk is high for an overdue invoice or adoption at risk, medium for
 * adoption to watch or no data, and a trial that ended with no plan is high.
 */
const { nextAnniversary, riskOf } = await import('../dist/platform/renewals.js');

test('the next anniversary on or after today, never the start itself', () => {
  assert.equal(nextAnniversary('2025-11-15', '2026-11-02'), '2026-11-15');
  assert.equal(nextAnniversary('2025-11-02', '2026-11-02'), '2026-11-02', 'due today');
  assert.equal(nextAnniversary('2025-10-01', '2026-11-02'), '2027-10-01');
  assert.equal(nextAnniversary('2026-11-01', '2026-11-02'), '2027-11-01', 'a plan that began yesterday renews next year');
  assert.equal(nextAnniversary('2024-02-29', '2026-01-10'), '2026-02-28', 'a leap day falls to the 28th');
});

test('risk: overdue or at risk is high; watch or no data is medium; healthy is low', () => {
  const base = { band: 'healthy', overdue: 0, kind: 'renewal', daysUntil: 20, hasPlanNext: true };
  assert.deepEqual(riskOf(base), { risk: 'low', reasons: [] });
  assert.equal(riskOf({ ...base, band: 'watch' }).risk, 'medium');
  assert.equal(riskOf({ ...base, band: 'no_data' }).risk, 'medium');
  const both = riskOf({ ...base, band: 'watch', overdue: 2 });
  assert.equal(both.risk, 'high', 'a medium never lowers a high');
  assert.deepEqual(both.reasons, ['2 invoice(s) overdue', 'Adoption needs watching']);
  assert.equal(riskOf({ ...base, band: 'at_risk' }).risk, 'high');
});

test('a trial: no plan chosen is medium before it ends and high after', () => {
  const trial = { band: 'healthy', overdue: 0, kind: 'trial_end', hasPlanNext: false };
  assert.equal(riskOf({ ...trial, daysUntil: 10 }).risk, 'medium');
  assert.deepEqual(riskOf({ ...trial, daysUntil: -3 }), { risk: 'high', reasons: ['Trial ended without a plan'] });
  assert.equal(riskOf({ ...trial, daysUntil: 10, hasPlanNext: true }).risk, 'low');
});
