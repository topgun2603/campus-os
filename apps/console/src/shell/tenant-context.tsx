import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

/**
 * Which school, which campus, which term — the three answers every screen in
 * the console is relative to.
 *
 * A roster is a roster *of a section at a campus in a term*. Getting this wrong
 * is not a cosmetic bug: it is showing one school's numbers under another
 * school's name, so the context is a required value rather than an optional
 * one, and there is no default.
 */
export interface Branch {
  readonly id: string;
  readonly code: string;
  readonly name: string;
}

export interface Term {
  readonly id: string;
  readonly name: string;
  readonly academicYear: string;
}

export interface TenantContextValue {
  readonly school: { readonly id: string; readonly name: string; readonly slug: string };

  readonly branches: readonly Branch[];
  /**
   * Null when the person works across every campus — a trustee, a group
   * principal. Not "all branches" as a fourth option in the list, because the
   * absence of a branch is what a tenant-wide grant actually is.
   */
  readonly branch: Branch | null;
  readonly setBranch: (branchId: string | null) => void;

  readonly terms: readonly Term[];
  readonly term: Term | null;
  readonly setTerm: (termId: string) => void;
  /**
   * Choose the year by name, from any screen (S4-WEB-131).
   *
   * The header's term is the year the console is looking at, and a screen
   * with a year picker of its own - Academic settings, Students, the exam
   * planner - moves the header with it rather than disagreeing with it. A year
   * the header did not know yet, such as one just added in Academic settings,
   * joins the list rather than being refused. Optional only so a screen under
   * test without a shell still keeps a year of its own; see `useYear`.
   */
  readonly setYear?: (academicYear: string) => void;

  readonly user: { readonly id: string; readonly name: string; readonly roles: readonly string[] };

  /**
   * The platform operator, when one is inside this school.
   *
   * Null for everybody normally. When it is set, somebody from the
   * platform is using this console as support, and every screen is
   * showing another organisation's data to a person who does not work
   * there. The shell says so in a band that cannot be dismissed - not
   * because the operator would forget for long, but because the one
   * time they do is the time it matters.
   */
  readonly impersonatedBy: string | null;

  /**
   * Set when the operator is acting as `user` (S4-PLT-03) rather than
   * holding a whole-school support session: the band then says whose
   * account this is, whether it is read-only, and until when.
   */
  readonly actingAs?: ActingAs | null;
}

export interface ActingAs {
  readonly operator: string;
  readonly readOnly: boolean;
  readonly expiresAt: string;
}

const TenantContext = createContext<TenantContextValue | null>(null);

export function TenantProvider({
  value,
  children,
}: {
  value: TenantContextValue;
  children: ReactNode;
}) {
  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}

/**
 * Throws rather than returning null.
 *
 * A screen that renders without knowing which school it is looking at is a
 * screen that will eventually render one school's data under another's
 * heading. Failing loudly during development is much cheaper than that.
 */
export function useTenant(): TenantContextValue {
  const value = useContext(TenantContext);
  if (!value) {
    throw new Error(
      'useTenant() outside a TenantProvider. Every console screen is relative to a ' +
        'school, a campus and a term; there is no sensible default for any of them.',
    );
  }
  return value;
}

/**
 * The header's terms with years it learned of since sign-in added, newest
 * first. The context read at sign-in lists the years that had classes then;
 * a year added in Academic settings afterwards is still a year to pick.
 */
export function termsWithYears(terms: readonly Term[], added: readonly string[]): Term[] {
  const known = new Set(terms.map((t) => t.academicYear));
  const extra = [...new Set(added)]
    .filter((y) => y && !known.has(y))
    .map((y) => ({ id: y, name: 'Academic year', academicYear: y }));
  return [...terms, ...extra].sort((a, b) => b.academicYear.localeCompare(a.academicYear));
}

