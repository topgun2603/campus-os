import test from 'node:test';
import assert from 'node:assert/strict';
import { click, failing, h, mount, settle, type } from './platform-harness.mjs';

/**
 * App versions (S4-PLT-25), against a fake source that records what it was
 * asked. What matters: the spread of builds per app; what a new minimum would
 * stop is said before it is set; stopping phones needs a second press; a bad
 * build is refused before anything is sent.
 */
const { AppVersionsScreen, AppVersionsError, stoppedBy } = await import('../dist-test/platform/AppVersionsScreen.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const parent = (over = {}) => ({
  flavor: 'parent',
  minimumBuild: 50,
  storeUrl: 'https://play.google.com/store/apps/details?id=com.lurasoftwaresolutions.parent',
  devices: 130,
  active7d: 90,
  belowFloor: 10,
  newestBuild: 58,
  builds: [
    { build: 58, devices: 80, active7d: 70, schools: 3, belowFloor: false },
    { build: 55, devices: 40, active7d: 18, schools: 2, belowFloor: false },
    { build: 49, devices: 10, active7d: 2, schools: 1, belowFloor: true },
  ],
  ...over,
});
const teacher = { flavor: 'teacher', minimumBuild: null, storeUrl: 'https://x', devices: 0, active7d: 0, belowFloor: 0, newestBuild: null, builds: [] };

function fake(over = {}) {
  const calls = { set: [], usage: 0 };
  return {
    calls,
    source: {
      usage: over.usage ?? (async () => (calls.usage += 1, [parent(), teacher])),
      setFloor: async (flavor, body) => {
        calls.set.push([flavor, body]);
        if (over.setFloor) return over.setFloor();
      },
    },
  };
}

test('what a floor would stop: every phone on an older build', () => {
  assert.deepEqual(stoppedBy(parent(), 56), { devices: 50, active: 20 });
  assert.deepEqual(stoppedBy(parent(), 40), { devices: 0, active: 0 });
});

test('ready: the totals, each build with the retired one marked, and an app nobody has yet', async () => {
  const m = await mount(h(AppVersionsScreen, { source: fake().source }));
  assert.match(m.q('[data-part="apps-band"]').textContent, /130.*10/);
  const card = m.q('[data-app="parent"]');
  assert.match(card.querySelector('[data-part="floor"]').textContent, /below 50/);
  assert.deepEqual([...card.querySelectorAll('[data-build]')].map((b) => b.getAttribute('data-build')), ['58', '55', '49']);
  assert.match(card.querySelector('[data-build="49"]').textContent, /update/);
  assert.doesNotMatch(card.querySelector('[data-build="58"]').textContent, /update/);
  assert.match(m.q('[data-app="teacher"] [data-part="no-devices"]').textContent, /No phone/);
  assert.match(m.q('[data-app="teacher"] [data-part="floor"]').textContent, /every build is served/);
  await m.unmount();
});

test('raising the floor: the effect is said, a second press stops the phones, then it reloads', async () => {
  const { source, calls } = fake();
  const m = await mount(h(AppVersionsScreen, { source }));
  const card = () => m.q('[data-app="parent"]');
  await type(card().querySelector('[data-field="minimum-build"]'), '56');
  assert.match(card().querySelector('[data-part="effect"]').textContent, /asks 50 phones to update.*20 of them/);
  await click(card().querySelector('[data-part="set-floor"]'));
  assert.equal(calls.set.length, 0, 'the first press only asks');
  assert.match(card().querySelector('[data-part="confirm-floor"]').textContent, /ask 50 phones/);
  await click(card().querySelector('[data-part="confirm-floor"]'));
  await settle();
  assert.deepEqual(calls.set, [['parent', { minimumBuild: 56 }]]);
  assert.equal(calls.usage, 2, 'reloaded');
  assert.match(card().querySelector('[data-part="saved"]').textContent, /below 56/);
  await m.unmount();
});

test('a floor that stops nobody is set at once, with its store link', async () => {
  const { source, calls } = fake();
  const m = await mount(h(AppVersionsScreen, { source }));
  const card = m.q('[data-app="parent"]');
  await type(card.querySelector('[data-field="minimum-build"]'), '45');
  assert.match(card.querySelector('[data-part="effect"]').textContent, /nobody is stopped/);
  await type(card.querySelector('[data-field="store-url"]'), 'https://example.in/app');
  await click(card.querySelector('[data-part="set-floor"]'));
  await settle();
  assert.deepEqual(calls.set, [['parent', { minimumBuild: 45, storeUrl: 'https://example.in/app' }]]);
  await m.unmount();
});

test('refused before sending: not a number, not https; and what the server refuses is said', async () => {
  const { source, calls } = fake({ setFloor: failing(AppVersionsError, 403) });
  const m = await mount(h(AppVersionsScreen, { source }));
  const card = m.q('[data-app="teacher"]');
  await type(card.querySelector('[data-field="minimum-build"]'), '5x');
  await click(card.querySelector('[data-part="set-floor"]'));
  assert.match(card.querySelector('[data-part="refused"]').textContent, /whole number/);
  await type(card.querySelector('[data-field="minimum-build"]'), '12');
  await type(card.querySelector('[data-field="store-url"]'), 'http://insecure');
  await click(card.querySelector('[data-part="set-floor"]'));
  assert.match(card.querySelector('[data-part="refused"]').textContent, /https/);
  assert.equal(calls.set.length, 0);
  await type(card.querySelector('[data-field="store-url"]'), '');
  await click(card.querySelector('[data-part="set-floor"]'));
  await settle();
  assert.match(card.querySelector('[data-part="refused"]').textContent, /may not change/);
  await m.unmount();
});

test('loading, no permission, offline', async () => {
  const loading = await mount(h(AppVersionsScreen, { source: { usage: () => new Promise(() => {}), setFloor: async () => {} } }));
  assert.ok(loading.q('[data-skeleton="app-versions"]'));
  await loading.unmount();
  const denied = await mount(h(AppVersionsScreen, { source: { usage: failing(AppVersionsError, 403), setFloor: async () => {} } }));
  assert.match(denied.container.textContent, /platform tenants/);
  await denied.unmount();
  const offline = await mount(h(AppVersionsScreen, { source: { usage: failing(AppVersionsError, 0), setFloor: async () => {} } }));
  assert.match(offline.container.textContent, /offline/);
  await offline.unmount();
});

test('Hindi has every key', () => {
  const en = stringsFor('en').appVersions;
  const hi = stringsFor('hi').appVersions;
  for (const key of Object.keys(en)) assert.ok(key in hi, `hi lacks ${key}`);
  assert.notEqual(hi.title, en.title);
});
