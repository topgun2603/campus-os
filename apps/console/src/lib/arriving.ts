/**
 * A search parameter, read once, for a screen to open onto.
 *
 * Not `useSearch`. That hook is the right tool for a value a screen keeps in
 * step with the address bar, and wrong for this: what these callers want is a
 * seed - the state they start in when somebody arrives from a link - after
 * which the screen owns it and typing in the search box must not be undone by
 * a re-render.
 *
 * It also has to work where there is no router at all. Screens are rendered
 * on their own in tests and `useSearch` throws there, which is a hook
 * reaching for context that a component genuinely does not need.
 *
 * Read at mount, so pass it through `useState`'s initialiser rather than
 * calling it every render.
 */
export function arrivingWith(name: string): string | null {
  try {
    const search = globalThis.location?.search;
    if (!search) return null;
    const value = new URLSearchParams(search).get(name);
    return value === null || value === '' ? null : value;
  } catch {
    // No location, a sandboxed frame, a malformed query. None of them is a
    // reason for a screen not to render.
    return null;
  }
}
