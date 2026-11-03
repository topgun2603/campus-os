import test from 'node:test';
import assert from 'node:assert/strict';
import { click, failing, h, mount } from './platform-harness.mjs';

/**
 * Module usage per school (S4-PLT-40), under adoption health: held modules
 * with their actions, people this week and active days; unused and daily
 * flagged; filtered; and its own five states.
 */
const { ModuleUsagePanel } = await import('../dist-test/platform/ModuleUsagePanel.js');
const { SupportError } = await import('../dist-test/platform/support.source.js');

const usage = (key, held, actions, weeklyUsers, activeDays, flag) => ({
  key, held, actions, weeklyUsers, users: weeklyUsers, activeDays, lastUsedAt: actions ? '2026-11-01T10:00:00.000Z' : null, flag,
});
const overview = (over = {}) => ({
  windowDays: 30,
  asOf: '2026-11-02T00:00:00.000Z',
  basis: 'Counted from each school’s own audit trail.',
  unused: 1,
  daily: 1,
  items: [
    {
      schoolId: 'gw', schoolName: 'Greenwood', signedIn: 40, accounts: 52,
      modules: [
        usage('academics', true, 240, 18, 24, 'daily'),
        usage('accounts', true, 12, 2, 6, null),
        usage('library', true, 0, 0, 0, 'unused'),
        usage('hostel', false, 0, 0, 0, null),
      ],
    },
    { schoolId: 'rd', schoolName: 'Riverdale', signedIn: 5, accounts: 9, modules: [usage('academics', true, 30, 3, 8, null)] },
  ],
  ...over,
});

test('held modules with their numbers; unused and daily flagged; not-held counted, not drawn', async () => {
  const m = await mount(h(ModuleUsagePanel, { load: async () => overview() }));
  const gw = m.q('[data-usage-school="gw"]');
  assert.match(gw.querySelector('[data-part="sign-ins"]').textContent, /40 of 52 accounts.*1 module not held/);
  assert.equal(gw.querySelector('[data-usage-module="hostel"]'), null);
  assert.equal(gw.querySelector('[data-usage-module="academics"]').dataset.flag, 'daily');
  assert.match(gw.querySelector('[data-usage-module="academics"] [data-part="weekly"]').textContent, /18 people this week/);
  assert.match(gw.querySelector('[data-usage-module="academics"] [data-part="days"]').textContent, /Active 24 of 30 days/);
  assert.equal(gw.querySelector('[data-usage-module="library"]').dataset.flag, 'unused');
  assert.match(gw.querySelector('[data-usage-module="library"] [data-part="days"]').textContent, /Nothing in 30 days/);
  assert.match(m.q('[data-part="usage-stats"]').textContent, /Held, unused 30 days.*1/);
  await m.unmount();
});

test('the filter keeps the schools with an unused module', async () => {
  const m = await mount(h(ModuleUsagePanel, { load: async () => overview() }));
  await click(m.q('[data-usage-filter="unused"]'));
  assert.ok(m.q('[data-usage-school="gw"]'));
  assert.equal(m.q('[data-usage-school="rd"]'), null);
  await m.unmount();
});

test('its own states: loading, empty, error, offline, no permission', async () => {
  const loading = await mount(h(ModuleUsagePanel, { load: () => new Promise(() => {}) }));
  assert.ok(loading.q('[data-skeleton="module-usage"]'));
  await loading.unmount();
  const empty = await mount(h(ModuleUsagePanel, { load: async () => overview({ items: [] }) }));
  assert.match(empty.container.textContent, /No schools yet/);
  await empty.unmount();
  const broken = await mount(h(ModuleUsagePanel, { load: failing(SupportError, 500) }));
  assert.match(broken.container.textContent, /could not be loaded/);
  await broken.unmount();
  const offline = await mount(h(ModuleUsagePanel, { load: failing(SupportError, 0) }));
  assert.match(offline.container.textContent, /You are offline/);
  await offline.unmount();
  const refused = await mount(h(ModuleUsagePanel, { load: failing(SupportError, 403) }));
  assert.match(refused.container.textContent, /Schools and plans \(platform\)/);
  await refused.unmount();
});
