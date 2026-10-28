import { api } from './session.js';
import type { TenantContextValue } from '../shell/tenant-context.js';

/**
 * The school, its campuses, its terms and who is signed in - from the API,
 * where `dev-fixture.ts` used to stand in.
 *
 * That fixture existed because the console had no token. It is deleted with
 * this item, which was always the plan written on it: "S1-WEB-04 replaces it
 * when sign-in lands, and it is a separate file rather than defaults inside
 * the provider so that deleting it is the whole change." It was.
 */
export interface LoadedContext {
  base: Omit<TenantContextValue, 'branch' | 'setBranch' | 'term' | 'setTerm'>;
  /** Modules the signed-in person reaches, for the nav rail (S1-WEB-09). */
  modules: readonly { key: string; level: string }[];
  allBranches: boolean;
  /** The school's Claude add-on, a fact about the school and not a permission (S4-API-11). */
  claudeAddon: { enabled: boolean; capReached: boolean };
}

export async function loadContext(): Promise<LoadedContext> {
  const { data, error, response } = await api.GET('/v1/me/context', {});
  // `response` is always present; openapi-fetch narrows it to `never` on the
  // success branch, so the status is read before the branch rather than inside
  // it. A refusal and an outage are different answers and the caller needs the
  // number to tell them apart.
  const status = response.status;
  if (error || !data) throw new ContextError(status);

  return {
    base: {
      school: data.school,
      branches: data.branches,
      terms: data.terms,
      user: data.user,
      impersonatedBy: data.impersonatedBy ?? null,
      actingAs: data.actingAs ?? null,
    },
    modules: data.modules,
    allBranches: data.allBranches,
    claudeAddon: data.claudeAddon,
  };
}

export class ContextError extends Error {
  constructor(readonly status: number) {
    super(`GET /v1/me/context returned ${status}`);
    this.name = 'ContextError';
  }
}
