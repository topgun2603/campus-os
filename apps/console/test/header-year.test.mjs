import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { tenant } from './fixture.mjs';
import { pickByValue } from './select-driver.mjs';

/**
 * One year for the whole console (S4-WEB-131).
 *
 * The header's year and a screen's own year picker are the same choice:
 * changing the header changes what Academic settings shows, and picking a year
 * on the screen moves the header. A year the header did not list - one just
 * added - joins it. Held against the shell's own state (`useHeaderTerms`), not
 * a stand-in for it.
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
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { AcademicScreen } = await import('../dist-test/settings/AcademicScreen.js');
const { TenantProvider, termsWithYears, useHeaderTerms, useYear, useYearChange } = await import('../dist-test/shell/tenant-context.js');

const doc = window.document;
const settle = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

const YEARS = ['2026-27', '2025-26', '2024-25'];
const BASE = YEARS.map((y) => ({ id: y, name: 'Academic year', academicYear: y }));

/** The shell: the header's state, spread into the context, as main.tsx does. */
function mountShell(children) {
  const seen = {};
  function Shell() {
    const header = useHeaderTerms(BASE);
    seen.header = header;
    return h(TenantProvider, { value: tenant({ ...header }) }, children);
  }
  const container = doc.createElement('div');
  doc.body.append(container);
  const root = createRoot(container);
  return {
    seen,
    container,
    render: () => act(async () => root.render(h(Shell))),
    unmount: () => act(async () => root.unmount()).then(() => container.remove()),
  };
}

function academicSource() {
  const asked = [];
  const view = (year = '2026-27') => ({
    academicYear: year,
    years: YEARS,
    branches: [{ id: 'b1', name: 'Main' }],
    classes: [{ id: `c-${year}`, name: `Grade 1 of ${year}`, ordinal: 1, academicYear: year, branchId: 'b1', active: true, sections: [] }],
    subjects: [],
  });
  return {
    asked,
    view: async (wanted) => {
      asked.push(wanted);
      return view(wanted);
    },
  };
}

test('the header lists a year it learns of after sign-in, newest first, once', () => {
  const terms = termsWithYears(BASE.slice(1), ['2026-27', '2027-28', '2027-28', '']);
  assert.deepEqual(terms.map((t) => t.academicYear), ['2027-28', '2026-27', '2025-26', '2024-25']);
  assert.deepEqual(termsWithYears(BASE, []).map((t) => t.id), YEARS, 'nothing added is the list as it was');
});

test('Academic settings opens on the header’s year and follows it when the header changes', async () => {
  const source = academicSource();
  const shell = mountShell(h(AcademicScreen, { source }));
  await shell.render();
  await settle();
  assert.deepEqual(source.asked, ['2026-27'], 'opened on the header’s year, read once');

  await act(async () => shell.seen.header.setTerm('2024-25'));
  await settle();
  assert.equal(source.asked.at(-1), '2024-25');
  assert.match(shell.container.textContent, /Grade 1 of 2024-25/);
  assert.doesNotMatch(shell.container.textContent, /Grade 1 of 2026-27/);
  await shell.unmount();
});

test('picking a year on Academic settings moves the header to it', async () => {
  const source = academicSource();
  const shell = mountShell(h(AcademicScreen, { source }));
  await shell.render();
  await settle();

  const picker = [...shell.container.querySelectorAll('[role="combobox"]')].find((el) => el.textContent.includes('2026-27'));
  assert.ok(picker, 'the year picker shows the header’s year');
  await pickByValue(window, act, picker, '2025-26');
  await settle();
  assert.equal(shell.seen.header.term?.academicYear, '2025-26', 'the header followed');
  assert.equal(source.asked.at(-1), '2025-26');
  assert.match(shell.container.textContent, /Grade 1 of 2025-26/);
  await shell.unmount();
});

test('a year chosen on a screen that the header did not list joins the header', async () => {
  let setYear;
  function Probe() {
    [, setYear] = useYear();
    return null;
  }
  const shell = mountShell(h(Probe));
  await shell.render();
  await act(async () => setYear('2027-28'));
  assert.equal(shell.seen.header.term?.academicYear, '2027-28');
  assert.deepEqual(shell.seen.header.terms.map((t) => t.academicYear), ['2027-28', ...YEARS]);
  await act(async () => setYear('2025-26'));
  assert.equal(shell.seen.header.term?.id, '2025-26', 'a listed year is picked as the term it already is');
  await shell.unmount();
});

test('a choice made in one year is cleared when the year moves, from anywhere, but not when it first becomes known', async () => {
  const resets = [];
  function Probe() {
    const [year] = useYear();
    useYearChange(year, () => resets.push(year));
    return null;
  }
  const shell = mountShell(h(Probe));
  await shell.render();
  assert.deepEqual(resets, [], 'the first year is not a change');
  await act(async () => shell.seen.header.setTerm('2024-25'));
  await act(async () => shell.seen.header.setYear('2024-25'));
  assert.deepEqual(resets, ['2024-25'], 'once per move, and not for picking the year already shown');
  await shell.unmount();
});

test('without a shell a screen keeps a year of its own, as before', async () => {
  let pair;
  function Probe() {
    pair = useYear('2025-26');
    return null;
  }
  const container = doc.createElement('div');
  doc.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(h(TenantProvider, { value: tenant() }, h(Probe))));
  assert.equal(pair[0], '2025-26');
  await act(async () => pair[1]('2024-25'));
  assert.equal(pair[0], '2024-25');
  await act(async () => root.unmount());
});

test('the chosen year survives a reload, per school and person, and a year no longer offered falls back (S4-WEB-141)', async () => {
  const { termKey } = await import('../dist-test/shell/tenant-context.js');
  const key = termKey('school-1', 'user-1');
  window.localStorage.removeItem(key);
  const mountKept = (base = BASE, rememberAs = key) => {
    const seen = {};
    function Shell() {
      seen.header = useHeaderTerms(base, rememberAs);
      return null;
    }
    const container = doc.createElement('div');
    doc.body.append(container);
    const root = createRoot(container);
    return {
      seen,
      render: () => act(async () => root.render(h(Shell))),
      unmount: () => act(async () => root.unmount()).then(() => container.remove()),
    };
  };

  const first = mountKept();
  await first.render();
  assert.equal(first.seen.header.term.academicYear, '2026-27', 'nothing kept yet: the newest year');
  await act(async () => first.seen.header.setYear('2024-25'));
  await first.unmount();

  const reloaded = mountKept();
  await reloaded.render();
  assert.equal(reloaded.seen.header.term.academicYear, '2024-25', 'a reload opens on the year that was chosen');
  await reloaded.unmount();

  const other = mountKept(BASE, termKey('school-1', 'user-2'));
  await other.render();
  assert.equal(other.seen.header.term.academicYear, '2026-27', 'another person on the same machine starts from the newest');
  await other.unmount();

  const gone = mountKept(BASE.filter((t) => t.academicYear !== '2024-25'));
  await gone.render();
  assert.equal(gone.seen.header.term.academicYear, '2026-27', 'a year the school no longer has falls back to the newest');
  await gone.unmount();
  window.localStorage.removeItem(key);
});
