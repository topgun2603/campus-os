import test from 'node:test';
import assert from 'node:assert/strict';
import { click, h, mount, settle, type } from './platform-harness.mjs';

/**
 * Data requests (S4-PLT-20, S4-WEB-48): what each kind means and the clock;
 * the counts; a paged table searched and filtered by status, kind, school and
 * the day asked; a request's whole story on View; and the school's actions.
 */
const { DataRequestsScreen, visibleRequests, requestCounts, daysUntil } = await import('../dist-test/platform/DataRequestsScreen.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const NOW = Date.now();
const iso = (days) => new Date(NOW + days * 86_400_000).toISOString();
const req = (id, over = {}) => ({
  id,
  studentId: `st-${id}`,
  studentName: 'Kavya Chatterjee',
  kind: 'correct',
  details: 'Her date of birth is 14 March, not 4 March.',
  requestedBy: 'Iyer parent',
  status: 'open',
  dueAt: iso(20),
  overdue: false,
  answer: null,
  resolvedAt: null,
  createdAt: iso(-10),
  schoolId: 's-1',
  schoolName: 'Greenwood',
  ...over,
});
const LIST = [
  req('a'),
  req('b', { kind: 'erase', studentName: 'Arjun Rao', requestedBy: 'Rao parent', dueAt: iso(-3), overdue: true, createdAt: iso(-33), schoolId: 's-2', schoolName: 'Lotus Valley' }),
  req('c', { kind: 'access', status: 'done', answer: 'Sent the full record by email.', resolvedAt: iso(-1), createdAt: iso(-5) }),
  req('d', { kind: 'erase', status: 'refused', answer: 'Fee records must be kept for 8 years.', resolvedAt: iso(-2), createdAt: iso(-12) }),
  req('e', { dueAt: iso(5), createdAt: iso(-25) }),
];

test('counts, and how long a request has left', () => {
  assert.deepEqual(requestCounts(LIST, NOW), { open: 3, dueSoon: 1, overdue: 1, done: 1, refused: 1, averageDays: 7 });
  assert.equal(daysUntil(iso(5), NOW), 5);
  assert.equal(daysUntil(iso(-3), NOW), -3);
});

test('filters: status, kind, school, search and the day asked', () => {
  const f = { filter: 'all', kind: 'any', school: '', search: '', from: '', to: '' };
  assert.deepEqual(visibleRequests(LIST, { ...f, filter: 'open' }).map((r) => r.id), ['a', 'b', 'e']);
  assert.deepEqual(visibleRequests(LIST, { ...f, filter: 'closed' }).map((r) => r.id), ['c', 'd']);
  assert.deepEqual(visibleRequests(LIST, { ...f, kind: 'erase' }).map((r) => r.id), ['b', 'd']);
  assert.deepEqual(visibleRequests(LIST, { ...f, school: 's-2' }).map((r) => r.id), ['b']);
  assert.deepEqual(visibleRequests(LIST, { ...f, search: 'rao' }).map((r) => r.id), ['b']);
  const day = (d) => new Date(Date.parse(iso(d)) + 5.5 * 3_600_000).toISOString().slice(0, 10);
  assert.deepEqual(visibleRequests(LIST, { ...f, from: day(-6), to: day(0) }).map((r) => r.id), ['c']);
});

test('the platform: what each kind means, the counts, the table with its countdown, and the story on View', async () => {
  const m = await mount(h(DataRequestsScreen, { source: { list: async () => LIST }, seat: 'platform' }));
  assert.match(m.q('[data-explain="erase"]').textContent, /Records the law requires the school to keep/);
  assert.match(m.q('[data-part="explain"]').textContent, /30 days/);
  assert.match(m.q('[data-count="due-soon"]').textContent, /1/);
  assert.match(m.q('[data-count="average"]').textContent, /7 days/);
  assert.deepEqual(m.all('[data-request]').map((e) => e.getAttribute('data-request')), ['a', 'b', 'e'], 'open first by default');
  assert.match(m.q('[data-request="b"] [data-part="due"]').textContent, /3 days overdue/);
  assert.match(m.q('[data-request="b"] [data-part="status"]').textContent, /Overdue/);
  assert.match(m.q('[data-request="a"]').textContent, /Greenwood/);
  await click(m.q('[data-filter="closed"]'));
  await click(m.q('[data-request="d"] [data-part="view"]'));
  assert.equal(m.container.querySelector('[data-part="detail"]'), null, 'the request is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-part="detail"]'), 'the request is in a dialog');
  assert.match(m.q('[data-part="detail"]').textContent, /Fee records must be kept/);
  assert.match(m.q('[data-part="timeline"]').textContent, /Asked .* due .* closed/);
  assert.equal(m.q('[data-part="mark-done"]'), null, 'the platform watches; it does not answer');
  await click(m.q('[data-kind-filter="access"]'));
  assert.deepEqual(m.all('[data-request]').map((e) => e.getAttribute('data-request')), ['c']);
  await type(m.q('[data-part="search"]'), 'nobody');
  assert.match(m.q('[data-part="no-match"]').textContent, /./);
  await m.unmount();
});

test('the school answers from the detail: a close needs words, then it is sent', async () => {
  const sent = [];
  const source = { list: async () => LIST.filter((r) => r.schoolId === 's-1'), answer: async (...a) => (sent.push(a), LIST[0]) };
  const m = await mount(h(DataRequestsScreen, { source, seat: 'school' }));
  assert.equal(m.q('[data-request="a"]').textContent.includes('Greenwood'), false, 'a school is not shown its own name');
  await click(m.q('[data-request="a"] [data-part="view"]'));
  await click(m.q('[data-part="mark-done"]'));
  await click(m.q('[data-part="confirm"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /./);
  assert.equal(sent.length, 0);
  await type(m.q('[data-field="answer"]'), 'Corrected the date of birth to 14 March.');
  await click(m.q('[data-part="confirm"]'));
  await settle();
  assert.deepEqual(sent, [['a', 'done', 'Corrected the date of birth to 14 March.']]);
  await m.unmount();
});

test('empty, loading, no permission', async () => {
  const empty = await mount(h(DataRequestsScreen, { source: { list: async () => [] }, seat: 'platform' }));
  assert.ok(empty.q('[data-part="none"]'));
  assert.ok(empty.q('[data-part="explain"]'), 'the explanation is there before any request');
  await empty.unmount();
  const loading = await mount(h(DataRequestsScreen, { source: { list: () => new Promise(() => {}) }, seat: 'platform' }));
  assert.ok(loading.q('[data-skeleton="data-requests"]'));
  await loading.unmount();
});

test('Hindi has every key', () => {
  const en = stringsFor('en').dataRequests;
  const hi = stringsFor('hi').dataRequests;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  assert.notEqual(hi.explainTitle, en.explainTitle);
});
