import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

/**
 * The school's colour.
 *
 * The same shape as the theme beside it: an attribute on <html>, a value in
 * localStorage, and a hook. What differs is who it belongs to - the theme is
 * the reader's (a teacher may want dark at night on the same laptop the clerk
 * uses in daylight), and the accent is the school's, which is why it belongs
 * in Settings rather than in the header's toggle row.
 *
 * There is no "system" here for the same reason. An operating system has an
 * opinion about light and dark; it has none about whether this school is teal.
 *
 * Every palette is in `packages/tokens` - see the accent block there, and the
 * `[data-accent]` rules the generator emits from it. Nothing in this file
 * holds a colour, which is what keeps one source of truth for the console and
 * the Flutter apps.
 */
export const ACCENTS = ['indigo', 'teal', 'emerald', 'plum', 'amber', 'slate'] as const;
export type Accent = (typeof ACCENTS)[number];

/** What each is called on screen. The values themselves live in the tokens. */
export const ACCENT_NAMES: Record<Accent, string> = {
  indigo: 'Indigo',
  teal: 'Teal',
  emerald: 'Emerald',
  plum: 'Plum',
  amber: 'Amber',
  slate: 'Slate',
};

const KEY = 'ais.accent';
export const DEFAULT_ACCENT: Accent = 'indigo';

export function readAccent(): Accent {
  try {
    const stored = globalThis.localStorage?.getItem(KEY);
    return isAccent(stored) ? stored : DEFAULT_ACCENT;
  } catch {
    // A private window throws on access. The default is a fine outcome.
    return DEFAULT_ACCENT;
  }
}

export function isAccent(value: unknown): value is Accent {
  return typeof value === 'string' && (ACCENTS as readonly string[]).includes(value);
}

/**
 * Puts the choice on the document.
 *
 * Indigo removes the attribute rather than setting `data-accent="indigo"`.
 * Both render identically today, and the empty state is the honest one: it
 * says "this school has not chosen", which is what a default is.
 */
export function applyAccent(accent: Accent): void {
  const root = globalThis.document?.documentElement;
  if (!root) return;
  if (accent === DEFAULT_ACCENT) root.removeAttribute('data-accent');
  else root.setAttribute('data-accent', accent);
}

interface AccentValue {
  accent: Accent;
  setAccent: (accent: Accent) => void;
}

const AccentContext = createContext<AccentValue | null>(null);

export function AccentProvider({ children }: { children: ReactNode }) {
  const [accent, setAccentState] = useState<Accent>(readAccent);

  useEffect(() => {
    applyAccent(accent);
    try {
      globalThis.localStorage?.setItem(KEY, accent);
    } catch {
      // Not being able to remember it is not a reason to fail to apply it.
    }
  }, [accent]);

  const value = useMemo<AccentValue>(
    () => ({ accent, setAccent: setAccentState }),
    [accent],
  );

  return <AccentContext.Provider value={value}>{children}</AccentContext.Provider>;
}

/**
 * Null where there is no provider.
 *
 * Same contract as useTheme: a test rendering one screen on its own gets null
 * and the control that would change the accent is simply not drawn, rather
 * than the screen failing to render because of a setting.
 */
export function useAccent(): AccentValue | null {
  return useContext(AccentContext);
}
