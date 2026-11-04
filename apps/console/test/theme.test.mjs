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

// The three positions are in the profile menu since S4-WEB-55, portalled, so a
// string render cannot see them: test/shell-menus.test.mjs holds them.

test('the shell renders with or without a theme provider', async () => {
  // Unlike the tenant, a missing theme is not a correctness problem - the
  // stylesheet already renders one - so the control is simply not offered.
  assert.match(await render(), /the screen/);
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
  assert.match(renderToStaticMarkup(h(RouterProvider, { router })), /the screen/);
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
