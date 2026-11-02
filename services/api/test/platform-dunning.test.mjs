import test from 'node:test';
import assert from 'node:assert/strict';

/*
 * Overdue follow-up (S4-PLT-32): where a school stands from how late it is,
 * what was last done and the policy. Suspension is only ever proposed.
 */
const { stateOf } = await import('../dist/platform/dunning.js');

const policy = { remind_after_days: 3, remind_every_days: 7, suspend_after_days: 45 };
const now = new Date('2026-11-02T06:00:00Z');
const daysAgo = (n) => new Date(now.getTime() - n * 86_400_000);
const at = (over) => stateOf({ daysOverdue: 10, schoolStatus: 'active', lastReminderAt: null, snoozedUntil: null, policy, now, ...over });

test('grace, then a reminder due, then reminded until the interval passes', () => {
  assert.equal(at({ daysOverdue: 2 }), 'grace');
  assert.equal(at({ daysOverdue: 3 }), 'remind_due');
  assert.equal(at({ lastReminderAt: daysAgo(2) }), 'reminded');
  assert.equal(at({ lastReminderAt: daysAgo(7) }), 'remind_due', 'again after seven days');
});

test('proposed for suspension at the policy day; snoozed holds it; suspended is said', () => {
  assert.equal(at({ daysOverdue: 45, lastReminderAt: daysAgo(1) }), 'propose_suspension');
  assert.equal(at({ daysOverdue: 60, snoozedUntil: daysAgo(-3) }), 'snoozed', 'a promise to pay holds even a proposal');
  assert.equal(at({ daysOverdue: 60, snoozedUntil: daysAgo(1) }), 'propose_suspension', 'an expired snooze does not');
  assert.equal(at({ daysOverdue: 60, schoolStatus: 'suspended' }), 'suspended');
});
