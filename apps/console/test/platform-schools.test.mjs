import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Opening a school and its page, for the platform (S4-PLT-10, 11, 12),
 * against fake APIs that record what they were asked.
 *
 * What matters: the form refuses a bad draft before anything is sent and
 * sends only what was typed; the address follows the name until it is edited;
 * the page shows the school's state and counts; suspending needs a reason and
 * sends it; a 409 reloads; a 404 is "no such school", not an error.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/platform/tenants',
  pretendToBeVisual: true,
});
const { window } = dom;
const install = (name, value) =>
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { openFromDraft, slugFrom, EMPTY_DRAFT, OpenSchoolForm } = await import('../dist-test/platform/OpenSchoolForm.js');
const { SchoolDetailScreen } = await import('../dist-test/platform/SchoolDetailScreen.js');
const { SchoolsError } = await import('../dist-test/platform/schools.source.js');
const { CampusesScreen, CampusesError, campusFromDraft } = await import('../dist-test/settings/CampusesPanel.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const hi = stringsFor('hi');

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

async function mount(element) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'op', name: 'Ops', roles: ['platform_operator'] } }) }, element));
  });
  await settle();
  return {
    container,
    q: (sel) => container.querySelector(sel) ?? window.document.querySelector(sel),
    all: (sel) => [...container.querySelectorAll(sel)],
    unmount: () => act(async () => root.unmount()),
  };
}

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

