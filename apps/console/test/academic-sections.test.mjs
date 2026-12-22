import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';

/**
 * Editing a section's name, room and seats in a dialog, and the API's
 * one-room-one-section refusal shown inside it (S4-WEB-69), against a fake
 * source that records what it was asked.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/settings/academic', pretendToBeVisual: true });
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
const { AcademicScreen } = await import('../dist-test/settings/AcademicScreen.js');
const { AcademicError } = await import('../dist-test/settings/academic.source.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');

const t = stringsFor('en').academic;
const doc = window.document;
const settle = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const click = (el) => act(async () => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
async function type(el, value) {
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    set.call(el, value);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const dialog = () => doc.querySelector('[data-dialog="section"]');
const inputs = () => [...dialog().querySelectorAll('input')];
const submit = () => act(async () => { dialog().querySelector('form').requestSubmit(); });

const section = { id: 's1', name: 'A', room: 'Room 21', capacity: 30, classTeacherId: null, studentCount: 12, active: true };
const year = (s = section) => ({
  academicYear: '2026-27',
  years: ['2026-27'],
  branches: [{ id: 'b1', name: 'Main' }],
  classes: [{ id: 'c1', name: 'Grade 6', ordinal: 6, academicYear: '2026-27', branchId: 'b1', active: true, sections: [s] }],
  subjects: [],
});

function fakeSource({ refuse } = {}) {
  const asked = [];
  return {
    asked,
    view: async () => year(),
    amendSection: async (id, body) => {
      asked.push({ id, body });
      if (refuse) throw new AcademicError(409, refuse);
      return year({ ...section, ...body });
    },
  };
}

async function mount(source) {
  const container = doc.createElement('div');
  doc.body.append(container);
  const root = createRoot(container);
  await act(async () => { root.render(h(TenantProvider, { value: tenant() }, h(AcademicScreen, { source }))); });
  await settle();
  return { container, unmount: () => act(async () => root.unmount()) };
}

const editButton = (container) => container.querySelector(`button[aria-label="${t.editSection}"]`);

test('the pencil opens Edit section with the name, room and seats filled in', async () => {
  const source = fakeSource();
  const { container, unmount } = await mount(source);
  assert.ok(editButton(container), 'each section has an Edit button');
  await click(editButton(container));

  assert.ok(dialog(), 'it opens a dialog, not a row editor');
  assert.deepEqual(inputs().map((i) => i.value), ['A', 'Room 21', '30']);

  await type(inputs()[1], 'Room 24');
  await type(inputs()[2], '36');
  await submit();
  await settle();

  assert.deepEqual(source.asked, [{ id: 's1', body: { name: 'A', room: 'Room 24', capacity: 36 } }]);
  assert.equal(dialog(), null, 'a saved edit closes the dialog');
  assert.match(container.textContent, /Room 24/);
  await unmount();
});

test('emptying room and seats clears them rather than leaving them alone', async () => {
  const source = fakeSource();
  const { container, unmount } = await mount(source);
  await click(editButton(container));
  await type(inputs()[1], '');
  await type(inputs()[2], '');
  await submit();
  await settle();

  assert.deepEqual(source.asked[0].body, { name: 'A', room: '', capacity: null });
  await unmount();
});

test('a room already in use is refused inside the dialog, which stays open', async () => {
  const refusal = "Room 22 is already Grade 6 B's room. Pick another room, or change that section's first.";
  const source = fakeSource({ refuse: refusal });
  const { container, unmount } = await mount(source);
  await click(editButton(container));
  await type(inputs()[1], 'Room 22');
  await submit();
  await settle();

  assert.ok(dialog(), 'still open, so the room can be changed');
  assert.equal(dialog().querySelector('[role="alert"]')?.textContent, refusal);
  assert.equal(inputs()[1].value, 'Room 22', 'and what was typed is kept');
  await unmount();
});

test('a subject is ticked optional in exams from its row, and the change is sent as examOptional (S4-API-120)', async () => {
  const pe = { id: 'pe', code: 'PE', name: 'Physical Education', ordinal: 3, academicYear: '2026-27', branchId: 'b1', active: true, examOptional: false, classIds: ['c1'] };
  const asked = [];
  const withPe = (over = {}) => ({ ...year(), subjects: [{ ...pe, ...over }] });
  const source = {
    view: async () => withPe(),
    amendSubject: async (id, body) => {
      asked.push({ id, body });
      return withPe(body);
    },
  };
  const m = await mount(source);
  const box = m.container.querySelector('[data-action="exam-optional"][data-subject="pe"]');
  assert.ok(box, 'a writer gets the box on the subject’s row');
  assert.equal(box.getAttribute('aria-checked'), 'false');
  await click(box);
  await settle();
  assert.deepEqual(asked, [{ id: 'pe', body: { examOptional: true } }]);
  assert.equal(m.container.querySelector('[data-action="exam-optional"][data-subject="pe"]').getAttribute('aria-checked'), 'true');
  await m.unmount();
});

// ------------------------------------------------------------ add a year (S4-WEB-129)

const { yearsToAdd } = await import('../dist-test/settings/AcademicDialogs.js');

test('the years offered are the two before the earliest and the two after the latest', () => {
  assert.deepEqual(yearsToAdd(['2026-27']), [
    { value: '2025-26', before: true },
    { value: '2024-25', before: true },
    { value: '2027-28', before: false },
    { value: '2028-29', before: false },
  ]);
  assert.deepEqual(yearsToAdd(['2026-27', '2025-26']).map((y) => y.value), ['2024-25', '2023-24', '2027-28', '2028-29']);
  assert.deepEqual(yearsToAdd(['2099-00']).map((y) => y.value), ['2098-99', '2097-98', '2100-01', '2101-02'], 'the century turns');
});

test('a year skipped between the earliest and the latest is offered first (S4-WEB-137)', () => {
  // The owner's case: 2024-25 copied from 2026-27, and 2025-26 out of reach.
  const offered = yearsToAdd(['2026-27', '2024-25']);
  assert.deepEqual(offered[0], { value: '2025-26', before: true });
  assert.deepEqual(offered.map((y) => y.value), ['2025-26', '2023-24', '2022-23', '2027-28', '2028-29']);
  // Several gaps, newest first; years the school has are never offered.
  assert.deepEqual(
    yearsToAdd(['2026-27', '2025-26', '2022-23']).map((y) => y.value),
    ['2024-25', '2023-24', '2021-22', '2020-21', '2027-28', '2028-29'],
  );
});

test('Add a year copies this year’s setup into the previous year, and the screen moves to it', async () => {
  const copied = [];
  const previous = { ...year(), academicYear: '2025-26', years: ['2026-27', '2025-26'] };
  const source = {
    view: async (y) => (y === '2025-26' ? previous : year()),
    copyYear: async (from, to) => {
      copied.push([from, to]);
      return previous;
    },
  };
  const m = await mount(source);
  await click(m.container.querySelector('[data-action="add-year"]'));
  await settle();
  const d = doc.querySelector('[data-dialog="add-year"]');
  assert.ok(d, 'the year is chosen in a dialog');
  assert.match(d.textContent, /2025-26 \(previous\)/, 'the previous year is offered first');
  assert.equal(d.querySelector('[data-action="copy-setup"]').getAttribute('aria-checked'), 'true', 'copying is the default');
  await act(async () => { d.querySelector('form').requestSubmit(); });
  await settle();
  assert.deepEqual(copied, [['2026-27', '2025-26']]);
  assert.equal(doc.querySelector('[data-dialog="add-year"]'), null);
  assert.match(m.container.textContent, /2025-26/);
  await m.unmount();
});

test('Add a year without copying opens an empty year that is in the picker until something is added', async () => {
  const source = { view: async () => year(), copyYear: async () => assert.fail('nothing is copied') };
  const m = await mount(source);
  await click(m.container.querySelector('[data-action="add-year"]'));
  await settle();
  const d = doc.querySelector('[data-dialog="add-year"]');
  await click(d.querySelector('[data-action="copy-setup"]'));
  assert.ok(d.querySelector('[data-part="empty-year"]'), 'it says the year starts empty');
  await act(async () => { d.querySelector('form').requestSubmit(); });
  await settle();
  assert.match(m.container.textContent, /2025-26/);
  assert.doesNotMatch(m.container.textContent, /Grade 6/, 'none of this year’s classes are shown in it');
  await m.unmount();
});
