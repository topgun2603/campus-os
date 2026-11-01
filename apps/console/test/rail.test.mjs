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
 * The rail's icons, its collapse, and the one element that travels.
 *
 * Collapse is decided in useRail's state initialiser rather than in an
 * effect, which is what makes it testable here: renderToStaticMarkup runs the
 * initialiser, the initialiser reads globalThis.localStorage and
 * globalThis.matchMedia, and both of those can be stood up without a DOM. The
 * effects - the media listener and the "[" shortcut - do not run in a string
 * render and are not what these tests are about.
 *
 * node:test gives each file its own process, so the globals installed below
 * cannot reach the other suites.
 */

/** @type {string | null} */
let stored = null;
let narrow = false;

globalThis.localStorage = {
  getItem: (key) => (key === 'ais.rail.collapsed' ? stored : null),
  setItem: () => {},
};

globalThis.matchMedia = () => ({
  matches: narrow,
  addEventListener: () => {},
  removeEventListener: () => {},
});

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

/**
 * Just the rail.
 *
 * The header is in the same document and has its own decorative svg - the
 * Select's caret, hidden through the aria-hidden on the RadixSelect.Icon
 * wrapping it rather than on the element itself, which is equally correct and
 * not this file's business. An assertion about "every svg" written against
 * the whole page fails on that one and says nothing true about the rail.
 */
const railOf = (html) => html.slice(html.indexOf('<nav'), html.indexOf('</nav>') + 6);

test.beforeEach(() => {
  stored = null;
  narrow = false;
});

// ------------------------------------------------------------------- icons

test('every section is drawn with an icon', async () => {
  const html = await render();
  const items = NAV.flatMap((group) => group.items);

  // One glyph per section and not one more. A missing icon collapses to an
  // empty 20px square, which is exactly the thing that is invisible in an
  // expanded rail and fatal in a collapsed one.
  assert.equal(count(railOf(html), 'class="rail-glyph"'), items.length);
});

test('no section names an icon that does not exist', () => {
  // The type already refuses this. The check is here because the type is
  // erased before anything runs, and a nav entry assembled at runtime later -
  // from the module list, say - would not be caught by it.
  for (const item of NAV.flatMap((group) => group.items)) {
    assert.ok(ICON_NAMES.includes(item.icon), `${item.label} names unknown icon ${item.icon}`);
  }
});

test('an icon is hidden from a screen reader, so a link is named once', async () => {
  const rail = railOf(await render());

  // Without this the rail announces "Students students": the glyph would be
  // read as content beside the label that already says it.
  assert.ok(
    !/class="rail-glyph"(?![^>]*aria-hidden="true")/.test(rail),
    'a glyph is exposed to a screen reader beside the label that already names it',
  );

  // The toggle's chevron too - the button around it carries the name, so the
  // path inside it has nothing to add.
  assert.ok(!/<svg(?![^>]*aria-hidden="true")/.test(rail), 'an svg in the rail is not hidden');
});

// ------------------------------------------------------------- the marker

test('the current section carries the marker, and it is the only one', async () => {
  const html = await render({}, '/students');

  // One element, shared through layoutId, is what lets the highlight travel
  // between sections instead of blinking off here and on there. Two would
  // mean two things animating past each other.
  assert.equal(count(html, 'class="rail-item-marker"'), 1);

  // And it is on the section being looked at.
  const current = html.slice(html.indexOf('href="/students"'));
  assert.ok(current.slice(0, 400).includes('rail-item-marker'));
});

test('the marker is decoration; aria-current is what says where you are', async () => {
  const html = await render({}, '/students');
  assert.match(html, /class="rail-item-marker" *[^>]*aria-hidden="true"|aria-hidden="true"[^>]*class="rail-item-marker"/);
  assert.match(html, /aria-current="page"[^>]*href="\/students"|href="\/students"[^>]*aria-current="page"/);
});

