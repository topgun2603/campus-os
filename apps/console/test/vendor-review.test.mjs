import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The seller review queues (S4-MKT-04), against a fake API that records what it was asked.
 * What matters: the queue shows who is waiting; each state offers only its own next moves;
 * a rejection needs a reason; a linked account has to look like one; the API's refusal of
 * self-approval reaches the person in its own words and changes nothing; and someone
 * without the cell, or a failed load, is told so.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/platform/vendors', pretendToBeVisual: true });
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
const { VendorReviewScreen, VendorReviewError } = await import('../dist-test/platform/VendorReviewScreen.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

async function mount(source) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'op', name: 'Asha', roles: ['platform_operator'] } }) }, h(VendorReviewScreen, { source })));
  });
  await settle();
  return {
    text: () => window.document.body.textContent,
    q: (s) => window.document.body.querySelector(s),
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
async function type(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const set = Object.getOwnPropertyDescriptor(proto, 'value').set;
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

const seller = (over = {}) => ({ id: 'v1', displayName: 'Sri Ganesh Xerox', legalName: 'Sri Ganesh Prints', categories: ['stationery'], contactEmail: null, contactPhone: '+919800000001', gstin: '29ABCDE1234F1Z5', pan: 'ABCDE1234F', stateCode: '29', bankAccountHolder: 'Sri Ganesh', bankIfsc: 'HDFC0001234', bankAccountLast4: '4321', routeAccountId: null, commissionRateBp: 500, commissionGstRateBp: 1800, kycState: 'submitted', kycEnteredByLabel: null, stateReason: null, stateChangedAt: '2026-11-01T05:00:00Z', approvedByLabel: null, approvedAt: null, missingForApproval: ['routeAccountId'], createdAt: '2026-10-30T05:00:00Z', ...over });
const change = (over = {}) => ({ id: 'b1', vendorId: 'v1', vendorName: 'Sri Ganesh Xerox', bankAccountHolder: 'Sri Ganesh Prints', bankIfsc: 'ICIC0001234', bankAccountLast4: '9876', routeAccountId: null, previousRouteAccountId: 'acc_old123', state: 'pending', proposedByLabel: 'Ramesh', proposedAt: '2026-11-02T05:00:00Z', expiresAt: '2026-11-16T05:00:00Z', routeRecordedByLabel: null, decidedByLabel: null, decidedAt: null, reason: null, ...over });
const unclaimed = (over = {}) => ({ id: 'o1', tenantId: 't1', number: 'MK-0A1B2C3D', sellerName: 'Sri Ganesh Xerox', buyerName: 'Priya Nair', buyerPhone: '+919886045678', amountPaise: 58351, readyAt: '2026-10-25T05:00:00Z', refund: 'due', lastError: null, decidedByLabel: null, ...over });

function fake(over = {}) {
  const calls = [];
  const rows = { current: [seller(), seller({ id: 'v2', displayName: 'Kalpana Stationers', kycState: 'under_review' }), seller({ id: 'v3', displayName: 'Old Approved Co', kycState: 'approved' })] };
  const detail = (id, patch = {}) => ({ ...rows.current.find((v) => v.id === id), history: [{ from: null, to: 'submitted', byLabel: 'The seller', at: '2026-11-01T05:00:00Z', reason: null }], schools: [], ...patch });
  return {
    calls,
    vendors: async () => rows.current,
    vendor: async (id) => detail(id),
    decide: async (id, to, reason) => {
      calls.push(['decide', id, to, reason]);
      rows.current = rows.current.map((v) => (v.id === id ? { ...v, kycState: to } : v));
      return detail(id);
    },
    reopen: async (id, reason) => { calls.push(['reopen', id, reason]); return detail(id, { kycState: 'draft' }); },
    setLinkedAccount: async (id, acc) => {
      calls.push(['link', id, acc]);
      rows.current = rows.current.map((v) => (v.id === id ? { ...v, routeAccountId: acc, missingForApproval: [] } : v));
      return detail(id);
    },
    bankChanges: async (state) => { calls.push(['bank', state]); return state === 'pending' ? [change()] : []; },
    uncollected: async () => { calls.push(['uncollected']); return [unclaimed()]; },
    refundUncollected: async (tenantId, orderId, note) => { calls.push(['refund', tenantId, orderId, note]); },
    recordAccount: async (v, c, acc) => { calls.push(['record', v, c, acc]); return change({ routeAccountId: acc, routeRecordedByLabel: 'Asha' }); },
    approveChange: async (v, c) => { calls.push(['approveBank', v, c]); return change({ state: 'approved' }); },
    rejectChange: async (v, c, reason) => { calls.push(['rejectBank', v, c, reason]); return change({ state: 'rejected' }); },
    ...over,
  };
}
const openRow = async (name) => {
  const row = [...window.document.querySelectorAll('tr')].find((r) => r.textContent.includes(name));
  await click(row.querySelector('[data-action=review],[data-action=review-bank]'));
  await settle();
};

test('the queue shows who is waiting, and only them until asked', async () => {
  const s = await mount(fake());
  assert.match(s.text(), /Sri Ganesh Xerox/);
  assert.match(s.text(), /Kalpana Stationers/);
  assert.doesNotMatch(s.text(), /Old Approved Co/);
  await s.unmount();
});

test('each state offers its own next moves', async () => {
  const s = await mount(fake());
  await openRow('Sri Ganesh Xerox');
  assert.ok(s.q('[data-action=pick-up]'));
  assert.equal(s.q('[data-action=approve]'), null, 'cannot approve what nobody picked up');
  assert.match(s.q('[data-part=kyc-history]').textContent, /The seller/);
  await click(s.q('[data-action=pick-up]'));
  await settle();
  assert.ok(s.q('[data-action=approve]'), 'now in review');
  assert.match(s.q('[data-part=review-message]').textContent, /now in review/);
  await s.unmount();
});

test('a rejection needs a reason; a linked account has to look like one', async () => {
  const f = fake();
  const s = await mount(f);
  await openRow('Kalpana Stationers');
  await click(s.q('[data-action=reject]'));
  assert.equal(s.q('[data-action=confirm-ask]').disabled, true, 'no reason, no rejection');
  await type(s.q('#kyc-reason'), 'The GSTIN is another business.');
  await click(s.q('[data-action=confirm-ask]'));
  await settle();
  assert.deepEqual(f.calls.find((c) => c[0] === 'decide'), ['decide', 'v2', 'rejected', 'The GSTIN is another business.']);
  await s.unmount();

  const g = fake();
  const t = await mount(g);
  await openRow('Kalpana Stationers');
  assert.match(t.q('[data-part=missing]').textContent, /Linked account/);
  assert.equal(t.q('[data-action=approve]').disabled, true, 'nothing to approve while details are missing');
  await click(t.q('[data-action=record-account]'));
  await type(t.q('#kyc-route-account'), 'not-an-account');
  await click(t.q('[data-action=confirm-ask]'));
  assert.match(t.text(), /not a linked account/);
  assert.equal(g.calls.some((c) => c[0] === 'link'), false);
  await type(t.q('#kyc-route-account'), 'acc_Abc12345');
  await click(t.q('[data-action=confirm-ask]'));
  await settle();
  assert.deepEqual(g.calls.find((c) => c[0] === 'link'), ['link', 'v2', 'acc_Abc12345']);
  assert.match(t.q('[data-part=review-message]').textContent, /Someone else now has to approve/);
  await t.unmount();
});

test('the refusal of self-approval reaches the person as it is, and nothing changes', async () => {
  const complete = async () => [seller({ id: 'v2', displayName: 'Kalpana Stationers', kycState: 'under_review', routeAccountId: 'acc_Abc12345', missingForApproval: [] })];
  const ready = async () => ({ ...(await complete())[0], history: [] });
  const f = fake({ vendors: complete, vendor: ready, decide: async () => { throw new VendorReviewError(403, 'You entered these KYC details, so someone else must approve them.'); } });
  const s = await mount(f);
  await openRow('Kalpana Stationers');
  await click(s.q('[data-action=approve]'));
  await settle();
  assert.match(s.q('[role=alert]').textContent, /You entered these KYC details/);
  assert.ok(s.q('[data-action=approve]'), 'still there to try');
  assert.equal(s.q('[data-part=review-message]'), null);
  await s.unmount();
  const off = await mount(fake({ vendors: complete, vendor: ready, decide: async () => { throw new VendorReviewError(0); } }));
  await openRow('Kalpana Stationers');
  await click(off.q('[data-action=approve]'));
  await settle();
  assert.match(off.q('[role=alert]').textContent, /offline/i);
  await off.unmount();
});

test('a bank change: record the account first, then approve; a rejection needs a reason', async () => {
  const f = fake();
  const s = await mount(f);
  await tab('Bank changes');
  await openRow('Sri Ganesh Xerox');
  assert.equal(s.q('[data-action=approve-bank]'), null, 'nothing to approve without a linked account');
  await click(s.q('[data-action=record-bank-account]'));
  await type(s.q('#bank-route-account'), 'acc_New12345');
  await click(s.q('[data-action=confirm-ask]'));
  await settle();
  assert.deepEqual(f.calls.find((c) => c[0] === 'record'), ['record', 'v1', 'b1', 'acc_New12345']);
  await click(s.q('[data-action=approve-bank]'));
  await settle();
  assert.deepEqual(f.calls.find((c) => c[0] === 'approveBank'), ['approveBank', 'v1', 'b1']);
  await s.unmount();

  const g = fake();
  const r = await mount(g);
  await tab('Bank changes');
  await openRow('Sri Ganesh Xerox');
  await click(r.q('[data-action=reject-bank]'));
  assert.equal(r.q('[data-action=confirm-ask]').disabled, true);
  await type(r.q('#bank-reason'), 'The account holder does not match.');
  await click(r.q('[data-action=confirm-ask]'));
  await settle();
  assert.deepEqual(g.calls.find((c) => c[0] === 'rejectBank'), ['rejectBank', 'v1', 'b1', 'The account holder does not match.']);
  await r.unmount();
});

test('someone without the cell is told so; a failed load shows nothing; an empty queue says so', async () => {
  const refused = await mount(fake({ vendors: async () => { throw new VendorReviewError(403); } }));
  assert.match(refused.text(), /Seller reviews/);
  assert.doesNotMatch(refused.text(), /Sri Ganesh/);
  await refused.unmount();
  const down = await mount(fake({ vendors: async () => { throw new VendorReviewError(500); } }));
  assert.match(down.text(), /could not be loaded/);
  await down.unmount();
  const off = await mount(fake({ bankChanges: async () => { throw new VendorReviewError(0); } }));
  assert.match(off.text(), /offline/i);
  await off.unmount();
  const empty = await mount(fake({ vendors: async () => [], bankChanges: async () => [] }));
  assert.ok(empty.q('[data-state=empty]'));
  await empty.unmount();
});

test('a paid order nobody collected: the person says why, and only then can refund it', async () => {
  const f = fake();
  const s = await mount(f);
  await tab('Not collected');
  assert.match(s.text(), /MK-0A1B2C3D/);
  assert.match(s.text(), /Priya Nair/);
  assert.match(s.text(), /₹583\.51/);
  await click(s.q('[data-action=refund-order]'));
  await settle();
  assert.match(s.text(), /Ring them first/);
  assert.equal(s.q('[data-action=confirm-refund]').disabled, true, 'not without a note');
  await type(s.q('#refund-note'), 'Rang twice, no answer');
  await click(s.q('[data-action=confirm-refund]'));
  await settle();
  assert.deepEqual(f.calls.find((c) => c[0] === 'refund'), ['refund', 't1', 'o1', 'Rang twice, no answer']);
  assert.match(s.q('[data-part=review-message]').textContent, /₹583\.51 is going back to Priya Nair/);
  assert.equal(s.q('[data-part=refund-dialog]'), null);
  await s.unmount();
});

test('a refund that stops says so in the API’s words, reloads the row, and offers to carry on', async () => {
  let rows = [unclaimed()];
  const f = fake({
    uncollected: async () => rows,
    refundUncollected: async () => {
      rows = [unclaimed({ refund: 'failed', lastError: 'Razorpay returned 500: down' })];
      throw new VendorReviewError(503, 'The refund did not finish: Razorpay returned 500: down.');
    },
  });
  const s = await mount(f);
  await tab('Not collected');
  await click(s.q('[data-action=refund-order]'));
  await settle();
  await type(s.q('#refund-note'), 'Rang them');
  await click(s.q('[data-action=confirm-refund]'));
  await settle();
  assert.match(s.q('[data-part=refund-dialog] [role=alert]').textContent, /did not finish/);
  assert.match(s.q('[data-action=confirm-refund]').textContent, /Carry on/);
  assert.match(s.text(), /Stopped part way/);
  await click(window.document.body.querySelector('[data-part=refund-dialog] button'));
  await settle();
  assert.match(s.q('[data-action=refund-order]').textContent, /Carry on/);
  await s.unmount();

  const off = fake({ refundUncollected: async () => { throw new VendorReviewError(0); } });
  const o = await mount(off);
  await tab('Not collected');
  await click(o.q('[data-action=refund-order]'));
  await settle();
  await type(o.q('#refund-note'), 'Rang them');
  await click(o.q('[data-action=confirm-refund]'));
  await settle();
  assert.match(o.q('[data-part=refund-dialog] [role=alert]').textContent, /offline/i);
  await o.unmount();

  const none = await mount(fake({ uncollected: async () => [] }));
  await tab('Not collected');
  assert.match(none.q('[data-state=empty]').textContent, /Nothing to refund/);
  await none.unmount();
});
