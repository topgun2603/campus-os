import test from 'node:test';
import { isSelectTrigger, pickByValue } from './select-driver.mjs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Alumni and donations (S4-WEB-06): the console's half of S4-API-10.
 *
 * Held here: the five states on both tabs and the two languages; that a person
 * sees only the tabs their cells allow, and that a person without the
 * donations cell never asks for a donor or an amount; that the controls follow
 * the level held, never a role name; that the 80G rules the screen knows ahead
 * of the API (cash above Rs 2,000, a PAN above the threshold, a PAN's shape)
 * stop the form before it sends; that a PAN arrives masked and is drawn as it
 * came; and that a refusal is shown in the API's own words.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/alumni',
  pretendToBeVisual: true,
});
const { window } = dom;
const install = (name, value) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} });
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let online = true;
Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });

const { act, createElement: h, StrictMode } = await import('react');
const { createRoot } = await import('react-dom/client');
const { AlumniScreen, sectionStatus, writeFailure } = await import('../dist-test/alumni/AlumniScreen.js');
const helpers = await import('../dist-test/alumni/alumni.js');
const { apiAlumniSource, AlumniError } = await import('../dist-test/alumni/alumni.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { ICON_NAMES } = await import('../dist-test/shell/icons.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const noop = () => undefined;

// ------------------------------------------------------------------ data

const receipt = (over = {}) => ({
  id: 'r-1',
  number: 'DON-MAIN/2627/00001',
  financialYear: '2026-27',
  issuedOn: '2026-10-27',
  donorName: 'Rakesh Malhotra',
  donorAddress: '12 MG Road, Pune',
  donorPan: 'XXXXXX234F',
  amountPaise: 25000000,
  amountInWords: 'Rupees Two Lakh Fifty Thousand Only',
  mode: 'cheque',
  instrumentRef: '004512',
  campaignName: 'Science block renovation',
  donationType: 'specific_grant',
  eligible80g: true,
  notEligibleReason: null,
  trustName: 'Sri Vidya Educational Trust',
  trustPan: 'AAATS1234K',
  registrationNo: 'AAATS1234KF20214',
  registrationValidFrom: '2022-04-01',
  registrationValidUntil: '2030-03-31',
  status: 'issued',
  cancelNote: null,
  cancelledAt: null,
  ...over,
});
const donation = (over = {}) => ({
  id: 'd-1',
  branchId: 'branch-main',
  campaignId: 'c-1',
  campaignName: 'Science block renovation',
  alumnusId: 'a-1',
  batchYear: 2004,
  donorName: 'Rakesh Malhotra',
  donorPan: 'XXXXXX234F',
  panMasked: true,
  amountPaise: 25000000,
  mode: 'cheque',
  wants80g: true,
  status: 'received',
  receivedOn: '2026-10-27',
  refundNote: null,
  createdAt: '2026-10-27T05:00:00.000Z',
  receipt: receipt(),
  ...over,
});
const CAMPAIGN = {
  id: 'c-1',
  branchId: 'branch-main',
  name: 'Science block renovation',
  purpose: null,
  goalPaise: 400000000,
  raisedPaise: 224000000,
  donors: 318,
  startsOn: '2026-10-01',
  endsOn: '2027-01-20',
  donationType: 'specific_grant',
  status: 'open',
};
const GIVING = {
  overview: { financialYear: '2026-27', raisedThisYearPaise: 382000000, donorsThisYear: 612, openCampaigns: 1, pending: 1, receipts80g: 3, registrationValid: true },
  campaigns: [CAMPAIGN, { ...CAMPAIGN, id: 'c-2', name: 'Library digital corner', goalPaise: 40000000, raisedPaise: 40000000, endsOn: null, status: 'closed' }],
  donations: {
    items: [
      donation(),
      donation({ id: 'd-2', donorName: 'Walk-in donor', batchYear: null, alumnusId: null, donorPan: null, panMasked: false, amountPaise: 500000, mode: 'cash', receipt: receipt({ id: 'r-2', number: 'DON-MAIN/2627/00002', mode: 'cash', eligible80g: false, notEligibleReason: 'Cash donation above Rs 2,000: not eligible for deduction under section 80G (section 80G(5D)).' }) }),
      donation({ id: 'd-3', donorName: 'Sunita Bose', status: 'pending', mode: 'online', receipt: null, receivedOn: null }),
    ],
    total: 3,
  },
  registration: { trustName: 'Sri Vidya Educational Trust', trustPan: 'AAATS1234K', trustAddress: null, registrationNo: 'AAATS1234KF20214', validFrom: '2022-04-01', validUntil: '2030-03-31', currentlyValid: true },
};
const EMPTY_GIVING = {
  overview: { financialYear: '2026-27', raisedThisYearPaise: 0, donorsThisYear: 0, openCampaigns: 0, pending: 0, receipts80g: 0, registrationValid: false },
  campaigns: [],
  donations: { items: [], total: 0 },
  registration: null,
};
const alumnus = (over = {}) => ({
  id: 'a-1',
  branchId: 'branch-main',
  studentId: null,
  fullName: 'Rakesh Malhotra',
  batchYear: 2004,
  status: 'active',
  optInSource: 'event',
  optedInAt: '2026-10-01T00:00:00.000Z',
  contactConsent: true,
  email: 'rakesh@example.com',
  phone: null,
  city: 'Pune',
  occupation: 'Engineer',
  giveBackCount: 1,
  ...over,
});
const REGISTER = {
  overview: { onRecord: 2, newThisYear: 1, earliestBatch: 1999, contactable: 1, mentors: 1 },
  alumni: { items: [alumnus(), alumnus({ id: 'a-2', fullName: 'Sunita Bose', batchYear: 1999, contactConsent: false, email: null, city: null, occupation: null })], total: 2 },
  giveBack: {
    byKind: [{ kind: 'career_talk', entries: 2, alumni: 1 }, { kind: 'mentorship', entries: 1, alumni: 1 }],
    recent: [{ id: 'g-1', alumnusId: 'a-1', alumnusName: 'Rakesh Malhotra', batchYear: 2004, kind: 'career_talk', note: 'Talk', happenedOn: '2026-10-20' }],
  },
};
const EMPTY_REGISTER = { overview: { onRecord: 0, newThisYear: 0, earliestBatch: null, contactable: 0, mentors: 0 }, alumni: { items: [], total: 0 }, giveBack: { byKind: [], recent: [] } };

function fakeSource(over = {}) {
  const calls = { giving: 0, register: [], record: [], checkout: [], refund: [], addCampaign: [], closeCampaign: [], setRegistration: [], form10bd: [], addAlumnus: [], consent: [], optOut: [], giveBack: [] };
  const fail = (key) => {
    if (over[key] instanceof Error) throw over[key];
  };
  return {
    calls,
    async giving() {
      calls.giving += 1;
      fail('giving');
      return over.giving ?? GIVING;
    },
    async register(q) {
      calls.register.push(q);
      fail('register');
      return over.register ?? REGISTER;
    },
    async record(d) {
      calls.record.push(d);
      fail('record');
      return donation({ id: 'd-new', receipt: receipt({ number: 'DON-MAIN/2627/00009' }) });
    },
    async checkout(d) {
      calls.checkout.push(d);
      fail('checkout');
      return { donation: donation({ status: 'pending', receipt: null }), paymentId: 'p-1', orderId: 'order_X1', amountPaise: d.amountPaise, currency: 'INR', keyId: 'rzp' };
    },
    async refund(id, note) {
      calls.refund.push([id, note]);
      fail('refund');
      return donation({ id, status: 'refunded', receipt: receipt({ status: 'cancelled', cancelNote: note }) });
    },
    async addCampaign(d) {
      calls.addCampaign.push(d);
      fail('addCampaign');
      return { ...CAMPAIGN, id: 'c-new', name: d.name };
    },
    async closeCampaign(id) {
      calls.closeCampaign.push(id);
      fail('closeCampaign');
      return { ...CAMPAIGN, id, status: 'closed' };
    },
    async setRegistration(d) {
      calls.setRegistration.push(d);
      fail('setRegistration');
      return { ...GIVING.registration, ...d, currentlyValid: true };
    },
    async form10bd(fy) {
      calls.form10bd.push(fy);
      fail('form10bd');
      return 'Sr. No.,ID Code\r\n';
    },
    async addAlumnus(d) {
      calls.addAlumnus.push(d);
      fail('addAlumnus');
      return alumnus({ id: 'a-new', fullName: d.fullName });
    },
    async setContactConsent(id, given) {
      calls.consent.push([id, given]);
      fail('consent');
      return alumnus({ id, contactConsent: given, email: null });
    },
    async optOut(id, note) {
      calls.optOut.push([id, note]);
      fail('optOut');
      return alumnus({ id, status: 'opted_out', email: null });
    },
    async addGiveBack(id, d) {
      calls.giveBack.push([id, d]);
      fail('giveBack');
      return { id: 'g-new', alumnusId: id, alumnusName: 'Rakesh Malhotra', batchYear: 2004, ...d };
    },
  };
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const settleMotion = () => act(async () => void (await new Promise((r) => setTimeout(r, 300))));

async function mount(source, { modules, locale = 'en', strict = false } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = h(LanguageProvider, { locale, setLocale: noop }, h(AlumniScreen, { source }));
  const tree = h(TenantProvider, { value: tenant() }, modules ? h(ModulesProvider, { value: { modules, signOut: noop } }, screen) : screen);
  await act(async () => {
    // The console's main.tsx renders under StrictMode, which runs a mount's effects twice.
    root.render(strict ? h(StrictMode, null, tree) : tree);
  });
  await settle();
  const $ = (sel) => container.querySelector(sel) ?? window.document.querySelector(sel);
  return {
    $,
    $$: (sel) => [...container.querySelectorAll(sel)],
    text: () => window.document.body.textContent,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

const click = (el) => act(async () => void el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })));
async function type(el, value) {
  if (isSelectTrigger(el)) return pickByValue(window, act, el, value);
  const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
  const setValue = Object.getOwnPropertyDescriptor(proto, 'value').set;
  await act(async () => {
    setValue.call(el, value);
    el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
const submit = (form) => act(async () => void form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
const tabs = ($$) => $$('[data-tab]').map((b) => b.dataset.tab);

const PRINCIPAL = [{ key: 'alumni', level: 'W' }, { key: 'donations', level: 'A' }];
const ACCOUNTS = [{ key: 'donations', level: 'W' }];
const OFFICE = [{ key: 'alumni', level: 'W' }];
const READER = [{ key: 'donations', level: 'R' }];

// ------------------------------------------------------------- helpers

test('the 80G rules the screen knows ahead of the API, and money in the Indian grouping', () => {
  assert.equal(helpers.isValidPan('abcpm 1234f'), true);
  assert.equal(helpers.isValidPan('ABCQM1234F'), false, 'Q is no holder status');
  assert.equal(helpers.isValidPan('ABCP1234F'), false);
  assert.equal(helpers.cashBars80g('cash', 200001), true);
  assert.equal(helpers.cashBars80g('cash', 200000), false);
  assert.equal(helpers.cashBars80g('cheque', 9_000_000), false);
  assert.equal(helpers.panNeeded({ wants80g: true, mode: 'cheque', amountPaise: 300000 }), true);
  assert.equal(helpers.panNeeded({ wants80g: true, mode: 'cheque', amountPaise: 200000 }), false);
  assert.equal(helpers.panNeeded({ wants80g: false, mode: 'cheque', amountPaise: 300000 }), false);
  assert.equal(helpers.panNeeded({ wants80g: true, mode: 'cash', amountPaise: 500000 }), false, 'cash over the limit is never 80G');
  assert.equal(helpers.paiseOf('2,50,000'), 25000000);
  assert.equal(helpers.paiseOf('12.5'), 1250);
  assert.equal(helpers.paiseOf('abc'), null);
  assert.equal(helpers.paiseOf('0'), null);
  assert.equal(helpers.money(25000000), '₹2,50,000');
  assert.equal(helpers.compactMoney(382000000), '₹38.2L');
  assert.equal(helpers.progress({ goalPaise: 400, raisedPaise: 224 }), 56);
  assert.equal(helpers.progress({ goalPaise: null, raisedPaise: 5 }), null);
  assert.equal(helpers.daysLeft({ endsOn: '2026-11-07' }, '2026-10-28'), 10);
  assert.equal(helpers.financialYearOf('2027-03-31'), '2026-27');
  assert.equal(helpers.financialYearOf('2027-04-01'), '2027-28');
  assert.notEqual(helpers.freshKey(), helpers.freshKey());
});

test('sectionStatus and writeFailure', () => {
  const base = { t, loaded: false, empty: false, failure: null, offline: false, roles: ['principal'], moduleName: 'Donations', emptyWhat: 'x', emptyNote: 'y', onRetry: noop };
  assert.equal(sectionStatus(base).kind, 'loading');
  assert.equal(sectionStatus({ ...base, loaded: true }).kind, 'ready');
  assert.equal(sectionStatus({ ...base, loaded: true, empty: true }).kind, 'empty');
  assert.equal(sectionStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(sectionStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(sectionStatus({ ...base, failure: 0, offline: true }).what, t.alumni.offline);
  assert.equal(writeFailure(t, new AlumniError(422, 'An 80G receipt above ₹2,000 needs the donor’s PAN.')), 'An 80G receipt above ₹2,000 needs the donor’s PAN.');
  assert.equal(writeFailure(t, new AlumniError(0)), t.alumni.offlineWrite);
  assert.equal(writeFailure(t, new AlumniError(500)), t.alumni.actionFailed);
});

// ------------------------------------------------------------ tabs, cells

test('the alumni office holding only alumni never asks for a donor or an amount', async () => {
  const source = fakeSource();
  const { $$, text, unmount } = await mount(source, { modules: OFFICE });
  assert.deepEqual(tabs($$), ['register']);
  assert.equal(source.calls.giving, 0, 'donations are money and are never requested without the cell');
  assert.ok(!text().includes('₹'));
  await unmount();
});

test('accounts holding only donations sees giving, and the principal sees both', async () => {
  const source = fakeSource();
  const acc = await mount(source, { modules: ACCOUNTS });
  assert.deepEqual(tabs(acc.$$), ['giving']);
  assert.equal(source.calls.register.length, 0);
  await acc.unmount();
  const both = await mount(fakeSource(), { modules: PRINCIPAL });
  assert.deepEqual(tabs(both.$$), ['giving', 'register']);
  await both.unmount();
});

test('someone holding neither cell gets the no-permission state and nothing is asked for', async () => {
  const source = fakeSource();
  const { text, $$, unmount } = await mount(source, { modules: [{ key: 'attendance', level: 'R' }] });
  assert.match(text(), new RegExp(t.states.cannotOpen(t.alumni.module)));
  assert.deepEqual(tabs($$), []);
  assert.equal(source.calls.giving + source.calls.register.length, 0);
  await unmount();
});

// -------------------------------------------------------- giving: states

test('giving loading: a skeleton, then the campaigns and donations', async () => {
  let release;
  const source = { ...fakeSource(), giving: () => new Promise((r) => (release = r)) };
  const { $, unmount } = await mount(source, { modules: ACCOUNTS });
  assert.ok($('[data-part="skeleton"]'));
  await act(async () => release(GIVING));
  await settle();
  assert.equal($('[data-part="skeleton"]'), null);
  assert.ok($('[data-campaign="c-1"]'));
  assert.equal($('[data-stat="raised"] [data-part="value"]').textContent, '₹38.2L');
  await unmount();
});

test('giving empty, read-only: the empty state', async () => {
  const { text, unmount } = await mount(fakeSource({ giving: EMPTY_GIVING }), { modules: READER });
  assert.match(text(), new RegExp(t.alumni.giving.empty));
  await unmount();
});

test('giving error and no-permission come from the API', async () => {
  const err = await mount(fakeSource({ giving: new AlumniError(500) }), { modules: ACCOUNTS });
  assert.match(err.text(), new RegExp(t.alumni.failed));
  await err.unmount();
  const refused = await mount(fakeSource({ giving: new AlumniError(403) }), { modules: ACCOUNTS });
  assert.match(refused.text(), new RegExp(t.states.cannotOpen(t.alumni.donationsModule)));
  await refused.unmount();
});

test('giving offline: the banner stays over what loaded, and nothing can be recorded', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: ACCOUNTS });
  online = false;
  await act(async () => void window.dispatchEvent(new window.Event('offline')));
  await settle();
  assert.ok($('[data-part="offline-write"]'));
  assert.equal($('[data-action="record-open"]'), null);
  online = true;
  await act(async () => void window.dispatchEvent(new window.Event('online')));
  await settle();
  await unmount();
});

// ------------------------------------------------------ giving: content

test('a donation’s PAN is drawn as the API sent it, masked, and the receipt carries the 80G particulars', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: ACCOUNTS });
  assert.match($('[data-donation="d-1"] [data-part="pan"]').textContent, /XXXXXX234F \(masked\)/);
  await click($('[data-donation="d-1"] [data-action="receipt"]'));
  await settleMotion();
  const r = $('[data-donation="d-1"] [data-part="receipt"]');
  assert.equal(r.querySelector('[data-field="number"] dd').textContent, 'DON-MAIN/2627/00001');
  assert.equal(r.querySelector('[data-field="pan"] dd').textContent, 'XXXXXX234F');
  assert.equal(r.querySelector('[data-field="words"] dd').textContent, 'Rupees Two Lakh Fifty Thousand Only');
  assert.match(r.querySelector('[data-field="registration"] dd').textContent, /AAATS1234KF20214, valid 2022-04-01 to 2030-03-31/);
  assert.match(r.querySelector('[data-field="mode"] dd').textContent, /Cheque · 004512/);
  assert.equal(r.querySelector('[data-part="eligibility"]').textContent, t.alumni.giving.receipt.eligible);
  await unmount();
});

test('cash above Rs 2,000 shows a receipt that says it carries no 80G', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: ACCOUNTS });
  await click($('[data-donation="d-2"] [data-action="receipt"]'));
  await settleMotion();
  assert.match($('[data-donation="d-2"] [data-part="eligibility"]').textContent, /80G\(5D\)/);
  await unmount();
});