test('a nav item is one tab stop, not two', async () => {
  // The rail, not the page: the header's profile trigger is a real <button>
  // and carries tabindex="0" harmlessly, since a button is focusable anyway.
  // Scoped after this assertion caught that instead of what it is about -
  // the same over-reach as the svg check above, twice in one file.
  const html = railOf(await render());

  /*
   * Framer adds tabIndex="0" to anything carrying whileTap so that a div used
   * as a button can be reached by keyboard. Inside an anchor that is wrong -
   * it gives every section a second tab stop that does nothing when
   * activated. It was in the markup and no assertion here would have found
   * it; this is that assertion.
   */
  assert.ok(!html.includes('tabindex="0"'), 'a rail row is focusable on top of its own link');
});

// ----------------------------------------------------------------- collapse

test('the rail starts expanded, with a control that says what it does', async () => {
  const html = await render();

  assert.ok(!html.includes('rail--collapsed'));
  assert.match(html, /class="rail-toggle"/);
  assert.match(html, /aria-expanded="true"/);
  // Named for the action, not the state: "Collapse sections" is what pressing
  // it does. A button labelled "Expanded" leaves the reader to work out
  // whether that is a description or an instruction.
  assert.match(html, /aria-label="Collapse sections"/);
});

test('the toggle is in the brand row, not floating over its hairline', async () => {
  /*
   * Reported on looking at it. The button was a sibling of the brand row
   * pulled up by margin-top: calc(var(--ais-space-section) * -1) - a negative
   * margin of exactly one rail gap - which landed it on the hairline under
   * the school name, the only rule in the whole rail.
   *
   * Structure is the fix, so structure is what is asserted: the button is a
   * child of .rail-brand, and there is no negative margin left in the rail
   * to put anything anywhere it was not laid out.
   */
  const rail = railOf(await render());
  const brand = rail.slice(rail.indexOf('class="rail-brand"'));
  const endOfBrand = brand.indexOf('</div>');

  assert.ok(
    brand.slice(0, endOfBrand).includes('class="rail-toggle"'),
    'the toggle is outside the brand row again, where it has to be positioned by hand',
  );
});

test('a narrow window collapses the rail before anybody asks', async () => {
  narrow = true;
  const html = await render();

  assert.match(html, /class="rail rail--collapsed"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-label="Expand sections"/);
});

test('a choice outlives a resize', async () => {
  // The whole point of storing it. Following the window unconditionally means
  // somebody who deliberately opened the rail on a tablet finds it shut
  // again, and a preference a resize overrules is not a preference.
  narrow = true;
  stored = 'false';
  assert.ok(!(await render()).includes('rail--collapsed'));

  narrow = false;
  stored = 'true';
  assert.match(await render(), /rail--collapsed/);
});

test('collapsed, a section is still named - just not in writing', async () => {
  stored = 'true';
  const html = await render();

  // The label is removed rather than hidden, so the accessible name has to
  // come from somewhere. Without this the rail announces nine links by their
  // href.
  assert.match(html, /aria-label="Students"/);
  assert.match(html, /title="Students"/);
  assert.ok(!html.includes('class="rail-item-label"'), 'labels are still in the collapsed rail');

  // The pillars go too: 68px cannot hold "GOVERNANCE", and a heading clipped
  // to "GOV" is worse than the gap between groups doing that job alone.
  assert.ok(!html.includes('rail-pillar'));

  // The school's name goes, the mark stays - it is the only thing left
  // saying which school this is.
  assert.ok(!html.includes('Greenwood Public School'));
  assert.match(html, /class="rail-brand-mark"/);
});

test('a badge collapses to a dot but keeps its count as its name', async () => {
  stored = 'true';
  const html = await render({ awaiting: { Invoices: 12 } });

  assert.match(html, /class="rail-badge"/);
  // The number is the information and there is no room for it, so it moves
  // into the accessible name and the dot is left as the prompt to look.
  assert.match(html, /aria-label="12 awaiting you"/);
  assert.ok(!/class="rail-badge"[^>]*>12</.test(html));
});

test('expanded, the badge is the number itself', async () => {
  const html = await render({ awaiting: { Invoices: 12 } });
  assert.match(html, /class="rail-badge"[^>]*>12</);
});
