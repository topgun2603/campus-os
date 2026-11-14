import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Putting drafts in force together (S4-WEB-101).
 *
 * A school priced fourteen classes and then had to open each one to press
 * "Put in force"; onboarding meanwhile said its fees were not done. The list
 * now offers one button to someone who may approve, which opens a dialog of
 * the drafts with their totals - priced ones ticked, empty ones not tickable -
 * and says afterwards what went and what could not.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/fees',
  pretendToBeVisual: true,
});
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
globalThis.ResizeObserver = window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
window.HTMLElement.prototype.scrollIntoView ??= () => {};
window.HTMLElement.prototype.hasPointerCapture ??= () => false;
window.HTMLElement.prototype.releasePointerCapture ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { FeeStructureScreen } = await import('../dist-test/fees/FeeStructureScreen.js');
const { FeesError } = await import('../dist-test/fees/fees.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { ModulesProvider } = await import('../dist-test/shell/modules-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en');
const doc = window.document;
const d = (sel) => doc.querySelector(sel);
const all = (sel) => [...doc.querySelectorAll(sel)];
const settle = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
const byText = (text) => all('button').find((b) => b.textContent.trim() === text);

const structure = (id, className, over = {}) => ({
  id,
  branchId: 'branch-main',
  academicYear: '2026-27',
  name: `${className} 2026-27`,
  classId: `c-${id}`,
  className,
  instalments: 3,
  status: 'draft',
  totalPaise: 2390000,
  total: '₹23,900',
  heads: ['Tuition'],
  editable: true,
  ...over,
});

function makeSource({ structures, activateMany }) {
  const calls = { activate: [], list: 0 };
  return {
    calls,
    source: {
      structures: () => {
        calls.list += 1;
        return Promise.resolve(structures);
      },
      heads: () => Promise.resolve([]),
      schemes: () => Promise.resolve([]),
      classes: () => Promise.resolve([]),
      activateMany: (ids) => {
        calls.activate.push([...ids]);
        return activateMany(ids);
      },
    },
  };
}

async function mount(source, level = 'A') {
  doc.body.innerHTML = '<div id="root"></div>';
  const root = createRoot(d('#root'));
  await act(async () => {
    root.render(
      h(
        TenantProvider,
        { value: tenant() },
        h(
          ModulesProvider,
          { value: { modules: [{ key: 'fee_structure', level }], signOut: () => {} } },
          h(FeeStructureScreen, { source }),
        ),
      ),
    );
  });
  await settle();
  return root;
}

const drafts = [
  structure('lkg', 'LKG'),
  structure('ukg', 'UKG', { totalPaise: 2400000, total: '₹24,000' }),
  structure('std1', 'Std 1', { totalPaise: 0, total: '₹0', heads: [] }),
  structure('std2', 'Std 2', { status: 'active', editable: false }),
];

test('someone who may approve is offered the drafts, counted', async () => {
  const { source } = makeSource({ structures: drafts, activateMany: () => Promise.reject(new Error('unused')) });
  const root = await mount(source);
  const button = d('[data-part="activate-drafts"]');
  assert.ok(button, 'the button is there');
  assert.equal(button.textContent.trim(), t.fees.bulkOpen(3), 'three drafts; the one in force is not counted');
  await act(async () => root.unmount());
});

test('a writer who may not approve is not offered it', async () => {
  const { source } = makeSource({ structures: drafts, activateMany: () => Promise.reject(new Error('unused')) });
  const root = await mount(source, 'W');
  assert.equal(d('[data-part="activate-drafts"]'), null);
  await act(async () => root.unmount());
});

test('nothing in draft, nothing offered', async () => {
  const { source } = makeSource({
    structures: [structure('std2', 'Std 2', { status: 'active', editable: false })],
    activateMany: () => Promise.reject(new Error('unused')),
  });
  const root = await mount(source);
  assert.equal(d('[data-part="activate-drafts"]'), null);
  await act(async () => root.unmount());
});

test('the dialog ticks the priced drafts, will not tick an empty one, and sends what is ticked', async () => {
  const { source, calls } = makeSource({
    structures: drafts,
    activateMany: (ids) =>
      Promise.resolve({
        activated: ids.filter((id) => id !== 'ukg').map((id) => ({ id, name: id })),
        skipped: [{ id: 'ukg', name: 'UKG - UKG 2026-27', reason: 'Something the server decided.' }],
      }),
  });
  const root = await mount(source);
  await click(d('[data-part="activate-drafts"]'));
  await settle();

  const dialog = d('[data-dialog="activate-drafts"]');
  assert.ok(dialog, 'it opens in a dialog, not below the list');
  assert.match(dialog.textContent, /₹23,900/);
  assert.match(dialog.textContent, new RegExp(t.fees.bulkNothingPriced));

  const box = (id) => d(`[data-draft="${id}"] [role="checkbox"]`);
  assert.equal(box('lkg').getAttribute('data-state'), 'checked');
  assert.equal(box('ukg').getAttribute('data-state'), 'checked');
  assert.equal(box('std1').getAttribute('data-state'), 'unchecked');
  assert.ok(box('std1').disabled, 'nothing priced cannot be ticked');
  assert.equal(d('[data-draft="std2"]'), null, 'one already in force is not listed');

  const listedBefore = calls.list;
  await click(byText(t.fees.bulkConfirm(2)));
  await settle();

  assert.deepEqual(calls.activate, [['lkg', 'ukg']]);
  assert.equal(d('[data-dialog="activate-drafts"]'), null, 'the dialog closes');
  assert.ok(calls.list > listedBefore, 'the list is read again');
  const note = d('[data-part="activated"]');
  assert.match(note.textContent, new RegExp(t.fees.bulkDone(1)));
  assert.match(note.textContent, /UKG - UKG 2026-27: Something the server decided\./, 'what could not go is named, with why');
  await act(async () => root.unmount());
});

test('unticking everything leaves nothing to confirm', async () => {
  const { source, calls } = makeSource({ structures: drafts, activateMany: () => Promise.reject(new Error('unused')) });
  const root = await mount(source);
  await click(d('[data-part="activate-drafts"]'));
  await settle();
  await click(d('[data-dialog="activate-drafts"] label [role="checkbox"]'));
  await settle();
  const confirm = byText(t.fees.bulkConfirm(0));
  assert.ok(confirm.disabled);
  assert.deepEqual(calls.activate, []);
  await act(async () => root.unmount());
});

test('a refusal stays in the dialog, in words', async () => {
  const { source } = makeSource({ structures: drafts, activateMany: () => Promise.reject(new FeesError(422)) });
  const root = await mount(source);
  await click(d('[data-part="activate-drafts"]'));
  await settle();
  await click(byText(t.fees.bulkConfirm(2)));
  await settle();
  const dialog = d('[data-dialog="activate-drafts"]');
  assert.ok(dialog, 'still open');
  assert.equal(dialog.querySelector('[role="alert"]').textContent, t.fees.bulkNoneWent);
  await act(async () => root.unmount());
});

test('Hindi has every one of the new strings', () => {
  const hi = stringsFor('hi');
  for (const key of ['bulkTitle', 'bulkLead', 'bulkAll', 'bulkNothingPriced', 'bulkNoneWent', 'bulkNotAllowed']) {
    assert.ok(hi.fees[key] && hi.fees[key] !== t.fees[key], key);
  }
  assert.match(hi.fees.bulkOpen(3), /3/);
});
