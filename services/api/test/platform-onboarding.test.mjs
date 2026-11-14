import test from 'node:test';
import assert from 'node:assert/strict';

/*
 * The onboarding checklist (S4-PLT-26): a step is done by evidence, dated by
 * its first row, and a school is stuck when its next step has waited more
 * than seven days since the last one moved.
 */
const { onboardingFor, board } = await import('../dist/platform/onboarding.js');

const day = (d) => new Date(Date.UTC(2026, 9, d));
const row = (over = {}) => ({
  id: 's-1', name: 'Lotus', status: 'active', opened_at: day(1), is_sandbox: false, has_profile: true,
  classes: 8, sections: 12, first_class_at: day(2),
  students: 100, first_student_at: day(3),
  staff: 10, first_staff_at: day(4),
  fee_structures: 0, first_fee_at: null, fee_drafts: 0,
  students_linked: 0, first_link_at: null,
  parents: 0, parents_signed_in: 0, first_sign_in_at: null,
  ...over,
});

test('stuck at fees: the wait is counted from the last step that moved, not from opening', () => {
  const s = onboardingFor(row(), day(20));
  assert.equal(s.done, 4);
  assert.equal(s.nextStep, 'fees');
  assert.equal(s.waitingSince, day(4).toISOString());
  assert.equal(s.daysWaiting, 16);
  assert.equal(s.stuck, true);
  assert.equal(s.daysSinceOpened, 19);
});

test('parents: half linked and half signed in is done; less is progress, said as a share', () => {
  const s = onboardingFor(row({ fee_structures: 1, first_fee_at: day(5), students_linked: 49, first_link_at: day(6), parents: 40, parents_signed_in: 30, first_sign_in_at: day(7) }), day(9));
  const linked = s.steps.find((x) => x.key === 'parents_linked');
  assert.equal(linked.done, false);
  assert.equal(linked.progress, 0.49);
  assert.match(linked.detail, /49 of 100 children .*49%/);
  assert.equal(s.steps.find((x) => x.key === 'parents_active').done, true);
  assert.equal(s.stuck, false, 'moved two days ago');
});

test('live when every step is done; a brand-new school is not stuck', () => {
  const live = onboardingFor(row({ fee_structures: 1, first_fee_at: day(5), students_linked: 80, first_link_at: day(6), parents: 70, parents_signed_in: 50, first_sign_in_at: day(9) }), day(30));
  assert.equal(live.live, true);
  assert.equal(live.stuck, false);
  assert.equal(live.nextStep, null);
  const fresh = onboardingFor(row({ opened_at: day(28), has_profile: false, classes: 0, sections: 0, first_class_at: null, students: 0, first_student_at: null, staff: 0, first_staff_at: null }), day(30));
  assert.equal(fresh.done, 0);
  assert.equal(fresh.stuck, false);
  assert.match(fresh.steps.find((x) => x.key === 'parents_linked').detail, /No children yet/);
});

test('the board: stuck first, longest waiting first; then setting up; then live; and the median days to live', () => {
  const now = day(30);
  const b = board(
    [
      row({ id: 'live', name: 'Live', fee_structures: 1, first_fee_at: day(5), students_linked: 80, first_link_at: day(6), parents: 70, parents_signed_in: 50, first_sign_in_at: day(9) }),
      row({ id: 'new', name: 'New', opened_at: day(28), first_class_at: day(28), first_student_at: day(29), first_staff_at: day(29) }),
      row({ id: 'long', name: 'Long' }),
      row({ id: 'short', name: 'Short', first_staff_at: day(15) }),
    ],
    now,
  );
  assert.deepEqual(b.items.map((s) => s.id), ['long', 'short', 'new', 'live']);
  assert.deepEqual(b.summary, { schools: 4, live: 1, settingUp: 1, stuck: 2, medianDaysToLive: 8 });
});

test('opened last night is a day ago, in India', () => {
  const s = onboardingFor(row({ opened_at: new Date('2026-11-01T15:00:00Z') }), new Date('2026-11-02T03:00:00Z'));
  assert.equal(s.daysSinceOpened, 1);
});

test('fees: drafts are not done, and the board says they are one press from it (S4-PLT-72)', () => {
  const step = (over) => onboardingFor(row(over), day(9)).steps.find((x) => x.key === 'fees');
  const drafted = step({ fee_drafts: 14 });
  assert.equal(drafted.done, false);
  assert.equal(drafted.detail, '14 fee structures drafted, none in force yet.');
  assert.equal(step({ fee_drafts: 1 }).detail, '1 fee structure drafted, none in force yet.');
  assert.equal(step({}).detail, 'No fee structure yet.');
  const inForce = step({ fee_structures: 1, first_fee_at: day(5), fee_drafts: 13 });
  assert.equal(inForce.done, true);
  assert.equal(inForce.detail, '1 fee structure in force.');
  assert.doesNotMatch(drafted.detail + inForce.detail, /publish/i);
});