test('the donation form warns on cash over Rs 2,000, and will not send an 80G gift above the threshold with no PAN', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: ACCOUNTS });
  await click($('[data-action="record-open"]'));
  assert.ok($('[data-form="donation"]').closest('[role="dialog"]'), 'the donation form opens in a dialog, not under the page');
  await settleMotion();
  await type($('#donation-name'), 'No PAN');
  await type($('#donation-amount'), '3000');
  await type($('#donation-instrument'), 'UTR1');
  assert.ok($('[data-part="pan-needed"]'));
  assert.equal($('[data-action="donation-save"]').disabled, true);
  await submit($('[data-form="donation"]'));
  assert.equal(source.calls.record.length, 0, 'nothing sent');

  await type($('#donation-pan'), 'ABCQM1234F');
  assert.ok($('[data-part="pan-invalid"]'));
  assert.equal($('[data-action="donation-save"]').disabled, true);

  await type($('#donation-pan'), '');
  await type($('#donation-mode'), 'cash');
  await type($('#donation-amount'), '5000');
  assert.ok($('[data-part="cash-no-80g"]'), 'cash over the limit is told it carries no 80G');
  assert.equal($('[data-part="pan-needed"]'), null, 'and needs no PAN for it');
  await unmount();
});

test('recording a cheque sends one keyed request, and a refusal shows the API’s sentence', async () => {
  const said = 'That campaign is closed and takes no more donations.';
  const source = fakeSource({ record: new AlumniError(409, said) });
  const { $, text, unmount } = await mount(source, { modules: ACCOUNTS });
  await click($('[data-action="record-open"]'));
  await settleMotion();
  await type($('#donation-campaign'), 'c-1');
  await type($('#donation-name'), 'Rakesh Malhotra');
  await type($('#donation-amount'), '2,50,000');
  await type($('#donation-pan'), 'abcpm1234f');
  await type($('#donation-instrument'), '004512');
  await submit($('[data-form="donation"]'));
  await settle();
  assert.equal(source.calls.record.length, 1);
  const sent = source.calls.record[0];
  assert.equal(sent.campaignId, 'c-1');
  assert.equal(sent.amountPaise, 25000000);
  assert.equal(sent.donorPan, 'ABCPM1234F');
  assert.equal(sent.mode, 'cheque');
  assert.equal(sent.instrumentRef, '004512');
  assert.equal(sent.wants80g, true);
  assert.match(sent.idempotencyKey, /^web-/);
  assert.match(text(), new RegExp(said));
  await unmount();
});

