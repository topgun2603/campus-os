import test from 'node:test';
import assert from 'node:assert/strict';
import { click, failing, h, mount, settle, type } from './platform-harness.mjs';

/**
 * Overdue follow-up (S4-PLT-32): totals and each school's state; the policy
 * saved, refused when suspension would not come after a reminder; a reminder,
 * a snooze that says why, and suspension offered only when proposed and sent
 * only with a reason.
 */
const { OverdueScreen, OverdueError } = await import('../dist-test/platform/OverdueScreen.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const school = (id, name, state, over = {}) => ({
  schoolId: id, schoolName: name, schoolStatus: 'active', invoices: 2, invoiceNumbers: ['PI-2026-0001', 'PI-2026-0002'],
  overduePaise: 4_000_000, daysOverdue: 12, state, lastReminder: null, lastEvent: null, ...over,
});
const board = (items) => ({
  policy: { remindAfterDays: 3, remindEveryDays: 7, suspendAfterDays: 45, autoRemind: false, updatedBy: null },
  overduePaise: 8_000_000,
  remindDue: 1,
  proposed: 1,
  items: items ?? [
    school('late', 'Sunrise', 'propose_suspension', { daysOverdue: 50, lastReminder: { kind: 'reminded', note: '', automatic: true, by: 'Platform billing (automatic)', at: '2026-10-28T05:00:00.000Z', snoozeUntil: null } }),
    school('due', 'Lotus Valley', 'remind_due'),
  ],
});

function fake(over = {}) {
  const calls = { policy: [], remind: [], snooze: [], suspend: [] };
  return {
    calls,
    source: {
      board: async () => (over.board ? over.board() : board()),
      setPolicy: async (body) => (calls.policy.push(body), { ...board(), policy: { ...body, updatedBy: 'Ops' } }),
      remind: async (id, message) => (calls.remind.push([id, message]), board()),
      snooze: async (id, days, note) => (calls.snooze.push([id, days, note]), board()),
      suspend: async (id, reason) => {
        calls.suspend.push([id, reason]);
        if (over.suspend) return over.suspend();
        return board();
      },
    },
  };
}

test('ready: totals, each school with its debt, lateness and state; suspension offered only where proposed', async () => {
  const m = await mount(h(OverdueScreen, { source: fake().source }));
  assert.match(m.q('[data-total="owed"]').textContent, /₹80,000/);
  const late = m.q('[data-school="late"]');
  assert.match(late.querySelector('[data-part="owed"]').textContent, /₹40,000.*2 invoices/);
  assert.match(late.querySelector('[data-part="late"]').textContent, /50 days overdue.*Reminded .*\(automatic\)/);
  assert.match(late.querySelector('[data-part="state"]').textContent, /Proposed for suspension/);
  assert.ok(late.querySelector('[data-part="open-suspend"]'));
  assert.equal(m.q('[data-school="due"] [data-part="open-suspend"]'), null, 'not yet far enough behind');
  await m.unmount();
});

test('the policy: refused when suspension does not follow a reminder; saved otherwise', async () => {
  const { source, calls } = fake();
  const m = await mount(h(OverdueScreen, { source }));
  await type(m.q('[data-field="suspend-after"]'), '2');
  await click(m.q('[data-part="save-policy"]'));
  assert.match(m.q('[data-part="policy-refused"]').textContent, /after the first reminder/);
  assert.equal(calls.policy.length, 0);
  await type(m.q('[data-field="suspend-after"]'), '60');
  await click(m.q('[data-part="save-policy"]'));
  await settle();
  assert.deepEqual(calls.policy, [{ remindAfterDays: 3, remindEveryDays: 7, suspendAfterDays: 60, autoRemind: false }]);
  assert.match(m.q('[data-part="policy"]').textContent, /Last set by Ops/);
  await m.unmount();
});

test('remind, snooze with a reason, and suspend with a reason', async () => {
  const { source, calls } = fake();
  const m = await mount(h(OverdueScreen, { source }));
  await click(m.q('[data-school="due"] [data-part="open-remind"]'));
  assert.equal(m.container.querySelector('[data-form="remind"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="remind"]'), 'it is in a dialog');
  await click(m.q('[data-school="due"] [data-part="send-remind"]'));
  await settle();
  assert.deepEqual(calls.remind, [['due', '']]);

  await click(m.q('[data-school="due"] [data-part="open-snooze"]'));
  await click(m.q('[data-school="due"] [data-part="save-snooze"]'));
  assert.match(m.q('[data-school="due"] [data-part="refused"]').textContent, /Say why/);
  await type(m.q('[data-school="due"] [data-field="note"]'), 'Cheque on the 15th');
  await click(m.q('[data-school="due"] [data-part="save-snooze"]'));
  await settle();
  assert.deepEqual(calls.snooze, [['due', 7, 'Cheque on the 15th']]);

  await click(m.q('[data-school="late"] [data-part="open-suspend"]'));
  assert.match(m.q('[data-part="suspend-form"][data-school="late"]').textContent, /Sunrise loses access.*data is kept/);
  await click(m.q('[data-school="late"] [data-part="confirm-suspend"]'));
  assert.match(m.q('[data-school="late"] [data-part="refused"]').textContent, /reason/);
  assert.equal(calls.suspend.length, 0);
  await type(m.q('[data-school="late"] [data-field="reason"]'), 'Unpaid for fifty days after three reminders');
  await click(m.q('[data-school="late"] [data-part="confirm-suspend"]'));
  await settle();
  assert.deepEqual(calls.suspend, [['late', 'Unpaid for fifty days after three reminders']]);
  await m.unmount();
});

test('a server refusal is said; nothing owed; and the states', async () => {
  const { source } = fake({ suspend: failing(OverdueError, 409, 'Sunrise is not yet 45 days overdue, or is snoozed.') });
  const m = await mount(h(OverdueScreen, { source }));
  await click(m.q('[data-school="late"] [data-part="open-suspend"]'));
  await type(m.q('[data-school="late"] [data-field="reason"]'), 'Unpaid for fifty days after three reminders');
  await click(m.q('[data-school="late"] [data-part="confirm-suspend"]'));
  await settle();
  assert.match(m.q('[data-school="late"] [data-part="refused"]').textContent, /not yet 45 days/);
  await m.unmount();

  const none = await mount(h(OverdueScreen, { source: fake({ board: () => board([]) }).source }));
  assert.match(none.q('[data-part="none-owed"]').textContent, /No school owes/);
  assert.ok(none.q('[data-part="policy"]'), 'the policy is still there to set');
  await none.unmount();
  const loading = await mount(h(OverdueScreen, { source: { ...fake().source, board: () => new Promise(() => {}) } }));
  assert.ok(loading.q('[data-skeleton="overdue"]'));
  await loading.unmount();
  const denied = await mount(h(OverdueScreen, { source: { ...fake().source, board: failing(OverdueError, 403) } }));
  assert.match(denied.container.textContent, /platform tenants/);
  await denied.unmount();
  const offline = await mount(h(OverdueScreen, { source: { ...fake().source, board: failing(OverdueError, 0) } }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
});

test('Hindi has every key', () => {
  const en = stringsFor('en').overdue;
  const hi = stringsFor('hi').overdue;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  for (const key of Object.keys(en.states)) assert.notEqual(hi.states[key], en.states[key]);
});
