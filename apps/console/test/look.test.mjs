import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { tenant } from './fixture.mjs';

/**
 * The reference look (S4-WEB-20): colour themes, the bell, and the pieces that
 * must never invent a number.
 */

/** @type {Record<string, string>} */
let store = {};
globalThis.localStorage = {
  getItem: (key) => store[key] ?? null,
  setItem: (key, value) => {
    store[key] = value;
  },
  removeItem: (key) => {
    delete store[key];
  },
};
globalThis.matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });

const { resolveAccent, readAccent, ACCENTS, DEFAULT_ACCENT, isAccent } = await import('../dist-test/shell/accent.js');
const { AppShell } = await import('../dist-test/shell/AppShell.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const ui = await import('../dist-test/ui/index.js');

test.beforeEach(() => {
  store = {};
});

// ------------------------------------------------------------ colour themes

test('the person wins over the school, the school over the default', () => {
  assert.equal(resolveAccent(null, null), DEFAULT_ACCENT);
  assert.equal(resolveAccent('emerald', null), 'emerald');
  assert.equal(resolveAccent('emerald', 'violet'), 'violet');
  // Following the school again is the person's choice going back to null.
  assert.equal(resolveAccent('teal', null), 'teal');
});

test('navy is the console default, and the owner asked for navy, green and purple', () => {
  assert.equal(DEFAULT_ACCENT, 'navy');
  for (const key of ['navy', 'emerald', 'violet']) assert.ok(ACCENTS.includes(key), key);
});

test('a stored colour that is not a palette falls back rather than being applied', () => {
  store['ais.accent'] = 'sepia';
  assert.equal(readAccent(), DEFAULT_ACCENT);
  assert.equal(isAccent('sepia'), false);
  store['ais.accent'] = 'violet';
  assert.equal(readAccent(), 'violet');
});

// ------------------------------------------------------------------- shell

const render = async (props = {}, at = '/') => {
  const rootRoute = createRootRoute({
    component: () =>
      h(TenantProvider, { value: tenant({}) }, h(AppShell, { children: h('p', null, 'the screen'), ...props })),
  });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: [at] }) });
  await router.load();
  return renderToStaticMarkup(h(RouterProvider, { router }));
};

test('every nav section has its own icon, and a colour from the tint set', () => {
  const items = NAV.flatMap((g) => g.items);
  const icons = new Map();
  for (const item of items) {
    assert.ok(ui.TINTS.includes(item.hue), `${item.label} has hue ${item.hue}`);
    icons.set(item.icon, [...(icons.get(item.icon) ?? []), item.label]);
  }
  // The only icons two sections share are the add-on's spark (the school's
  // add-on and the platform's switch for it), the lifebuoy (support and the
  // support desk), the privacy shield (a school's data requests and the
  // platform's queue of them), and the commission mark (the network's rate and
  // the seller's) - the same thing seen from two sides - and the rollover
  // calendar (Promote a class beside the platform's year rollover, S4-WEB-46),
  // and the trail (a school's audit trail and the platform's, S4-WEB-89).
  const shared = [...icons].filter(([, labels]) => labels.length > 1).map(([icon]) => icon).sort();
  assert.deepEqual(shared, ['commission', 'privacy', 'rollover', 'sparkle', 'support', 'trail']);
});

test('the rail paints each glyph with its section colour, by token', async () => {
  const html = await render();
  assert.match(html, /\[--rail-hue:var\(--cos-tint-blue-on-rail\)\]/);
});

test('no badge on the rail unless somebody counted it', async () => {
  const html = await render();
  assert.equal(html.split('class="rail-badge"').length - 1, 0);
});

test('the bell counts approvals waiting, and says so', async () => {
  const html = await render({ alerts: { count: 3, to: '/' } });
  assert.match(html, /aria-label="Notifications: 3 approvals waiting on you"/);
  assert.match(html, /class="header-bell-badge"[^>]*>3</);
});

test('a bell that could not check draws no badge, never a zero', async () => {
  const html = await render({ alerts: { count: null, to: '/' } });
  assert.match(html, /Notifications could not be checked/);
  assert.ok(!html.includes('header-bell-badge'));
  const none = await render({ alerts: { count: 0, to: '/' } });
  assert.ok(!none.includes('header-bell-badge'));
  assert.match(none, /Nothing waiting on you/);
});

test('the top bar names the section the reader is in', async () => {
  const html = await render({}, '/lms/author');
  assert.match(html, /class="header-title-name">Author courses</);
});

test('the avatar carries the name and the role beside it', async () => {
  const html = await render();
  assert.match(html, /class="profile-trigger-name">/);
  assert.match(html, /class="profile-trigger-role">/);
});

// ---------------------------------------------------------- no invented numbers

const markup = (el) => renderToStaticMarkup(el);

