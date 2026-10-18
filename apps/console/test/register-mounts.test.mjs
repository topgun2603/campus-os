import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

/**
 * The register, rendered into a DOM and driven, to count what React rebuilds.
 *
 * The one console suite with a DOM, because the thing under test cannot be
 * seen in a string: whether pressing Submit keeps every remark box the same
 * element. A remounted box opens with its text and none of what the box knew
 * about its save - no tick, no "goes with the register" - and a remark held
 * for a child not yet marked is only sent by the box that was holding it.
 *
 * A remount is counted the way a browser would see it: every remark <input> is
 * remembered before the action, and afterwards each box on screen either is
 * one of those elements or is a new one.
 *
 * The screen is rendered with no `online` prop, as the route renders it. The
 * remounts lived in that default.
 *
 * node:test gives each file its own process, so the DOM installed here cannot
 * reach the string-rendered suites.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/attendance',
  pretendToBeVisual: true,
});
const { window } = dom;
/*
 * The browser's globals, as the browser has them. Everything jsdom defines
 * that Node does not, and a few that Node does define differently: Node has a
 * `navigator` with no `onLine`, which would read as offline to the screen's own
 * default - and the default is the thing being tested.
 */
const install = (name, value) =>
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
for (const name of Object.getOwnPropertyNames(window)) {
  if (!(name in globalThis)) install(name, window[name]);
}
for (const name of ['window', 'document', 'navigator', 'Event', 'CustomEvent', 'localStorage']) {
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
const { AttendanceScreen } = await import('../dist-test/attendance/AttendanceScreen.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { tenant } = await import('./fixture.mjs');

const STUDENTS = [
  { id: 'stu-1', admissionNo: 'ADM-0001', fullName: 'Asha Menon', status: 'enrolled' },
  { id: 'stu-2', admissionNo: 'ADM-0002', fullName: 'Rohan Iyer', status: 'enrolled' },
  { id: 'stu-3', admissionNo: 'ADM-0003', fullName: 'Diya Nair', status: 'enrolled' },
];

/** Let promises settle and React commit what they set. */
const settle = async () => {
  for (let i = 0; i < 5; i += 1) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  }
};

/**
 * The screen, mounted. Nobody is on file today, so every remark the server is
 * sent before the register is held - which is what the server says, with 409,
 * for a child with no mark - and is taken once the register has marked them.
 */
async function mount({ answer = () => Promise.resolve('sent') } = {}) {
  window.localStorage.clear();
  const saves = [];
  const submits = [];
  const marked = new Set();
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(
      h(
        TenantProvider,
        { value: tenant() },
        h(AttendanceScreen, {
          loadRoster: () => Promise.resolve({ sections: [], students: STUDENTS, marks: {}, notes: {} }),
          submit: (batch) => {
            submits.push(batch);
            return answer().then((outcome) => {
              if (outcome === 'sent') for (const mark of batch.marks) marked.add(mark.studentId);
              return outcome;
            });
          },
          saveNote: (studentId, _date, note) => {
            saves.push({ studentId, note });
            return Promise.resolve(marked.has(studentId) ? 'sent' : 'held');
          },
          // No `online`: the route passes none, so neither does this.
        }),
      ),
    );
  });
  await settle();

  const boxes = () => [...container.querySelectorAll('input[aria-label^="Remark for"]')];
  assert.equal(boxes().length, STUDENTS.length, 'the register did not draw a box per child');

  /** Remembers the boxes on screen now; the returned check counts the new ones. */
  const watch = () => {
    const before = new Set(boxes());
    return () => {
      const now = boxes();
      return {
        boxes: now.length,
        remounted: now.filter((el) => !before.has(el)).length,
      };
    };
  };

  const stateOf = (index) => boxes()[index].closest('[data-remark]').getAttribute('data-remark');

  const type = async (index, text) => {
    const el = boxes()[index];
    const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    await act(async () => {
      el.focus();
      setValue.call(el, text);
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    // Leaving the box saves it without waiting out the debounce.
    await act(async () => el.blur());
    await settle();
  };

  const click = async (element) => {
    await act(async () => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    await settle();
  };

  const submitButton = () =>
    [...container.querySelectorAll('button')].find((b) => /^Submit/.test(b.textContent.trim()));

  const unmount = async () => {
    await act(async () => root.unmount());
    container.remove();
  };

  return { container, boxes, watch, stateOf, type, click, submitButton, saves, submits, unmount };
}

test('submitting the register rebuilds no remark box', async () => {
  const screen = await mount();
  try {
    await screen.type(0, 'Dentist at noon');
    const count = screen.watch();

    await screen.click(screen.submitButton());

    assert.equal(screen.submits.length, 1, 'the register was not sent');
    assert.deepEqual(count(), { boxes: STUDENTS.length, remounted: 0 });
    // And the box still says what it knows: the text it was holding went with
    // the register, so it is not a box that has forgotten its save.
    assert.equal(screen.boxes()[0].value, 'Dentist at noon');
    assert.equal(screen.stateOf(0), 'saved');
  } finally {
    await screen.unmount();
  }
});

test('marking a child rebuilds no remark box either', async () => {
  // The same cause, reached without Submit: any render of the screen rebuilt
  // the column definitions, and every cell with them.
  const screen = await mount();
  try {
    const count = screen.watch();
    const group = () => screen.container.querySelector('[role="group"]');
    await screen.click(group().querySelector('button[data-state="absent"]'));
    assert.equal(group().querySelector('[aria-pressed="true"]').textContent, 'Absent');
    assert.deepEqual(count(), { boxes: STUDENTS.length, remounted: 0 });
  } finally {
    await screen.unmount();
  }
});

test('a remark held for an unmarked child is saved once Submit marks them', async () => {
  const screen = await mount();
  try {
    await screen.type(1, 'Bus late');
    assert.equal(screen.stateOf(1), 'held', 'the box did not say it was waiting for the register');
    assert.deepEqual(screen.saves, [{ studentId: 'stu-2', note: 'Bus late' }]);
    const box = screen.boxes()[1];

    await screen.click(screen.submitButton());

    // Sent by the box that was holding it, now that the child has a mark -
    // and the same box, which is the only one that knew it was holding it.
    // Compared with ===, not assert.equal: a failing equal on two DOM nodes
    // tries to print the whole document.
    assert.ok(screen.boxes()[1] === box, 'the box holding the remark was rebuilt');
    assert.equal(screen.saves.length, 2, `${screen.saves.length} saves, not 2`);
    assert.deepEqual(screen.saves, [
      { studentId: 'stu-2', note: 'Bus late' },
      { studentId: 'stu-2', note: 'Bus late' },
    ]);
    assert.equal(screen.stateOf(1), 'saved');
    // The others, with nothing typed, sent nothing.
    assert.ok(screen.saves.every((s) => s.studentId === 'stu-2'));
  } finally {
    await screen.unmount();
  }
});

test('a register being sent does not put the offline banner up while it goes', async () => {
  /*
   * The register is queued before it is sent, so a tab closed in between
   * keeps it. Counting that queued copy as "waiting" put the offline banner
   * on screen for the length of a request that then succeeded - a banner
   * above the table, pushing it down and back up again, on every Submit.
   */
  let release;
  const screen = await mount({ answer: () => new Promise((resolve) => (release = resolve)) });
  try {
    const banner = () => screen.container.querySelector('[data-state="offline"]');
    const count = screen.watch();

    await screen.click(screen.submitButton());
    assert.equal(screen.submits.length, 1, 'the register was not sent');
    assert.ok(banner() === null, 'the offline banner went up for a register that is on its way');
    assert.equal(window.localStorage.length > 0, true, 'and it is still queued on the device meanwhile');

    release('sent');
    await settle();
    assert.ok(banner() === null, 'the banner was left up after the register was sent');
    assert.deepEqual(count(), { boxes: STUDENTS.length, remounted: 0 });
  } finally {
    await screen.unmount();
  }
});

test('a register that cannot be sent does put the banner up, and keeps the boxes', async () => {
  // The other half: the banner is for a register left on the device, and it
  // must still say so - without rebuilding the boxes under it.
  const screen = await mount({ answer: () => Promise.resolve('unreachable') });
  try {
    const count = screen.watch();
    await screen.click(screen.submitButton());
    assert.ok(screen.container.querySelector('[data-state="offline"]'), 'no banner for a queued register');
    assert.deepEqual(count(), { boxes: STUDENTS.length, remounted: 0 });
  } finally {
    await screen.unmount();
  }
});