test('an online donation opens a checkout, and the notice says the receipt waits for the gateway', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: ACCOUNTS });
  await click($('[data-action="record-open"]'));
  await settleMotion();
  await type($('#donation-mode'), 'online');
  await type($('#donation-name'), 'Online Donor');
  await type($('#donation-amount'), '1500');
  await submit($('[data-form="donation"]'));
  await settle();
  assert.equal(source.calls.checkout.length, 1);
  assert.equal(source.calls.checkout[0].branchId, 'branch-main', 'the general fund names its campus');
  assert.equal(source.calls.record.length, 0);
  assert.equal($('[data-part="notice"]').textContent, t.alumni.giving.checkoutOpened('order_X1'));
  await unmount();
});

test('refund is offered to donations A only, and sends the note that cancels the receipt', async () => {
  const w = await mount(fakeSource(), { modules: ACCOUNTS });
  assert.equal(w.$('[data-action="refund-open"]'), null, 'W cannot refund');
  await w.unmount();

  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: PRINCIPAL });
  assert.equal($('[data-donation="d-3"] [data-action="refund-open"]'), null, 'nothing received, nothing to refund');
  await click($('[data-donation="d-1"] [data-action="refund-open"]'));
  assert.ok($('[data-form="refund"]').closest('[role="dialog"]'), 'the refund form opens in a dialog, not under the page');
  await settleMotion();
  assert.equal($('[data-action="refund-confirm"]').disabled, true);
  await type($('[data-form="refund"] input'), 'Cheque bounced');
  await submit($('[data-form="refund"]'));
  await settle();
  assert.deepEqual(source.calls.refund, [['d-1', 'Cheque bounced']]);
  assert.equal($('[data-part="notice"]').textContent, t.alumni.giving.refunded('DON-MAIN/2627/00001'));
  await unmount();
});

