import test from 'node:test';
import assert from 'node:assert/strict';
import { act, click, h, mount, settle, window } from './platform-harness.mjs';

/*
 * S4-WEB-143: the Leave tab pages and filters by date.
 *
 * A year of leave for a school's staff is hundreds of requests, and the tab
 * used to fetch and draw every one. It now asks the API for a page, with the
 * status and any day range, and draws the shared pager under the cards.
 */
const { StaffScreen, LEAVE_PAGE_SIZES } = await import('../dist-test/staff/StaffScreen.js');
const { apiStaffSource } = await import('../dist-test/staff/staff.source.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');

const request = (n) => ({
  id: `l${n}`,
  staffId: `s${n}`,
  staffName: `Teacher ${n}`,
  leaveType: 'Casual leave',
  startsOn: '2023-07-10',
  endsOn: '2023-07-10',
  days: 1,
  status: 'pending',
  reason: 'Family function',
  decisionNote: null,
});

/** A source holding `total` requests, recording every leave query it is asked. */
function source(total) {
  const asked = [];
  return {
    asked,
    register: async () => ({ items: [], page: 1, pageSize: 1, total: 0 }),
    runs: async () => [],
    leave: async (query = {}) => {
      asked.push(query);
      // The header counts ask for one row and read the total; the tab asks for a page.
      if (query.pageSize === 1) return { items: [], page: 1, pageSize: 1, total };
      const page = query.page ?? 1;
      const size = query.pageSize ?? 25;
      const matching = query.from || query.to ? 0 : total;
      const items = Array.from({ length: Math.max(0, Math.min(size, matching - (page - 1) * size)) }, (_, i) => request((page - 1) * size + i + 1));
      return { items, page, pageSize: size, total: matching };
    },
  };
}

const modules = { modules: [{ module: 'staff_hr_payroll', level: 'A' }], signOut() {} };
async function openLeave(src) {
  const m = await mount(h(ModulesProvider, { value: modules }, h(StaffScreen, { source: src })));
  const tab = [...m.container.querySelectorAll('[role="tab"]')].find((b) => /Leave/.test(b.textContent));
  assert.ok(tab, 'no Leave tab');
  await click(tab);
  await settle();
  return m;
}
const tabQueries = (src) => src.asked.filter((q) => q.pageSize !== 1);

test('the source sends only the filters it was given, never an empty day', async () => {
  let sent;
  const client = { GET: async (path, init) => ((sent = { path, init }), { data: { items: [], page: 2, pageSize: 10, total: 0 }, response: { ok: true, status: 200 } }) };
  const page = await apiStaffSource(client).leave({ status: 'approved', from: '2023-07-01', to: '', page: 2, pageSize: 10 });
  assert.equal(sent.path, '/v1/staff/leave');
  assert.deepEqual(sent.init.params.query, { status: 'approved', from: '2023-07-01', page: 2, pageSize: 10 });
  assert.equal(page.page, 2);
});

test('the header counts read totals, not every request', async () => {
  const src = source(30);
  const m = await openLeave(src);
  const counts = src.asked.filter((q) => q.pageSize === 1);
  assert.ok(counts.some((q) => q.status === 'pending'), 'waiting count not asked');
  const today = counts.find((q) => q.status === 'approved');
  assert.ok(today && today.from && today.from === today.to, 'on leave today is not asked as a one-day range');
  await m.unmount();
});

test('the Leave tab asks for a page and draws the pager when there is more than one', async () => {
  const src = source(30);
  const m = await openLeave(src);
  const first = tabQueries(src).at(-1);
  assert.equal(first.status, 'pending');
  assert.equal(first.page, 1);
  assert.equal(first.pageSize, LEAVE_PAGE_SIZES[0]);
  assert.equal(m.all('[data-part="leave-list"] > li').length, LEAVE_PAGE_SIZES[0]);
  assert.ok(m.q('[data-part="leave-pager"]'), 'thirty requests and no pager');

  const two = [...m.q('[data-part="leave-pager"]').querySelectorAll('button')].find((b) => b.textContent.trim() === '2');
  assert.ok(two, 'no page 2 button');
  await click(two);
  await settle();
  assert.equal(tabQueries(src).at(-1).page, 2);
  assert.match(m.q('[data-part="leave-list"]').textContent, /Teacher 11/);
  await m.unmount();
});

test('changing the status goes back to the first page', async () => {
  const src = source(30);
  const m = await openLeave(src);
  const two = [...m.q('[data-part="leave-pager"]').querySelectorAll('button')].find((b) => b.textContent.trim() === '2');
  await click(two);
  await settle();
  const all = [...m.q('[data-part="leave-filters"]').querySelectorAll('button')].find((b) => b.textContent.trim() === 'All');
  await click(all);
  await settle();
  const last = tabQueries(src).at(-1);
  assert.equal(last.status, undefined);
  assert.equal(last.page, 1);
  await m.unmount();
});

test('a short list draws no pager', async () => {
  const src = source(3);
  const m = await openLeave(src);
  assert.equal(m.all('[data-part="leave-list"] > li').length, 3);
  assert.equal(m.q('[data-part="leave-pager"]'), null);
  await m.unmount();
});

test('picking a day asks for that range from page one, and an empty range says so', async () => {
  const src = source(30);
  const m = await openLeave(src);
  const from = m.q('[data-part="leave-dates"] [data-part="date-picker"]');
  await click(from);
  await settle();
  const day = window.document.querySelector('[data-day] button, button[data-day]');
  assert.ok(day, 'the calendar drew no days');
  await click(day);
  await settle();
  const last = tabQueries(src).at(-1);
  assert.match(last.from, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(last.page, 1);
  assert.match(m.container.textContent, /No leave on these dates/);
  assert.ok(m.q('[data-part="clear-dates"]'), 'no way to clear the dates');

  await click(m.q('[data-part="clear-dates"]'));
  await settle();
  assert.equal(tabQueries(src).at(-1).from, '');
  assert.equal(m.all('[data-part="leave-list"] > li').length, LEAVE_PAGE_SIZES[0]);
  await act(async () => undefined);
  await m.unmount();
});
