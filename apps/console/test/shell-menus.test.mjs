import test from 'node:test';
import assert from 'node:assert/strict';
import { act, click, h, settle, type, window } from './platform-harness.mjs';
import { tenant } from './fixture.mjs';

/**
 * The top bar (S4-WEB-55): the menu search, and the profile menu that now holds
 * language and theme beside sign out. In a real DOM, because the profile menu
 * is portalled and a string render never sees it.
 */
const { useState } = await import('react');
const { createRoot } = await import('react-dom/client');
const { RouterContextProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } = await import('@tanstack/react-router');
const { AppShell } = await import('../dist-test/shell/AppShell.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { ThemeProvider } = await import('../dist-test/shell/theme.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');

// Radix asks these of an element a jsdom does not have them on.
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.scrollIntoView ??= () => {};
globalThis.PointerEvent ??= window.PointerEvent ?? window.MouseEvent;

function Language({ children }) {
  const [locale, setLocale] = useState('en');
  return h(LanguageProvider, { locale, setLocale }, children);
}

async function mountShell(keys, at = '/students') {
  // Not RouterProvider: its match rendering does not settle under jsdom (see
  // navigation.test.mjs), and the shell is what is under test.
  const root = createRootRoute();
  const any = createRoute({ getParentRoute: () => root, path: '$' });
  const router = createRouter({
    routeTree: root.addChildren([any]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });
  await router.load();
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const reactRoot = createRoot(container);
  const modules = { modules: keys.map((key) => ({ key, level: 'R' })), signOut: () => {} };
  await act(async () => {
    reactRoot.render(
      h(ThemeProvider, null,
        h(Language, null,
          h(TenantProvider, { value: tenant({}) },
            h(ModulesProvider, { value: modules }, h(RouterContextProvider, { router }, h(AppShell, null, h('p', null, 'the screen')))),
          ),
        ),
      ),
    );
  });
  await settle();
  return {
    router,
    container,
    q: (sel) => window.document.querySelector(sel),
    all: (sel) => [...window.document.querySelectorAll(sel)],
    unmount: async () => {
      await act(async () => reactRoot.unmount());
      container.remove();
    },
  };
}

const key = (el, name) =>
  act(async () => {
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  });
const focus = (el) =>
  act(async () => {
    el.focus();
  });
const openProfile = async (m) => {
  await act(async () => {
    m.q('.profile-trigger').dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
  });
  await settle();
};

const SCHOOL = ['student_records', 'invoicing_payments', 'fee_structure'];

// -------------------------------------------------------------- the search

test('the search is in the top bar, and finds a section under any pillar', async () => {
  const m = await mountShell(SCHOOL);
  assert.ok(m.q('header [data-part="menu-search"]'), 'the search is not in the header');
  assert.ok(!m.q('.rail input'), 'the rail still has a search box');
  const box = m.q('[data-part="menu-search"] input');
  await focus(box);
  await type(box, 'inv');
  await settle();
  assert.deepEqual(m.all('[data-hit]').map((e) => e.getAttribute('data-hit')), ['/invoices']);
  await key(box, 'Enter');
  await settle();
  assert.equal(m.router.state.location.pathname, '/invoices');
  assert.equal(box.value, '', 'the box clears once it has taken you there');
  await m.unmount();
});

test('the search offers only what this person may open, and says when nothing matches', async () => {
  const m = await mountShell(['student_records']);
  const box = m.q('[data-part="menu-search"] input');
  await focus(box);
  await type(box, 'invoices');
  await settle();
  assert.equal(m.all('[data-hit]').length, 0, 'a section this person cannot open was offered');
  assert.match(m.q('.menu-search-panel').textContent, /Nothing in the menu matches/);
  await m.unmount();
});

test('the arrows walk the results and wrap, and Escape leaves', async () => {
  const m = await mountShell(SCHOOL);
  const box = m.q('[data-part="menu-search"] input');
  await focus(box);
  await type(box, 'fee');
  await settle();
  const selected = () => m.q('[aria-selected="true"]').getAttribute('data-hit');
  assert.equal(m.all('[data-hit]').length, 2);
  assert.equal(selected(), '/fees');
  await key(box, 'ArrowDown');
  assert.equal(selected(), '/fee-risk');
  await key(box, 'ArrowDown');
  assert.equal(selected(), '/fees');
  await key(box, 'ArrowUp');
  assert.equal(selected(), '/fee-risk');
  await key(box, 'Escape');
  await settle();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 300));
  });
  assert.equal(box.value, '');
  assert.ok(!m.q('.menu-search-panel'));
  await m.unmount();
});

// ------------------------------------------------------- the profile menu

test('theme and language are in the profile menu, and no longer in the bar', async () => {
  const m = await mountShell(SCHOOL);
  assert.ok(!m.q('header [aria-label="Language"]'), 'the language is still in the bar');
  assert.ok(!m.q('header .theme-switch'), 'the theme switch is still in the bar');
  await openProfile(m);
  for (const part of ['system', 'light', 'dark']) assert.ok(m.q(`[data-theme-choice="${part}"]`), `no ${part}`);
  assert.deepEqual(
    m.all('[data-language-choice]').map((el) => [el.getAttribute('data-language-choice'), el.textContent]),
    [['en', 'English'], ['ta', 'தமிழ்'], ['hi', 'हिन्दी']],
    'English, Tamil, Hindi, each in its own script',
  );
  assert.match(m.q('.profile-menu').textContent, /Sign out/);
  await m.unmount();
});

test('choosing a theme or a language applies it and keeps the menu open', async () => {
  const m = await mountShell(SCHOOL);
  await openProfile(m);
  await click(m.q('[data-theme-choice="dark"]'));
  await settle();
  assert.equal(window.document.documentElement.dataset.theme, 'dark');
  assert.equal(m.q('[data-theme-choice="dark"]')?.getAttribute('data-state'), 'checked');

  await click(m.q('[data-theme-choice="system"]'));
  await click(m.q('[data-language-choice="hi"]'));
  await settle();
  // That the menu stays open here too was seen in Chrome: jsdom's focus handling
  // closes it when every label behind it changes.
  assert.match(m.q('.rail').textContent, /लोग/, 'the rail did not change language');
  await click(m.q('[data-language-choice="ta"]'));
  await settle();
  assert.match(m.q('.rail').textContent, /[஀-௿]/, 'the rail did not change to Tamil');
  assert.doesNotMatch(m.q('.rail').textContent, /लोग/);
  await m.unmount();
});
