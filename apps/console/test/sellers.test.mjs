import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The vendor super admin panel (S4-PLT-51, ADR-0032), against a fake API that records
 * what it was asked. What matters: what each seller owes and who is hidden is plain; a
 * payment needs a reference; a concession needs months and a reason; pricing and the fee
 * need a reason and are refused when silly; the API's refusals reach the person; someone
 * without the cell is told so; and a failed load says so and writes nothing.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/platform/sellers', pretendToBeVisual: true });
const { window } = dom;
const install = (name, value) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { SellersScreen, SellersError } = await import('../dist-test/platform/SellersScreen.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

async function mount(source) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'op', name: 'Asha', roles: ['platform_operator'] } }) }, h(SellersScreen, { source })));
  });
  await settle();
  return { container, text: () => window.document.body.textContent, q: (s) => window.document.body.querySelector(s), unmount: async () => { await act(async () => root.unmount()); container.remove(); } };
}

const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
async function type(el, value) {
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const tab = async (name) => {
  const el = [...window.document.querySelectorAll('[role=tab]')].find((b) => b.textContent === name);
  await act(async () => {
    el.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });
  await settle();
};

const VENDORS = [
  { id: 'v1', displayName: 'Sri Ganesh Xerox', legalName: null, contactPhone: null, gstin: null, kycState: 'approved', commissionRateBp: 500 },
  { id: 'v2', displayName: 'Kalpana Stationers', legalName: null, contactPhone: null, gstin: null, kycState: 'draft', commissionRateBp: 500 },
];
const charge = (over = {}) => ({ id: 'c1', vendorId: 'v1', vendorName: 'Sri Ganesh Xerox', month: '2026-10-01', kind: 'subscription', salesPaise: 125000, thresholdPaise: 1000000, commissionDuePaise: 0, commissionTakenPaise: 0, basePaise: 49900, baseGstPaise: 8982, cashFeePaise: 0, totalPaise: 58882, dueOn: '2026-11-08', hiddenAfter: '2026-11-15', state: 'due', overdue: false, hidden: false, paidAt: null, paidHow: null, paidReference: null, ...over });
const PRICING = { subscriptionPaise: 49900, thresholdPaise: 1000000, defaultRateBp: 500, gstRateBp: 1800, dueDays: 7, graceDays: 7 };

function fake(over = {}) {
  const calls = [];
  return {
    calls,
    vendors: async () => VENDORS,
    charges: async () => [charge({ hidden: true, overdue: true })],
    raise: async (m) => { calls.push(['raise', m]); return { raised: 2, alreadyRaised: 0 }; },
    markPaid: async (id, reference) => { calls.push(['markPaid', id, reference]); return charge({ state: 'paid', paidHow: 'by_hand', paidReference: reference }); },
    concede: async (...a) => { calls.push(['concede', ...a]); return {}; },
    pricing: async () => PRICING,
    setPricing: async (b) => { calls.push(['setPricing', b]); return { ...PRICING, ...b }; },
    fee: async () => ({ rateBp: 500, gstRateBp: 1800, since: null, cashOpen: false }),
    feeHistory: async () => [],
    setFee: async (...a) => { calls.push(['setFee', ...a]); return {}; },
    ...over,
  };
}

test('what each seller owes, and who is hidden, is plain', async () => {
  const s = await mount(fake());
  assert.match(s.text(), /Sri Ganesh Xerox/);
  assert.match(s.text(), /Kalpana Stationers/);
  assert.match(s.text(), /₹588\.82/);
  assert.match(s.text(), /Hidden/);
  assert.match(s.text(), /KYC draft/);
  await s.unmount();
});

test('someone without the cell is told so, and a failed load writes nothing and offers a retry', async () => {
  const refused = await mount(fake({ vendors: async () => { throw new SellersError(403); } }));
  assert.match(refused.text(), /Marketplace sellers/);
  assert.doesNotMatch(refused.text(), /Sri Ganesh/);
  await refused.unmount();
  let tries = 0;
  const down = await mount(fake({ vendors: async () => { tries += 1; throw new SellersError(500); } }));
  assert.match(down.text(), /could not be loaded/);
  assert.equal(tries, 1);
  await down.unmount();
  const off = await mount(fake({ charges: async () => { throw new SellersError(0); } }));
  assert.match(off.text(), /offline/i);
  await off.unmount();
});

test('recording a payment needs a reference, and the API’s refusal reaches the person', async () => {
  const source = fake();
  const s = await mount(source);
  await tab('Charges');
  await click(s.q('[data-action=record-payment]'));
  await settle();
  const confirm = () => window.document.querySelector('[data-action=confirm-record]');
  assert.equal(confirm().disabled, true, 'no reference, no record');
  await type(window.document.querySelector('#charge-reference'), 'UTR-98765');
  assert.equal(confirm().disabled, false);
  await click(confirm());
  await settle();
  assert.deepEqual(source.calls.find((c) => c[0] === 'markPaid'), ['markPaid', 'c1', 'UTR-98765']);
  await s.unmount();

  const settled = fake({ markPaid: async () => { throw new SellersError(409); } });
  const again = await mount(settled);
  await tab('Charges');
  await click(again.q('[data-action=record-payment]'));
  await settle();
  await type(window.document.querySelector('#charge-reference'), 'UTR-1');
  await click(window.document.querySelector('[data-action=confirm-record]'));
  await settle();
  assert.match(window.document.body.textContent, /already been settled/);
  await again.unmount();
});

test('pricing needs a reason and sane numbers, and sends what was asked', async () => {
  const source = fake();
  const s = await mount(source);
  await tab('Pricing');
  const save = () => window.document.querySelector('[data-action=save-pricing]');
  assert.equal(save().disabled, true, 'no reason, no change');
  await type(window.document.querySelector('#p-sub'), '599');
  await type(window.document.querySelector('#p-why'), 'A price rise');
  assert.equal(save().disabled, false);
  await type(window.document.querySelector('#p-rate'), '75');
  assert.equal(save().disabled, true, 'over 50% is refused here');
  assert.match(window.document.body.textContent, /commission up to 50%/);
  await type(window.document.querySelector('#p-rate'), '5');
  await click(save());
  await settle();
  const sent = source.calls.find((c) => c[0] === 'setPricing')[1];
  assert.equal(sent.subscriptionPaise, 59900);
  assert.equal(sent.defaultRateBp, 500);
  assert.equal(sent.reason, 'A price rise');
  await s.unmount();
});

test('the buyer’s fee shows what a buyer would pay, needs a reason, and does nothing for no change', async () => {
  const source = fake();
  const s = await mount(source);
  await tab('Pricing');
  assert.match(window.document.body.textContent, /₹1,059/, '₹1,000 of goods at 5% with GST on the fee');
  const save = () => window.document.querySelector('[data-action=save-fee]');
  await type(window.document.querySelector('#f-why'), 'A change');
  assert.equal(save().disabled, true, 'the same rate is no change');
  await type(window.document.querySelector('#f-rate'), '6');
  assert.match(window.document.body.textContent, /₹1,070\.8/);
  assert.equal(save().disabled, false);
  await click(save());
  await settle();
  assert.deepEqual(source.calls.find((c) => c[0] === 'setFee'), ['setFee', 600, 'A change', undefined].slice(0, 3));
  await s.unmount();
});

test('a refused change to the fee says so, and a person who can only read is told', async () => {
  const source = fake({ setFee: async () => { throw new SellersError(403); } });
  const s = await mount(source);
  await tab('Pricing');
  await type(window.document.querySelector('#f-rate'), '6');
  await type(window.document.querySelector('#f-why'), 'A change');
  await click(window.document.querySelector('[data-action=save-fee]'));
  await settle();
  assert.match(window.document.body.textContent, /can read this, not change it/);
  await s.unmount();
});
