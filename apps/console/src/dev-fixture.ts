import type { TenantContextValue } from './shell/tenant-context.js';

/**
 * Stand-in context for developing the shell.
 *
 * The console needs four things the API does not yet offer: the school's name,
 * its campuses with names, its terms, and which modules the signed-in person
 * may see. /v1/auth/me returns a user, a tenant id and role keys - enough to
 * know who someone is, not enough to draw a header.
 *
 * That endpoint is S1-API-11. Until it exists this fixture is what the shell
 * renders against, and S1-WEB-04 replaces it when sign-in lands. It is a
 * separate file rather than defaults inside the provider so that deleting it
 * is the whole change.
 */
export function devFixture(
  overrides: Partial<TenantContextValue> = {},
): TenantContextValue {
  const branches = [
    { id: 'branch-main', code: 'MAIN', name: 'Anna Nagar Campus' },
    { id: 'branch-north', code: 'NORTH', name: 'Mogappair Campus' },
  ];
  const terms = [
    { id: 'term-1', name: 'Term 1', academicYear: '2026-27' },
    { id: 'term-2', name: 'Term 2', academicYear: '2026-27' },
  ];

  return {
    school: { id: 'tenant-greenwood', name: 'Greenwood Public School', slug: 'greenwood-public' },
    branches,
    branch: null,
    setBranch: () => undefined,
    terms,
    term: terms[0] ?? null,
    setTerm: () => undefined,
    user: { id: 'user-principal', name: 'Lakshmi Raghavan', roles: ['principal'] },
    ...overrides,
  };
}
