import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

/**
 * The register's day (S4-WEB-27, owner 2026-10-30): it opens on today, a
 * missed day can be picked to catch up on, and a day still to come cannot.
 *
 * Held here: the roster, every remark and the register itself are all of the
 * day picked - date and idempotency key alike - so a past day's register is
 * never filed under today; the picker offers no day after today; and a day
 * whose roster cannot be read is the error state with nothing sent, leaving
 * the picker there to move to another day.
 */
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/attendance',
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
window.HTMLElement.prototype.scrollIntoView ??= () => {};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement: h } = await import('react');
const { createRoot } = await import('react-dom/client');
const { AttendanceScreen, RosterError, localDay } = await import('../dist-test/attendance/AttendanceScreen.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');
const { tenant } = await import('./fixture.mjs');
const { pickers } = await import('./pick.mjs');
const { pickDay } = pickers({ act, window });

const t = stringsFor('en');
const STUDENTS = [
  { id: 'stu-1', admissionNo: 'ADM-0001', fullName: 'Asha Menon', status: 'enrolled' },
  { id: 'stu-2', admissionNo: 'ADM-0002', fullName: 'Rohan Iyer', status: 'enrolled' },
];
const TODAY = localDay();
const shift = (days) => {
  const at = new Date();
  at.setDate(at.getDate() + days);
  return localDay(at);
};
const PAST = shift(-3);
const TOMORROW = shift(1);

const settle = async () => {
  for (let i = 0; i < 5; i += 1) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  }
};

/** The screen, with a roster that answers per day and remembers what it was asked. */
async function mount({ roster = () => Promise.resolve({ sections: [], students: STUDENTS, marks: {}, notes: {} }) } = {}) {
  window.localStorage.clear();
  const reads = [];
  const submits = [];
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      h(
        TenantProvider,
        { value: tenant() },
        h(AttendanceScreen, {
          loadRoster: (_section, date) => {
            reads.push(date);
            return roster(date);
          },
          submit: (batch) => {
            submits.push(batch);
            return Promise.resolve('sent');
          },
          saveNote: () => Promise.resolve('held'),
          online: () => true,
        }),
      ),
    );
  });
  await settle();
  const $ = (sel) => container.querySelector(sel);
  const click = async (el) => {
    await act(async () => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })));
    await settle();
  };
  const submitButton = () => [...container.querySelectorAll('button')].find((b) => /^Submit/.test(b.textContent.trim()));
  const unmount = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  return { $, click, submitButton, reads, submits, unmount };
}

test('the register opens on today, and today is what it reads and sends', async () => {
  const screen = await mount();
  try {
    assert.equal(screen.$('#register-day').dataset.value, TODAY);
    assert.deepEqual(screen.reads, [TODAY]);
    await screen.click(screen.submitButton());
    assert.equal(screen.submits.length, 1);
    assert.equal(screen.submits[0].date, TODAY);
    assert.ok(screen.submits[0].marks.every((m) => m.idempotencyKey.startsWith(`${TODAY}-`)));
  } finally {
    await screen.unmount();
  }
});

test('a past day is read, worded and sent as that day, never as today', async () => {
  const screen = await mount();
  try {
    await pickDay(screen.$('#register-day'), PAST);
    await settle();
    assert.equal(screen.$('#register-day').dataset.value, PAST);
    assert.equal(screen.reads.at(-1), PAST, 'the roster of that day');
    assert.equal(screen.$('[data-recorded]').dataset.past, 'true');
    assert.equal(screen.$('[data-recorded]').textContent, t.register.pastNotTaken, 'not “today”');

    await screen.click(screen.submitButton());
    assert.equal(screen.submits.length, 1);
    assert.equal(screen.submits[0].date, PAST);
    assert.ok(
      screen.submits[0].marks.every((m) => m.idempotencyKey.startsWith(`${PAST}-`)),
      'a past day’s register is not a replay of today’s',
    );

    // And back: today is still there to return to.
    await pickDay(screen.$('#register-day'), TODAY);
    await settle();
    assert.equal(screen.reads.at(-1), TODAY);
    assert.equal(screen.$('[data-recorded]').dataset.past, undefined);
  } finally {
    await screen.unmount();
  }
});

test('a day still to come cannot be picked, so no register can be taken for it', async () => {
  const screen = await mount();
  try {
    const trigger = screen.$('#register-day');
    await screen.click(trigger);
    const panel = window.document.getElementById(trigger.getAttribute('aria-controls'));
    // Tomorrow is drawn even on the last day of a month (outside days are shown).
    const tomorrow = panel.querySelector(`[data-day="${TOMORROW}"] button`);
    assert.ok(tomorrow, 'tomorrow is on the calendar');
    assert.equal(tomorrow.disabled, true, 'and cannot be chosen');
    await screen.click(tomorrow);
    assert.equal(trigger.dataset.value, TODAY, 'clicking it changes nothing');
    assert.ok(screen.reads.every((d) => d <= TODAY), 'no roster was asked for a future day');
  } finally {
    await screen.unmount();
  }
});

test('a past day whose roster cannot be read is the error state, sends nothing, and today can still be picked', async () => {
  const screen = await mount({
    roster: (date) =>
      date === PAST
        ? Promise.reject(new RosterError(500))
        : Promise.resolve({ sections: [], students: STUDENTS, marks: {}, notes: {} }),
  });
  try {
    await pickDay(screen.$('#register-day'), PAST);
    await settle();
    assert.ok(screen.$('[data-state="error"]'), 'the error state, not an empty register');
    assert.equal(screen.submitButton(), undefined, 'nothing to submit');
    assert.equal(screen.submits.length, 0);

    await pickDay(screen.$('#register-day'), TODAY);
    await settle();
    assert.equal(screen.$('[data-state="error"]'), null);
    assert.ok(screen.submitButton(), 'today’s register is back');
  } finally {
    await screen.unmount();
  }
});