test('a read-only reader sees no write controls at all', async () => {
  const { $, unmount } = await mount(fakeSource(), { modules: READER });
  assert.ok($('[data-part="read-only"]'));
  for (const action of ['record-open', 'campaign-open', 'refund-open', 'campaign-close', 'registration-open']) {
    assert.equal($(`[data-action="${action}"]`), null, action);
  }
  await unmount();
});

test('the principal records the 80G registration; a campaign is opened and closed', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: PRINCIPAL });
  assert.equal($('[data-part="validity"]').dataset.valid, 'true');
  await click($('[data-action="registration-open"]'));
  assert.ok($('[data-form="registration"]').closest('[role="dialog"]'), 'the registration form opens in a dialog, not under the page');
  await settleMotion();
  await type($('#reg-pan'), 'BAD');
  assert.equal($('[data-action="registration-save"]').disabled, true);
  await type($('#reg-pan'), 'AAATS1234K');
  await submit($('[data-form="registration"]'));
  await settle();
  assert.equal(source.calls.setRegistration.length, 1);

  await click($('[data-campaign="c-1"] [data-action="campaign-close"]'));
  await settle();
  assert.deepEqual(source.calls.closeCampaign, ['c-1']);
  assert.equal($('[data-campaign="c-2"] [data-action="campaign-close"]'), null, 'a closed campaign is not closed again');

  await click($('[data-action="campaign-open"]'));
  assert.ok($('[data-form="campaign"]').closest('[role="dialog"]'), 'the campaign form opens in a dialog, not under the page');
  await settleMotion();
  await type($('#campaign-name'), 'Scholarship fund');
  await type($('#campaign-goal'), '15,00,000');
  await submit($('[data-form="campaign"]'));
  await settle();
  assert.equal(source.calls.addCampaign[0].goalPaise, 150000000);
  await unmount();
});

