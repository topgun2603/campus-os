import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { stringsFor } from './strings.js';
import type { Locale, Strings } from './strings.js';

/**
 * The current language, and the words that go with it.
 *
 * A context rather than a prop, because the copy is needed at every depth - a
 * button inside a table inside a screen - and threading a strings object
 * through five components is how half of them end up not being translated at
 * all.
 */
export interface LanguageValue {
  readonly locale: Locale;
  readonly t: Strings;
  readonly setLocale: (locale: Locale) => void;
}

const LanguageContext = createContext<LanguageValue | null>(null);

export function LanguageProvider({
  locale,
  setLocale,
  children,
}: {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  children: ReactNode;
}) {
  return (
    <LanguageContext.Provider value={{ locale, t: stringsFor(locale), setLocale }}>
      {children}
    </LanguageContext.Provider>
  );
}

/**
 * Falls back to English rather than throwing.
 *
 * The opposite of useTenant, and for the opposite reason. Rendering a school's
 * data under no school is a correctness bug worth crashing over; rendering a
 * button in English when nobody has said which language is a button somebody
 * can still read. A missing provider must never be the thing that stops a
 * teacher marking a register.
 */
export function useStrings(): Strings {
  return useContext(LanguageContext)?.t ?? stringsFor('en');
}

/** For the one control that changes it. */
export function useLanguage(): LanguageValue | null {
  return useContext(LanguageContext);
}
