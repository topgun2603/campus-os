import test from 'node:test';
import assert from 'node:assert/strict';

/*
 * Support response times (S4-PLT-33): medians and the share on target, each
 * against its own priority's target; open tickets past a target now; and the
 * schools' ratings.
 */
const { summarise, breachesOf, percentile, DEFAULT_TARGETS } = await import('../dist/platform/support-times.js');

const t0 = new Date('2026-11-01T04:00:00Z');
const plus = (min) => new Date(t0.getTime() + min * 60_000);
const ticket = (over = {}) => ({
  ticket_id: 't', tenant_id: 's', school: 'Greenwood', number: 1, subject: 'Fees', priority: 'normal', category: 'billing', status: 'closed',
  assigned_to_label: 'Priya', created_at: t0, first_reply_at: plus(60), closed_at: plus(600), rating: null, ...over,
});

test('percentiles pick a real value; none of nothing', () => {
  assert.equal(percentile([5, 1, 3], 50), 3);
  assert.equal(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 90), 90);
  assert.equal(percentile([], 50), null);
});

test('times and targets: each ticket against its own priority', () => {
  const s = summarise(
    [
      ticket({ priority: 'urgent', first_reply_at: plus(90), closed_at: plus(1000), rating: 5 }), // reply on target (120), resolve on (1440)
      ticket({ priority: 'urgent', first_reply_at: plus(200), closed_at: plus(2000), rating: 2, assigned_to_label: 'Arjun' }), // both late
      ticket({ priority: 'low', first_reply_at: plus(1000), closed_at: null, status: 'in_progress', rating: null }), // reply on target (1440)
      ticket({ first_reply_at: null, closed_at: null, status: 'open', assigned_to_label: null }),
    ],
    DEFAULT_TARGETS,
  );
  assert.equal(s.tickets, 4);
  assert.equal(s.answered, 3);
  assert.equal(s.resolved, 2);
  assert.equal(s.medianFirstReplyMinutes, 200);
  assert.equal(Math.round(s.firstReplyOnTarget * 100), 67);
  assert.equal(s.resolveOnTarget, 0.5);
  assert.equal(s.averageRating, 3.5);
  assert.deepEqual(s.ratingCounts, [0, 1, 0, 0, 1]);
  assert.deepEqual(s.operators.map((o) => [o.operator, o.tickets]), [['Priya', 2], ['Arjun', 1], ['Unassigned', 1]]);
});

test('breaches now: no reply past target first, then unresolved; closed never; worst and most urgent first', () => {
  const now = plus(3000);
  const b = breachesOf(
    [
      ticket({ ticket_id: 'a', status: 'open', first_reply_at: null, closed_at: null }), // normal: 3000 - 480 over
      ticket({ ticket_id: 'b', priority: 'urgent', status: 'in_progress', first_reply_at: plus(30), closed_at: null }), // urgent unresolved: 3000 - 1440
      ticket({ ticket_id: 'c', priority: 'low', status: 'open', first_reply_at: null, closed_at: null }), // low: 3000 - 1440
      ticket({ ticket_id: 'd' }), // closed
      ticket({ ticket_id: 'e', priority: 'low', status: 'in_progress', first_reply_at: plus(10), closed_at: null }), // within 10080
    ],
    DEFAULT_TARGETS,
    now,
  );
  assert.deepEqual(b.map((x) => [x.ticketId, x.breach, x.minutesOver]), [
    ['b', 'not_resolved', 1560],
    ['a', 'no_reply', 2520],
    ['c', 'no_reply', 1560],
  ]);
});
