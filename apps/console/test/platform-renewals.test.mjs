import test from 'node:test';
import assert from 'node:assert/strict';
import { click, failing, h, mount, settle, type } from './platform-harness.mjs';

/**
 * Renewals (S4-PLT-27): the buckets and the ARR at risk; each renewal with its
 * due day, value, risk and reasons; outreach logged and shown; a reminder put
 * up for that one school; a period reloads; refusals said.
 */
const { RenewalsScreen, RenewalsError, windowFor } = await import('../dist-test/platform/RenewalsScreen.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const item = (over = {}) => ({
  schoolId: 's-1',
  schoolName: 'Lotus Valley',
  kind: 'renewal',
  dueOn: '2026-11-20',
  daysUntil: 18,
  planName: 'Premium',
  annualPaise: 18_704_400,
  risk: 'high',
  reasons: ['Adoption is at risk'],
  adoptionScore: 0.2,
  overdueInvoices: 0,
  overduePaise: 0,
  lastTouch: null,
  lastRemindedAt: null,
  ...over,
});
const pipeline = (items = [item(), item({ schoolId: 's-2', schoolName: 'Sunrise', kind: 'trial_end', dueOn: '2026-10-30', daysUntil: -3, planName: null, annualPaise: 0, risk: 'medium', reasons: [] })]) => ({
  from: '2026-10-03',
  to: '2027-11-02',
  buckets: [
    { key: 'lapsed', schools: 1, annualPaise: 0 },
    { key: 'd30', schools: 1, annualPaise: 18_704_400 },
    { key: 'd60', schools: 0, annualPaise: 0 },
    { key: 'd90', schools: 0, annualPaise: 0 },
    { key: 'later', schools: 0, annualPaise: 0 },
  ],
  atRiskPaise: 18_704_400,
  totalPaise: 18_704_400,
  items,
});

function fake(over = {}) {
  const calls = { pipeline: [], log: [], remind: [] };
  return {
    calls,
    source: {
      pipeline: async (from, to) => (calls.pipeline.push([from, to]), over.pipeline ? over.pipeline() : pipeline()),
      log: async (id, outcome, note) => {
        calls.log.push([id, outcome, note]);
        if (over.log) return over.log();
        return item({ lastTouch: { outcome, note, by: 'Ops', at: '2026-11-02T05:00:00.000Z' } });
      },
      remind: async (id, message) => (calls.remind.push([id, message]), item({ lastRemindedAt: '2026-11-02T05:00:00.000Z' })),
    },
  };
}

test('windows: thirty days back to the period ahead, in India', () => {
  const now = new Date('2026-11-02T03:00:00Z');
  assert.deepEqual(windowFor('d30', now), { from: '2026-10-03', to: '2026-12-02' });
  assert.deepEqual(windowFor('year', now), { from: '2026-10-03', to: '2027-11-02' });
});

test('ready: buckets, ARR at risk, and each renewal with due day, value, risk and reasons', async () => {
  const { source, calls } = fake();
  const m = await mount(h(RenewalsScreen, { source }));
  assert.equal(calls.pipeline.length, 1, 'twelve months, once');
  assert.match(m.q('[data-bucket="d30"]').textContent, /1.*₹1,87,044/);
  assert.match(m.q('[data-part="at-risk"]').textContent, /₹1,87,044/);
  const lotus = m.q('[data-renewal="s-1"]');
  assert.match(lotus.querySelector('[data-part="due"]').textContent, /In 18 days/);
  assert.match(lotus.querySelector('[data-part="risk"]').textContent, /High risk.*Adoption is at risk/);
  assert.match(m.q('[data-renewal="s-2"] [data-part="kind"]').textContent, /Trial ends/);
  assert.match(m.q('[data-renewal="s-2"] [data-part="due"]').textContent, /3 days ago/);
  assert.match(lotus.querySelector('[data-part="last-touch"]').textContent, /No outreach/);
  await m.unmount();
});

test('outreach: logged with its outcome and note, then shown; a bare note is refused first', async () => {
  const { source, calls } = fake();
  const m = await mount(h(RenewalsScreen, { source }));
  const row = () => m.q('[data-renewal="s-1"]');
  await click(row().querySelector('[data-part="open-log"]'));
  assert.equal(m.container.querySelector('[data-form="log"]'), null, 'the form is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="log"]'), 'it is in a dialog');
  await click(m.q('[data-renewal="s-1"] [data-outcome="note"]'));
  await click(m.q('[data-renewal="s-1"] [data-part="save-log"]'));
  assert.match(m.q('[data-renewal="s-1"] [data-part="refused"]').textContent, /needs words/);
  assert.equal(calls.log.length, 0);
  await click(m.q('[data-renewal="s-1"] [data-outcome="committed"]'));
  await type(m.q('[data-renewal="s-1"] [data-field="note"]'), 'Principal agreed on the call.');
  await click(m.q('[data-renewal="s-1"] [data-part="save-log"]'));
  await settle();
  assert.deepEqual(calls.log, [['s-1', 'committed', 'Principal agreed on the call.']]);
  assert.match(row().querySelector('[data-part="last-touch"]').textContent, /Committed to renew by Ops.*Principal agreed/);
  await m.unmount();
});

test('a reminder goes to that school only, and is shown as sent', async () => {
  const { source, calls } = fake();
  const m = await mount(h(RenewalsScreen, { source }));
  const row = () => m.q('[data-renewal="s-1"]');
  await click(row().querySelector('[data-part="open-remind"]'));
  assert.match(m.q('[data-part="remind-form"]').textContent, /Lotus Valley's console only/);
  await click(m.q('[data-renewal="s-1"] [data-part="send-remind"]'));
  await settle();
  assert.deepEqual(calls.remind, [['s-1', '']]);
  assert.match(row().querySelector('[data-part="reminded"]').textContent, /Reminded/);
  await m.unmount();
});

test('filters, a period, refusals and the states', async () => {
  const { source, calls } = fake({ log: failing(RenewalsError, 403) });
  const m = await mount(h(RenewalsScreen, { source }));
  await click(m.q('[data-risk-filter="high"]'));
  assert.deepEqual(m.all('[data-renewal]').map((e) => e.getAttribute('data-renewal')), ['s-1']);
  await click(m.q('[data-period="d30"]'));
  await settle();
  assert.equal(calls.pipeline.length, 2);
  await click(m.q('[data-renewal="s-1"] [data-part="open-log"]'));
  await click(m.q('[data-renewal="s-1"] [data-part="save-log"]'));
  await settle();
  assert.match(m.q('[data-renewal="s-1"] [data-part="refused"]').textContent, /may read renewals/);
  await m.unmount();

  const empty = await mount(h(RenewalsScreen, { source: fake({ pipeline: async () => pipeline([]) }).source }));
  assert.match(empty.container.textContent, /Nothing is due in this window/);
  await empty.unmount();
  const denied = await mount(h(RenewalsScreen, { source: { ...fake().source, pipeline: failing(RenewalsError, 403) } }));
  assert.match(denied.container.textContent, /platform tenants/);
  await denied.unmount();
  const offline = await mount(h(RenewalsScreen, { source: { ...fake().source, pipeline: failing(RenewalsError, 0) } }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
});

test('Hindi has every key', () => {
  const en = stringsFor('en').renewals;
  const hi = stringsFor('hi').renewals;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  assert.notEqual(hi.title, en.title);
});