async function type(el, value) {
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : window.HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

const good = { ...EMPTY_DRAFT, name: 'Sunrise School', slug: 'sunrise', adminName: 'Anita K', adminPhone: '+91 98765 00001', planId: 'plan-1' };

test('a draft: each problem in turn, and only what was typed is sent', () => {
  assert.equal(openFromDraft({ ...good, name: 'ab' }).problem, 'name');
  assert.equal(openFromDraft({ ...good, slug: 'Sun Rise' }).problem, 'slug');
  assert.equal(openFromDraft({ ...good, adminName: ' ' }).problem, 'admin');
  assert.equal(openFromDraft({ ...good, adminPhone: '98765' }).problem, 'phone');
  assert.equal(openFromDraft({ ...good, adminEmail: 'not-an-email' }).problem, 'email');
  // Every school opens on a package (ADR-0033).
  assert.equal(openFromDraft({ ...good, planId: '' }).problem, 'plan');
  const { body } = openFromDraft({ ...good, trialDays: '400' });
  assert.equal(body.adminPhone, '+919876500001');
  assert.equal(body.trialDays, 90);
  assert.equal('adminEmail' in body, false);
  assert.equal(body.planId, 'plan-1');
});

test('an address from a name', () => {
  assert.equal(slugFrom("St. Mary's Convent, Chennai"), 'st-marys-convent-chennai');
  assert.equal(slugFrom('  ---  '), '');
});

test('the form: refused before sending, then sent, and a taken address is said', async () => {
  const sent = [];
  let reply = async (body) => ({ id: 's-9', slug: body.slug, name: body.name, adminLogin: body.adminPhone, temporaryPassword: null, trialEndsAt: null });
  const source = { open: (body) => (sent.push(body), reply(body)), profile: async () => null, setStatus: async () => null };
  const opened = [];
  const m = await mount(h(OpenSchoolForm, { source, plans: [], t, initial: { planId: 'plan-1' }, onOpened: (o) => opened.push(o), onCancel() {} }));
  await click(m.q('[data-part="open-school"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /at least 3 letters/);
  assert.equal(sent.length, 0);

  await type(m.q('[data-field="name"]'), 'Lotus Valley School');
  assert.equal(m.q('[data-field="slug"]').value, 'lotus-valley-school', 'the address follows the name');
  await type(m.q('[data-field="admin-name"]'), 'Rahul Menon');
  await type(m.q('[data-field="admin-phone"]'), '+919876500011');
  await click(m.q('[data-part="open-school"]'));
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].slug, 'lotus-valley-school');
  assert.equal(opened[0].id, 's-9');

  reply = async () => {
    throw new SchoolsError(409);
  };
  await click(m.q('[data-part="open-school"]'));
  await settle();
  assert.match(m.q('[data-part="refused"]').textContent, /taken/);
  await m.unmount();
});

test('the form refuses to open a school without a package, and starts on the only one there is', async () => {
  const sent = [];
  const source = { open: async (body) => (sent.push(body), null), profile: async () => null, setStatus: async () => null };
  const plans = [
    { id: 'plan-1', key: 'erp', name: 'ERP', state: 'active', products: ['school_erp'] },
    { id: 'plan-2', key: 'old', name: 'Old', state: 'retired', products: ['school_erp'] },
  ];
  const none = await mount(h(OpenSchoolForm, { source, plans: [], t, initial: { name: 'Lotus Valley School', adminName: 'Rahul Menon', adminPhone: '+919876500011' }, onOpened() {}, onCancel() {} }));
  await click(none.q('[data-part="open-school"]'));
  assert.match(none.q('[data-part="refused"]').textContent, /every school opens on one/);
  assert.equal(sent.length, 0);
  await none.unmount();

  const one = await mount(h(OpenSchoolForm, { source, plans, t, initial: { name: 'Lotus Valley School', adminName: 'Rahul Menon', adminPhone: '+919876500011' }, onOpened() {}, onCancel() {} }));
  await click(one.q('[data-part="open-school"]'));
  await settle();
  assert.equal(sent[0].planId, 'plan-1', 'the only active plan');
  await one.unmount();
});

test('the package is chosen from cards: name, price and products, no "No plan", sent when picked, refused until then', async () => {
  const sent = [];
  const source = { open: async (body) => (sent.push(body), null), profile: async () => null, setStatus: async () => null };
  const plans = [
    { id: 'plan-1', key: 'basic', name: 'Basic', state: 'active', priceBasis: 'per_student_year', perStudentYearPaise: 60000, monthlyPaise: 0, products: ['school_erp'] },
    { id: 'plan-2', key: 'complete', name: 'Complete', state: 'active', priceBasis: 'per_school_month', perStudentYearPaise: 0, monthlyPaise: 500000, products: ['school_erp', 'lms', 'transport'] },
    { id: 'plan-3', key: 'old', name: 'Old', state: 'retired', priceBasis: 'per_school_month', perStudentYearPaise: 0, monthlyPaise: 100, products: ['school_erp'] },
  ];
  const initial = { name: 'Lotus Valley School', adminName: 'Rahul Menon', adminPhone: '+919876500011' };
  const m = await mount(h(OpenSchoolForm, { source, plans, t, initial, onOpened() {}, onCancel() {} }));
  // A card per active package, with its price and its products by name; the retired one is not offered.
  assert.equal(m.all('[data-package]').length, 2);
  assert.equal(m.q('[data-package="plan-3"]'), null);
  assert.match(m.q('[data-package="plan-1"] [data-part="package-price"]').textContent, /₹600 per student \/ year/);
  assert.equal(m.q('[data-package="plan-2"] [data-part="package-products"]').textContent, 'School ERPLMSTransport');
  assert.doesNotMatch(m.container.textContent, /No plan/, 'no no-plan option');
  assert.equal(m.q('[data-package-choice="plan-1"]').checked, false, 'two on offer: none is chosen for them');
  // Refused until one is chosen.
  await click(m.q('[data-part="open-school"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /Choose a package/);
  assert.equal(sent.length, 0);
  await click(m.q('[data-package-choice="plan-2"]'));
  assert.equal(m.q('[data-package-choice="plan-2"]').checked, true);
  await click(m.q('[data-part="open-school"]'));
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].planId, 'plan-2');
  await m.unmount();

  // With no active package there is nothing to choose and a sentence says what to do.
  const none = await mount(h(OpenSchoolForm, { source, plans: [plans[2]], t, initial, onOpened() {}, onCancel() {} }));
  assert.match(none.q('[data-part="no-packages"]').textContent, /Make one on the Plans page/);
  await none.unmount();

  // Hindi: whole.
  const hiForm = await mount(h(OpenSchoolForm, { source, plans, t: hi, initial, onOpened() {}, onCancel() {} }));
  assert.match(hiForm.q('[data-part="package-cards"]').textContent, /पैकेज/);
  await hiForm.unmount();
});

const PROFILE = {
  id: 's-1',
  slug: 'lotus-valley',
  name: 'Lotus Valley School',
  status: 'active',
  createdAt: '2026-11-01T10:00:00.000Z',
  board: 'icse',
  city: 'Bengaluru',
  stateCode: '29',
  trialEndsAt: '2099-11-15T10:00:00.000Z',
  isSandbox: false,
  counts: { students: 120, staff: 14, users: 140, campuses: 1, classes: 8 },
  admins: [{ name: 'Rahul Menon', email: 'p@lotus.example', phone: '+919876500011' }],
  lastActivityAt: '2026-11-01T11:00:00.000Z',
};

function fakeSchools(over = {}) {
  const calls = { status: [] };
  return {
    calls,
    source: {
      open: async () => null,
      profile: over.profile ?? (async () => PROFILE),
      setStatus:
        over.setStatus ??
        (async (id, body) => {
          calls.status.push([id, body]);
          return { ...PROFILE, status: body.status };
        }),
    },
  };
}
const plans = { tenants: async () => ({ items: [], mrr: {} }), plans: async () => ({ items: [], modules: [] }) };

test('the page: state, trial, counts and principals', async () => {
  const m = await mount(h(SchoolDetailScreen, { schoolId: 's-1', schools: fakeSchools().source, plans }));
  assert.match(m.q('[data-part="school-band"]').textContent, /Lotus Valley School/);
  assert.match(m.q('[data-part="status"]').textContent, /Active/);
  assert.match(m.q('[data-part="trial"]').textContent, /Trial until/);
  assert.match(m.q('[data-count="students"]').textContent, /120/);
  assert.match(m.q('[data-part="principals"]').textContent, /Rahul Menon/);
  assert.match(m.q('[data-part="plan-card"]').textContent, /Not on a plan/);
  await m.unmount();
});

test('suspending needs a reason, then sends it and shows the school suspended', async () => {
  const { source, calls } = fakeSchools();
  const m = await mount(h(SchoolDetailScreen, { schoolId: 's-1', schools: source, plans }));
  await click(m.q('[data-part="suspend"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /Say why/);
  assert.equal(calls.status.length, 0);
  await type(m.q('[data-field="status-reason"]'), 'Fees unpaid for three months');
  await click(m.q('[data-part="suspend"]'));
  await settle();
  assert.deepEqual(calls.status, [['s-1', { status: 'suspended', reason: 'Fees unpaid for three months' }]]);
  assert.match(m.q('[data-part="status"]').textContent, /Suspended/);
  assert.ok(m.q('[data-part="reopen"]'), 'reopening is offered next');
  await m.unmount();
});

test('a 404 is no such school; a 403 is no permission', async () => {
  const missing = await mount(
    h(SchoolDetailScreen, {
      schoolId: 'x',
      schools: fakeSchools({ profile: async () => { throw new SchoolsError(404); } }).source,
      plans,
    }),
  );
  assert.match(missing.container.textContent, /no such school/);
  await missing.unmount();
  const denied = await mount(
    h(SchoolDetailScreen, {
      schoolId: 'x',
      schools: fakeSchools({ profile: async () => { throw new SchoolsError(403); } }).source,
      plans,
    }),
  );
  assert.match(denied.container.textContent, /platform tenants/);
  await denied.unmount();
});

test('Hindi has every key', () => {
  for (const key of Object.keys(t.platformSchool)) assert.ok(key in hi.platformSchool, `hi lacks ${key}`);
  for (const key of Object.keys(t.platformSchool.problems)) assert.notEqual(hi.platformSchool.problems[key], t.platformSchool.problems[key]);
});

test('campuses: a draft is checked; adding sends only what was typed; a refused close says why', async () => {
  assert.equal(campusFromDraft({ name: 'x', code: '', address: '', stateCode: '' }, false).problem, 'name');
  assert.equal(campusFromDraft({ name: 'North', code: 'bad code', address: '', stateCode: '' }, false).problem, 'code');
  assert.deepEqual(campusFromDraft({ name: ' Velachery Campus ', code: '', address: '', stateCode: '33' }, false).body, { name: 'Velachery Campus', stateCode: '33' });

  const list = [
    { id: 'c1', code: 'MAIN', name: 'Anna Nagar Campus', address: null, stateCode: '33', status: 'active', students: 120, staff: 10, classes: 7, createdAt: '2026-01-01T00:00:00Z' },
  ];
  const sent = [];
  let reloaded = 0;
  const source = {
    list: async () => list,
    add: async (body) => {
      sent.push(body);
      const made = { id: 'c2', code: 'VELACHERY', name: body.name, address: null, stateCode: body.stateCode ?? null, status: 'active', students: 0, staff: 0, classes: 0, createdAt: '2026-11-02T00:00:00Z' };
      list.push(made);
      return made;
    },
    change: async () => {
      throw new CampusesError(409, '120 children are enrolled at this campus. Move them before closing it.');
    },
  };
  const m = await mount(h(CampusesScreen, { source, onChanged: () => (reloaded += 1) }));
  assert.equal(m.container.querySelectorAll('[data-campus]').length, 1);
  await click(m.q('[data-part="add-campus"]'));
  assert.ok(m.q('[data-field="campus-name"]').closest('[role="dialog"]'), 'the campus form opens in a dialog, not under the page');
  await type(m.q('[data-field="campus-name"]'), 'Velachery Campus');
  await type(m.q('[data-field="campus-state"]'), '33');
  await click(m.q('[data-part="save-campus"]'));
  await settle();
  assert.deepEqual(sent, [{ name: 'Velachery Campus', stateCode: '33' }]);
  assert.ok(m.q('[data-campus="VELACHERY"]'), 'the new campus is listed');
  assert.equal(reloaded, 1, 'the campus picker is reloaded');
  await click(m.q('[data-campus="MAIN"] [data-part="toggle-campus"]'));
  await settle();
  assert.match(m.q('[data-campus="MAIN"] [data-part="refused"]').textContent, /120 children are enrolled/);
  await m.unmount();
});
