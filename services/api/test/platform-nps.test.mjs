import test from 'node:test';
import assert from 'node:assert/strict';

/*
 * NPS (S4-PLT-41): the quarter is India's calendar quarter; promoters 9-10,
 * detractors 0-6, NPS their difference in percent; the overview ranks the
 * lowest school first and lists detractors to call.
 */
const { quarterOf, npsOf, overviewOf } = await import('../dist/platform/nps.js');

test('the quarter turns at midnight in India', () => {
  assert.equal(quarterOf(new Date('2026-09-30T18:00:00Z')), '2026-Q3');
  assert.equal(quarterOf(new Date('2026-09-30T19:00:00Z')), '2026-Q4', 'already 1 October in India');
  assert.equal(quarterOf(new Date('2027-01-01T00:00:00Z')), '2027-Q1');
});

test('NPS: promoters less detractors over all, in percent; nothing is null, not zero', () => {
  assert.deepEqual(npsOf([10, 9, 8, 7, 6, 0]), { nps: 0, promoters: 2, passives: 2, detractors: 2 });
  assert.equal(npsOf([10, 10, 10, 3]).nps, 50);
  assert.equal(npsOf([]).nps, null);
});

test('the overview: per audience, by quarter, lowest school first, detractors and comments newest first', () => {
  const row = ({ school, day, ...over }) => ({
    id: over.id,
    tenant_id: school ?? 's-1',
    school: school === 's-2' ? 'Sunrise' : 'Lotus',
    audience: 'parent',
    quarter: '2026-Q4',
    score: 9,
    comment: '',
    contact_name: null,
    contact_phone: null,
    created_at: new Date(`2026-11-0${day ?? 1}T05:00:00Z`),
    ...over,
  });
  const rows = [
    row({ id: 'a', score: 10, audience: 'staff', day: 1 }),
    row({ id: 'b', score: 3, comment: 'The app is slow', contact_name: 'Meena', contact_phone: '+9198', day: 2 }),
    row({ id: 'c', school: 's-2', score: 2, day: 3 }),
    row({ id: 'd', score: 9, quarter: '2026-Q3', day: 1 }),
  ];
  const o = overviewOf(rows, new Date('2026-01-01T00:00:00Z'));
  assert.deepEqual(o.all, { nps: 0, promoters: 2, passives: 0, detractors: 2, responses: 4 });
  assert.equal(o.staff.nps, 100);
  assert.equal(o.parents.responses, 3);
  assert.deepEqual(o.trend.map((q) => [q.quarter, q.responses]), [['2026-Q3', 1], ['2026-Q4', 3]]);
  assert.deepEqual(o.schools.map((s) => s.schoolName), ['Sunrise', 'Lotus'], 'lowest first');
  assert.deepEqual(o.detractors.map((d) => d.id), ['c', 'b'], 'newest first');
  assert.equal(o.detractors[1].contactName, 'Meena');
  assert.deepEqual(o.comments.map((c) => c.comment), ['The app is slow']);
  assert.ok(!('user_id' in o.detractors[0]) && !('userId' in o.detractors[0]));
});