test('Form 10BD: a refusal for want of the finance permission is shown in the API’s words', async () => {
  const said = 'Form 10BD carries donors’ PANs, so it needs the finance permission.';
  const source = fakeSource({ form10bd: new AlumniError(403, said) });
  const { $, text, unmount } = await mount(source, { modules: READER });
  await click($('[data-action="form10bd"]'));
  await settle();
  assert.equal(source.calls.form10bd.length, 1);
  assert.match(source.calls.form10bd[0], /^\d{4}-\d{2}$/);
  assert.match(text(), new RegExp(said));
  await unmount();
});

// ------------------------------------------------------------ register

test('register under StrictMode: mounting is not a search, so a slow first read is kept', async () => {
  // StrictMode's second effect run used to search for '' after the pause. That
  // re-read took the token from a slower first read, and when it failed the
  // quiet refresh said nothing and the skeleton stayed.
  const base = fakeSource();
  let n = 0;
  const slow = {
    ...base,
    register: (q) => {
      base.calls.register.push(q);
      const k = ++n;
      return new Promise((resolve, reject) =>
        setTimeout(() => (k > 2 ? reject(new AlumniError(500)) : resolve(REGISTER)), 400),
      );
    },
  };
  const { $, unmount } = await mount(slow, { modules: OFFICE, strict: true });
  try {
    await act(async () => void (await new Promise((r) => setTimeout(r, 900))));
    await settle();
    // Booleans, not elements: a failing assert would print a whole DOM node.
    assert.equal(Boolean($('[data-part="skeleton"]')), false, 'the skeleton leaves');
    assert.equal(Boolean($('[data-alumnus="a-1"]')), true, 'the register is drawn');
    assert.ok(base.calls.register.length <= 2, `one read per mount run, no search: ${base.calls.register.length}`);
  } finally {
    await unmount();
  }
});

