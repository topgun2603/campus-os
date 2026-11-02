import test from 'node:test';
import assert from 'node:assert/strict';
import { click, failing, h, mount, settle, type } from './platform-harness.mjs';

/**
 * Message usage (S4-PLT-30): totals, each school against its allowance with
 * the overage said in red, a period reloads, and an allowance saved in paise -
 * refused before sending when it is not a number.
 */
const { MessagesScreen, MessagesError, rangeFor } = await import('../dist-test/platform/MessagesScreen.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const usage = () => ({
  from: '2026-11-01',
  to: '2026-11-02',
  days: 2,
  smsSegments: 450,
  whatsapp: 80,
  push: 900,
  failed: 6,
  overagePaise: 5000,
  schoolsOver: 1,
  items: [
    { schoolId: 'a', schoolName: 'Greenwood', planName: 'Standard', sms: 300, smsSegments: 383, smsFailed: 4, whatsapp: 80, whatsappFailed: 2, push: 900, smsAllowance: 133, whatsappAllowance: null, smsOver: 250, whatsappOver: 0, overagePaise: 5000 },
    { schoolId: 'b', schoolName: 'Lotus', planName: null, sms: 67, smsSegments: 67, smsFailed: 0, whatsapp: 0, whatsappFailed: 0, push: 0, smsAllowance: null, whatsappAllowance: null, smsOver: 0, whatsappOver: 0, overagePaise: 0 },
  ],
  plans: [{ planId: 'p-1', name: 'Standard', smsAllowanceMonth: 2000, whatsappAllowanceMonth: null, smsOveragePaise: 20, whatsappOveragePaise: 0 }],
});

function fake(over = {}) {
  const calls = { usage: [], set: [] };
  return {
    calls,
    source: {
      usage: async (from, to) => (calls.usage.push([from, to]), over.usage ? over.usage() : usage()),
      setAllowance: async (id, body) => {
        calls.set.push([id, body]);
        if (over.set) return over.set();
        return { planId: id, name: 'Standard', ...body };
      },
    },
  };
}

test('ranges: this month so far, last month whole, three months', () => {
  const now = new Date('2026-11-02T03:00:00Z');
  assert.deepEqual(rangeFor('month', now), { from: '2026-11-01', to: '2026-11-02' });
  assert.deepEqual(rangeFor('last', now), { from: '2026-10-01', to: '2026-10-31' });
  assert.deepEqual(rangeFor('quarter', now), { from: '2026-09-01', to: '2026-11-02' });
  assert.deepEqual(rangeFor('last', new Date('2026-01-15T03:00:00Z')), { from: '2025-12-01', to: '2025-12-31' });
});

test('totals, and each school against its allowance; over is said', async () => {
  const { source, calls } = fake();
  const m = await mount(h(MessagesScreen, { source }));
  assert.equal(calls.usage.length, 1);
  assert.match(m.q('[data-total="sms"]').textContent, /450/);
  assert.match(m.q('[data-total="overage"]').textContent, /₹50/);
  assert.match(m.q('[data-school="a"] [data-part="sms-meter"]').textContent, /383 of 133 · 250 over/);
  assert.match(m.q('[data-school="a"] [data-part="whatsapp-meter"]').textContent, /80 · unlimited/);
  assert.match(m.q('[data-school="b"]').textContent, /No plan/);
  assert.match(m.q('[data-part="basis"]').textContent, /2 days.*160 characters/);
  await click(m.q('[data-period="last"]'));
  await settle();
  assert.equal(calls.usage.length, 2);
  await m.unmount();
});

test('an allowance saved in paise, empty as unlimited; bad numbers refused before sending', async () => {
  const { source, calls } = fake();
  const m = await mount(h(MessagesScreen, { source }));
  const row = () => m.q('[data-plan="p-1"]');
  await type(row().querySelector('[data-field="sms"]'), '2.5');
  await click(row().querySelector('[data-part="save-allowance"]'));
  assert.match(row().querySelector('[data-part="refused"]').textContent, /whole numbers/);
  assert.equal(calls.set.length, 0);
  await type(row().querySelector('[data-field="sms"]'), '3000');
  await type(row().querySelector('[data-field="whatsapp-rate"]'), '0.75');
  await click(row().querySelector('[data-part="save-allowance"]'));
  await settle();
  assert.deepEqual(calls.set, [['p-1', { smsAllowanceMonth: 3000, whatsappAllowanceMonth: null, smsOveragePaise: 20, whatsappOveragePaise: 75 }]]);
  assert.match(row().querySelector('[data-part="saved"]').textContent, /Standard: allowance saved/);
  await m.unmount();

  const denied = fake({ set: failing(MessagesError, 403) });
  const d = await mount(h(MessagesScreen, { source: denied.source }));
  await click(d.q('[data-plan="p-1"] [data-part="save-allowance"]'));
  await settle();
  assert.match(d.q('[data-plan="p-1"] [data-part="refused"]').textContent, /may not change plans/);
  await d.unmount();
});

test('empty, loading, no permission, offline', async () => {
  const empty = await mount(h(MessagesScreen, { source: fake({ usage: () => ({ ...usage(), items: [] }) }).source }));
  assert.match(empty.container.textContent, /No school yet/);
  await empty.unmount();
  const loading = await mount(h(MessagesScreen, { source: { usage: () => new Promise(() => {}), setAllowance: async () => ({}) } }));
  assert.ok(loading.q('[data-skeleton="message-usage"]'));
  await loading.unmount();
  const denied = await mount(h(MessagesScreen, { source: { usage: failing(MessagesError, 403), setAllowance: async () => ({}) } }));
  assert.match(denied.container.textContent, /platform tenants/);
  await denied.unmount();
  const offline = await mount(h(MessagesScreen, { source: { usage: failing(MessagesError, 0), setAllowance: async () => ({}) } }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
});

test('Hindi has every key', () => {
  const en = stringsFor('en').messageUsage;
  const hi = stringsFor('hi').messageUsage;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  assert.notEqual(hi.title, en.title);
});