test('a stat card with nothing behind it says Unavailable, not zero', () => {
  const html = markup(h(ui.StatCard, { label: 'Library visits', value: null, tint: 'purple', icon: h('svg') }));
  assert.match(html, /data-part="stat-value"[^>]*>Unavailable</);
  assert.ok(!/>0</.test(html));
});

test('a stat card states its delta and its tone', () => {
  const html = markup(
    h(ui.StatCard, {
      label: 'Fees overdue',
      value: '12',
      tint: 'amber',
      icon: h('svg'),
      delta: { text: '3 more than last month', tone: 'bad', direction: 'up' },
    }),
  );
  assert.match(html, /data-tone="bad"/);
  assert.match(html, /3 more than last month/);
});

test('charts with nothing to chart say so instead of drawing an empty axis', () => {
  assert.match(markup(h(ui.BarChart, { categories: [], series: [] })), /Nothing to chart yet/);
  assert.match(markup(h(ui.DonutChart, { segments: [], centreLabel: 'Students' })), /Nothing to chart yet/);
  assert.match(markup(h(ui.FunnelChart, { stages: [] })), /Nothing to chart yet/);
  assert.match(markup(h(ui.RingGauge, { part: null, whole: null, label: 'Collected' })), /Unavailable/);
});

test('a donut puts its total in the middle and every share in the legend', () => {
  const html = markup(
    h(ui.DonutChart, {
      centreLabel: 'Students',
      segments: [
        { label: 'Pass', value: 75, tint: 'green' },
        { label: 'Fail', value: 25, tint: 'rose' },
      ],
    }),
  );
  assert.match(html, />100</);
  assert.match(html, /75%/);
  assert.match(html, /25%/);
});

test('the funnel reports last over first as its conversion', () => {
  const html = markup(
    h(ui.FunnelChart, {
      conversionLabel: 'Conversion rate',
      stages: [
        { label: 'Enquiries', value: 200, tint: 'blue' },
        { label: 'Admitted', value: 50, tint: 'purple' },
      ],
    }),
  );
  assert.match(html, /25%/);
});

test('empty lists speak in words', () => {
  assert.match(markup(h(ui.NoticeList, { items: [] })), /No notices right now/);
  assert.match(markup(h(ui.EventList, { items: [] })), /Nothing coming up/);
});

test('the whole-screen empty state offers exactly one action', () => {
  const html = markup(
    h(ui.EmptyState, {
      icon: h('svg'),
      title: 'No courses to author yet',
      line: 'A course starts as a draft.',
      action: { label: 'New course', onClick: () => undefined },
    }),
  );
  assert.equal(html.split('<button').length - 1, 1);
  assert.match(html, /New course/);
});

// S4-WEB-56: the owner chose a colour and the rail, the biggest colour there is, stayed navy.
test('the rail and its pill wear the chosen colour, and navy keeps its own look', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const rail = css.slice(css.indexOf('\n.rail {'), css.indexOf("[data-accent='navy'] .rail {"));
  assert.match(rail, /--rail-top: [^;]*var\(--cos-color-surface-ink\)/);
  assert.match(rail, /--rail-pill-mid: var\(--cos-color-accent-indigo\)/);
  assert.match(rail, /--rail-pill-ink: var\(--cos-color-text-on-accent\)/);
  const background = rail.slice(rail.indexOf('background:'));
  assert.doesNotMatch(background.slice(0, background.indexOf('color: #fff')), /#[0-9a-f]{3,6}|rgb\(/i, 'the rail holds a colour of its own again');

  const navy = css.slice(css.indexOf("[data-accent='navy'] .rail {"));
  assert.match(navy.slice(0, navy.indexOf('}')), /--rail-top: #0b1b3b/);

  const marker = css.slice(css.indexOf('.rail-item-marker {'));
  assert.match(marker.slice(0, marker.indexOf('}')), /var\(--rail-pill-mid\)/);
});

// S4-WEB-57: in Hindi, the tabs read Admissions, Staff & payroll and Certificates in English.
test('every section and pillar has its Hindi name', async () => {
  const { stringsFor } = await import('../dist-test/i18n/strings.js');
  const { NAV } = await import('../dist-test/shell/nav.js');
  const hi = stringsFor('hi').nav;
  for (const group of NAV) {
    assert.ok(hi.pillars[group.pillar], `no Hindi for the pillar ${group.pillar}`);
    for (const item of group.items) assert.ok(hi.items[item.label], `no Hindi for ${item.label}`);
  }
});

test('news banners wear the chosen colour; a maintenance warning stays amber', () => {
  const src = readFileSync(new URL('../src/shell/AnnouncementBanner.tsx', import.meta.url), 'utf8');
  assert.match(src, /info: \{ icon: 'support', tone: ACCENT_TONE \}/);
  assert.match(src, /feature: \{ icon: 'sparkle', tone: ACCENT_TONE \}/);
  assert.match(src, /maintenance: \{ icon: 'settings', tone: 'from-\[#F59E0B\]/);
});
