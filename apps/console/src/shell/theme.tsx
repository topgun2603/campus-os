import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

/**
 * Light, dark, and follow the system.
 *
 * Three, not two. A two-state toggle looks simpler until somebody's laptop
 * switches to dark at sunset and the console does not, because they once
 * pressed a button and there is now no way back to "whatever the machine is
 * doing". "System" has to be a position on the switch, and it has to be the
 * default - nobody has expressed a preference before they express one.
 *
 * The colours themselves are not here. They are custom properties in
 * @campus-os/tokens, emitted under three selectors, and all this does is put
 * `data-theme` on <html> so the right block wins. A component never asks what
 * the theme is; that is the point of tokens.
 */

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

const KEY = 'ais.theme';

function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

/** Exported so the inline script in index.html and this module cannot drift. */
export function readTheme(): Theme {
  try {
    const stored = globalThis.localStorage?.getItem(KEY);
    return isTheme(stored) ? stored : 'system';
  } catch {
    // Private windows throw on access rather than returning null.
    return 'system';
  }
}

/**
 * Puts the choice on the document, or takes it off.
 *
 * "system" removes the attribute rather than setting `data-theme="system"`,
 * because the CSS is written around its absence: an element with no attribute
 * is what the prefers-color-scheme block matches.
 */
export function applyTheme(theme: Theme): void {
  const root = globalThis.document?.documentElement;
  if (!root) return;
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
}

export interface ThemeState {
  readonly theme: Theme;
  readonly setTheme: (next: Theme) => void;
  /** What is actually on screen - "system" resolved against the OS. */
  readonly resolved: 'light' | 'dark';
}

const ThemeContext = createContext<ThemeState | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setStored] = useState<Theme>(readTheme);
  const [systemDark, setSystemDark] = useState(
    () => globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false,
  );

  const setTheme = useCallback((next: Theme) => {
    setStored(next);
    applyTheme(next);
    try {
      globalThis.localStorage?.setItem(KEY, next);
    } catch {
      // A theme that will not be remembered is a small loss; a click that
      // throws is not.
    }
  }, []);

  /*
   * Watched even while the choice is explicit.
   *
   * `resolved` is what the switch shows as active under "System", so it has
   * to keep up with the operating system whether or not it is currently in
   * charge - otherwise moving back to System displays the wrong one until
   * something else re-renders.
   */
  useEffect(() => {
    const query = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
    if (!query) return undefined;

    const onChange = (event: MediaQueryListEvent): void => setSystemDark(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  /*
   * The attribute is already correct before React runs - index.html sets it
   * from the same key, which is what stops the reader watching the page
   * change colour after it has painted. This only catches the case where
   * something else changed it, and costs nothing when it agrees.
   */
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const value = useMemo<ThemeState>(
    () => ({
      theme,
      setTheme,
      resolved: theme === 'system' ? (systemDark ? 'dark' : 'light') : theme,
    }),
    [theme, setTheme, systemDark],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * Null outside a provider rather than a throw.
 *
 * Unlike the tenant, a missing theme is not a correctness problem: the CSS
 * already renders one. A screen that cannot offer the switch simply does not
 * draw it, which is better than a test render failing over a colour.
 */
export function useTheme(): ThemeState | null {
  return useContext(ThemeContext);
}
