import test from 'node:test';
import assert from 'node:assert/strict';
import { click, h, mount, type } from './platform-harness.mjs';

/**
 * Onboarding (S4-PLT-26): stuck schools first and said in red with the step
 * and the days; the counts filter the list; a search and an opened range
 * narrow it; and the five states.
 */
const { OnboardingScreen, filterSchools } = await import('../dist-test/platform/OnboardingScreen.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const KEYS = ['profile', 'classes', 'students', 'staff', 'fees', 'parents_linked', 'parents_active'];
const school = (id, name, done, over = {}) => ({
  id,
  name,
  status: 'active',
  openedAt: '2026-10-01T04:30:00.000Z',
  sandbox: false,
  steps: KEYS.map((key, i) => ({
    key,
    name: key,
    done: i < done,
    at: null,
    progress: key === 'parents_linked' ? 0.3 : null,
    detail: key === 'fees' ? 'No fee structure published.' : `${key} detail`,
  })),
  done,
  total: 7,
  live: done === 7,
  nextStep: done === 7 ? null : KEYS[done],
  waitingSince: '2026-10-10T00:00:00.000Z',
  daysWaiting: 12,
  stuck: false,
  daysSinceOpened: 32,
  ...over,
});
const board = () => ({
  summary: { schools: 3, live: 1, settingUp: 1, stuck: 1, medianDaysToLive: 21 },
  stuckAfterDays: 7,
  items: [
    school('a', 'Lotus Valley', 4, { stuck: true }),
    school('b', 'Sunrise', 2, { daysWaiting: 3, openedAt: '2026-10-30T04:30:00.000Z' }),
    school('c', 'Greenwood', 7, { sandbox: true }),
  ],
});
const source = (load = async () => board()) => ({ board: load });

test('filter: by state, by name, and by the day opened, inclusive', () => {
  const items = board().items;
  assert.deepEqual(filterSchools(items, { filter: 'stuck', search: '', from: '', to: '' }).map((s) => s.id), ['a']);
  assert.deepEqual(filterSchools(items, { filter: 'setting_up', search: '', from: '', to: '' }).map((s) => s.id), ['b']);
  assert.deepEqual(filterSchools(items, { filter: 'all', search: 'SUN', from: '', to: '' }).map((s) => s.id), ['b']);
  assert.deepEqual(filterSchools(items, { filter: 'all', search: '', from: '2026-10-30', to: '2026-10-30' }).map((s) => s.id), ['b']);
});

test('ready: the counts, a stuck school said in red with its step and days, steps marked, a live one', async () => {
  const m = await mount(h(OnboardingScreen, { source: source() }));
  assert.match(m.q('[data-count="stuck"]').textContent, /1/);
  assert.match(m.q('[data-count="median"]').textContent, /21 days/);
  const stuck = m.q('[data-school="a"]');
  assert.equal(stuck.getAttribute('data-stuck'), 'true');
  assert.match(stuck.querySelector('[data-part="waiting"]').textContent, /Stuck at Fees for 12 days\. No fee structure published\./);
  assert.equal(stuck.querySelectorAll('[data-done]').length, 4);
  assert.match(stuck.querySelector('[data-part="progress"]').textContent, /4 of 7 steps.*57%/);
  assert.match(m.q('[data-school="b"] [data-part="waiting"]').textContent, /Next: Students, waiting 3 days/);
  assert.match(m.q('[data-school="c"] [data-part="waiting"]').textContent, /Live/);
  assert.match(m.q('[data-school="c"]').textContent, /Demo/);
  assert.equal(m.q('[data-school="a"] a').getAttribute('href'), '/platform/schools/a');
  await m.unmount();
});

test('a count filters the list and a second press clears it; a search that matches nothing says so', async () => {
  const m = await mount(h(OnboardingScreen, { source: source() }));
  await click(m.q('[data-count="stuck"]'));
  assert.deepEqual(m.all('[data-school]').map((e) => e.getAttribute('data-school')), ['a']);
  await click(m.q('[data-count="stuck"]'));
  assert.equal(m.all('[data-school]').length, 3);
  await type(m.q('[data-field="search"]'), 'nowhere');
  assert.match(m.q('[data-part="none-match"]').textContent, /No school matches/);
  await m.unmount();
});

test('empty, loading, no permission, error', async () => {
  const empty = await mount(h(OnboardingScreen, { source: source(async () => ({ ...board(), items: [] })) }));
  assert.match(empty.container.textContent, /No school has been opened yet/);
  await empty.unmount();
  const loading = await mount(h(OnboardingScreen, { source: source(() => new Promise(() => {})) }));
  assert.ok(loading.q('[data-skeleton="onboarding"]'));
  await loading.unmount();
  const fail = (status) => source(async () => {
    throw Object.assign(new Error('x'), { status });
  });
  const denied = await mount(h(OnboardingScreen, { source: fail(403) }));
  assert.match(denied.container.textContent, /platform tenants/);
  await denied.unmount();
  const broken = await mount(h(OnboardingScreen, { source: fail(500) }));
  assert.match(broken.container.textContent, /could not be read/);
  await broken.unmount();
});

test('Hindi has every key', () => {
  const en = stringsFor('en').onboarding;
  const hi = stringsFor('hi').onboarding;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  for (const key of Object.keys(en.steps)) assert.notEqual(hi.steps[key], en.steps[key]);
});
