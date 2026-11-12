/**
 * Drives the Radix select the way a person does: open it, pick a row.
 *
 * The console's dropdowns are Radix, not native, so a test cannot set `.value`
 * and fire `change`. This opens the trigger and clicks the row whose
 * `data-value` is the value the test wants; '' is the "any" row of a
 * clearable select. Not a test itself - it only has helpers.
 */
export async function pickByValue(window, act, trigger, value) {
  // Radix's select reaches for these, which jsdom does not have.
  const proto = window.HTMLElement.prototype;
  proto.scrollIntoView ??= () => {};
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  const restore = quietFocus(window);
  try {
    await act(async () => {
      trigger.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    const want = value === '' ? '__any__' : value;
    const row = window.document.querySelector(`[role="option"][data-value="${want}"]`);
    if (!row) throw new Error(`no option with value "${value}" in the open select`);
    await act(async () => {
      row.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });
  } finally {
    restore();
  }
}

/**
 * A select inside a dialog: the dialog and the select each keep a focus trap,
 * from two copies of Radix's focus scope that do not know about each other, and
 * in jsdom (where focus() fires focus events synchronously) the two hand focus
 * back and forth until the stack overflows. Focus is not what these tests are
 * about - they open the select and click a row - so focus() is a no-op while
 * the select is driven, and put back after.
 */
function quietFocus(window) {
  const proto = window.HTMLElement.prototype;
  const original = proto.focus;
  proto.focus = () => {};
  return () => {
    proto.focus = original;
  };
}

/** True when [el] is a Radix select trigger rather than a native control. */
export const isSelectTrigger = (el) => el?.getAttribute?.('role') === 'combobox';

/** The rows the select offers, read by opening it, and closed again. */
export const optionsOf = (window, act, trigger) => readRows(window, act, trigger, (o) => o.textContent);

/** Their values, with the "any" row of a clearable select as ''. */
export const valuesOf = (window, act, trigger) =>
  readRows(window, act, trigger, (o) => (o.getAttribute('data-value') === '__any__' ? '' : o.getAttribute('data-value')));

async function readRows(window, act, trigger, read) {
  const proto = window.HTMLElement.prototype;
  proto.scrollIntoView ??= () => {};
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  const restore = quietFocus(window);
  try {
    await act(async () => {
      trigger.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    const seen = [...window.document.querySelectorAll('[role="option"]')].map(read);
    await act(async () => {
      (window.document.querySelector('[role="listbox"]') ?? window.document.activeElement)?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    return seen;
  } finally {
    restore();
  }
}
