import type { ApiClient, components } from '@ai-school/api-client';

/**
 * A school's fourteen plug-in modules (S4-API-42, ADR-0029): the operator's
 * view and switch, from `/v1/platform/tenants/{id}/modules`, and the school's
 * own read-only view and request, from `/v1/modules`.
 */
export type SchoolModules = components['schemas']['SchoolModules'];
export type SchoolModuleState = components['schemas']['SchoolModuleState'];
export type SwitchModule = components['schemas']['SwitchModule'];
export type ModuleSwitch = components['schemas']['ModuleSwitch'];
export type MyModules = components['schemas']['MyModules'];
export type MyModule = components['schemas']['MyModule'];
export type ModuleRequested = components['schemas']['ModuleRequested'];
export type PlugInModuleKey = SchoolModuleState['key'];

export interface PlatformModulesSource {
  ofSchool(schoolId: string): Promise<SchoolModules>;
  switchModule(schoolId: string, body: SwitchModule): Promise<ModuleSwitch>;
}

export interface MyModulesSource {
  mine(): Promise<MyModules>;
  request(key: PlugInModuleKey, note: string): Promise<ModuleRequested>;
}

/**
 * 0 is "never reached the server"; 403 a caller without the cell. A 409
 * carries a `code` - needed_by_other_modules, needs_other_modules or
 * closes_modules_with_data - and the modules it names.
 */
export class ModulesError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
    readonly code: string | null = null,
    readonly modules: readonly string[] = [],
  ) {
    super(said || `The modules API returned ${status}`);
    this.name = 'ModulesError';
  }
}

const parse = (status: number, error: unknown): ModulesError => {
  const body = error as { message?: string | string[]; code?: string; modules?: string[] } | undefined;
  const said = Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
  return new ModulesError(status, said, body?.code ?? null, body?.modules ?? []);
};

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new ModulesError(0);
  }
}

export function apiPlatformModulesSource(client: ApiClient): PlatformModulesSource {
  return {
    async ofSchool(schoolId) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/platform/tenants/{id}/modules', { params: { path: { id: schoolId } } }),
      );
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async switchModule(schoolId, body) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/tenants/{id}/modules', { params: { path: { id: schoolId } }, body }),
      );
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
  };
}

export function apiMyModulesSource(client: ApiClient): MyModulesSource {
  return {
    async mine() {
      const { data, error, response } = await reach(() => client.GET('/v1/modules'));
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async request(key, note) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/modules/{key}/request', {
          params: { path: { key } },
          body: note.trim() ? { note: note.trim() } : {},
        }),
      );
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
  };
}
