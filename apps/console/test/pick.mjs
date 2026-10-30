/**
 * Choosing from the shadcn Select (Radix) and the DatePicker in jsdom.
 *
 * Radix portals the menu into document.body, so the options are looked up
 * there, not in the screen's container. The keyboard path is used because it
 * is the one jsdom can drive: Enter opens the trigger, Enter on an option
 * chooses it - the same keys a person uses.
 */
export function pickers({ act, window }) {
  const key = (el, k) =>
    act(async () => {
      el.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    });
  const click = (el) =>
    act(async () => {
      el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });

  /** The labels a Select offers, opened and closed again. */
  async function optionsOf(trigger) {
    await key(trigger, 'Enter');
    const labels = [...window.document.querySelectorAll('[role="option"]')].map((o) => o.textContent.trim());
    const open = window.document.querySelector('[role="listbox"]');
    if (open) await key(open, 'Escape');
    return labels;
  }

  /** Chooses the option whose label is `label` (or whose value is, via data-value). */
  async function pick(trigger, label) {
    if (!trigger) throw new Error(`no select to pick "${label}" from`);
    await key(trigger, 'Enter');
    const options = [...window.document.querySelectorAll('[role="option"]')];
    const option = options.find((o) => o.textContent.trim() === label || o.dataset.value === label);
    if (!option) throw new Error(`"${label}" is not offered: ${options.map((o) => o.textContent.trim()).join(', ')}`);
    await key(option, 'Enter');
  }

  /** Chooses a day in a DatePicker: opens it, moves to the month, clicks the day. */
  async function pickDay(trigger, day) {
    if (!trigger) throw new Error(`no date picker to pick ${day} from`);
    if (trigger.getAttribute('aria-expanded') !== 'true') await click(trigger);
    const panel = window.document.getElementById(trigger.getAttribute('aria-controls'));
    const [y, m, d] = day.split('-').map(Number);
    const want = y * 12 + (m - 1);
    for (let i = 0; i < 48; i += 1) {
      const shown = panel.querySelector('[data-month]')?.dataset.month;
      if (!shown) throw new Error('the picker does not say which month it shows');
      const [sy, sm] = shown.split('-').map(Number);
      const at = sy * 12 + (sm - 1);
      if (at === want) break;
      await click(panel.querySelector(at < want ? '[aria-label*="next" i]' : '[aria-label*="previous" i]'));
    }
    const cell = panel.querySelector(`[data-day="${day}"] button`);
    if (!cell) throw new Error(`${day} is not in the picker`);
    await click(cell);
  }

  return { optionsOf, pick, pickDay, key };
}
