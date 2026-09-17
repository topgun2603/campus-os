import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
 * The theme, which is three states rather than two.
 *
 * What is worth testing here is not that a colour changed - the tokens
 * package owns that, and has its own tests for it. It is the wiring that is
 * easy to get subtly wrong: that "system" is a real position and the default,
 * that choosing it removes the attribute rather than setting one the CSS
 * does not match, and that the attribute is applied before the page paints
 * rather than after React mounts.
 */

const HERE = dirname(fileURLToPath(import.meta.url));

/** @type {Record<string, string>} */
let store = {};
let systemDark = false;
let attribute = null;

globalThis.localStorage = {
  getItem: (key) => store[key] ?? null,
  setItem: (key, value) => {
    store[key] = value;
  },
};

globalThis.matchMedia = (query) => ({
  matches: query.includes('dark') ? systemDark : false,
  addEventListener: () => {},
  removeEventListener: () => {},
});

globalThis.document = {
  documentElement: {
    setAttribute: (name, value) => {
      if (name === 'data-theme') attribute = value;
    },
    removeAttribute: (name) => {
      if (name === 'data-theme') attribute = null;
    },
  },
};

const { ThemeProvider, applyTheme, readTheme, THEMES } = await import(
  '../dist-test/shell/theme.js'
);
const { AppShell } = await import('../dist-test/shell/AppShell.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');

test.beforeEach(() => {
  store = {};
  systemDark = false;
  attribute = null;
});

// -------------------------------------------------------------- the states

test('there are three choices and system is the one nobody had to make', () => {
  assert.deepEqual([...THEMES], ['system', 'light', 'dark']);
  assert.equal(readTheme(), 'system');
});

test('a stored choice is read back, and nonsense is not', () => {
  store['ais.theme'] = 'dark';
  assert.equal(readTheme(), 'dark');

  // A key edited by hand, or left over from an older build that stored
  // something else. Falling back beats putting data-theme="sepia" on the
  // document and matching no block at all.
  store['ais.theme'] = 'sepia';
  assert.equal(readTheme(), 'system');
});

test('system removes the attribute rather than naming itself', () => {
  /*
   * The whole CSS contract. The prefers-color-scheme block matches
   * :root:not([data-theme="light"]), so "follow the system" is the absence of
   * the attribute. Writing data-theme="system" would match neither theme
   * block and leave the reader on light whatever their machine says.
   */
  applyTheme('dark');
  assert.equal(attribute, 'dark');

  applyTheme('system');
  assert.equal(attribute, null);
});

// ------------------------------------------------------------- the control

const render = async () => {
  const rootRoute = createRootRoute({
    component: () =>
      h(
        ThemeProvider,
        null,
        h(
          TenantProvider,
          { value: tenant({}) },
          h(AppShell, { children: h('p', null, 'the screen') }),
        ),
      ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await router.load();
  return renderToStaticMarkup(h(RouterProvider, { router }));
};

test('the switch offers all three, as one setting rather than three buttons', async () => {
  const html = await render();

  // A radiogroup so a screen reader says "Theme, System, 1 of 3" instead of
  // reading three unrelated controls that happen to sit together.
  assert.match(html, /role="radiogroup"[^>]*aria-label="Theme"|aria-label="Theme"[^>]*role="radiogroup"/);
  for (const label of ['System', 'Light', 'Dark']) {
    assert.match(html, new RegExp(`aria-label="${label}"`));
  }
  assert.equal(html.split('role="radio"').length - 1, 3);
});

test('the position that is on is the one that is stored', async () => {
  store['ais.theme'] = 'dark';
  const html = await render();

  const dark = html.slice(html.indexOf('aria-label="Dark"') - 220, html.indexOf('aria-label="Dark"'));
  assert.match(dark, /aria-checked="true"/);
  // And exactly one, because three positions of one setting is one answer.
  assert.equal(html.split('aria-checked="true"').length - 1, 1);
});

test('the thumb is decoration; aria-checked is what says which is chosen', async () => {
  const html = await render();
  assert.match(html, /class="theme-switch-thumb"/);
  assert.ok(!/class="theme-switch-thumb"(?![^>]*aria-hidden="true")/.test(html));
});

test('a screen with no theme provider drops the switch instead of failing', async () => {
  // Unlike the tenant, a missing theme is not a correctness problem - the
  // stylesheet already renders one - so the control is simply not offered.
  const rootRoute = createRootRoute({
    component: () =>
      h(
        TenantProvider,
        { value: tenant({}) },
        h(AppShell, { children: h('p', null, 'the screen') }),
      ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await router.load();

  const html = renderToStaticMarkup(h(RouterProvider, { router }));
  assert.ok(!html.includes('theme-switch'));
  assert.match(html, /the screen/);
});

// --------------------------------------------------------- before it paints

test('the theme is on the document before React has run', () => {
  /*
   * A blocking script in index.html, which is the only thing that stops a
   * reader who chose dark from watching a white page for a few hundred
   * milliseconds on every load. It is easy to delete as "why is there a
   * script tag in here", so this says why.
   */
  const index = readFileSync(join(HERE, '..', 'index.html'), 'utf8');

  const script = index.slice(index.indexOf('<script>'), index.indexOf('</script>'));
  assert.ok(script.includes("localStorage.getItem('ais.theme')"), 'the pre-paint script is gone');
  assert.ok(script.includes('data-theme'), 'the pre-paint script sets no attribute');

  // Not deferred and not a module: both would run after the first paint,
  // which is the entire problem it exists to solve.
  assert.ok(!/<script[^>]*(defer|type="module")[^>]*>[\s\S]*?ais\.theme/.test(index));

  // And it reads the same key this module writes, which is the way these two
  // drift apart.
  const source = readFileSync(join(HERE, '..', 'src', 'shell', 'theme.tsx'), 'utf8');
  assert.match(source, /const KEY = 'ais\.theme'/);
});
