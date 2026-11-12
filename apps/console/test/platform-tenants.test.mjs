import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Schools, plans and MRR (S4-PLT-01), against a fake API that records what it
 * was asked.
 *
 * What matters: all five states; a refusal of 403 is "no permission", not an
 * error; a draft with a problem is refused before anything is sent; a change
 * that would close a module holding data is shown and needs a second,
 * deliberate press; any other 409 is "already on that plan" and records
 * nothing; offline sends nothing; the MRR says it is not billing; Hindi is
 * whole.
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
window.matchMedia ??= () => ({
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
});
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
window.HTMLElement.prototype.scrollIntoView ??= () => {};
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { PlatformTenantsScreen, tenantsStatus, assignFromDraft, planFromDraft, rupees, day, inRange, moduleName } = await import(
  '../dist-test/platform/PlatformTenantsScreen.js'
);
const { PlansError } = await import('../dist-test/platform/plans.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const hi = stringsFor('hi');
const noop = () => undefined;

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

async function mount(source, { locale, section, props = {} } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const element = h(PlatformTenantsScreen, { source, ...(section ? { section } : {}), ...props });
  const screen = locale ? h(LanguageProvider, { locale, setLocale: noop }, element) : element;
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'op', name: 'Ops', roles: ['platform_operator'] } }) }, screen));
  });
  await settle();
  return {
    container,
    q: (sel) => container.querySelector(sel),
    all: (sel) => [...container.querySelectorAll(sel)],
    unmount: () => act(async () => root.unmount()),
  };
}

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

async function type(el, value) {
  const proto =
    el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement
      : el.tagName === 'SELECT'
        ? window.HTMLSelectElement
        : window.HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}

/**
 * Picks an option from one of the console's Radix selects: opened from the
 * keyboard, as nothing in jsdom lays out a pointer target, and the option
 * chosen from the portal it opens into.
 */
