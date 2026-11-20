import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * The fee structures' empty states do what their buttons say (S4-WEB-135).
 *
 * Owner, 2026-11-20: "why is the Create one for a class and a year button not
 * working". The empty state was given the label and nothing to run, and so
 * was "Clear the search and the status filter". And the shared empty panel
 * drew a button whether or not pressing it did anything.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/fees', pretendToBeVisual: true });
const { window } = dom;
const install = (name, value) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage', 'AbortController', 'AbortSignal']) {
  install(name, name === 'window' ? window : window[name]);
}
window.matchMedia ??= () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} });
globalThis.matchMedia = window.matchMedia;
globalThis.ResizeObserver = window.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
window.HTMLElement.prototype.scrollIntoView ??= () => {};
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { renderToStaticMarkup } = await import('react-dom/server');
const { FeeStructureScreen } = await import('../dist-test/fees/FeeStructureScreen.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');
const { Screen } = await import('../dist-test/ui/index.js');

const t = stringsFor('en');
const doc = window.document;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 40)); });
const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
const button = (text) => [...doc.querySelectorAll('button')].find((b) => b.textContent.trim() === text);

const source = (structures) => ({
  structures: () => Promise.resolve(structures),
  heads: () => Promise.resolve([{ id: 'h1', key: 'tuition', name: 'Tuition fee', concessionable: true, ordinal: 2, inUse: false }]),
  schemes: () => Promise.resolve([]),
  classes: () => Promise.resolve([{ id: 'c1', name: 'Std 1', priced: false }]),
});

async function mount(structures, level, ctx = {}, src = source(structures)) {
  doc.body.innerHTML = '<div id="root"></div>';
  const root = createRoot(doc.querySelector('#root'));
  await act(async () => {
    root.render(
      h(TenantProvider, { value: tenant(ctx) },
        h(ModulesProvider, { value: { modules: [{ key: 'fee_structure', level }], signOut: () => {} } },
          h(FeeStructureScreen, { source: src }))),
    );
  });
  await settle();
  return root;
}

test('with no structures, "Create one for a class and a year" opens the add-a-structure dialog', async () => {
  const root = await mount([], 'W');
  const create = button(t.fees.noPlansAction);
  assert.ok(create, 'the empty state offers it as a button');
  await click(create);
  await settle();
  const dialog = doc.querySelector('[role="dialog"]');
  assert.ok(dialog, 'pressing it opens a dialog');
  assert.match(dialog.textContent, /Add a fee structure/);
  await act(async () => root.unmount());
});

test('someone who may only read is told what to ask for, not handed a dead button', async () => {
  const root = await mount([], 'R');
  assert.equal(button(t.fees.noPlansAction), undefined);
  assert.equal(doc.querySelector('[data-part="empty-hint"]').textContent, t.fees.noPlansAction);
  await act(async () => root.unmount());
});

test('the shared empty panel draws a button only when pressing it does something', () => {
  const face = (status) => renderToStaticMarkup(h(Screen, { status, skeleton: null }, null));
  const withAction = face({ kind: 'empty', what: 'Nothing yet', action: 'Add one', onAction: () => {} });
  assert.match(withAction, /<button[^>]*>Add one<\/button>/);
  const without = face({ kind: 'empty', what: 'Nothing yet', action: 'Add one' });
  assert.doesNotMatch(without, /<button[^>]*>Add one/);
  assert.match(without, /data-part="empty-hint"[^>]*>Add one</);
});

test('a new structure is for the year in the header, not always the newest (2024-25 went to 2026-27)', async () => {
  const classes = [
    { id: 'c26', name: 'Std 1', academicYear: '2026-27', branchId: 'branch-main', branchName: 'Main', ordinal: 1, priced: false },
    { id: 'c24', name: 'Std 1', academicYear: '2024-25', branchId: 'branch-main', branchName: 'Main', ordinal: 1, priced: false },
  ];
  const year = { id: 'y24', name: '2024-25', academicYear: '2024-25' };
  const src = { ...source([]), classes: () => Promise.resolve(classes) };
  const root = await mount([], 'W', { term: year, terms: [year], setYear: () => {} }, src);
  await click(button(t.fees.noPlansAction));
  await settle();
  const dialog = doc.querySelector('[role="dialog"]');
  assert.match(dialog.textContent, /2024-25/);
  assert.doesNotMatch(dialog.textContent, /2026-27/);
  await act(async () => root.unmount());
});
