import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

/**
 * The colour theme: the school's, unless the person has chosen their own.
 *
 * The same shape as the light/dark theme beside it - an attribute on <html>, a
 * value in storage, and a hook - with one difference that matters: there are
 * two people with an opinion. The school picks the colour its console wears
 * (Settings, beside the lists), and somebody who reads it all day may pick
 * another for themselves (the palette in the header). The person's choice wins
 * on their own login, and "use the school's" is always one press away, so an
 * override is never a dead end.
 *
 * There is no "system" here. An operating system has an opinion about light
 * and dark; it has none about whether this school is navy.
 *
 * Every palette is in `packages/tokens` - the accent block there, and the
 * `[data-accent]` rules the generator emits from it. Nothing in this file holds
 * a colour, which is what keeps one source of truth for the console and the
 * Flutter apps.
 *
 * Where the choices are kept (S4-WEB-20): both live in this browser's storage,
 * keyed by school and by person, because the API has no setting for either yet.
 * So a school's choice is the default on the machines where somebody with
 * Settings made it, not yet on every machine - which docs/design/README.md
 * records as a known gap rather than leaving it to be discovered.
 */
export const ACCENTS = ['navy', 'indigo', 'teal', 'emerald', 'violet', 'plum', 'amber', 'slate'] as const;
export type Accent = (typeof ACCENTS)[number];

/**
 * The console's default since S4-WEB-20: the owner's reference look, a navy
 * rail with a bright blue current-section pill. The tokens' own default is
 * still indigo, which is what the Flutter apps start from.
 */
export const DEFAULT_ACCENT: Accent = 'navy';

/** What the document is wearing, read by index.html before React runs so the first paint is right. */
const APPLIED = 'ais.accent';
const schoolKey = (school: string) => `ais.accent.school.${school}`;
const userKey = (user: string) => `ais.accent.user.${user}`;

export function isAccent(value: unknown): value is Accent {
  return typeof value === 'string' && (ACCENTS as readonly string[]).includes(value);
}

function read(key: string): Accent | null {
  try {
    const stored = globalThis.localStorage?.getItem(key);
    return isAccent(stored) ? stored : null;
  } catch {
    // A private window throws on access. No choice is a fine outcome.
    return null;
  }
}

function write(key: string, value: Accent | null): void {
  try {
    if (value === null) globalThis.localStorage?.removeItem(key);
    else globalThis.localStorage?.setItem(key, value);
  } catch {
    // Not being able to remember it is not a reason to fail to apply it.
  }
}

/** The colour last applied on this machine, for the first paint before anybody is signed in. */
export function readAccent(): Accent {
  return read(APPLIED) ?? DEFAULT_ACCENT;
}

/**
 * Which colour wins. The person's, then the school's, then the console's.
 *
 * Pure and exported because it is the one rule here, and it is the rule that
 * is easy to get backwards.
 */
export function resolveAccent(school: Accent | null, user: Accent | null): Accent {
  return user ?? school ?? DEFAULT_ACCENT;
}

/**
 * Puts the choice on the document.
 *
 * Always an attribute now, never its absence. The console's default is navy
 * and the stylesheet's base values are indigo, so "no attribute" would mean
 * the wrong colour - and every accent has its own generated block, the default
 * included.
 */
export function applyAccent(accent: Accent): void {
  globalThis.document?.documentElement.setAttribute('data-accent', accent);
}

export interface AccentValue {
  /** What is on screen. */
  readonly accent: Accent;
  /** The school's choice, or null where the school has not made one. */
  readonly school: Accent | null;
  /** This person's own choice, or null where they follow the school. */
  readonly user: Accent | null;
  /** Settings: the school's colour. Null goes back to the console's default. */
  readonly setSchoolAccent: (accent: Accent | null) => void;
  /** The header's palette: this person's colour. Null follows the school again. */
  readonly setUserAccent: (accent: Accent | null) => void;
  /** Kept for callers that predate the two scopes; it sets the school's. */
  readonly setAccent: (accent: Accent) => void;
}

const AccentContext = createContext<AccentValue | null>(null);

interface Scope {
  school: string | null;
  user: string | null;
}

const ScopeContext = createContext<((scope: Scope) => void) | null>(null);

export function AccentProvider({ children }: { children: ReactNode }) {
  const [scope, setScopeState] = useState<Scope>({ school: null, user: null });
  const [school, setSchool] = useState<Accent | null>(null);
  const [user, setUser] = useState<Accent | null>(null);
  // Before sign-in, and after signing out, there is nobody to ask, so the
  // machine's last colour stands rather than flicking back to the default.
  const [lastApplied, setLastApplied] = useState<Accent>(readAccent);

  /*
   * Both choices are read in the same breath as the scope is set, so there is
   * no render in between where the school is known and its colour is not -
   * that render would paint the default for one frame on every sign-in.
   */
  const setScope = useCallback((next: Scope) => {
    setScopeState(next);
    setSchool(next.school ? read(schoolKey(next.school)) : null);
    setUser(next.user ? read(userKey(next.user)) : null);
  }, []);

  const signedIn = scope.school !== null;
  const accent = signedIn ? resolveAccent(school, user) : lastApplied;

  useEffect(() => {
    if (signedIn) setLastApplied(accent);
  }, [signedIn, accent]);

  useEffect(() => {
    applyAccent(accent);
    write(APPLIED, accent);
  }, [accent]);

  const setSchoolAccent = useCallback(
    (next: Accent | null) => {
      setSchool(next);
      if (scope.school) write(schoolKey(scope.school), next);
    },
    [scope.school],
  );

  const setUserAccent = useCallback(
    (next: Accent | null) => {
      setUser(next);
      if (scope.user) write(userKey(scope.user), next);
    },
    [scope.user],
  );

  const value = useMemo<AccentValue>(
    () => ({
      accent,
      school,
      user,
      setSchoolAccent,
      setUserAccent,
      setAccent: (next) => setSchoolAccent(next),
    }),
    [accent, school, user, setSchoolAccent, setUserAccent],
  );

  return (
    <ScopeContext.Provider value={setScope}>
      <AccentContext.Provider value={value}>{children}</AccentContext.Provider>
    </ScopeContext.Provider>
  );
}

/**
 * Tells the provider whose console this is.
 *
 * Rendered once the session is known (main.tsx, inside the signed-in tree),
 * because the provider itself sits above sign-in so the colour survives
 * signing out. Renders nothing.
 */
export function AccentScope({ school, user }: { school: string; user: string }) {
  const set = useContext(ScopeContext);
  useEffect(() => {
    set?.({ school, user });
    return () => set?.({ school: null, user: null });
  }, [set, school, user]);
  return null;
}

/**
 * Null where there is no provider.
 *
 * Same contract as useTheme: a test rendering one screen on its own gets null
 * and the control that would change the colour is simply not drawn, rather
 * than the screen failing to render because of a setting.
 */
export function useAccent(): AccentValue | null {
  return useContext(AccentContext);
}
