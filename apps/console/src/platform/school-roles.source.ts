import { RolesError } from '../roles/PermissionDesigner.js';
import type { Role, RoleList, SaveBody } from '../roles/PermissionDesigner.js';

/**
 * A school's roles, read and changed by the platform (S4-PLT-66): the same
 * shapes as `/v1/roles`, under `/v1/platform/schools/{id}/roles`. Errors are
 * the designer's own RolesError, so a refusal reads the same on both sides.
 */
export interface SchoolRolesSource {
  load(): Promise<RoleList>;
  save(id: string, body: SaveBody): Promise<Role>;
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
    load: () => call<RoleList>(base),
    save: (id, body) =>
      call<Role>(`${base}/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
  };
}
