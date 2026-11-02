import test from 'node:test';
import assert from 'node:assert/strict';

/*
 * The sales pipeline (S4-PLT-37): conversion counts a lead at every stage it
 * reached or passed; time in a stage is the closed intervals only; win rate
 * is won over closed; an open lead with no next step or a past one is stale.
 */
const { figures, isStale } = await import('../dist/platform/sales.js');

const at = (day) => new Date(`2026-10-${String(day).padStart(2, '0')}T06:00:00Z`);

test('conversion: a lead counts at every stage up to the furthest it reached', () => {
  const leads = [
    { id: 'a', stage: 'won' },
    { id: 'b', stage: 'lost' },
    { id: 'c', stage: 'enquiry' },
    { id: 'd', stage: 'trial' },
  ];
  const moves = [
    { leadId: 'a', to: 'enquiry', at: at(1) },
    { leadId: 'a', to: 'demo_booked', at: at(3) },
    { leadId: 'a', to: 'demo_done', at: at(5) },
    { leadId: 'a', to: 'trial', at: at(6) },
    { leadId: 'a', to: 'won', at: at(20) },
    { leadId: 'b', to: 'enquiry', at: at(1) },
    { leadId: 'b', to: 'demo_booked', at: at(2) },
    { leadId: 'b', to: 'lost', at: at(9) },
    { leadId: 'c', to: 'enquiry', at: at(4) },
    // Moved straight to trial: it was demoed somewhere nobody logged.
    { leadId: 'd', to: 'enquiry', at: at(2) },
    { leadId: 'd', to: 'trial', at: at(4) },
  ];
  const f = figures(leads, moves);
  assert.deepEqual(
    f.conversion.map((c) => [c.stage, c.reached]),
    [
      ['enquiry', 4],
      ['demo_booked', 3],
      ['demo_done', 2],
      ['trial', 2],
      ['won', 1],
    ],
  );
  assert.equal(f.conversion[4].rate, 0.25);
  assert.equal(f.winRate, 0.5, 'one won, one lost');
});

test('time in stage: closed intervals only, median of whole days', () => {
  const leads = [
    { id: 'a', stage: 'demo_booked' },
    { id: 'b', stage: 'demo_booked' },
    { id: 'c', stage: 'demo_done' },
  ];
  const moves = [
    { leadId: 'a', to: 'enquiry', at: at(1) },
    { leadId: 'a', to: 'demo_booked', at: at(3) },
    { leadId: 'b', to: 'enquiry', at: at(1) },
    { leadId: 'b', to: 'demo_booked', at: at(11) },
    { leadId: 'c', to: 'enquiry', at: at(1) },
    { leadId: 'c', to: 'demo_booked', at: at(5) },
    { leadId: 'c', to: 'demo_done', at: at(8) },
  ];
  const f = figures(leads, moves);
  const of = (s) => f.timeInStage.find((x) => x.stage === s);
  assert.deepEqual(of('enquiry'), { stage: 'enquiry', medianDays: 4, samples: 3 }, '2, 10 and 4 days: median 4');
  assert.deepEqual(of('demo_booked'), { stage: 'demo_booked', medianDays: 3, samples: 1 }, 'a and b are still sitting there');
  assert.equal(of('trial').medianDays, null);
  assert.equal(f.winRate, null, 'nothing closed yet');
  assert.ok(!f.timeInStage.some((x) => x.stage === 'won' || x.stage === 'lost'), 'closed stages have no time');
});

test('no leads: rates are zero, never a division by nothing', () => {
  const f = figures([], []);
  assert.ok(f.conversion.every((c) => c.reached === 0 && c.rate === 0));
  assert.equal(f.winRate, null);
});

test('stale: an open lead with no next step or a past one; closed leads never', () => {
  assert.equal(isStale('enquiry', null, '2026-11-02'), true);
  assert.equal(isStale('demo_booked', '2026-11-01', '2026-11-02'), true);
  assert.equal(isStale('demo_booked', '2026-11-02', '2026-11-02'), false, 'due today is not late');
  assert.equal(isStale('won', null, '2026-11-02'), false);
  assert.equal(isStale('lost', '2026-01-01', '2026-11-02'), false);
});
