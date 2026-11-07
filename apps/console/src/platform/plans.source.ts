import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Schools, plans and MRR, from `/v1/platform/tenants` and `/v1/platform/plans`
 * (S4-API-07).
 */
export type TenantOverview = components['schemas']['TenantOverview'];
export type TenantRow = components['schemas']['TenantRow'];
export type Plan = components['schemas']['Plan'];
export type PlanList = components['schemas']['PlanList'];
export type CreatePlan = components['schemas']['CreatePlan'];
export type UpdatePlan = components['schemas']['UpdatePlan'];
export type AssignPlan = components['schemas']['AssignPlan'];

export interface PlansSource {
  tenants(): Promise<TenantOverview>;
  plans(): Promise<PlanList>;
  createPlan(body: CreatePlan): Promise<Plan>;
  updatePlan(id: string, body: UpdatePlan): Promise<Plan>;
  assign(schoolId: string, body: AssignPlan): Promise<unknown>;
}

/**
 * 0 is "never reached the server". 403 is a caller without the platform's
 * platform_tenants cell. 409 carries `code: closes_modules_with_data` and the
 * modules, when a change would close a module a school holds data in.
 */
export class PlansError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
    readonly code: string | null = null,
    readonly modules: readonly string[] = [],
  ) {
    super(said || `The plans API returned ${status}`);
    this.name = 'PlansError';
  }
}

const parse = (status: number, error: unknown): PlansError => {
  const body = error as { message?: string | string[]; code?: string; modules?: string[] } | undefined;
  const said = Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
  return new PlansError(status, said, body?.code ?? null, body?.modules ?? []);
};

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new PlansError(0);
  }
}

export function apiPlansSource(client: ApiClient): PlansSource {
  return {
    async tenants() {
      const { data, error, response } = await reach(() => client.GET('/v1/platform/tenants'));
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async plans() {
      const { data, error, response } = await reach(() => client.GET('/v1/platform/plans'));
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async createPlan(body) {
      const { data, error, response } = await reach(() => client.POST('/v1/platform/plans', { body }));
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async updatePlan(id, body) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/platform/plans/{id}', { params: { path: { id } }, body }),
      );
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async assign(schoolId, body) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/tenants/{id}/plan', { params: { path: { id: schoolId } }, body }),
      );
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
  };
}