async function choose(scope, label, option) {
  const trigger = scope.querySelector(`[role="combobox"][aria-label="${label}"]`);
  await act(async () => {
    trigger.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  await click([...window.document.querySelectorAll('[role="option"]')].find((o) => o.textContent.startsWith(option)));
}

const MODULES = ['student_records', 'attendance', 'library', 'transport'];
// What a package is made of, as the plan list carries it (ADR-0033).
const CATALOGUE = {
  products: [
    {
      key: 'school_erp',
      name: 'School ERP',
      modules: ['student_records', 'attendance', 'library'],
      optionalModules: [{ key: 'library', name: 'Library', permissionKeys: ['library'] }],
    },
    { key: 'transport', name: 'Transport', modules: ['transport'], optionalModules: [] },
  ],
  sharedModules: ['student_records'],
};
const plan = (over = {}) => ({
  id: 'plan-full',
  key: 'full',
  name: 'Full',
  monthlyPaise: 1_500_000,
  studentCap: 2000,
  modules: MODULES,
  products: ['school_erp', 'transport'],
  optionalModules: ['library'],
  state: 'active',
  schools: 1,
  createdAt: '2026-02-03T10:00:00.000Z',
  updatedAt: '2026-10-20T10:00:00.000Z',
  ...over,
});
const lite = plan({ id: 'plan-lite', key: 'lite', name: 'Lite', monthlyPaise: 200_000, studentCap: null, modules: ['attendance'], products: ['school_erp'], optionalModules: [], schools: 0 });

const school = (over = {}) => ({
  id: 'sch-1',
  slug: 'greenwood',
  name: 'Greenwood Public',
  createdAt: '2026-01-01T00:00:00.000Z',
  plan: { id: 'plan-full', key: 'full', name: 'Full', monthlyPaise: 1_500_000 },
  planSince: '2026-06-01T00:00:00.000Z',
  scheduled: null,
  modules: MODULES,
  products: ['school_erp', 'transport'],
  closedModules: [],
  campuses: 1,
  closedCampuses: 0,
  ...over,
});
const overview = (over = {}) => ({
  items: [
    school(),
    school({
      id: 'sch-2',
      name: 'Riverdale High',
      plan: null,
      planSince: null,
      modules: MODULES,
      scheduled: { plan: { id: 'plan-lite', key: 'lite', name: 'Lite', monthlyPaise: 200_000 }, effectiveFrom: '2026-12-01T00:00:00.000Z' },
    }),
    school({ id: 'sch-3', name: 'Lakeside', createdAt: '2026-09-15T08:00:00.000Z', modules: ['attendance'], products: ['school_erp'], closedModules: ['student_records', 'library', 'transport'], campuses: 3, closedCampuses: 1 }),
  ],
  mrr: {
    currentPaise: 3_000_000,
    currentAnnualPaise: 36_000_000,
    afterScheduledAnnualPaise: 38_400_000,
    afterScheduledPaise: 3_200_000,
    schoolsOnPlan: 2,
    schoolsWithoutPlan: 1,
    byPlan: [],
    basis: 'Plan list prices per month. It is not billing: no invoices, discounts or tax.',
  },
  ...over,
});

function fake({ load, plans, assign, createPlan, updatePlan } = {}) {
  const calls = { tenants: 0, assign: [], createPlan: [], updatePlan: [] };
  return {
    calls,
    source: {
      async tenants() {
        calls.tenants += 1;
        if (load) return load(calls.tenants);
        return overview();
      },
      async plans() {
        return plans ? plans() : { items: [plan(), lite], modules: MODULES, ...CATALOGUE };
      },
      async assign(id, body) {
        calls.assign.push({ id, body });
        if (assign) return assign(calls.assign.length);
        return {};
      },
      async createPlan(body) {
        calls.createPlan.push(body);
        if (createPlan) return createPlan();
        return plan();
      },
      async updatePlan(id, body) {
        calls.updatePlan.push({ id, body });
        if (updatePlan) return updatePlan();
        return plan();
      },
    },
  };
}

async function openAssign(m, schoolId = 'sch-1') {
  await click(m.q(`[data-tenant="${schoolId}"] [data-part="change-plan"]`));
  await settle();
  return window.document.querySelector('[data-dialog="assign"] [data-form="assign"]');
}

/** Chooses a package card by its name, as a person clicks it. */
async function pickPackage(form, name) {
  const card = [...form.querySelectorAll('[data-package]')].find((c) => c.textContent.includes(name));
  await click(card.querySelector('input'));
}

test('loading: a skeleton that mirrors the cards', async () => {
  const m = await mount({ tenants: () => new Promise(() => {}), plans: () => new Promise(() => {}) });
  assert.ok(m.q('[data-skeleton="platform-tenants"]'));
  await m.unmount();
});

test('empty: nothing at all says so', async () => {
  const { source } = fake({
    load: () => overview({ items: [] }),
    plans: () => ({ items: [], modules: MODULES }),
  });
  const m = await mount(source);
  assert.match(m.container.textContent, /No schools or plans yet/);
  await m.unmount();
});

test('no permission: a caller without the platform cell is told, not shown an error', async () => {
  const { source } = fake({
    load: async () => {
      throw new PlansError(403);
    },
  });
  const m = await mount(source);
  assert.match(m.container.textContent, /schools and plans/);
  assert.equal(window.document.querySelector('[data-dialog="assign"] [data-form="assign"]'), null);
  assert.equal(m.q('[data-part="tenants"]'), null);
  await m.unmount();
});

test('error then retry; and offline says offline', async () => {
  const { source } = fake({
    load: async (n) => {
      if (n === 1) throw new PlansError(502);
      return overview();
    },
  });
  const m = await mount(source);
  assert.match(m.container.textContent, /could not be loaded/);
  await click(m.all('button').find((b) => b.textContent === 'Try again'));
  await settle();
  assert.ok(m.q('[data-part="mrr"]'));
  await m.unmount();

  const off = await mount(
    fake({
      load: async () => {
        throw new PlansError(0);
      },
    }).source,
  );
  assert.match(off.container.textContent, /You are offline/);
  await off.unmount();
});

test('ready: MRR with its basis, each school with plan and modules, scheduled changes, and the plans', async () => {
  const m = await mount(fake().source);
  // A year, not a month: plans are sold per student per year.
  assert.match(m.q('[data-part="mrr-now"]').textContent, /₹3,60,000/);
  assert.match(m.q('[data-part="mrr-after"]').textContent, /₹3,84,000/);
  assert.match(m.q('[data-part="mrr"]').textContent, /Annual recurring revenue/);
  // Every active plan is listed, with how many schools are on it - none is still a row.
  assert.ok(m.q('[data-plan-row="full"]'));
  assert.match(m.q('[data-plan-row="lite"] [data-part="plan-schools"]').textContent, /0 schools/);
  assert.match(m.q('[data-part="mrr-basis"]').textContent, /not billing/);
  assert.match(m.q('[data-part="mrr-counts"]').textContent, /1 school with no plan, counted at nothing/);
  assert.equal(m.all('[data-tenant]').length, 3);
  assert.match(m.q('[data-tenant="sch-3"] [data-part="joined"]').textContent, /15 Sept? 2026/);
  assert.match(m.q('[data-tenant="sch-1"]').textContent, /since 1 Jun 2026/i);
  assert.match(m.q('[data-tenant="sch-2"]').textContent, /No plan: nothing closed/);
  assert.match(m.q('[data-tenant="sch-2"]').textContent, /Lite from 2026-12-01/);
  assert.match(m.q('[data-tenant="sch-3"] [data-part="module-counts"]').textContent, /1 open, 3 closed/);
  assert.match(m.q('[data-tenant="sch-3"] [data-part="campuses"]').textContent, /3 campuses, 1 closed/);
  assert.match(m.q('[data-tenant="sch-1"] [data-part="campuses"]').textContent, /^1 campus$/);
  const closed = m.q('[data-tenant="sch-3"] [data-part="closed-modules"]');
  assert.equal(closed.textContent, 'LibraryStudentsTransport', 'closed modules by name, as chips, in order');
  assert.doesNotMatch(closed.textContent, /_/, 'a module key on the card');
  // The plans live on a page of their own now (owner, 2026-11-01).
  assert.equal(m.all('[data-plan]').length, 0);
  await m.unmount();

  const plans = await mount(fake().source, { section: 'plans' });
  assert.equal(plans.q('[data-part="mrr"]'), null);
  assert.equal(plans.all('[data-tenant]').length, 0);
  assert.equal(plans.all('[data-plan]').length, 2);
  assert.match(plans.q('[data-plan="plan-lite"]').textContent, /Uncapped/);
  // Cards by default, each with when it was made and last changed.
  assert.match(plans.q('[data-plan="plan-full"] [data-part="plan-created"]').textContent, /3 Feb 2026/);
  assert.match(plans.q('[data-plan="plan-full"] [data-part="plan-updated"]').textContent, /20 Oct 2026/);
  await click(plans.q('[data-part="plans-view"] [data-view="table"]'));
  assert.equal(plans.all('tr[data-plan]').length, 2);
  assert.match(plans.q('tr[data-plan="plan-full"]').textContent, /3 Feb 2026/);
  await plans.unmount();
});

test('schools: the search and the plan filter narrow the list, and Clear brings it back', async () => {
  const m = await mount(fake().source);
  const search = m.q('[data-part="tenants-toolbar"] [data-part="search"]');
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    set.call(search, 'zzz-no-school');
    search.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await settle();
  assert.equal(m.all('[data-tenant]').length, 0);
  assert.ok(m.q('[data-part="no-match"]'));
  await click(m.q('[data-part="clear-filters"]'));
  assert.equal(m.all('[data-tenant]').length, 3);
  assert.equal(m.q('[data-part="clear-filters"]'), null);
  await m.unmount();
});

test('a change without a plan or a reason is refused before anything is sent', async () => {
  const { source, calls } = fake();
  const m = await mount(source);
  const form = await openAssign(m);
  await click(form.querySelector('[data-part="assign"]'));
  assert.match(form.querySelector('[data-part="refused"]').textContent, /Choose a package first/);
  await pickPackage(form, 'Lite');
  await click(form.querySelector('[data-part="assign"]'));
  assert.match(form.querySelector('[data-part="refused"]').textContent, /Say why/);
  await type(form.querySelector('[data-field="reason"]'), 'Moving down');
  await type(form.querySelector('[data-field="from"]'), '2020-01-01T00:00');
  await click(form.querySelector('[data-part="assign"]'));
  assert.match(form.querySelector('[data-part="refused"]').textContent, /cannot start in the past/);
  assert.equal(calls.assign.length, 0);
  await m.unmount();
});

test('a good change is sent with its reason and date, then the list reloads', async () => {
  const { source, calls } = fake();
  const m = await mount(source);
  const form = await openAssign(m);
  await pickPackage(form, 'Lite');
  await type(form.querySelector('[data-field="from"]'), '2099-01-01T00:00');
  await type(form.querySelector('[data-field="reason"]'), 'New term');
  await click(form.querySelector('[data-part="assign"]'));
  await settle();
  assert.equal(calls.assign.length, 1);
  assert.equal(calls.assign[0].id, 'sch-1');
  assert.equal(calls.assign[0].body.planId, 'plan-lite');
  assert.equal(calls.assign[0].body.reason, 'New term');
  assert.equal(new Date(calls.assign[0].body.effectiveFrom).getFullYear(), 2099);
  assert.equal(calls.tenants, 2);
  assert.match(m.q('[data-part="tenants-message"]').textContent, /Plan recorded/);
  assert.equal(window.document.querySelector('[data-dialog="assign"] [data-form="assign"]'), null);
  await m.unmount();
});

test('a downgrade that strands data names the modules and needs a second, deliberate press', async () => {
  const { source, calls } = fake({
    assign: async (n) => {
      if (n === 1) throw new PlansError(409, 'This closes student_records', 'closes_modules_with_data', ['student_records']);
      return {};
    },
  });
  const m = await mount(source);
  const form = await openAssign(m);
  await pickPackage(form, 'Lite');
  await type(form.querySelector('[data-field="reason"]'), 'Moving down');
  await click(form.querySelector('[data-part="assign"]'));
  await settle();
  assert.match(form.querySelector('[data-part="refused"]').textContent, /student_records, which the school holds data in/);
  assert.match(form.querySelector('[data-part="refused"]').textContent, /kept, not deleted/);
  assert.equal(form.querySelector('[data-part="assign"]'), null, 'the plain button is replaced by the confirming one');
  assert.equal(calls.assign.length, 1);
  assert.equal(calls.assign[0].body.acknowledgeClosedModules, undefined);

  await click(form.querySelector('[data-part="confirm-close"]'));
  await settle();
  assert.equal(calls.assign.length, 2);
  assert.deepEqual(calls.assign[1].body.acknowledgeClosedModules, ['student_records']);
  assert.match(m.q('[data-part="tenants-message"]').textContent, /Plan recorded/);
  await m.unmount();
});

test('a double change: the plain 409 says nothing was recorded and keeps the form open', async () => {
  const { source, calls } = fake({
    assign: async () => {
      throw new PlansError(409, 'The school is already on Lite at that moment.');
    },
  });
  const m = await mount(source);
  const form = await openAssign(m);
  await pickPackage(form, 'Lite');
  await type(form.querySelector('[data-field="reason"]'), 'Pressed twice');
  await click(form.querySelector('[data-part="assign"]'));
  await settle();
  assert.match(form.querySelector('[data-part="refused"]').textContent, /already on this plan.*Nothing was recorded/);
  assert.ok(form.querySelector('[data-part="assign"]'), 'no confirm button for a plain conflict');
  assert.equal(calls.assign.length, 1);
  assert.equal(calls.tenants, 1, 'no reload, nothing changed');
  await m.unmount();
});

test('a reader is told they may not change, and offline sends nothing', async () => {
  const denied = fake({
    assign: async () => {
      throw new PlansError(403);
    },
  });
  const m = await mount(denied.source);
  const form = await openAssign(m);
  await pickPackage(form, 'Lite');
  await type(form.querySelector('[data-field="reason"]'), 'Trying');
  await click(form.querySelector('[data-part="assign"]'));
  await settle();
  assert.match(form.querySelector('[data-part="refused"]').textContent, /read schools and plans but not change/);
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
  try {
    await click(form.querySelector('[data-part="assign"]'));
    assert.match(form.querySelector('[data-part="refused"]').textContent, /You are offline/);
    assert.equal(denied.calls.assign.length, 1);
  } finally {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
  }
  await m.unmount();
});

test('a new plan: a bad key is refused here, a good one is sent in paise with the products and optional modules picked', async () => {
  const { source, calls } = fake();
  const m = await mount(source, { section: 'plans' });
  await click(m.q('[data-part="new-plan"]'));
  await settle();
  const form = window.document.querySelector('[data-dialog="plan"] [data-form="plan"]');
  // A card per product (two in this catalogue), none ticked yet; no list of permission keys.
  assert.equal(form.querySelectorAll('[data-product]').length, 2);
  assert.equal(form.querySelector('[data-module]'), null);
  await type(form.querySelector('[data-field="key"]'), 'Bad Key');
  await type(form.querySelector('[data-field="name"]'), 'Starter');
  await type(form.querySelector('[data-field="price"]'), '999.5');
  await click(form.querySelector('[data-part="save-plan"]'));
  assert.match(form.querySelector('[data-part="refused"]').textContent, /2 to 32 characters/);
  assert.equal(calls.createPlan.length, 0);

  await type(form.querySelector('[data-field="key"]'), 'starter');
  await click(form.querySelector('[data-part="save-plan"]'));
  assert.match(form.querySelector('[data-part="refused"]').textContent, /Tick at least one product/);
  assert.equal(calls.createPlan.length, 0);

  // Ticking the ERP shows its optional module, on; core modules are counted, not choosable.
  assert.equal(form.querySelector('[data-optional="library"]'), null);
  await click(form.querySelector('[data-product-toggle="school_erp"]'));
  const library = form.querySelector('[data-optional="library"]');
  assert.equal(library.checked, true);
  assert.match(form.querySelector('[data-product="school_erp"] [data-part="core-included"]').textContent, /2 core modules, included/);
  await click(library);
  await click(form.querySelector('[data-part="save-plan"]'));
  await settle();
  assert.equal(calls.createPlan.length, 1);
  assert.deepEqual(calls.createPlan[0], {
    key: 'starter',
    name: 'Starter',
    // A new plan is priced per student per year by default (owner, 2026-11-01).
    priceBasis: 'per_student_year',
    perStudentYearPaise: 99950,
    monthlyPaise: 0,
    studentCap: null,
    products: ['school_erp'],
    optionalModules: [],
  });
  assert.match(m.q('[data-part="tenants-message"]').textContent, /Plan saved/);
  await m.unmount();
});

test('unticking a product takes its optional modules with it, and ticking brings them back on', async () => {
  const { source, calls } = fake();
  const m = await mount(source, { section: 'plans' });
  await click(m.q('[data-part="new-plan"]'));
  await settle();
  const form = window.document.querySelector('[data-dialog="plan"] [data-form="plan"]');
  await type(form.querySelector('[data-field="key"]'), 'both');
  await type(form.querySelector('[data-field="name"]'), 'Both');
  await type(form.querySelector('[data-field="price"]'), '100');
  await click(form.querySelector('[data-product-toggle="school_erp"]'));
  await click(form.querySelector('[data-optional="library"]'));
  await click(form.querySelector('[data-product-toggle="transport"]'));
  // Off and on again: the module is back on, not left off.
  await click(form.querySelector('[data-product-toggle="school_erp"]'));
  assert.equal(form.querySelector('[data-optional="library"]'), null);
  await click(form.querySelector('[data-product-toggle="school_erp"]'));
  assert.equal(form.querySelector('[data-optional="library"]').checked, true);
  await click(form.querySelector('[data-part="save-plan"]'));
  await settle();
  assert.deepEqual(calls.createPlan[0].products, ['transport', 'school_erp']);
  assert.deepEqual(calls.createPlan[0].optionalModules, ['library']);
  await m.unmount();
});

test('editing a plan schools are on is allowed and says how many it reaches; a price edit sends no package', async () => {
  const { source, calls } = fake({
    updatePlan: async () => ({ ...plan(), applied: null }),
  });
  const m = await mount(source, { section: 'plans' });
  // In use by one school: the package controls work, and the note says the change reaches it.
  await click(m.q('[data-plan="plan-full"] [data-part="edit-plan"]'));
  await settle();
  const form = window.document.querySelector('[data-dialog="plan"] [data-form="plan"]');
  assert.equal(form.querySelector('[data-field="key"]').disabled, true, 'the key does not change');
  assert.equal(form.querySelector('[data-product-toggle="transport"]').disabled, false);
  assert.equal(form.querySelector('[data-optional="library"]').disabled, false);
  assert.equal(form.querySelector('[data-part="package-applies"]').textContent, 'Changes apply to 1 school on this package.');
  await type(form.querySelector('[data-field="price"]'), '16000');
  await click(form.querySelector('[data-part="save-plan"]'));
  await settle();
  assert.equal(calls.updatePlan.length, 1);
  assert.equal(calls.updatePlan[0].body.products, undefined, 'a price edit sends no package');
  assert.equal(m.q('[data-part="tenants-message"]').textContent, t.platformTenants.saved);
  await m.unmount();
});

test('a package edit that closes data-holding modules names each school and its modules, and resends acknowledged', async () => {
  const closing = [
    { schoolId: 'sch-1', schoolName: 'Greenwood Public', modules: ['library'] },
    { schoolId: 'sch-2', schoolName: 'Riverdale High', modules: ['library', 'exams_grading'] },
  ];
  const { source, calls } = fake({
    plans: async () => ({ items: [plan({ schools: 2 }), lite], modules: MODULES, ...CATALOGUE }),
    updatePlan: async () => {
      if (calls.updatePlan.length === 1) throw new PlansError(409, 'This edit closes modules.', 'package_closes_modules', [], closing);
      return {
        ...plan({ schools: 2 }),
        applied: { schools: 2, scheduledSchools: 1, items: [{ schoolId: 'sch-1' }, { schoolId: 'sch-2' }, { schoolId: 'sch-3' }] },
      };
    },
  });
  const m = await mount(source, { section: 'plans' });
  await click(m.q('[data-plan="plan-full"] [data-part="edit-plan"]'));
  await settle();
  const form = window.document.querySelector('[data-dialog="plan"] [data-form="plan"]');
  assert.equal(form.querySelector('[data-part="package-applies"]').textContent, 'Changes apply to 2 schools on this package.');
  await click(form.querySelector('[data-optional="library"]'));
  await click(form.querySelector('[data-part="save-plan"]'));
  await settle();
  assert.equal(calls.updatePlan.length, 1);
  assert.equal(calls.updatePlan[0].body.acknowledgeClosedModules, undefined, 'the first press acknowledges nothing');

  // The dialog stays, and names which school loses which module, by name.
  const panel = window.document.querySelector('[data-dialog="plan"] [data-part="package-closes"]');
  assert.ok(panel, 'the schools are named');
  assert.match(panel.textContent, /hold data in/);
  assert.equal(panel.querySelector('[data-school="sch-1"]').textContent, 'Greenwood Public: Library');
  assert.equal(
    panel.querySelector('[data-school="sch-2"]').textContent,
    `Riverdale High: Library, ${moduleName(t, 'exams_grading')}`,
  );
  assert.equal(window.document.querySelector('[data-dialog="plan"] [data-part="save-plan"]'), null, 'saving again is the deliberate button');

  await click(window.document.querySelector('[data-dialog="plan"] [data-part="close-and-save"]'));
  await settle();
  assert.equal(calls.updatePlan.length, 2);
  assert.deepEqual(calls.updatePlan[1].body.acknowledgeClosedModules, [
    { schoolId: 'sch-1', modules: ['library'] },
    { schoolId: 'sch-2', modules: ['library', 'exams_grading'] },
  ]);
  assert.deepEqual(calls.updatePlan[1].body.optionalModules, calls.updatePlan[0].body.optionalModules, 'the same package, acknowledged');
  assert.equal(window.document.querySelector('[data-dialog="plan"]'), null, 'the dialog closes once saved');
  assert.equal(m.q('[data-part="tenants-message"]').textContent, t.platformTenants.savedApplied(2, 1));
  assert.match(t.platformTenants.savedApplied(2, 1), /2 schools were moved to the new package, and 1 school scheduled onto it gets it/);
  await m.unmount();
});

test('ticking the package again after the warning drops it: the next save asks the API afresh', async () => {
  const { source, calls } = fake({
    updatePlan: async () => {
      if (calls.updatePlan.length === 1) {
        throw new PlansError(409, 'x', 'package_closes_modules', [], [
          { schoolId: 'sch-1', schoolName: 'Greenwood Public', modules: ['library'] },
        ]);
      }
      return { ...plan(), applied: null };
    },
  });
  const m = await mount(source, { section: 'plans' });
  await click(m.q('[data-plan="plan-full"] [data-part="edit-plan"]'));
  await settle();
  const form = window.document.querySelector('[data-dialog="plan"] [data-form="plan"]');
  await click(form.querySelector('[data-optional="library"]'));
  await click(form.querySelector('[data-part="save-plan"]'));
  await settle();
  assert.ok(window.document.querySelector('[data-dialog="plan"] [data-part="package-closes"]'));
  await click(form.querySelector('[data-optional="library"]'));
  assert.equal(window.document.querySelector('[data-dialog="plan"] [data-part="package-closes"]'), null);
  await click(window.document.querySelector('[data-dialog="plan"] [data-part="save-plan"]'));
  await settle();
  assert.equal(calls.updatePlan.length, 2);
  assert.equal(calls.updatePlan[1].body.acknowledgeClosedModules, undefined);
  await m.unmount();
});

test('a plan nobody is on sends the package only when it changed, and has no note', async () => {
  const { source, calls } = fake({
    plans: async () => ({
      items: [plan(), plan({ id: 'plan-free', key: 'free', name: 'Free', schools: 0, products: ['school_erp'], optionalModules: ['library'] })],
      modules: MODULES,
      ...CATALOGUE,
    }),
    updatePlan: async () => ({ ...plan(), applied: null }),
  });
  const m = await mount(source, { section: 'plans' });
  await click(m.q('[data-plan="plan-free"] [data-part="edit-plan"]'));
  await settle();
  await settle();
  const form = window.document.querySelector('[data-dialog="plan"] [data-form="plan"]');
  assert.equal(form.querySelector('[data-part="package-applies"]'), null);
  await click(form.querySelector('[data-optional="library"]'));
  await click(form.querySelector('[data-product-toggle="transport"]'));
  await click(form.querySelector('[data-part="save-plan"]'));
  await settle();
  assert.equal(calls.updatePlan.length, 1);
  assert.deepEqual(calls.updatePlan[0].body.products, ['school_erp', 'transport']);
  assert.deepEqual(calls.updatePlan[0].body.optionalModules, []);
  assert.equal(calls.updatePlan[0].body.modules, undefined, 'the module list is the API’s to derive');
  await m.unmount();
});

test('the plans list shows each package as product chips, by name, not a module count', async () => {
  const m = await mount(fake().source, { section: 'plans' });
  const full = m.q('[data-plan="plan-full"] [data-part="plan-products"]');
  assert.equal(full.textContent, 'School ERPTransport');
  assert.equal(m.q('[data-plan="plan-lite"] [data-part="plan-products"]').textContent, 'School ERP');
  assert.doesNotMatch(full.textContent, /_/, 'a product key on the card');
  assert.match(m.q('[data-plan="plan-full"] [data-part="plan-optional"]').textContent, /1 optional module included/);
  await click(m.q('[data-part="plans-view"] [data-view="table"]'));
  assert.equal(m.q('tr[data-plan="plan-full"] [data-part="plan-products"]').textContent, 'School ERPTransport');
  await m.unmount();
});

test('dates: read as a day, and a range is inclusive and open at either end', () => {
  assert.equal(day('2026-02-03T10:00:00.000Z'), '3 Feb 2026');
  const at = '2026-09-15T08:00:00.000Z';
  assert.ok(inRange(at, '', ''));
  assert.ok(inRange(at, '2026-09-15', '2026-09-15'));
  assert.ok(inRange(at, '2026-09-01', ''));
  assert.ok(!inRange(at, '2026-09-16', ''));
  assert.ok(!inRange(at, '', '2026-09-14'));
});

test('drafts: each problem in turn', () => {
  const now = Date.parse('2026-10-28T00:00:00Z');
  assert.equal(assignFromDraft({ planId: '', effectiveFrom: '', reason: 'why' }, now).problem, 'plan');
  assert.equal(assignFromDraft({ planId: 'p', effectiveFrom: '', reason: ' ' }, now).problem, 'reason');
  assert.equal(assignFromDraft({ planId: 'p', effectiveFrom: '2026-10-01T00:00', reason: 'why' }, now).problem, 'start');
  assert.equal(assignFromDraft({ planId: 'p', effectiveFrom: '', reason: 'why' }, now).body.effectiveFrom, undefined);
  const ok = { key: 'ok', name: 'Ok', price: '0', cap: '', products: ['school_erp'], optionalModules: [], retired: false };
  assert.equal(planFromDraft(ok, false).body.monthlyPaise, 0);
  assert.equal(planFromDraft({ ...ok, products: [] }, false).problem, 'products');
  assert.equal(planFromDraft({ ...ok, key: 'A' }, false).problem, 'key');
  assert.equal(planFromDraft({ ...ok, key: 'A' }, true).body.name, 'Ok', 'the key is not checked when editing');
  assert.equal(planFromDraft({ ...ok, name: ' ' }, false).problem, 'name');
  assert.equal(planFromDraft({ ...ok, price: '-1' }, false).problem, 'price');
  assert.equal(planFromDraft({ ...ok, price: '' }, false).problem, 'price');
  assert.equal(planFromDraft({ ...ok, cap: '1.5' }, false).problem, 'cap');
  assert.equal(planFromDraft({ ...ok, retired: true }, true).body.state, 'retired');
  assert.equal(rupees(1_500_000), '₹15,000');
});

test('tenantsStatus maps every failure to its state', () => {
  const base = { t, loaded: null, roles: [], onRetry: noop };
  assert.equal(tenantsStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(tenantsStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(tenantsStatus({ ...base, failure: null }).kind, 'loading');
  const loaded = { overview: overview(), plans: [plan()], modules: MODULES };
  assert.equal(tenantsStatus({ ...base, failure: null, loaded }).kind, 'ready');
  assert.equal(
    tenantsStatus({ ...base, failure: null, loaded: { ...loaded, overview: overview({ items: [] }), plans: [] } }).kind,
    'empty',
  );
});

test('Hindi: the screen and every problem are translated', async () => {
  const m = await mount(fake().source, { locale: 'hi' });
  assert.match(m.container.textContent, /स्कूल/);
  assert.match(m.container.textContent, /पैकेज बदलें/);
  for (const key of Object.keys(t.platformTenants.problems)) {
    assert.ok(hi.platformTenants.problems[key] && hi.platformTenants.problems[key] !== t.platformTenants.problems[key], key);
  }
  for (const key of Object.keys(t.platformTenants)) {
    assert.ok(key in hi.platformTenants, `hi lacks ${key}`);
  }
  // Editing a package schools are on (S4-API-62): translated, not copied.
  assert.match(hi.platformTenants.planAppliesTo(3), /3 स्कूलों/);
  assert.notEqual(hi.platformTenants.planAppliesTo(3), t.platformTenants.planAppliesTo(3));
  assert.notEqual(hi.platformTenants.packageClosesLead, t.platformTenants.packageClosesLead);
  assert.notEqual(hi.platformTenants.packageClosesConfirm, t.platformTenants.packageClosesConfirm);
  assert.match(hi.platformTenants.savedApplied(2, 0), /2 स्कूलों/);
  await m.unmount();
});

test('adding a school is the large button at the top right, and its form opens in a dialog', async () => {
  const sent = [];
  const schools = {
    open: async (body) => (sent.push(body), { id: 'sch-9', slug: body.slug, name: body.name, adminLogin: body.adminPhone, temporaryPassword: 'Temp-1234', trialEndsAt: null }),
    profile: async () => null,
    setStatus: async () => null,
  };
  // One plan on offer: the form starts on it (every school opens on a package, ADR-0033).
  const { source, calls } = fake({ plans: () => ({ items: [plan()], modules: MODULES, ...CATALOGUE }) });
  const m = await mount(source, { props: { schools } });
  const add = m.q('header [data-part="add-school"]');
  assert.ok(add, 'the add button is in the page header');
  assert.equal(m.all('[data-part="add-school"]').length, 1, 'a second, small add button in the toolbar');
  assert.equal(window.document.querySelector('[data-dialog="open-school"]'), null, 'the form is open before it is asked for');

  await click(add);
  await settle();
  const dialog = window.document.querySelector('[data-dialog="open-school"]');
  assert.ok(dialog, 'no dialog');
  assert.equal(dialog.getAttribute('role'), 'dialog');
  assert.equal(m.q('[data-form="open-school"]'), null, 'the form is also drawn in the page');
  await type(dialog.querySelector('[data-field="name"]'), 'Lotus Valley School');
  await type(dialog.querySelector('[data-field="admin-name"]'), 'Rahul Menon');
  await type(dialog.querySelector('[data-field="admin-phone"]'), '+919876500011');
  const before = calls.tenants;
  await click(dialog.querySelector('[data-part="open-school"]'));
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].slug, 'lotus-valley-school');
  assert.equal(sent[0].planId, 'plan-full');
  assert.equal(window.document.querySelector('[data-dialog="open-school"]'), null, 'the dialog stays open after opening the school');
  assert.match(m.container.textContent, /Temp-1234/, 'the sign-in is shown once, on the page');
  assert.ok(calls.tenants > before, 'the list is not reloaded');
  await m.unmount();
});

test('cancel closes the dialog and sends nothing', async () => {
  const sent = [];
  const schools = { open: async (body) => (sent.push(body), null), profile: async () => null, setStatus: async () => null };
  const m = await mount(fake().source, { props: { schools } });
  await click(m.q('header [data-part="add-school"]'));
  await settle();
  await click(window.document.querySelector('[data-dialog="open-school"] [data-part="cancel"]'));
  await settle();
  assert.equal(window.document.querySelector('[data-dialog="open-school"]'), null);
  assert.equal(sent.length, 0);
  await m.unmount();
});

test('without a way to open schools there is no add button at all', async () => {
  const m = await mount(fake().source);
  assert.equal(m.q('[data-part="add-school"]'), null);
  await m.unmount();
});

test('a long list of closed modules shows four names and a count, with every name in the tooltip', async () => {
  const many = ['transport', 'library', 'student_records', 'attendance', 'alumni', 'consent', 'some_new_thing'];
  const { source } = fake({ load: () => overview({ items: [school({ id: 'sch-7', closedModules: many })] }) });
  const m = await mount(source);
  const closed = m.q('[data-tenant="sch-7"] [data-part="closed-modules"]');
  assert.equal(closed.querySelectorAll('span').length, 5, 'four chips and the count');
  assert.equal(m.q('[data-tenant="sch-7"] [data-part="closed-more"]').textContent, '+3 more');
  assert.match(closed.getAttribute('title'), /Some new thing/, 'the tooltip names every closed module');
  assert.doesNotMatch(closed.getAttribute('title'), /_/);
  assert.equal(moduleName(t, 'student_records'), 'Students');
  assert.equal(moduleName(t, 'some_new_thing'), 'Some new thing', 'a module with no name yet still reads as words');
  await m.unmount();
});

test('the schools page has no separate products panel: a package sets the products', async () => {
  const m = await mount(fake().source);
  assert.ok(m.q('[data-part="tenants"]'));
  assert.equal(m.q('[data-part="product-sales"]'), null);
  assert.equal(m.q('[data-skeleton="product-sales"]'), null);
  await m.unmount();
});

test('each school card and table row shows its package and its products by name', async () => {
  const m = await mount(fake().source);
  const card = m.q('[data-tenant="sch-1"]');
  assert.match(card.textContent, /Full/);
  assert.equal(card.querySelector('[data-part="school-products"]').textContent, 'School ERPTransport');
  assert.equal(m.q('[data-tenant="sch-3"] [data-part="school-products"]').textContent, 'School ERP');
  assert.doesNotMatch(card.querySelector('[data-part="school-products"]').textContent, /_/, 'a product key on the card');
  await click(m.q('[data-part="schools-view"] [data-view="table"]'));
  const row = m.q('tr[data-tenant="sch-1"]');
  assert.match(row.textContent, /Full/);
  assert.equal(row.querySelector('[data-part="school-products"]').textContent, 'School ERPTransport');
  await m.unmount();
});

test('Change package: the button says so, and the form lists what the new package adds and closes before confirming', async () => {
  const { source, calls } = fake();
  const m = await mount(source);
  assert.equal(m.q('[data-tenant="sch-1"] [data-part="change-plan"]').textContent, 'Change package');
  assert.equal(t.platformTenants.changePlan, 'Change package');
  const form = await openAssign(m);
  assert.equal(form.querySelector('[data-part="package-change"]'), null, 'nothing to compare until one is chosen');
  await pickPackage(form, 'Lite');
  const change = form.querySelector('[data-part="package-change"]');
  assert.match(change.textContent, /What moving to Lite changes/);
  // Greenwood holds the ERP and Transport and four modules; Lite is the ERP with attendance.
  assert.match(change.querySelector('[data-part="products-closed"]').textContent, /Products closed:\s*Transport/);
  assert.equal(change.querySelector('[data-part="products-added"]'), null);
  const closed = change.querySelector('[data-part="modules-closed"]').textContent;
  assert.match(closed, /Modules closed:/);
  assert.doesNotMatch(closed, /_/, 'a module key in the preview');
  assert.equal(change.querySelector('[data-part="modules-opened"]'), null);
  assert.equal(calls.assign.length, 0, 'listing a change records nothing');
  // Moving a school to the package it is already on changes nothing.
  await pickPackage(form, 'Full');
  assert.match(form.querySelector('[data-part="change-none"]').textContent, /same products and modules/i);
  await m.unmount();
});

test('a package is made in a dialog over the list, with a summary that follows the price and the products', async () => {
  const { source, calls } = fake();
  const m = await mount(source, { section: 'plans' });
  assert.equal(window.document.querySelector('[data-dialog="plan"]'), null, 'open before it is asked for');
  await click(m.q('[data-part="new-plan"]'));
  await settle();
  const dialog = window.document.querySelector('[data-dialog="plan"]');
  assert.equal(dialog.getAttribute('role'), 'dialog');
  assert.equal(m.q('[data-form="plan"]'), null, 'the form is also drawn in the page under the list');
  assert.match(dialog.textContent, /New package/);
  const summary = () => dialog.querySelector('[data-part="plan-summary"]').textContent;
  assert.match(summary(), /Set a price/);
  await type(dialog.querySelector('[data-field="price"]'), '600');
  assert.match(dialog.querySelector('[data-part="plan-example"]').textContent, /800 students pays ₹4,80,000/);
  await click(dialog.querySelector('[data-product-toggle="school_erp"]'));
  assert.match(summary(), /1 product · 1 optional module/);
  // Per school: the unit changes and the year is twelve months.
  await click(dialog.querySelector('[data-basis="per_school_month"]'));
  assert.equal(dialog.querySelector('[data-basis="per_school_month"]').getAttribute('aria-checked'), 'true');
  assert.match(summary(), /per school \/ month/);
  assert.match(dialog.querySelector('[data-part="plan-example"]').textContent, /₹7,200/);
  await click(dialog.querySelector('[data-part="cancel"]'));
  await settle();
  assert.equal(window.document.querySelector('[data-dialog="plan"]'), null);
  assert.equal(calls.createPlan.length, 0);
  await m.unmount();
});

test('a school card opens the school when clicked anywhere, and its buttons do only their own thing', async () => {
  const viewed = [];
  const m = await mount(fake().source, { props: { onViewSchool: (id) => viewed.push(id) } });
  const card = m.q('[data-tenant="sch-1"] [data-part="school-card"]') ?? m.q('[data-part="school-card"]');
  assert.ok(card, 'no card');
  assert.equal(m.q('[data-part="view-school"]'), null, 'the separate View school button is gone');
  assert.equal(card.getAttribute('role'), 'link');
  await click(card.querySelector('[data-part="module-counts"]'));
  assert.equal(viewed.length, 1, 'a click on the card body opens the school');
  await act(async () => {
    card.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  assert.equal(viewed.length, 2, 'Enter on the focused card opens it');
  await click(card.querySelector('[data-part="change-plan"]'));
  await settle();
  assert.equal(viewed.length, 2, 'Change package opened the school too');
  assert.ok(window.document.querySelector('[data-dialog="assign"]'), 'Change package did not open its dialog');
  await m.unmount();
});

test('in the table, a row opens the school as a card does, and its buttons do only their own thing', async () => {
  const viewed = [];
  const m = await mount(fake().source, { props: { onViewSchool: (id) => viewed.push(id) } });
  await click(m.q('[data-part="schools-view"] [data-view="table"]'));
  await settle();
  const row = m.q('tr[data-clickable="true"]');
  assert.ok(row, 'no clickable row in the table');
  await click(row.querySelector('td'));
  assert.equal(viewed.length, 1, 'a click on the row opens the school');
  await click(row.querySelector('[data-part="change-plan"]'));
  await settle();
  assert.equal(viewed.length, 1, 'Change package opened the school too');
  assert.ok(window.document.querySelector('[data-dialog="assign"]'));
  await m.unmount();
});
