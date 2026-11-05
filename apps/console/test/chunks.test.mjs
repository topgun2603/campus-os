import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Suspense, lazy } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, h, mount, settle, window } from './platform-harness.mjs';
import { renderAll, tenant } from './fixture.mjs';

/**
 * Not held means not loaded (ADR-0029, S4-WEB-34).
 *
 * What the split can lose without any screen breaking: a static import that puts
 * a module's code back in every school's bundle, a section the rail cannot
 * prefetch, a school fetching a chunk it is about to be refused, and a chunk that
 * fails to arrive taking the whole console with it.
 */
const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const { chunkOf, prefetch, page, ChunkLoadFailed } = await import('../dist-test/app/chunks.js');
const { NAV_PATHS } = await import('../dist-test/app/routes.js');
const { makeRouter } = await import('../dist-test/app/router.js');
const { ChunkBoundary, ModuleFallback } = await import('../dist-test/shell/ModuleBoundary.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { RouterContextProvider, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } = await import('@tanstack/react-router');
const { AppShell } = await import('../dist-test/shell/AppShell.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const modulesFor = (keys) => ({ modules: keys.map((key) => ({ key, level: 'A' })) });

test('every section on the rail opens a named chunk, so hovering it can fetch it', () => {
  assert.deepEqual(NAV_PATHS.filter((path) => chunkOf(path) === undefined), []);
});

test('a module has its own chunk, and the Platform team is not any school’s', () => {
  assert.equal(chunkOf('/transport'), 'transport');
  assert.equal(chunkOf('/transport/live'), 'transport');
  assert.equal(chunkOf('/facilities'), 'hostel');
  assert.equal(chunkOf('/library'), 'library');
  assert.equal(chunkOf('/invoices'), 'accounts');
  assert.equal(chunkOf('/platform/tenants'), 'platform');
  assert.equal(chunkOf('/platformer'), undefined, 'a prefix is not a section');
  assert.equal(chunkOf('/no-such-thing'), undefined);
});

test('routes and the shell import no screen, or it is back in every school’s bundle', () => {
  // By file name, so a new screen or source is caught without being listed.
  const statics = (file) =>
    [...readFileSync(join(SRC, file), 'utf8').matchAll(/^import (?!type )[^;]*? from '([^']+)';/gms)].map((m) => m[1]);
  const heavy = /(Screen|Designer|Gallery|Panel)\.js$|\/(students|fees|finance|library|hostel|facilities|events|transport|lms|exams|staff|alumni|timetable|promote)\//;
  const known = /\/(approvals\.source|announcements\.source|NpsPrompt)\.js$/;
  for (const file of ['app/routes.tsx', 'shell/AppShell.tsx', 'shell/ModuleBoundary.tsx']) {
    const found = statics(file).filter((from) => heavy.test(from) && !known.test(from));
    assert.deepEqual(found, [], file);
  }
});

test('prefetching fetches a chunk once, knows no strangers, and not for somebody saving data', () => {
  assert.equal(prefetch('/no-such-thing'), false);

  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { connection: { saveData: true } } });
  try {
    assert.equal(prefetch('/library'), false);
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  }

  assert.equal(prefetch('/library'), true, 'saving data asked for nothing, so this is the first');
  assert.equal(prefetch('/library'), false, 'and not again');
});

test('hovering a rail pillar fetches where it leads, and a tab is wired the same', async () => {
  // Not RouterProvider: its match rendering does not settle under jsdom (see
  // navigation.test.mjs), and the shell is what is under test.
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: '$' })]),
    history: createMemoryHistory({ initialEntries: ['/students'] }),
  });
  await router.load();
  const m = await mount(
    h(
      ModulesProvider,
      { value: { ...modulesFor(['student_records', 'transport']), signOut: () => {} } },
      h(RouterContextProvider, { router }, h(AppShell, null, h('p', null, 'the screen'))),
    ),
  );
  const hover = (el) =>
    act(async () => {
      el.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true, cancelable: true }));
    });

  const pillar = m.all('.rail-item').find((link) => link.getAttribute('href') === '/transport');
  assert.ok(pillar, 'a pillar that opens Transport');
  await hover(pillar);
  assert.equal(prefetch('/transport'), false, 'the pillar already asked');

  await m.unmount();

  // The router's Link drops its handlers when it believes it is on a server, as
  // it does in node, so the tab is held by its source and was watched in a browser.
  const shell = readFileSync(join(SRC, 'shell', 'AppShell.tsx'), 'utf8');
  assert.match(shell, /<Link\s+key=\{item\.to\}\s+to=\{item\.to\}\s+onMouseEnter=\{\(\) => prefetch\(item\.to\)\}/);
});

test('a page resolves to the chunk’s own component', async () => {
  const Library = page('library', 'LibraryPage');
  const html = await renderAll(h(TenantProvider, { value: tenant() }, h(Suspense, { fallback: h('i', null, 'waiting') }, h(Library))));
  assert.ok(!html.includes('waiting'));
  assert.match(html, /data-slot="screen"/);
});

test('while a chunk is on the way, the page is the skeletons, and says it is loading', () => {
  const html = renderToStaticMarkup(h(ModuleFallback));
  assert.match(html, /data-part="module-fallback"/);
  assert.match(html, /role="status"/);
  assert.match(html, new RegExp(`aria-label="${stringsFor('en').states.loading}"`));
  assert.match(html, /kpi--skeleton/);
  assert.match(html, /row--skeleton/);
});

test('a school without the module is refused at the door and asks for no chunk', async () => {
  const router = makeRouter('/transport');
  await router.load();
  const html = await renderAll(
    h(
      TenantProvider,
      { value: tenant() },
      h(ModulesProvider, { value: modulesFor(['student_records']) }, h(RouterProvider, { router })),
    ),
  );
  assert.match(html, /data-state="no-permission"|data-state="noPermission"/);
  assert.ok(!html.includes('data-screen="transport"'));
  assert.ok(!html.includes('module-fallback'));
});

test('a chunk that does not arrive is an error state with a way out, and the console stays', async () => {
  const silence = console.error;
  console.error = () => {};
  const Broken = lazy(async () => {
    throw new ChunkLoadFailed('library', new Error('network'));
  });
  const m = await mount(
    h('div', null, h('nav', { 'data-part': 'still-here' }), h(ChunkBoundary, null, h(Suspense, { fallback: null }, h(Broken)))),
  );
  await settle();
  console.error = silence;
  assert.ok(m.q('[data-part="still-here"]'), 'the shell around it stays');
  assert.equal(m.q('[data-state="error"] h2').textContent, stringsFor('en').shell.moduleFailed);
  assert.ok(m.q('[data-state="error"] button'), 'it offers to try again');
  await m.unmount();
});

test('a screen that throws is not a failed chunk: it goes on up to the router', async () => {
  const silence = console.error;
  console.error = () => {};
  const seen = [];
  const { Component } = await import('react');
  class Outer extends Component {
    state = { error: null };
    static getDerivedStateFromError(error) {
      return { error };
    }
    render() {
      if (this.state.error) {
        seen.push(this.state.error.message);
        return h('p', { 'data-part': 'router-caught' });
      }
      return this.props.children;
    }
  }
  const Bad = () => {
    throw new Error('a bug in the screen');
  };
  const m = await mount(h(Outer, null, h(ChunkBoundary, null, h(Bad))));
  await settle();
  console.error = silence;
  assert.ok(m.q('[data-part="router-caught"]'));
  assert.ok(seen.includes('a bug in the screen'));
  assert.equal(m.q('[data-state="error"]'), null);
  await m.unmount();
});
