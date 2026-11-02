import test from 'node:test';
import assert from 'node:assert/strict';
import { click, failing, h, mount, settle, type } from './platform-harness.mjs';

/**
 * Support response times (S4-PLT-33): the tiles, what is late now, each
 * operator, the ratings, a period reloads, and the targets - typed as 45m, 2h,
 * 1d4h - refused when they do not parse or resolution beats the first reply.
 */
const { SupportTimesScreen, SupportTimesError, span, minutesFrom, rangeFor } = await import('../dist-test/platform/SupportTimesScreen.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const targets = {
  urgent: { firstReplyMinutes: 120, resolveMinutes: 1440 },
  normal: { firstReplyMinutes: 480, resolveMinutes: 4320 },
  low: { firstReplyMinutes: 1440, resolveMinutes: 6000 },
};
const times = (over = {}) => ({
  from: '2026-10-04',
  to: '2026-11-02',
  targets,
  tickets: 12,
  answered: 10,
  resolved: 8,
  medianFirstReplyMinutes: 95,
  p90FirstReplyMinutes: 600,
  medianResolveMinutes: 1500,
  firstReplyOnTarget: 0.8,
  resolveOnTarget: 0.625,
  averageRating: 4.3,
  ratings: 6,
  ratingCounts: [0, 1, 0, 1, 4],
  breaches: [{ ticketId: 't-9', schoolId: 's-1', school: 'Greenwood', number: 9, subject: 'Receipts wrong', priority: 'urgent', breach: 'no_reply', minutesOver: 140, assignedTo: null }],
  operators: [{ operator: 'Priya', tickets: 9, resolved: 7, medianFirstReplyMinutes: 80, averageRating: 4.5 }],
  ...over,
});

test('times read and typed: minutes, hours, days', () => {
  assert.equal(span(45), '45 min');
  assert.equal(span(200), '3 h 20 m');
  assert.equal(span(3000), '2 d 2 h');
  assert.equal(span(null), '-');
  assert.equal(minutesFrom('2h'), 120);
  assert.equal(minutesFrom('1.5 d'), 2160);
  assert.equal(minutesFrom('45'), 45);
  assert.equal(minutesFrom('soon'), null);
  assert.deepEqual(rangeFor('week', new Date('2026-11-02T03:00:00Z')), { from: '2026-10-27', to: '2026-11-02' });
});

test('ready: tiles, a late ticket, the operator and the ratings; a period reloads', async () => {
  const asked = [];
  const m = await mount(h(SupportTimesScreen, { source: { times: async (from, to) => (asked.push([from, to]), times()), setTargets: async () => times() } }));
  assert.match(m.q('[data-tile="first-reply"]').textContent, /1 h 35 m.*90% within 10 h/);
  assert.match(m.q('[data-tile="reply-target"]').textContent, /80%/);
  assert.match(m.q('[data-tile="rating"]').textContent, /4\.3 \/ 5.*6 ratings/);
  assert.match(m.q('[data-breach="t-9"]').textContent, /Urgent.*Greenwood #9.*No reply, 2 h 20 m over.*Unassigned/);
  assert.match(m.q('[data-operator="Priya"]').textContent, /9 tickets.*7 resolved.*1 h 20 m.*4\.5/);
  assert.match(m.q('[data-stars="5"]').textContent, /4/);
  await click(m.q('[data-period="week"]'));
  await settle();
  assert.equal(asked.length, 2);
  await m.unmount();
});

test('targets: shown as typed, refused when unreadable or backwards, sent in minutes', async () => {
  const sent = [];
  const m = await mount(h(SupportTimesScreen, { source: { times: async () => times(), setTargets: async (b) => (sent.push(b), times({ targets: b })) } }));
  assert.equal(m.q('[data-field="urgent-reply"]').value, '2h');
  assert.equal(m.q('[data-field="low-resolve"]').value, '4d4h');
  await type(m.q('[data-field="urgent-reply"]'), 'soon');
  await click(m.q('[data-part="save-targets"]'));
  assert.match(m.q('[data-part="targets-refused"]').textContent, /minutes, hours or days/);
  await type(m.q('[data-field="urgent-reply"]'), '2d');
  await click(m.q('[data-part="save-targets"]'));
  assert.match(m.q('[data-part="targets-refused"]').textContent, /Urgent: resolving cannot be faster/);
  assert.equal(sent.length, 0);
  await type(m.q('[data-field="urgent-reply"]'), '1h');
  await click(m.q('[data-part="save-targets"]'));
  await settle();
  assert.deepEqual(sent[0].urgent, { firstReplyMinutes: 60, resolveMinutes: 1440 });
  assert.deepEqual(sent[0].low, { firstReplyMinutes: 1440, resolveMinutes: 6000 });
  await m.unmount();
});

test('nothing late, nothing rated, and the states', async () => {
  const quiet = await mount(h(SupportTimesScreen, { source: { times: async () => times({ breaches: [], ratings: 0, ratingCounts: [0, 0, 0, 0, 0], averageRating: null }), setTargets: async () => times() } }));
  assert.match(quiet.q('[data-part="no-breaches"]').textContent, /Nothing open is past/);
  assert.match(quiet.q('[data-part="ratings"]').textContent, /No closed ticket rated/);
  await quiet.unmount();
  const loading = await mount(h(SupportTimesScreen, { source: { times: () => new Promise(() => {}), setTargets: async () => times() } }));
  assert.ok(loading.q('[data-skeleton="support-times"]'));
  await loading.unmount();
  const denied = await mount(h(SupportTimesScreen, { source: { times: failing(SupportTimesError, 403), setTargets: async () => times() } }));
  assert.match(denied.container.textContent, /platform tenants/);
  await denied.unmount();
  const offline = await mount(h(SupportTimesScreen, { source: { times: failing(SupportTimesError, 0), setTargets: async () => times() } }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
});

test('Hindi has every key', () => {
  const en = stringsFor('en').supportTimes;
  const hi = stringsFor('hi').supportTimes;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  const ens = stringsFor('en').schoolSupport;
  const his = stringsFor('hi').schoolSupport;
  for (const key of ['rateTitle', 'rateSend', 'rated', 'rateFailed']) assert.ok(key in his, `hi lacks schoolSupport.${key}`);
  assert.notEqual(his.rateTitle, ens.rateTitle);
});
