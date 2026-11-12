import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Acting as one user of a school (S4-PLT-03): the start and stop control on
 * the platform tenants screen, and the band in the school console.
 *
 * What matters: nothing is sent without a login and a sentence of reason;
 * offline sends nothing; every refusal the API gives has its own words; a
 * started session is handed to the console and the row offers to stop it;
 * the band names the person and the school, says read-only when it is, and
 * is absent for everybody else; Hindi is whole.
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
const { renderToStaticMarkup } = await import('react-dom/server');
const { PlatformTenantsScreen, actAsFromDraft, actingRefusal } = await import(
  '../dist-test/platform/PlatformTenantsScreen.js'
);
const { ImpersonationError } = await import('../dist-test/platform/impersonation.source.js');
const { SupportBand } = await import('../dist-test/shell/AppShell.js');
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

const click = (el) =>
  act(async () => {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });

async function type(el, value) {
  const proto =
    el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : el.tagName === 'SELECT' ? window.HTMLSelectElement : window.HTMLInputElement;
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

const plans = {
  async tenants() {
    return {
      items: [
        {
          id: 'sch-1',
          slug: 'greenwood',
          name: 'Greenwood Public',
          createdAt: '2026-01-01T00:00:00.000Z',
          plan: null,
          planSince: null,
          scheduled: null,
          modules: ['attendance'],
          products: ['school_erp'],
          closedModules: [],
        },
      ],
      mrr: { currentPaise: 0, afterScheduledPaise: 0, schoolsOnPlan: 0, schoolsWithoutPlan: 1, byPlan: [], basis: 'List prices.' },
    };
  },
  async plans() {
    return { items: [], modules: [] };
  },
  async assign() {},
  async createPlan() {},
  async updatePlan() {},
};

const session = {
  id: 'grant-1',
  schoolId: 'sch-1',
  schoolName: 'Greenwood Public',
  userId: 'u-1',
  userName: 'Lakshmi Raghavan',
  readOnly: false,
  accessToken: 'tok',
  expiresIn: 900,
  expiresAt: '2026-10-28T10:30:00.000Z',
  reason: 'Ticket 431',
};

function fakeActing({ start, end } = {}) {
  const calls = { start: [], end: [] };
  return {
    calls,
    source: {
      async start(id, body) {
        calls.start.push({ id, body });
        if (start) return start();
        return session;
      },
      async end(id) {
        calls.end.push(id);
        if (end) return end();
        return { ended: 1 };
      },
    },
  };
}

async function mount(acting, { locale, onActing = noop } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const element = h(PlatformTenantsScreen, { source: plans, acting, onActing });
  const screen = locale ? h(LanguageProvider, { locale, setLocale: noop }, element) : element;
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'op', name: 'Ops', roles: [] } }) }, screen));
  });
  await settle();
  return {
    container,
    q: (sel) => container.querySelector(sel),
    unmount: () => act(async () => root.unmount()),
  };
}

async function openForm(m) {
  await click(m.q('[data-tenant="sch-1"] [data-part="act-as"]'));
  await settle();
  return window.document.querySelector('[data-dialog="act-as"] [data-form="act-as"]');
}

test('the act-as form opens in a dialog over the list, never in the page under it', async () => {
  const { source } = fakeActing();
  const m = await mount(source);
  const form = await openForm(m);
  assert.ok(form, 'the form opened');
  assert.equal(m.q('[data-form="act-as"]'), null, 'nothing was added to the page');
  assert.ok(form.closest('[role="dialog"]'), 'the form is in a dialog');
  await m.unmount();
});

test('without an acting source the row offers no control at all', async () => {
  const m = await mount(undefined);
  assert.ok(!m.q('[data-part="act-as"]'));
  await m.unmount();
});

test('nothing is sent without a login and a sentence of reason', async () => {
  const { source, calls } = fakeActing();
  const m = await mount(source);
  const form = await openForm(m);
  assert.match(form.textContent, /every action carries both your names/);
  await click(form.querySelector('[data-part="start-acting"]'));
  assert.match(form.querySelector('[data-part="refused"]').textContent, /email or phone/);
  await type(form.querySelector('[data-field="login"]'), 'head@greenwood.example');
  await type(form.querySelector('[data-field="reason"]'), 'fix');
  await click(form.querySelector('[data-part="start-acting"]'));
  assert.match(form.querySelector('[data-part="refused"]').textContent, /eight characters/);
  assert.equal(calls.start.length, 0);
  await m.unmount();
});

