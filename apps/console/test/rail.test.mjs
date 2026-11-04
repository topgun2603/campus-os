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
 * The rail since S4-WEB-55: the pillars and nothing else, each an icon over its
 * name, and the one element that travels. The sections are tabs under the top
 * bar, which share the rail's rules: one glyph, one tab stop, one marker.
 */
const { AppShell } = await import('../dist-test/shell/AppShell.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { NAV } = await import('../dist-test/shell/nav.js');
const { ICON_NAMES } = await import('../dist-test/shell/icons.js');

const render = async (props = {}, at = '/') => {
  const rootRoute = createRootRoute({
    component: () =>
      h(
        TenantProvider,
        { value: tenant({}) },
        h(AppShell, { children: h('p', null, 'the screen'), ...props }),
      ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  await router.load();
  return renderToStaticMarkup(h(RouterProvider, { router }));
};

const count = (haystack, needle) => haystack.split(needle).length - 1;

/** Just the rail: the header has decorative svgs of its own. */
const railOf = (html) => html.slice(html.indexOf('<nav'), html.indexOf('</nav>') + 6);
const tabsOf = (html) => html.slice(html.indexOf('data-part="section-tabs"'), html.lastIndexOf('</nav>'));

// ------------------------------------------------------------------- icons

test('every pillar is drawn with an icon, and every tab', async () => {
  const html = await render({}, '/students');
  assert.equal(count(railOf(html), 'class="rail-glyph"'), NAV.length);
  const people = NAV.find((g) => g.pillar === 'People');
  assert.equal(count(tabsOf(html), 'class="rail-glyph"'), people.items.length);
});

test('no pillar or section names an icon that does not exist', () => {
  // The type already refuses this. The check is here because the type is
  // erased before anything runs.
  for (const group of NAV) {
    assert.ok(ICON_NAMES.includes(group.icon), `${group.pillar} names unknown icon ${group.icon}`);
    for (const item of group.items) {
      assert.ok(ICON_NAMES.includes(item.icon), `${item.label} names unknown icon ${item.icon}`);
    }
  }
});

test('an icon is hidden from a screen reader, so a link is named once', async () => {
  const rail = railOf(await render());
  assert.ok(!/<svg(?![^>]*aria-hidden="true")/.test(rail), 'an svg in the rail is not hidden');
});

test('a pillar keeps its name on the link, because a phone hides the word', async () => {
  const rail = railOf(await render());
  assert.match(rail, /aria-label="Governance"/);
  assert.match(rail, /title="Governance"/);
});

// ------------------------------------------------------------- the markers

test('the current pillar carries the marker, and it is the only one', async () => {
  const html = await render({}, '/students');
  const rail = railOf(html);
  // One element, shared through layoutId, is what lets the highlight travel.
  assert.equal(count(rail, 'class="rail-item-marker"'), 1);
  const current = rail.slice(rail.indexOf('aria-label="People"') - 300);
  assert.ok(current.slice(0, 800).includes('rail-item-marker'));
});

test('so is the current tab, and aria-current is what says where you are', async () => {
  const html = await render({}, '/students');
  const tabs = tabsOf(html);
  assert.equal(count(tabs, 'class="section-tab-marker"'), 1);
  assert.match(tabs, /class="section-tab-marker" *[^>]*aria-hidden="true"|aria-hidden="true"[^>]*class="section-tab-marker"/);
  assert.match(tabs, /aria-current="page"[^>]*href="\/students"|href="\/students"[^>]*aria-current="page"/);
});

test('a student profile keeps People and the Students tab lit', async () => {
  const html = await render({}, '/students/student-003');
  assert.match(railOf(html), /aria-current="true"/);
  assert.match(tabsOf(html), /aria-current="page"[^>]*href="\/students"|href="\/students"[^>]*aria-current="page"/);
});

test('an entry is one tab stop, not two', async () => {
  /*
   * Framer adds tabIndex="0" to anything carrying whileTap so that a div used
   * as a button can be reached by keyboard. Inside an anchor that is wrong: it
   * gives every entry a second tab stop that does nothing when activated.
   */
  const html = await render({}, '/students');
  assert.ok(!railOf(html).includes('tabindex="0"'));
  assert.ok(!tabsOf(html).includes('tabindex="0"'));
});

// ----------------------------------------------------------------- badges

test('a pillar counts what its sections have waiting, and the tab says its own', async () => {
  const html = await render({ awaiting: { Invoices: 12 } }, '/fees');
  assert.match(railOf(html), /class="rail-badge"[^>]*>12</);
  assert.match(railOf(html), /aria-label="12 awaiting you"/);
  assert.match(tabsOf(html), /class="section-tab-badge"[^>]*>12</);
});
