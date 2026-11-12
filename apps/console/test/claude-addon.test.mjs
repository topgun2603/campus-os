import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The Claude add-on screens (S4-WEB-12), against fake APIs that record what
 * they were asked: the school's model and cap, and the platform's switch.
 *
 * What matters: all five states; the add-on being off is an ask-the-platform
 * state, not an error; each model carries ADR-0017's estimate; a cap below 0
 * is refused before anything is sent; a 409 reloads rather than retrying; the
 * platform's switch sends what was asked; and Hindi is whole.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/settings/claude',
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
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { AddonScreen, addonStatus } = await import('../dist-test/settings/AddonScreen.js');
const { PlatformAddonScreen, platformAddonStatus, switchFromDraft } = await import(
  '../dist-test/platform/PlatformAddonScreen.js'
);
const { capFromInput, approxInr, APPROX_INR_PER_USD } = await import('../dist-test/settings/addon.js');
const { AddonError } = await import('../dist-test/settings/addon.source.js');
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

async function mount(element, { locale } = {}) {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const screen = locale ? h(LanguageProvider, { locale, setLocale: noop }, element) : element;
  await act(async () => {
    root.render(h(TenantProvider, { value: tenant({ user: { id: 'u', name: 'U', roles: ['principal'] } }) }, screen));
  });
  await settle();
  return {
    container,
    // A form opens in a dialog, which is a portal: look in the page first, then in the dialog (S4-PLT-65).
    q: (sel) => container.querySelector(sel) ?? window.document.querySelector(`[role="dialog"] ${sel}`),
    all: (sel) => {
      const own = [...container.querySelectorAll(sel)];
      return own.length ? own : [...window.document.querySelectorAll(`[role="dialog"] ${sel}`)];
    },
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

const TIER_OPTIONS = [
  { key: 'haiku', model: 'claude-haiku-4-5', description: 'Haiku for everything.' },
  { key: 'sonnet', model: 'claude-sonnet-5-5', description: 'Sonnet for everything.' },
  { key: 'opus', model: 'claude-opus-5-5', description: 'Opus for everything.' },
  { key: 'auto', model: null, description: 'Picks per task.' },
];

const sw = (over = {}) => ({
  id: 's1',
  enabled: true,
  effectiveFrom: '2026-10-01T00:00:00.000Z',
  reason: 'Signed the order form.',
  switchedBy: 'Gowtham (platform)',
  inForce: true,
  ...over,
});

const addon = (over = {}) => ({
  schoolId: 'sch-1',
  enabled: true,
  since: '2026-10-01T00:00:00.000Z',
  scheduled: null,
  tier: 'sonnet',
  tierChosen: true,
  model: 'claude-sonnet-5-5',
  monthlyCapUsd: 50,
  spentThisMonthUsd: 12.5,
  monthStartsAt: '2026-10-01T00:00:00.000Z',
  capReached: false,
  switches: [sw()],
  tiers: TIER_OPTIONS,
  ...over,
});

// ------------------------------------------------------------- school side

function fakeSchool({ load, choose } = {}) {
  const calls = { get: 0, choose: [] };
  return {
    calls,
    source: {
      async get() {
        calls.get += 1;
        if (load) return load(calls.get);
        return addon();
      },
      async choose(body) {
        calls.choose.push(body);
        if (choose) return choose(body);
        return addon({ tier: body.tier, monthlyCapUsd: body.monthlyCapUsd });
      },
    },
  };
}

const school = (source, opts) => mount(h(AddonScreen, { source }), opts);

test('loading: a skeleton that mirrors the cards', async () => {
  const m = await school({ get: () => new Promise(() => {}) });
  assert.ok(m.q('[data-skeleton="claude-addon"]'));
  await m.unmount();
});

test('ready: each model with its ADR-0017 estimate, labelled as an estimate', async () => {
  const m = await school(fakeSchool().source);
  const text = (tier) => m.q(`[data-tier="${tier}"] [data-part="estimate"]`).textContent;
  assert.match(text('haiku'), /₹5\b/);
  assert.match(text('sonnet'), /₹100\b/);
  assert.match(text('opus'), /₹200–320/);
  assert.match(text('auto'), /₹20–40/);
  for (const tier of ['haiku', 'sonnet', 'opus', 'auto']) assert.match(text(tier), /estimate/);
  assert.match(m.q('[data-part="estimate-note"]').textContent, /rough estimates/);
  assert.match(m.q('[data-tier="sonnet"] [data-part="model"]').textContent, /claude-sonnet-5-5/);
  assert.match(m.q('[data-tier="auto"] [data-part="model"]').textContent, /per task/);
  assert.equal(m.q('[data-tier="sonnet"] input').checked, true);
  await m.unmount();
});

test('ready: the spend against the cap, and the cap in rupees marked approx.', async () => {
  const m = await school(fakeSchool().source);
  assert.equal(m.q('[data-part="spent"]').textContent, '$12.50');
  assert.match(m.q('[data-part="spend-line"]').textContent, /\$50\.00 cap/);
  assert.ok(m.q('[data-part="spend-bar"]'));
  assert.equal(m.q('[data-part="spend-bar"]').getAttribute('aria-valuenow'), '25');
  assert.match(m.q('[data-part="cap-approx"]').textContent, /approx\./);
  assert.match(m.q('[data-part="cap-approx"]').textContent, new RegExp(approxInr(50).replace('₹', '₹')));
  assert.equal(approxInr(50), `₹${(50 * APPROX_INR_PER_USD).toLocaleString('en-IN')}`);
  assert.equal(m.q('[data-part="cap-reached"]'), null);
  await m.unmount();
});

test('cap reached is said in words', async () => {
  const m = await school(fakeSchool({ load: () => addon({ spentThisMonthUsd: 50, capReached: true }) }).source);
  assert.match(m.q('[data-part="cap-reached"]').textContent, /monthly cap is reached/);
  await m.unmount();
});

test('empty: no models offered', async () => {
  const m = await school(fakeSchool({ load: () => addon({ tiers: [] }) }).source);
  assert.match(m.container.textContent, /No models are offered yet/);
  await m.unmount();
});

test('the school flag in /me says off before the settings read answers: ask the platform, no form', async () => {
  const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
  const m = await mount(
    h(ModulesProvider, { value: { modules: [], claudeAddon: { enabled: false, capReached: false }, signOut: noop } },
      h(AddonScreen, { source: { get: () => new Promise(() => {}) } })),
  );
  assert.ok(m.q('[data-part="ask-platform"]'));
  assert.equal(m.q('[data-form="choose"]'), null);
  await m.unmount();
});

test('off-state: the add-on not switched on says to ask the platform, and offers no form', async () => {
  const flagged = await school(fakeSchool({ load: () => addon({ enabled: false, since: null, switches: [] }) }).source);
  assert.ok(flagged.q('[data-part="ask-platform"]'));
  assert.match(flagged.container.textContent, /Ask the platform/);
  assert.equal(flagged.q('[data-form="choose"]'), null);
  await flagged.unmount();

  const refused = await school(
    fakeSchool({
      load: async () => {
        throw new AddonError(403, 'The Claude add-on is not switched on.', 'addon_disabled');
      },
    }).source,
  );
  assert.ok(refused.q('[data-part="ask-platform"]'));
  assert.equal(refused.q('[data-form="choose"]'), null);
  await refused.unmount();
});

test('no permission: a missing cell is told, not shown an error or the ask-the-platform card', async () => {
  const m = await school(
    fakeSchool({
      load: async () => {
        throw new AddonError(403);
      },
    }).source,
  );
  assert.match(m.container.textContent, /claude addon/);
  assert.equal(m.q('[data-form="choose"]'), null);
  assert.equal(m.q('[data-part="ask-platform"]'), null);
  await m.unmount();
});

test('error, then retry; and offline says offline', async () => {
  const { source } = fakeSchool({
    load: async (n) => {
      if (n === 1) throw new AddonError(502);
      return addon();
    },
  });
  const m = await school(source);
  assert.match(m.container.textContent, /could not be loaded/);
  await click(m.all('button').find((b) => b.textContent === 'Try again'));
  await settle();
  assert.ok(m.q('[data-form="choose"]'));
  await m.unmount();

  const off = await school(
    fakeSchool({
      load: async () => {
        throw new AddonError(0);
      },
    }).source,
  );
  assert.match(off.container.textContent, /You are offline/);
  await off.unmount();
});

test('choosing a model and a cap sends both, the cap in dollars', async () => {
  const { source, calls } = fakeSchool();
  const m = await school(source);
  await click(m.q('[data-tier="haiku"] input'));
  await type(m.q('[data-field="cap"]'), '25.50');
  await click(m.q('[data-part="save"]'));
  await settle();
  assert.deepEqual(calls.choose, [{ tier: 'haiku', monthlyCapUsd: 25.5 }]);
  assert.match(m.q('[data-part="addon-message"]').textContent, /Saved/);
  await m.unmount();
});

test('a blank cap is sent as no cap', async () => {
  const { source, calls } = fakeSchool();
  const m = await school(source);
  await type(m.q('[data-field="cap"]'), '');
  await click(m.q('[data-part="save"]'));
  await settle();
  assert.deepEqual(calls.choose, [{ tier: 'sonnet', monthlyCapUsd: null }]);
  await m.unmount();
});

test('a cap below 0 is refused on the screen and nothing is sent', async () => {
  const { source, calls } = fakeSchool();
  const m = await school(source);
  await type(m.q('[data-field="cap"]'), '-5');
  await click(m.q('[data-part="save"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /below 0/);
  await type(m.q('[data-field="cap"]'), '0');
  await click(m.q('[data-part="save"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /at least \$0\.01/);
  assert.equal(calls.choose.length, 0);
  await m.unmount();
});

test('capFromInput: each problem in turn', () => {
  assert.deepEqual(capFromInput(' '), { cap: null });
  assert.deepEqual(capFromInput('12.5'), { cap: 12.5 });
  assert.equal(capFromInput('abc').problem, 'notNumber');
  assert.equal(capFromInput('-0.01').problem, 'negative');
  assert.equal(capFromInput('0').problem, 'zero');
  assert.equal(capFromInput('100001').problem, 'tooHigh');
  assert.equal(capFromInput('1.005').problem, 'cents');
});

test('409: switched off while editing reloads without retrying, and says so', async () => {
  const { source, calls } = fakeSchool({
    choose: async () => {
      throw new AddonError(409, 'Switched off.', 'addon_disabled');
    },
  });
  const m = await school(source);
  await click(m.q('[data-part="save"]'));
  await settle();
  assert.equal(calls.choose.length, 1);
  assert.equal(calls.get, 2);
  assert.match(m.q('[data-part="addon-message"]').textContent, /switched off while you were editing/);
  await m.unmount();
});

test('offline: saving is refused on the screen and nothing is sent', async () => {
  const { source, calls } = fakeSchool();
  const m = await school(source);
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
  try {
    await click(m.q('[data-part="save"]'));
    assert.match(m.q('[data-part="refused"]').textContent, /You are offline/);
    assert.equal(calls.choose.length, 0);
  } finally {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
  }
  await m.unmount();
});

test('a 403 on save says the role may read but not change', async () => {
  const { source } = fakeSchool({
    choose: async () => {
      throw new AddonError(403);
    },
  });
  const m = await school(source);
  await click(m.q('[data-part="save"]'));
  await settle();
  assert.match(m.q('[data-part="refused"]').textContent, /read this but not change/);
  await m.unmount();
});

test('addonStatus maps every failure to its state', () => {
  const base = { t, addon: null, roles: [], onRetry: noop };
  assert.equal(addonStatus({ ...base, failure: { status: 403, code: null } }).kind, 'noPermission');
  assert.equal(addonStatus({ ...base, failure: { status: 403, code: 'addon_disabled' } }).kind, 'ready');
  assert.equal(addonStatus({ ...base, failure: { status: 500, code: null } }).kind, 'error');
  assert.equal(addonStatus({ ...base, failure: null }).kind, 'loading');
  assert.equal(addonStatus({ ...base, failure: null, addon: addon() }).kind, 'ready');
});

test('Hindi: the school screen and every problem are translated', async () => {
  const m = await school(fakeSchool().source, { locale: 'hi' });
  assert.match(m.container.textContent, /Claude ऐड-ऑन/);
  assert.match(m.container.textContent, /अनुमान/);
  assert.match(m.q('[data-part="cap-approx"]').textContent, /लगभग/);
  for (const key of Object.keys(t.claudeAddon.problems)) {
    assert.ok(hi.claudeAddon.problems[key] && hi.claudeAddon.problems[key] !== t.claudeAddon.problems[key], key);
  }
  await m.unmount();
});

// ----------------------------------------------------------- platform side

const SCHOOLS = [
  { id: 'sch-1', slug: 'greenwood', name: 'Greenwood Public School', createdAt: '2026-01-01', open: false },
  { id: 'sch-2', slug: 'riverdale', name: 'Riverdale School', createdAt: '2026-02-01', open: false },
];

function fakePlatform({ schools, get, switchTo } = {}) {
  const calls = { schools: 0, get: [], switchTo: [] };
  return {
    calls,
    source: {
      async schools() {
        calls.schools += 1;
        if (schools) return schools();
        return SCHOOLS;
      },
      async get(id) {
        calls.get.push(id);
        if (get) return get(id, calls.get.length);
        return id === 'sch-1'
          ? addon()
          : addon({ schoolId: id, enabled: false, since: null, switches: [], monthlyCapUsd: null, spentThisMonthUsd: 0 });
      },
      async switchTo(id, body) {
        calls.switchTo.push([id, body]);
        if (switchTo) return switchTo(id, body);
        return addon({ schoolId: id, enabled: body.enabled });
      },
    },
  };
}

const platform = (source, opts) => mount(h(PlatformAddonScreen, { source }), opts);

test('platform loading: a skeleton', async () => {
  const m = await platform({ schools: () => new Promise(() => {}) });
  assert.ok(m.q('[data-skeleton="platform-addon"]'));
  await m.unmount();
});

test('platform ready: each school with its add-on state and since', async () => {
  const m = await platform(fakePlatform().source);
  assert.equal(m.all('[data-school]').length, 2);
  assert.match(m.q('[data-school="sch-1"] [data-part="state"]').textContent, /On/);
  assert.match(m.q('[data-school="sch-2"] [data-part="state"]').textContent, /Off/);
  assert.match(m.q('[data-school="sch-2"]').textContent, /never switched/);
  await m.unmount();
});

test('platform empty: no schools', async () => {
  const m = await platform(fakePlatform({ schools: () => [] }).source);
  assert.match(m.container.textContent, /no schools on this deployment/);
  await m.unmount();
});

test('platform no permission: a caller without platform_ai_addon is told', async () => {
  const m = await platform(
    fakePlatform({
      get: async () => {
        throw new AddonError(403);
      },
    }).source,
  );
  assert.match(m.container.textContent, /platform ai addon/);
  assert.equal(m.q('[data-part="detail"]'), null);
  await m.unmount();
});

test('platform error, then retry; and offline says offline', async () => {
  let n = 0;
  const m = await platform(
    fakePlatform({
      schools: async () => {
        n += 1;
        if (n === 1) throw new AddonError(500);
        return SCHOOLS;
      },
    }).source,
  );
  assert.match(m.container.textContent, /could not be loaded/);
  await click(m.all('button').find((b) => b.textContent === 'Try again'));
  await settle();
  assert.equal(m.all('[data-school]').length, 2);
  await m.unmount();

  const off = await platform(
    fakePlatform({
      schools: async () => {
        throw new AddonError(0);
      },
    }).source,
  );
  assert.match(off.container.textContent, /You are offline/);
  await off.unmount();
});

test('managing a school shows its dated history and this month', async () => {
  const m = await platform(fakePlatform().source);
  await click(m.q('[data-school="sch-1"] [data-part="manage"]'));
  await settle();
  const detail = m.q('[data-part="detail"]');
  assert.equal(m.container.querySelector('[data-part="detail"]'), null, 'the add-on is not in the page');
  assert.ok(window.document.querySelector('[role="dialog"] [data-part="detail"]'), 'the add-on is in a dialog');
  assert.ok(detail);
  assert.equal(detail.querySelectorAll('[data-switch]').length, 1);
  assert.match(detail.textContent, /Signed the order form/);
  assert.match(detail.textContent, /Gowtham \(platform\)/);
  assert.match(detail.querySelector('[data-part="spend-line"]').textContent, /\$12\.50 of a \$50\.00 cap/);
  await m.unmount();
});

test('switching off sends enabled false with the reason, now, and reloads the school', async () => {
  const { source, calls } = fakePlatform();
  const m = await platform(source);
  await click(m.q('[data-school="sch-1"] [data-part="manage"]'));
  await settle();
  assert.equal(m.q('[data-field="switch-off"]').checked, true, 'the opposite of the current state is preselected');
  await type(m.q('[data-field="reason"]'), 'Order form lapsed.');
  await click(m.q('[data-part="apply"]'));
  await settle();
  assert.deepEqual(calls.switchTo, [['sch-1', { enabled: false, reason: 'Order form lapsed.' }]]);
  assert.match(m.q('[data-part="addon-message"]').textContent, /Switch recorded for Greenwood/);
  await m.unmount();
});

test('switching on from a date sends the moment as an ISO instant', async () => {
  const { source, calls } = fakePlatform();
  const m = await platform(source);
  await click(m.q('[data-school="sch-2"] [data-part="manage"]'));
  await settle();
  assert.equal(m.q('[data-field="switch-on"]').checked, true);
  const soon = new Date(Date.now() + 30 * 86400000);
  const pad = (n) => String(n).padStart(2, '0');
  const local = `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}T09:00`;
  await type(m.q('[data-field="from"]'), local);
  await type(m.q('[data-field="reason"]'), 'New year order form.');
  await click(m.q('[data-part="apply"]'));
  await settle();
  assert.equal(m.q('[data-part="refused"]')?.textContent ?? null, null);
  const [[id, body]] = calls.switchTo;
  assert.equal(id, 'sch-2');
  assert.equal(body.enabled, true);
  assert.equal(new Date(body.effectiveFrom).getTime(), new Date(local).getTime());
  await m.unmount();
});

test('a missing reason or a moment in the past is refused before anything is sent', async () => {
  const { source, calls } = fakePlatform();
  const m = await platform(source);
  await click(m.q('[data-school="sch-1"] [data-part="manage"]'));
  await settle();
  await click(m.q('[data-part="apply"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /Say why/);
  await type(m.q('[data-field="reason"]'), 'Because.');
  await type(m.q('[data-field="from"]'), '2020-01-01T00:00');
  await click(m.q('[data-part="apply"]'));
  assert.match(m.q('[data-part="refused"]').textContent, /in the past/);
  assert.equal(calls.switchTo.length, 0);
  await m.unmount();
});

test('switchFromDraft: each problem in turn', () => {
  const now = Date.parse('2026-10-28T00:00:00Z');
  const ok = { enabled: true, effectiveFrom: '', reason: 'why' };
  assert.deepEqual(switchFromDraft(ok, now).body, { enabled: true, reason: 'why' });
  assert.equal(switchFromDraft({ ...ok, reason: ' ' }, now).problem, 'reason');
  assert.equal(switchFromDraft({ ...ok, reason: 'x'.repeat(501) }, now).problem, 'reason');
  assert.equal(switchFromDraft({ ...ok, effectiveFrom: 'garbage' }, now).problem, 'date');
  assert.equal(switchFromDraft({ ...ok, effectiveFrom: '2026-10-01T00:00' }, now).problem, 'past');
  assert.equal(switchFromDraft({ ...ok, effectiveFrom: '2028-01-01T00:00' }, now).problem, 'far');
});

test('platform 409: already in that state reloads the school and records nothing', async () => {
  const { source, calls } = fakePlatform({
    switchTo: async () => {
      throw new AddonError(409, 'Already off.', 'addon_unchanged');
    },
  });
  const m = await platform(source);
  await click(m.q('[data-school="sch-1"] [data-part="manage"]'));
  await settle();
  await type(m.q('[data-field="reason"]'), 'Order form lapsed.');
  const before = calls.get.length;
  await click(m.q('[data-part="apply"]'));
  await settle();
  assert.equal(calls.switchTo.length, 1);
  assert.equal(calls.get.length, before + 1, 'the school was reloaded once');
  assert.match(m.q('[data-part="addon-message"]').textContent, /already in that state/);
  await m.unmount();
});

test('platform offline: switching is refused on the screen and nothing is sent', async () => {
  const { source, calls } = fakePlatform();
  const m = await platform(source);
  await click(m.q('[data-school="sch-1"] [data-part="manage"]'));
  await settle();
  await type(m.q('[data-field="reason"]'), 'Order form lapsed.');
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
  try {
    await click(m.q('[data-part="apply"]'));
    assert.match(m.q('[data-part="refused"]').textContent, /You are offline/);
    assert.equal(calls.switchTo.length, 0);
  } finally {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
  }
  await m.unmount();
});

test('platformAddonStatus maps every failure to its state', () => {
  const base = { t, schools: null, roles: [], onRetry: noop };
  assert.equal(platformAddonStatus({ ...base, failure: 403 }).kind, 'noPermission');
  assert.equal(platformAddonStatus({ ...base, failure: 500 }).kind, 'error');
  assert.equal(platformAddonStatus({ ...base, failure: null }).kind, 'loading');
  assert.equal(platformAddonStatus({ ...base, failure: null, schools: [] }).kind, 'empty');
  assert.equal(platformAddonStatus({ ...base, failure: null, schools: SCHOOLS }).kind, 'ready');
});

test('Hindi: the platform screen and every problem are translated', async () => {
  const m = await platform(fakePlatform().source, { locale: 'hi' });
  assert.match(m.container.textContent, /Claude ऐड-ऑन/);
  assert.match(m.container.textContent, /प्रबंधित करें/);
  for (const key of Object.keys(t.platformAddon.problems)) {
    assert.ok(hi.platformAddon.problems[key] && hi.platformAddon.problems[key] !== t.platformAddon.problems[key], key);
  }
  assert.match(hi.platformAddon.scheduledAt(true, 'x'), /चालू/);
  await m.unmount();
});