/*
 * The chosen term, kept across a reload (S4-WEB-141). A school working on
 * 2023-24 published its timetable, refreshed, and found the page empty: the
 * header had fallen back to the newest year. Storage that cannot throw, as in
 * auth/session.ts - a private window simply forgets.
 */
function rememberedTerm(key: string | undefined): string | null {
  if (!key) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function rememberTerm(key: string | undefined, termId: string | null): void {
  if (!key) return;
  try {
    if (termId === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, termId);
  } catch {
    // Nothing to do: the choice lasts until the tab reloads.
  }
}

/** Where a person's chosen term is kept: one per school and person, so a shared machine does not mix them. */
export const termKey = (schoolId: string, userId: string) => `campus-os:term:${schoolId}:${userId}`;

/**
 * The header's term state for the signed-in shell: which term is chosen, the
 * terms to choose from, and `setYear` for a screen to choose by year. The
 * shell spreads this into the context; it is here rather than in main.tsx so
 * a test can hold the same state the console does. With `rememberAs`, the
 * choice survives a reload while it is still one of the school's terms;
 * otherwise the newest term, as before.
 */
export function useHeaderTerms(
  base: readonly Term[],
  rememberAs?: string,
): Pick<TenantContextValue, 'terms' | 'term' | 'setTerm'> & { setYear: (academicYear: string) => void } {
  const [termId, setTermId] = useState<string | null>(() => {
    const kept = rememberedTerm(rememberAs);
    // A year a screen chose by name is kept under the year itself, so it is matched by year too.
    const found = kept ? (base.find((t) => t.id === kept) ?? base.find((t) => t.academicYear === kept)) : undefined;
    return found?.id ?? base[0]?.id ?? null;
  });
  useEffect(() => rememberTerm(rememberAs, termId), [rememberAs, termId]);
  const [added, setAdded] = useState<string[]>([]);
  const terms = useMemo(() => termsWithYears(base, added), [base, added]);
  const setYear = useCallback(
    (year: string) => {
      if (!year) return;
      const known = terms.find((t) => t.academicYear === year);
      if (!known) setAdded((was) => (was.includes(year) ? was : [...was, year]));
      setTermId((was) => {
        // Already in that year - a second term of it, say - stays where it is.
        if (terms.find((t) => t.id === was)?.academicYear === year) return was;
        return known?.id ?? year;
      });
    },
    [terms],
  );
  return { terms, term: terms.find((t) => t.id === termId) ?? null, setTerm: setTermId, setYear };
}

/**
 * The academic year every year picker shows: the header's (S4-WEB-131).
 *
 * One year for the whole console. Before this each screen kept its own, so
 * the header could say 2024-25 while Academic settings showed 2026-27's
 * classes and the exam planner a third year - three answers to "which year
 * am I in". Now picking a year anywhere picks it everywhere.
 *
 * '' until a year is known: a school with no classes yet has none, and a
 * screen then takes the year its API names and sets it here.
 *
 * Without `setYear` on the context - a screen rendered under test with a
 * fixture - the year is the screen's own, starting at `initial`, which is
 * how every screen behaved before.
 */
export function useYear(initial = ''): readonly [string, (academicYear: string) => void] {
  const { term, setYear } = useTenant();
  const [own, setOwn] = useState(initial);
  if (setYear) return [term?.academicYear ?? '', setYear];
  return [own, setOwn];
}

/**
 * Runs `reset` when the year moves from one year to another - wherever it was
 * moved from. A term, class or section chosen on a screen belongs to the year
 * it was chosen in, and the header can change the year without the screen's
 * own picker being touched. Not on the first year becoming known: nothing was
 * chosen in "no year".
 */
export function useYearChange(year: string, reset: () => void): void {
  const seen = useRef(year);
  const latest = useRef(reset);
  latest.current = reset;
  useEffect(() => {
    const was = seen.current;
    seen.current = year;
    if (was && was !== year) latest.current();
  }, [year]);
}
