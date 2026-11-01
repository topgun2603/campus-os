import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The platform home (S4-PLT-13), against fake reads.
 *
 * What matters: alerts say only what the numbers hold, worst first; a read
 * that fails empties its tile, not the page.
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
const { PlatformHomeScreen, homeAlerts } = await import('../dist-test/platform/PlatformHomeScreen.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const NOW = Date.parse('2026-11-10T06:00:00Z');

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

const states = [
  { id: 'a', name: 'Greenwood', status: 'active', createdAt: '2026-10-01T00:00:00Z', trialEndsAt: null },
  { id: 'b', name: 'Lotus Valley', status: 'active', createdAt: '2026-11-01T00:00:00Z', trialEndsAt: '2026-11-13T00:00:00Z' },
  { id: 'c', name: 'Sunrise', status: 'suspended', createdAt: '2026-11-02T00:00:00Z', trialEndsAt: null },
  { id: 'd', name: 'Old Trial', status: 'active', createdAt: '2026-09-01T00:00:00Z', trialEndsAt: '2026-10-01T00:00:00Z' },
];
const overview = {
  items: [{ id: 'b', plan: { id: 'p' } }, { id: 'a', plan: null }, { id: 'c', plan: null }, { id: 'd', plan: null }],
  mrr: { currentPaise: 1_234_500, afterScheduledPaise: 0, schoolsOnPlan: 1, schoolsWithoutPlan: 3, byPlan: [], basis: '' },
};

test('alerts: suspended first, then trials ending or over without a plan, then no plan and tickets', () => {
  const said = homeAlerts({ overview, states, usage: null, support: { open: 2, inProgress: 0, waitingOnSchool: 0, closed: 0 } }, t, NOW);
  assert.deepEqual(
    said.map((a) => a.key),
    ['sus-c', 'over-d', 'trial-b', 'no-plan', 'tickets'],
  );
  assert.match(said[2].text, /Lotus Valley: trial ends in 3 days/);
  assert.equal(said[0].go, '/platform/schools/c');
});

test('the page: revenue, the four tiles, and a failed read leaves its tile empty', async () => {
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  const went = [];
  await act(async () => {
    root.render(
      h(
        TenantProvider,
        { value: tenant({ user: { id: 'op', name: 'Priya Venkatesh', roles: ['platform_operator'] } }) },
        h(PlatformHomeScreen, {
          plans: { tenants: async () => overview },
          schools: { states: async () => states },
          support: { queue: async () => { throw new Error('down'); } },
          onGo: (p) => went.push(p),
          now: NOW,
        }),
      ),
    );
  });
  await settle();
  const q = (s) => container.querySelector(s);
  assert.match(q('[data-part="home-band"]').textContent, /Good to see you, Priya/);
  assert.match(q('[data-part="home-mrr"]').textContent, /₹12,345/);
  assert.match(q('[data-part="tile-schools"] [data-part="value"]').textContent, /^4$/);
  assert.match(q('[data-part="tile-new"] [data-part="value"]').textContent, /^2$/);
  assert.equal(q('[data-part="tile-support"] [data-part="value"]').textContent, '-');
  await act(async () => {
    q('[data-alert="sus-c"] button').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  });
  assert.deepEqual(went, ['/platform/schools/c']);
  await act(async () => root.unmount());
});
