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
 * The rail shows only what this person may open.
 *
 * "A nav rail offering Fees to someone who will be refused is a rail that
 * lies" - and the person it lies to concludes the software is broken rather
 * than that they lack a permission. Two halves: the rail stops offering, and
 * the address bar stops working, because a bookmark kept after a role changed
 * arrives at a path the rail no longer shows.
 */
const { AppShell } = await import('../dist-test/shell/AppShell.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { makeRouter } = await import('../dist-test/app/router.js');

const modulesFor = (keys) => ({
  modules: keys.map((key) => ({ key, level: 'R' })),
  signOut: () => {},
});

const render = async (modules, context = {}) => {
  const rootRoute = createRootRoute({
    component: () =>
      h(
        TenantProvider,
        { value: tenant(context) },
        modules
          ? h(
              ModulesProvider,
              { value: modules },
              h(AppShell, { children: h('p', null, 'the screen') }),
            )
          : h(AppShell, { children: h('p', null, 'the screen') }),
      ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await router.load();
  return renderToStaticMarkup(h(RouterProvider, { router }));
};

const at = async (path, modules, context = {}) => {
  const router = makeRouter(path);
  await router.load();
  return renderToStaticMarkup(
    h(
      TenantProvider,
      { value: tenant(context) },
      h(ModulesProvider, { value: modules }, h(RouterProvider, { router })),
    ),
  );
};

const ALL = NAV.flatMap((g) => g.items.map((i) => i.module));

// ---------------------------------------------------------------- the rail

test('a rail shows only the modules this person reaches', async () => {
  const html = await render(modulesFor(['student_records', 'attendance']));
  assert.match(html, /href="\/students"/);
  assert.match(html, /href="\/attendance"/);
  assert.ok(!html.includes('href="/fees"'), 'Fees was offered to somebody who cannot open it');
  assert.ok(!html.includes('href="/invoices"'));
});

test('a pillar with nothing left in it is not drawn as an empty heading', async () => {
  // "Money" with no items under it is a heading that says the software is
  // broken rather than that this person does not do money.
  const html = await render(modulesFor(['student_records']));
  assert.ok(!html.includes('Money'), 'an empty pillar was left in the rail');
  assert.match(html, /People/);
});

test('the badge on a hidden section goes with it', async () => {
  const html = await render(modulesFor(['student_records']));
  assert.ok(!html.includes('rail-badge'));
});

test('somebody who reaches everything sees the whole rail', async () => {
  const html = await render(modulesFor(ALL));
  for (const group of NAV) {
    for (const item of group.items) {
      assert.ok(html.includes(`href="${item.to}"`), `missing ${item.to}`);
    }
  }
});

test('no answer at all shows everything, as the rail did before', async () => {
  // The absence of an answer is not the answer "nothing". Treating it as one
  // would empty the rail on the first request that failed.
  const html = await render(null);
  assert.match(html, /href="\/fees"/);
  assert.match(html, /href="\/students"/);
});

test('reaching nothing leaves a rail with only the product on it', async () => {
  // An empty rail is a strange thing to see, and it is the honest one: a
  // vendor or a candidate reaches no section of the school console at all.
  const html = await render(modulesFor([]));
  assert.match(html, /rail-brand/);
  assert.ok(!html.includes('rail-item'));
});

// ------------------------------------------------------- the platform pillar

const PLATFORM = ['platform_tenants', 'network_review', 'network_commission', 'network_disputes', 'platform_ai_addon', 'platform_support', 'creator_kyc'];
const PLATFORM_PATHS = ['/platform/tenants', '/platform/reviews', '/platform/commission', '/platform/disputes', '/platform/claude-addon', '/platform/claude-usage', '/platform/support', '/platform/adoption', '/platform/creators'];

test('an operator sees a platform entry for each cell they hold', async () => {
  const html = await render(modulesFor(PLATFORM));
  for (const path of PLATFORM_PATHS) assert.match(html, new RegExp(`href="${path}"`));
  assert.match(html, /Platform/);
  assert.ok(!html.includes('href="/fees"'), 'a school section was offered to an operator');
});

test('a school admin holding every school module sees no platform entry', async () => {
  const school = ALL.filter((m) => !PLATFORM.includes(m));
  const html = await render(modulesFor(school));
  for (const path of PLATFORM_PATHS) assert.ok(!html.includes(`href="${path}"`), `${path} shown to a school`);
  assert.ok(!html.includes('rail-pillar ais-type-section-label">Platform'), 'the pillar heading was drawn');
  assert.match(html, /href="\/fees"/);
});

test('partial platform cells show partial entries', async () => {
  const html = await render(modulesFor(['network_review']));
  assert.match(html, /href="\/platform\/reviews"/);
  assert.ok(!html.includes('href="/platform/tenants"'));
  assert.ok(!html.includes('href="/platform/commission"'));
  const two = await render(modulesFor(['platform_tenants', 'network_commission']));
  assert.match(two, /href="\/platform\/tenants"/);
  assert.match(two, /href="\/platform\/commission"/);
  assert.ok(!two.includes('href="/platform/reviews"'));
});

test('network_disputes alone opens only the disputes entry', async () => {
  const html = await render(modulesFor(['network_disputes']));
  assert.match(html, /href="\/platform\/disputes"/);
  assert.ok(!html.includes('href="/platform/reviews"'));
  assert.ok(!html.includes('href="/platform/tenants"'));
  assert.ok(!html.includes('href="/platform/commission"'));
});

test('creator_kyc opens the Creators entry, and without it the entry is gone', async () => {
  const html = await render(modulesFor(['creator_kyc']));
  assert.match(html, /href="\/platform\/creators"/);
  assert.ok(!html.includes('href="/platform/reviews"'));
  const without = await render(modulesFor(PLATFORM.filter((m) => m !== 'creator_kyc')));
  assert.ok(!without.includes('href="/platform/creators"'), 'Creators shown without creator_kyc');
  assert.match(without, /href="\/platform\/reviews"/);
});

test('/platform/creators without creator_kyc says so rather than opening', async () => {
  const html = await at('/platform/creators', modulesFor(['network_review']));
  assert.match(html, /You cannot open creator kyc/);
  const profile = await at('/platform/creators/7f0c6c1e-0000-4000-8000-000000000001', modulesFor(['network_review']));
  assert.match(profile, /You cannot open creator kyc/);
});

// The LMS operator's cells and school support's, as authz/platform-preset.json gives them (S4-PLT-06).
const LMS_OPERATOR = ['network_review', 'network_disputes', 'network_commission', 'market_moderation', 'creator_kyc', 'creator_payouts', 'marketplace_analytics', 'white_label'];
const SCHOOL_SUPPORT = ['platform_tenants', 'platform_ai_addon', 'marketplace_vendors', 'platform_impersonate', 'platform_support', 'platform_sandbox'];
const LMS_PATHS = ['/platform/reviews', '/platform/shorts', '/platform/community', '/platform/reported', '/platform/creators', '/platform/payouts', '/platform/commission', '/platform/disputes', '/platform/marketplace', '/platform/brands'];
const SUPPORT_PATHS = ['/platform/tenants', '/platform/plans', '/platform/claude-addon', '/platform/claude-usage', '/platform/support', '/platform/adoption'];
// The pillar's name sits in a span inside its fold button (Campus OS rail).
const pillarHeading = (name) => new RegExp(`rail-pillar[^>]*>(?:<span>)?${name}<`);

test('the LMS operator sees the Learn marketplace section and nothing of school support', async () => {
  const html = await render(modulesFor(LMS_OPERATOR));
  for (const path of LMS_PATHS) assert.match(html, new RegExp(`href="${path}"`), `${path} missing`);
  for (const path of SUPPORT_PATHS) assert.ok(!html.includes(`href="${path}"`), `${path} shown to the LMS operator`);
  assert.match(html, pillarHeading('Learn marketplace'), 'no Learn marketplace heading');
  assert.doesNotMatch(html, pillarHeading('Platform'), 'the school support pillar was drawn');
});

test('school support sees the Platform section and no Learn marketplace entry', async () => {
  const html = await render(modulesFor(SCHOOL_SUPPORT));
  for (const path of SUPPORT_PATHS) assert.match(html, new RegExp(`href="${path}"`), `${path} missing`);
  for (const path of LMS_PATHS) assert.ok(!html.includes(`href="${path}"`), `${path} shown to school support`);
  assert.match(html, pillarHeading('Platform'), 'no Platform heading');
  assert.doesNotMatch(html, pillarHeading('Learn marketplace'), 'the Learn marketplace pillar was drawn');
});

test('every Learn marketplace entry sits on one of the LMS operator cells', async () => {
  const { NAV } = await import('../dist-test/shell/nav.js');
  const learn = NAV.find((g) => g.pillar === 'Learn marketplace');
  assert.deepEqual(learn.items.map((i) => i.to).sort(), [...LMS_PATHS].sort());
  for (const item of learn.items) assert.ok(LMS_OPERATOR.includes(item.module), `${item.to} is on ${item.module}`);
});

test('the platform pillars and their entries are translated into Hindi', async () => {
  const { stringsFor } = await import('../dist-test/i18n/strings.js');
  const hi = stringsFor('hi').nav;
  const en = stringsFor('en').nav;
  assert.notEqual(hi.pillars.Platform, en.pillars.Platform);
  assert.ok(hi.pillars['Learn marketplace'] && hi.pillars['Learn marketplace'] !== en.pillars['Learn marketplace']);
  for (const label of ['Schools', 'Plans', 'Course reviews', 'Network commission', 'Refund disputes', 'Claude add-on switch', 'Claude usage', 'Creators']) {
    assert.ok(hi.items[label] && hi.items[label] !== label, `${label} has no Hindi`);
  }
});

// -------------------------------------------------------------- the address

test('a path this person cannot open says so rather than opening', async () => {
  // A bookmark kept after a role changed, a link pasted into a group chat, a
  // browser restoring yesterday's tabs.
  const html = await at('/fees', modulesFor(['student_records']));
  assert.match(html, /You cannot open fee structure/);
  assert.match(html, /Ask your school admin/);
  assert.ok(!html.includes('This screen is not built yet'));
});

test('the refusal names the roles this person actually holds', async () => {
  const html = await at('/fees', modulesFor(['student_records']), {
    user: { id: 'u', name: 'Priya Raman', roles: ['class_teacher', 'hod'] },
  });
  assert.match(html, /class_teacher, hod/);
});

test('a path they can open still opens', async () => {
  const html = await at('/students', modulesFor(['student_records']));
  assert.match(html, /Student records/);
  assert.ok(!html.includes('You cannot open'));
});

test('the gallery is not gated, because it is not a section of the product', async () => {
  const html = await at('/gallery', modulesFor([]));
  assert.match(html, /Components/);
});

// ------------------------------------------------------------- signing out

test('a session puts the way out one press away', async () => {
  /*
   * Sign out used to be a bare button in the header, for a stated reason: a
   * shared staffroom machine where the next teacher sits down in ten
   * seconds. S1-WEB-20 moved it into the profile menu on the condition that
   * the reason still holds - one press, and visible without scrolling.
   *
   * The press is what can be checked from here. The trigger is in the
   * document; the menu behind it is portalled, so its contents are not, and
   * profile.test.mjs covers what can be said about them instead.
   */
  const html = await render(modulesFor(['student_records']));
  assert.match(html, /class="profile-trigger"/);
  // The name of the control says where sign out went, so somebody hunting
  // for it is told by the accessible name rather than having to open things.
  assert.match(html, /aria-label="[^"]*sign out"/);
});

test('a shell with no session offers no way out, because there is nothing to leave', async () => {
  const html = await render(null);
  // The avatar still renders - it is who you are, not whether you have a
  // session - but nothing in the menu signs anybody out.
  assert.ok(!html.includes('Sign out'));
});