test('register: states, opt-in only, consent shown, and contact only sent with consent', async () => {
  let release;
  const slow = { ...fakeSource(), register: () => new Promise((r) => (release = r)) };
  const loading = await mount(slow, { modules: OFFICE });
  assert.ok(loading.$('[data-part="skeleton"]'));
  await act(async () => release(REGISTER));
  await settle();
  assert.ok(loading.$('[data-alumnus="a-1"]'));
  await loading.unmount();

  const empty = await mount(fakeSource({ register: EMPTY_REGISTER }), { modules: [{ key: 'alumni', level: 'R' }] });
  assert.match(empty.text(), new RegExp(t.alumni.register.empty));
  await empty.unmount();

  const err = await mount(fakeSource({ register: new AlumniError(500) }), { modules: OFFICE });
  assert.match(err.text(), new RegExp(t.alumni.failed));
  await err.unmount();

  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: OFFICE });
  assert.ok($('[data-part="opt-in-only"]'));
  assert.equal($('[data-alumnus="a-1"] [data-part="consent"]').textContent, t.alumni.register.contactable);
  assert.equal($('[data-alumnus="a-2"] [data-part="consent"]').textContent, t.alumni.register.notContactable);
  assert.equal($('[data-kind="career_talk"]').textContent.includes(t.alumni.register.giveBack.kinds.career_talk), true);

  await click($('[data-action="alumnus-open"]'));
  assert.ok($('[data-form="alumnus"]').closest('[role="dialog"]'), 'the alumnus form opens in a dialog, not under the page');
  await settleMotion();
  await type($('#alumnus-name'), 'New Alumnus');
  await type($('#alumnus-batch'), '2012');
  assert.equal($('#alumnus-email'), null, 'no email box without consent');
  await submit($('[data-form="alumnus"]'));
  await settle();
  const sent = source.calls.addAlumnus[0];
  assert.equal(sent.contactConsent, false);
  assert.equal(sent.email, undefined);
  assert.equal(sent.batchYear, 2012);
  await unmount();
});

