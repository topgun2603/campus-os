import { RolesError } from '../roles/PermissionDesigner.js';
import type { Role, RoleFilters, RoleList, SaveBody } from '../roles/PermissionDesigner.js';
import { filenameOf } from '../roles/people.source.js';

/**
 * A school's roles, read and changed by the platform (S4-PLT-66): the same
 * shapes as `/v1/roles`, under `/v1/platform/schools/{id}/roles`. Errors are
 * the designer's own RolesError, so a refusal reads the same on both sides.
 */
export interface SchoolRolesSource {
  load(query?: RoleFilters & { limit?: number; offset?: number }): Promise<RoleList>;
  save(id: string, body: SaveBody): Promise<Role>;
  /** The roles list's filters as a CSV (S4-API-82). */
  exportCsv(query: RoleFilters): Promise<{ blob: Blob; filename: string }>;
}

type Fetcher = (path: string, init?: RequestInit) => Promise<Response>;

export function platformSchoolRolesSource(fetcher: Fetcher, schoolId: string): SchoolRolesSource {
  const base = `/v1/platform/schools/${encodeURIComponent(schoolId)}/roles`;
  async function call<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetcher(path, init);
    } catch {
      throw new RolesError(0);
    }
    if (!response.ok) throw new RolesError(response.status);
    return (await response.json()) as T;
  }
  return {
    load: (query = {}) => call<RoleList>(`${base}${queryString(query)}`),
    async exportCsv(query) {
      let response: Response;
      try {
        response = await fetcher(`${base}/export${queryString(query)}`);
      } catch {
        throw new RolesError(0);
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { message?: unknown };
        throw new RolesError(response.status, typeof body.message === 'string' ? body.message : null);
      }
      return { blob: await response.blob(), filename: filenameOf(response, 'roles.csv') };
    },
    save: (id, body) =>
      call<Role>(`${base}/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
  };
}

function queryString(query: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query) as [string, string | number | undefined][]) if (value !== undefined && value !== '') params.set(key, String(value));
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}
