import { createContext, useContext } from 'react';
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