test('a good start sends login, reason and minutes, hands the session over, and the row offers stop', async () => {
  const { source, calls } = fakeActing();
  const handed = [];
  const m = await mount(source, { onActing: (s) => handed.push(s) });
  const form = await openForm(m);
  await type(form.querySelector('[data-field="login"]'), ' head@greenwood.example ');
  await type(form.querySelector('[data-field="reason"]'), 'Attendance screen empty, ticket 431.');
  await click(form.querySelector('[data-option="60"]'));
  await click(form.querySelector('[data-part="start-acting"]'));
  await settle();
  assert.deepEqual(calls.start, [
    { id: 'sch-1', body: { login: 'head@greenwood.example', reason: 'Attendance screen empty, ticket 431.', minutes: 60 } },
  ]);
  assert.equal(handed.length, 1);
  assert.equal(handed[0].accessToken, 'tok');
  // The form leaves through its exit animation.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 400));
  });
  assert.ok(!window.document.querySelector('[data-dialog="act-as"] [data-form="act-as"]'), 'the form closed');

  await click(m.q('[data-tenant="sch-1"] [data-part="stop-acting"]'));
  await settle();
  assert.deepEqual(calls.end, ['sch-1']);
  assert.match(m.q('[data-part="tenants-message"]').textContent, /Stopped/);
  assert.ok(!m.q('[data-part="stop-acting"]'), 'nothing left to stop');
  await m.unmount();
});

test('a refusal from the API is said in its own words and keeps the form open', async () => {
  const { source } = fakeActing({
    start: async () => {
      throw new ImpersonationError(403, 'school_refuses');
    },
  });
  const m = await mount(source);
  const form = await openForm(m);
  await type(form.querySelector('[data-field="login"]'), 'head@greenwood.example');
  await type(form.querySelector('[data-field="reason"]'), 'Attendance screen empty, ticket 431.');
  await click(form.querySelector('[data-part="start-acting"]'));
  await settle();
  assert.match(form.querySelector('[data-part="refused"]').textContent, /switched off/);
  assert.ok(window.document.querySelector('[data-dialog="act-as"] [data-form="act-as"]'));
  await m.unmount();
});

test('offline sends nothing', async () => {
  const { source, calls } = fakeActing();
  const m = await mount(source);
  const form = await openForm(m);
  await type(form.querySelector('[data-field="login"]'), 'head@greenwood.example');
  await type(form.querySelector('[data-field="reason"]'), 'Attendance screen empty, ticket 431.');
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
  try {
    await click(form.querySelector('[data-part="start-acting"]'));
    assert.match(form.querySelector('[data-part="refused"]').textContent, /offline/);
    assert.equal(calls.start.length, 0);
  } finally {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
  }
  await m.unmount();
});

test('every refusal maps to its words', () => {
  const said = (status, code) => actingRefusal(t, new ImpersonationError(status, code));
  assert.equal(said(0), t.actingAs.refused.offline);
  assert.equal(said(403, 'platform_user'), t.actingAs.refused.platformUser);
  assert.equal(said(403, 'school_refuses'), t.actingAs.refused.schoolRefuses);
  assert.equal(said(403), t.actingAs.refused.mayNot);
  assert.equal(said(404), t.actingAs.refused.notFound);
  assert.equal(said(409), t.actingAs.refused.conflict);
  assert.equal(said(422), t.actingAs.refused.noRole);
  assert.equal(said(500), t.actingAs.refused.failed);
  assert.equal(actingRefusal(t, new Error('x')), t.actingAs.refused.failed);
  assert.equal(actAsFromDraft({ login: 'a@b.co', reason: 'A real reason.', minutes: 90 }).body.minutes, 60);
});

// ---------------------------------------------------------------- the band

const band = (value, locale = 'en') =>
  renderToStaticMarkup(
    h(LanguageProvider, { locale, setLocale: noop }, h(TenantProvider, { value: tenant(value) }, h(SupportBand, {}))),
  );

test('the band names the person and the school, and says read-only when it is', () => {
  const html = band({
    impersonatedBy: 'Gowtham (platform)',
    actingAs: { operator: 'Gowtham (platform)', readOnly: true, expiresAt: '2026-10-28T10:30:00.000Z' },
    user: { id: 'u-2', name: 'Ravi Kumar', roles: ['parent'] },
  });
  assert.match(html, /You are acting as Ravi Kumar at Greenwood Public School/);
  assert.match(html, /Read-only/);
  assert.match(html, /Gowtham/);
  assert.match(html, /Stop acting/);
});

test('it is the support band for a whole-school session, and absent for everybody else', () => {
  assert.doesNotMatch(band({ impersonatedBy: 'Gowtham (platform)', actingAs: null }), /acting as/);
  assert.equal(band({ impersonatedBy: null }), '');
});

test('Hindi: the band and every acting-as string are translated', () => {
  const html = band(
    {
      impersonatedBy: 'Gowtham (platform)',
      actingAs: { operator: 'Gowtham (platform)', readOnly: true, expiresAt: '2026-10-28T10:30:00.000Z' },
    },
    'hi',
  );
  assert.match(html, /के रूप में काम कर रहे हैं/);
  assert.match(html, /केवल पढ़ने योग्य/);
  for (const key of Object.keys(t.actingAs)) assert.ok(key in hi.actingAs, `hi lacks ${key}`);
  for (const key of Object.keys(t.actingAs.refused)) {
    assert.notEqual(hi.actingAs.refused[key], t.actingAs.refused[key], key);
  }
});