test('register: withdrawing consent, opting out and recording give-back send what they should', async () => {
  const source = fakeSource();
  const { $, unmount } = await mount(source, { modules: OFFICE });
  await click($('[data-alumnus="a-1"] [data-action="consent-withdraw"]'));
  await settle();
  assert.deepEqual(source.calls.consent, [['a-1', false]]);
  await click($('[data-alumnus="a-2"] [data-action="opt-out-open"]'));
  await settleMotion();
  await click($('[data-alumnus="a-2"] [data-action="opt-out-confirm"]'));
  await settle();
  assert.equal(source.calls.optOut[0][0], 'a-2');
  await click($('[data-alumnus="a-1"] [data-action="give-back-open"]'));
  assert.ok($('[data-form="give-back"]').closest('[role="dialog"]'), 'the give-back form opens in a dialog, not under the page');
  await settleMotion();
  await type($('[data-dialog="give-back"] [data-form="give-back"] input:not([id^="gb-day"])'), 'Spoke to grade 12');
  await submit($('[data-dialog="give-back"] [data-form="give-back"]'));
  await settle();
  assert.equal(source.calls.giveBack[0][1].kind, 'career_talk');
  assert.equal(source.calls.giveBack[0][1].note, 'Spoke to grade 12');
  await unmount();
});

