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

/**
 * The shell, rendered to a string.
 *
 * react-dom/server rather than a DOM: what these tests check is structure and
 * the values that come from the design tokens, and neither needs a browser.
 * It also keeps one test runner in this repository instead of two.
 */
const { AppShell } = await import('../dist-test/shell/AppShell.js');
const { TenantProvider, useTenant } = await import('../dist-test/shell/tenant-context.js');
import { tenant } from './fixture.mjs';
const { NAV } = await import('../dist-test/shell/nav.js');

/**
 * The shell, rendered inside a router.
 *
 * The rail's links are router links since S1-WEB-10, so the shell no longer
 * renders without one - which is the right dependency: a nav rail whose links
 * do not navigate is the thing that item existed to fix. A memory history
 * keeps it a string render with no browser, and `at` is how a test says which
 * section the reader is on.
 */
const render = async (props = {}, context = {}, at = '/') => {
  const rootRoute = createRootRoute({
    component: () =>
      h(
        TenantProvider,
        { value: tenant(context) },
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

// ------------------------------------------------------------------- frame

test('the shell renders a rail, a header and the screen', async () => {
  const html = await render();
  assert.match(html, /class="rail"/);
  // The bar is also a container now (S1-WEB-35), so it carries more classes.
  assert.match(html, /<header class="header[\s"]/);
  assert.match(html, /the screen/);
});

test('the context column is only there when a screen asks for one', async () => {
  const without = await render();
  assert.ok(!without.includes('shell-context'));
  assert.ok(!without.includes('shell-main--with-context'));

  const withColumn = await render({ context: h('div', null, 'approvals') });
  assert.match(withColumn, /shell-context/);
  // The modifier is what switches the grid to two columns, so its absence
  // above is what keeps a screen without a context column full width.
  assert.match(withColumn, /shell-main--with-context/);
});

// -------------------------------------------------------------------- rail

// React escapes text, so "People & access" reaches the markup as "People &amp;
// access". Comparing against the raw label fails on exactly the one item whose
// label has punctuation in it.
const escaped = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

test('the rail is the pillars, and the tabs are the current pillar\u2019s sections', async () => {
  const html = await render({}, {}, '/students');
  const rail = html.slice(html.indexOf('<nav class="rail"'), html.indexOf('</nav>'));
  for (const group of NAV) {
    assert.ok(rail.includes(`>${escaped(group.pillar)}<`), `missing pillar ${group.pillar}`);
    assert.ok(rail.includes(`href="${group.items[0].to}"`), `${group.pillar} does not open its first section`);
  }
  assert.equal(rail.split('class="rail-item-inner').length - 1, NAV.length, 'the rail holds more than the pillars');

  const tabs = html.slice(html.indexOf('data-part="section-tabs"'));
  for (const item of NAV.find((g) => g.pillar === 'People').items) {
    assert.ok(tabs.includes(`href="${item.to}"`), `missing tab ${item.to}`);
    assert.ok(tabs.includes(escaped(item.label)), `missing tab label ${item.label}`);
  }
  assert.ok(!tabs.includes('href="/fees"'), 'another pillar\u2019s section is a tab here');
});

test('a pillar with one section has nothing to choose between, so no tabs', async () => {
  assert.equal(NAV.find((g) => g.pillar === 'Today').items.length, 1);
  assert.ok(!(await render()).includes('data-part="section-tabs"'));
});

test('every section can be reached: no pillar holds more tabs than a bar can show', () => {
  for (const group of NAV) assert.ok(group.items.length <= 10, `${group.pillar} has ${group.items.length} tabs`);
});

test('the rail carries the product, not the school (owner, 2026-11-01)', async () => {
  const html = await render();
  const rail = html.slice(html.indexOf('<nav class="rail"'), html.indexOf('</nav>'));
  assert.match(rail, /Realtime Schools/);
  assert.match(rail, /realtime-schools-mark\.svg/);
  assert.doesNotMatch(rail, /Greenwood Public School/);
});

test('a badge appears only for things needing a human, and only when there are any', async () => {
  // The design system's rule. A count beside Students saying how many students
  // exist is noise; a count beside Invoices saying how many await a decision
  // is the reason to look.
  const none = await render();
  assert.ok(!none.includes('rail-badge'));

  const some = await render({ awaiting: { Invoices: 12 } });
  assert.match(some, /rail-badge[^>]*>12</);
  assert.match(some, /aria-label="12 awaiting you"/);
});

test('a count on a section that cannot await a human is ignored', async () => {
  // Students has no canAwait, so a number against it is a mistake somewhere
  // upstream and is not drawn.
  const html = await render({ awaiting: { Students: 900 } });
  assert.ok(!html.includes('rail-badge'));
});

test('a zero is not a badge', async () => {
  const html = await render({ awaiting: { Invoices: 0 } });
  assert.ok(!html.includes('rail-badge'));
});

// ------------------------------------------------------------------ header

test('the header says which campus you are looking at', async () => {
  // The list itself lives in a portal and is not in the document until the
  // menu is opened - see the Select tests for what it contains. What the
  // header has to get right is the resting state: no branch is what a
  // school-wide grant actually is, and it says so rather than showing nothing.
  const html = await render();
  assert.match(html, /aria-label="Campus"/);
  assert.match(html, /All campuses/);
});

test('the header shows the term, and says so when there are none', async () => {
  assert.match(await render(), /Term 1/);

  const noTerms = await render({}, { terms: [], term: null });
  assert.match(noTerms, /No terms yet/);
  // Disabled rather than empty: nothing to choose is not the same as choosing
  // nothing, and an empty menu reads as a failure to load.
  assert.match(noTerms, /data-disabled/);
});

test('the header names the person, now on the control rather than in the bar', async () => {
  /*
   * This used to assert the name, the role and the slug as three lines of
   * text in the header. S1-WEB-20 moved all three into a menu behind an
   * avatar, because they were the widest thing in the bar and the thing
   * nobody needs to read twice.
   *
   * What survives here is the part a string render can still see: the
   * trigger, and the name on it. The menu's contents are portalled and are
   * not in this document at all - the same gap the Select's option list has,
   * for the same reason, and see profile.test.mjs for what is asserted about
   * it instead.
   */
  const html = await render();
  assert.match(html, /class="profile-trigger"/);
  assert.match(html, /aria-label="Lakshmi Raghavan — account and sign out"/);
  // The initials are what is actually drawn.
  assert.match(html, /class="profile-avatar"[^>]*>LR</);

  // And the bar no longer spells any of it out.
  assert.ok(!html.includes('header-user-name'));
  assert.ok(!html.includes('header-user-school'));
});

// ---------------------------------------------------- the bar at phone width

/** The folded control's opening tag, and everything up to its own </button>. */
const summaryOf = (html) => {
  const match = html.match(/<button[^>]*data-header-summary[^>]*>[\s\S]*?<\/button>/);
  assert.ok(match, 'no folded campus-and-term control in the header');
  return match[0];
};

test('folded, the campus and term control still says both values', async () => {
  /*
   * S1-WEB-35. At phone width the two pickers fold into one button, and the
   * failure that matters is a button that kept the room and lost the reason:
   * an icon, or one value, where somebody needed to read which campus and
   * which year the screen is showing without opening anything.
   */
  const summary = summaryOf(await render());
  assert.match(summary, />All campuses</);
  assert.match(summary, />Term 1 2026-27</);
  // Its name carries both, because the pin and the calendar that say which
  // value is which are hidden from a screen reader.
  assert.match(summary, /aria-label="Campus: All campuses\. Term: Term 1 2026-27\. Change"/);

  const narrowed = summaryOf(
    await render({}, { branch: { id: 'branch-north', code: 'NORTH', name: 'Mogappair Campus' } }),
  );
  assert.match(narrowed, />Mogappair Campus</);

  const noTerms = summaryOf(await render({}, { terms: [], term: null }));
  assert.match(noTerms, />No terms yet</);
});

test('and it is a disclosure, closed until pressed, with nothing behind it yet', async () => {
  const html = await render();
  const summary = summaryOf(html);
  assert.match(summary, /aria-expanded="false"/);

  // It points at the panel it opens. The panel is mounted only while open, so
  // the folded bar carries one copy of each picker - the wide one, hidden by
  // CSS at this width - and not a second for a screen reader to trip over.
  const controls = summary.match(/aria-controls="([^"]+)"/);
  assert.ok(controls, 'the control does not say what it opens');
  assert.ok(!html.includes(`id="${controls[1]}"`), 'the panel is in the document while closed');
  assert.equal(html.match(/aria-label="Campus"/g)?.length, 1);
  assert.equal(html.match(/aria-label="Term"/g)?.length, 1);
});

test('the wide pickers and the folded control are switched by the bar, not the window', async () => {
  /*
   * Which one shows is a container query on the header, because the room the
   * pickers have is the bar's width - and the bar is narrower than the window by the
   * rail. A string render cannot measure,
   * so what is pinned here is the wiring: the bar is the container, and the
   * two halves hide on opposite sides of the same breakpoint.
   */
  const html = await render();
  assert.match(html, /<header class="[^"]*@container/);
  assert.match(html, /class="hidden @3xl:contents"/);
  assert.match(html, /class="flex w-full @3xl:hidden"/);
});

// ----------------------------------------------------------------- context

test('a screen outside the provider fails loudly', async () => {
  // Rendering a school's data under no school at all is the bug this prevents,
  // and it is much cheaper to hit here than in front of a parent.
  const rootRoute = createRootRoute({
    component: () => h(AppShell, { children: h('p', null, 'orphan') }),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await router.load();
  assert.throws(
    () => renderToStaticMarkup(h(RouterProvider, { router })),
    /outside a TenantProvider/,
  );
});

test('the provider passes its value through unchanged', async () => {
  function Probe() {
    const { school, branch } = useTenant();
    return h('span', null, `${school.slug}:${branch?.code ?? 'none'}`);
  }
  const html = renderToStaticMarkup(
    h(TenantProvider, { value: tenant() }, h(Probe, null)),
  );
  assert.match(html, /greenwood-public:none/);
});
