import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';

/*
 * The form opens in a dialog (S4-PLT-65), which is a portal: mounted in a
 * DOM, not rendered to a string. The DOM is installed before the console's
 * modules load, because Radix decides at load time whether it can lay out.
 */
const { JSDOM } = await import('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const { window } = dom;
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: window[name] });
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: name === 'window' ? window : window[name] });
}
window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');

/**
 * The ops console, and the band that says somebody is inside a school.
 *
 * The screen itself is small on purpose - support uses the school's
 * own console - so what is worth testing is the care around it: the
 * reason cannot be skipped, the button names the school it is about
 * to open, and the band appears for an impersonated session and for
 * nobody else.
 */
const { OpsScreen, opsStatus } = await import('../dist-test/platform/OpsScreen.js');
const { PlatformError } = await import('../dist-test/platform/platform.source.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');

const school = (over = {}) => ({
  id: '0199e0b0-0000-7000-8000-000000000001',
  slug: 'greenwood',
  name: 'Greenwood Public',
  createdAt: '2026-04-01T00:00:00.000Z',
  open: false,
  ...over,
});

const screen = (source) =>
  renderToStaticMarkup(h(OpsScreen, { source, onOpened: () => {} }));

// ------------------------------------------------------------ the screen

test('it says what opening a school means before anybody opens one', () => {
  /*
   * The lead is the whole ethic of the screen: a school is told who
   * you are and why, and sees what you do. Somebody reading it for
   * the first time should learn that without being told by a
   * colleague.
   */
  const html = screen({ schools: async () => [] });
  assert.match(html, /The school is told who you are and why/);
});

test('loading, until the schools arrive', () => {
  assert.equal(opsStatus({ t, schools: null, failure: null, onRetry: () => {} }).kind, 'loading');
});

test('a school user is refused, and told so rather than shown an error', () => {
  // The API refuses them; this is the difference between a screen
  // that says why and a screen full of failed requests.
  const state = opsStatus({
    t,
    schools: null,
    failure: new PlatformError(403),
    onRetry: () => {},
  });
  assert.equal(state.kind, 'noPermission');
  assert.equal(state.module, 'platform operations');
});

test('any other failure says nothing was written', () => {
  const state = opsStatus({ t, schools: null, failure: new PlatformError(502), onRetry: () => {} });
  assert.equal(state.kind, 'error');
  assert.equal(state.wrote, 'nothing');
});

test('a failed load renders as the error state, with nothing written and a trace', async () => {
  // The failure path drawn, not only decided: the screen's own status handed
  // to the shared Screen, as OpsScreen does, must say that nothing was
  // written and carry a trace id somebody can paste into a ticket.
  const { Screen } = await import('../dist-test/ui/index.js');
  const status = opsStatus({ t, schools: null, failure: new PlatformError(502), onRetry: () => {} });
  const html = renderToStaticMarkup(h(Screen, { status, skeleton: h('span') }, h('p', {}, 'ready')));
  assert.match(html, /data-state="error"/);
  assert.ok(html.includes(t.states.wroteNothing));
  assert.match(html, /ops-502/);
  assert.ok(!html.includes('ready'));
});

test('while the schools load, the skeleton is the list it stands in for', () => {
  // Five rows in the same frame as a school's row, each holding the button's
  // footprint, so the list does not jump when it lands.
  const html = screen({ schools: () => new Promise(() => {}) });
  assert.match(html, /data-skeleton="ops"/);
  assert.equal((html.match(/data-slot="skeleton"/g) ?? []).length, 15);
  assert.ok(!html.includes('Open Greenwood'));
});

test('no schools is an empty state, not an error', () => {
  const state = opsStatus({ t, schools: [], failure: null, onRetry: () => {} });
  assert.equal(state.kind, 'empty');
});

// --------------------------------------------------------- the open form

const { OpsForm } = await import('../dist-test/platform/OpsScreen.js');
const { FormDialog } = await import('../dist-test/platform/FormDialog.js');

/** The form's markup, as the dialog holds it. */
const form = async (over = {}) => {
  const container = window.document.createElement('div');
  window.document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      h(
        FormDialog,
        { open: true, onClose: () => {}, name: 'ops-open' },
        h(OpsForm, { school: school(over), source: {}, t, onCancel: () => {}, onOpened: () => {} }),
      ),
    );
  });
  const dialog = window.document.querySelector('[data-dialog="ops-open"]');
  const html = dialog.innerHTML;
  await act(async () => root.unmount());
  container.remove();
  return html;
};

test('the school cannot be opened until a reason is typed', async () => {
  /*
   * The API refuses a reason under eight characters, and a button
   * that is pressable and then refused teaches somebody that the
   * field is optional and the software is fussy.
   */
  assert.match(await form(), /disabled=""/);
});

test('the confirm button names the school it is about to open', async () => {
  // The last thing read before pressing it should be whose data this
  // is, not the word "Open".
  assert.match(await form(), /Open Greenwood Public/);
});

test('the form says where the reason goes before asking for it', async () => {
  const html = await form();
  assert.match(html, /audit trail/);
  assert.match(html, /head\s*teacher can read it/);
  // A placeholder of "Reason" teaches nothing; a ticket number and a
  // symptom teach what a good one looks like.
  assert.match(html, /ticket 412/);
});

test('the form is in a dialog, not in the page', async () => {
  const container = window.document.createElement('div');
  window.document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      h(FormDialog, { open: true, onClose: () => {}, name: 'ops-open' }, h(OpsForm, { school: school(), source: {}, t, onCancel: () => {}, onOpened: () => {} })),
    );
  });
  assert.equal(container.querySelector('[data-form="ops-open"]'), null);
  assert.ok(window.document.querySelector('[role="dialog"] [data-form="ops-open"]'));
  await act(async () => root.unmount());
  container.remove();
});

// ---------------------------------------------------------- the band

const { SupportBand } = await import('../dist-test/shell/AppShell.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { LanguageProvider } = await import('../dist-test/i18n/context.js');

const withTenant = (impersonatedBy) =>
  renderToStaticMarkup(
    h(
      LanguageProvider,
      { locale: 'en', setLocale: () => {} },
      h(
        TenantProvider,
        {
          value: {
            school: { id: 's', name: 'Greenwood Public', slug: 'greenwood' },
            branches: [],
            branch: null,
            setBranch: () => {},
            terms: [],
            term: null,
            setTerm: () => {},
            user: { id: 'u', name: 'Somebody', roles: [] },
            impersonatedBy,
          },
        },
        h(SupportBand, {}),
      ),
    ),
  );

test('the band names the school, because that is the question at a glance', () => {
  const html = withTenant('Gowtham (platform)');
  assert.match(html, /Greenwood Public/);
  assert.match(html, /audit trail/);
  assert.match(html, /Gowtham/);
});

test('and it is not there for an ordinary session', () => {
  // Every other person in the product sees nothing.
  assert.equal(withTenant(null), '');
});
