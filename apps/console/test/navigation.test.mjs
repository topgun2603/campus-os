import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Moving around the console does not load it again (S1-WEB-39).
 *
 * Reported by the owner: every click on the dashboard reloaded the whole page,
 * nav rail and all. The dashboard's buttons assigned `window.location.href`
 * and its one link was a bare anchor, so each was a fresh page load - the
 * bundle booting, the session read back, the rail redrawn.
 *
 * Two halves. The source is read for the two shapes that cause it, so the next
 * screen cannot bring it back. And the dashboard is mounted inside a real
 * router with a stand-in rail beside it, its buttons are pressed, and the rail
 * must be the same element afterwards while the router has moved.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', 'src');

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

// ------------------------------------------------------------ the source

test('no screen moves by assigning the location', () => {
  /*
   * Only lib/go.tsx may, and only as its fallback when there is no router.
   * A download of an API file (the audit export) is not a move between
   * screens and is not this pattern: it assigns `.href` to an API address.
   */
  const offenders = [];
  for (const path of walk(SRC)) {
    const file = relative(SRC, path).split(sep).join('/');
    if (file === 'lib/go.tsx') continue;
    const lines = readFileSync(path, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/^\s*(\*|\/\/|\/\*)/.test(line)) return;
      if (/location\.(href\s*=\s*['"`]\/|assign\(|replace\()/.test(line) || /location\.href\s*=\s*profileHref/.test(line)) {
        offenders.push(`${file}:${i + 1}: ${line.trim()}`);
      }
      if (/location\.href\s*=\s*(?!url\b|`\$\{baseUrl\(\)\})/.test(line) && !/baseUrl\(\)/.test(line)) {
        offenders.push(`${file}:${i + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual([...new Set(offenders)], [], 'use useGo() from lib/go.tsx instead');
});

test('no screen links to another screen with a bare anchor', () => {
  const offenders = [];
  for (const path of walk(SRC)) {
    const file = relative(SRC, path).split(sep).join('/');
    // The error screen sits below the router and must draw where there is none.
    if (file === 'ui/screen.tsx') continue;
    readFileSync(path, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (/^\s*(\*|\/\/|\/\*)/.test(line)) return;
        // An internal path in an anchor's href. GoLink's `to` is the way.
        if (/<a\b[^>]*\bhref=["'{`]*\//.test(line) || /^\s*href=["']\/(?!v1\/)/.test(line)) {
          offenders.push(`${file}:${i + 1}: ${line.trim()}`);
        }
      });
  }
  assert.deepEqual(offenders, [], 'use <GoLink to="..."> from lib/go.tsx instead');
});

// ------------------------------------------------------------ the screen

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
});
const { window } = dom;
const install = (name, value) =>
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({
  matches: false,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
});
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const {
  RouterContextProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} = await import('@tanstack/react-router');
const { DashboardScreen } = await import('../dist-test/dash/DashboardScreen.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');

const summary = {
  asOf: '2026-09-07',
  kpis: [],
  // Empty, so the "Mark attendance" button in the empty chart is drawn too.
  attendance: [],
  unavailable: [],
};
const approvals = { waiting: async () => [], decide: async () => ({}) };
const activity = {
  recent: async () => [
    {
      id: 'evt-1',
      occurredAt: '2026-09-07T04:44:00.000Z',
      action: 'student.updated',
      entityType: 'student',
      entityId: 'stu-1',
      actorKind: 'user',
      actorLabel: 'Priya Nair',
      actorRole: 'office_admin',
      hasChanges: true,
      summary: 'Updated the guardian phone for Aarav Sharma',
    },
  ],
};

/*
 * A real router with an in-memory history, given to the dashboard through
 * context, beside a stand-in rail. Not RouterProvider: its match rendering
 * does not settle under jsdom, and what is under test is not the router's
 * rendering but whether the screen asks it to move instead of the browser.
 */
async function mount() {
  const rootRoute = createRootRoute();
  const routes = ['/', '/students', '/staff', '/settings', '/attendance', '/governance'].map(
    (path) => createRoute({ getParentRoute: () => rootRoute, path }),
  );
  const router = createRouter({
    routeTree: rootRoute.addChildren(routes),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await router.load();

  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      h(
        RouterContextProvider,
        { router },
        h(
          TenantProvider,
          { value: tenant() },
          h(
            'div',
            null,
            h('nav', { 'data-rail': 'yes' }, 'rail'),
            h('main', null, h(DashboardScreen, { load: async () => summary, approvals, activity })),
          ),
        ),
      ),
    );
  });
  // The summary resolves on a later tick.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  return { router, container, unmount: () => act(async () => root.unmount()) };
}

const press = (element) =>
  act(async () => {
    element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await new Promise((r) => setTimeout(r, 20));
  });

const buttonNamed = (container, text) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(text));

for (const [label, to] of [
  ['Add student', '/students'],
  ['Add staff', '/staff'],
  ['School settings', '/settings'],
]) {
  test(`"${label}" moves the router to ${to} and keeps the rail`, async () => {
    const { router, container, unmount } = await mount();
    const rail = container.querySelector('[data-rail]');
    const button = buttonNamed(container, label);
    assert.ok(button, `no "${label}" button on the dashboard`);

    await press(button);

    assert.equal(router.state.location.pathname, to);
    // The same element: nothing above the outlet was rebuilt, which a page
    // load could not have done.
    assert.equal(container.querySelector('[data-rail]'), rail);
    await unmount();
  });
}

test('the "Mark attendance" link is a real link that the router follows', async () => {
  const { router, container, unmount } = await mount();
  const rail = container.querySelector('[data-rail]');
  const link = container.querySelector('a[href="/attendance"]');
  assert.ok(link, 'the link should still be an anchor with an href, for a new tab');

  await press(link);

  assert.equal(router.state.location.pathname, '/attendance');
  assert.equal(container.querySelector('[data-rail]'), rail);
  await unmount();
});

test('a ctrl-click is left to the browser, for a new tab', async () => {
  const { router, container, unmount } = await mount();
  const link = container.querySelector('a[href="/attendance"]');
  let prevented = null;
  link.addEventListener('click', (event) => {
    prevented = event.defaultPrevented;
    // Stop jsdom from attempting the navigation it does not implement.
    event.preventDefault();
  });
  await act(async () => {
    link.dispatchEvent(
      new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true }),
    );
  });
  assert.equal(prevented, false, 'GoLink must not take over a modified click');
  assert.equal(router.state.location.pathname, '/');
  await unmount();
});

test('a recent activity row is a link the router follows to the audit trail', async () => {
  // S1-WEB-40. Through GoLink, so a plain click moves the router and keeps
  // the rail rather than loading the console again.
  const { router, container, unmount } = await mount();
  const rail = container.querySelector('[data-rail]');
  const row = container.querySelector('a[data-activity="evt-1"]');
  assert.ok(row, 'no activity row on the dashboard');
  assert.equal(row.getAttribute('href'), '/governance');

  await press(row);

  assert.equal(router.state.location.pathname, '/governance');
  assert.equal(container.querySelector('[data-rail]'), rail);
  await unmount();
});