// -------------------------------------------------------- source, shell

test('the API source names the routes and reads the API’s refusal', async () => {
  const seen = [];
  const reply = (status, body) => ({ data: status < 400 ? body : undefined, error: status >= 400 ? body : undefined, response: { ok: status < 400, status } });
  const client = {
    GET: async (path, init) => {
      seen.push(['GET', path, init?.params?.query]);
      if (path === '/v1/donations/form-10bd/csv') return reply(200, 'csv');
      return reply(200, path === '/v1/donations/registration' ? { registration: null } : path.endsWith('campaigns') ? { items: [] } : { items: [], total: 0 });
    },
    POST: async (path, init) => {
      seen.push(['POST', path, init?.body]);
      return reply(422, { message: 'An 80G receipt above ₹2,000 needs the donor’s PAN.' });
    },
    PUT: async () => reply(200, { registration: null }),
  };
  const source = apiAlumniSource(client);
  await source.giving();
  assert.deepEqual(seen.filter((s) => s[0] === 'GET').map((s) => s[1]).sort(), ['/v1/donations', '/v1/donations/campaigns', '/v1/donations/overview', '/v1/donations/registration']);
  assert.equal(await source.form10bd('2026-27'), 'csv');
  await assert.rejects(
    source.record({ branchId: 'b', donorName: 'x', amountPaise: 300000, wants80g: true, mode: 'cheque', idempotencyKey: 'k12345678' }),
    (e) => e instanceof AlumniError && e.status === 422 && /PAN/.test(e.said),
  );
});

test('the rail opens the section to either cell, with an icon of its own', () => {
  const item = NAV.flatMap((g) => g.items).find((i) => i.to === '/alumni');
  assert.equal(item.module, 'alumni');
  assert.equal(item.alsoModule, 'donations');
  assert.ok(ICON_NAMES.includes(item.icon));
  assert.match(stringsFor('hi').nav.items['Alumni & donations'], /[ऀ-ॿ]/);
});

// ---------------------------------------------------------------- Hindi

test('Hindi: the screen is in Hindi', async () => {
  const hi = stringsFor('hi');
  const { $, text, unmount } = await mount(fakeSource(), { modules: PRINCIPAL, locale: 'hi' });
  assert.match(text(), new RegExp(hi.alumni.title));
  assert.equal($('[data-tab="register"]').textContent, hi.alumni.tabs.register);
  assert.equal($('[data-donation="d-1"] [data-part="status"]').textContent, hi.alumni.giving.status.received);
  await unmount();
});

test('every English string has a Hindi one, and a function is a function in both', () => {
  const en = stringsFor('en').alumni;
  const hi = stringsFor('hi').alumni;
  const walk = (a, b, path) => {
    assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), path);
    for (const key of Object.keys(a)) {
      assert.equal(typeof b[key], typeof a[key], `${path}.${key}`);
      if (typeof a[key] === 'object') walk(a[key], b[key], `${path}.${key}`);
      if (typeof a[key] === 'string') assert.notEqual(b[key], '', `${path}.${key}`);
    }
  };
  walk(en, hi, 'alumni');
  assert.match(hi.title, /[ऀ-ॿ]/);
});
