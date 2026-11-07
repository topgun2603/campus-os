import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Acting as one user of a school (S4-PLT-03): the handoff's
 * `POST /platform/tenants/:id/impersonate`, and its end.
 */
export type ActingAsSession = components['schemas']['ActingAsSession'];
export type StartActingAs = components['schemas']['StartActingAs'];

export interface ImpersonationSource {
  start(schoolId: string, body: StartActingAs): Promise<ActingAsSession>;
  end(schoolId: string, note?: string): Promise<{ ended: number }>;
}

/** 0 is "never reached the server"; `code` is the API's, when it gave one. */
export class ImpersonationError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null = null,
  ) {
    super(`The impersonation API returned ${status}`);
    this.name = 'ImpersonationError';
  }
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new ImpersonationError(0);
  }
}

const codeOf = (error: unknown): string | null => (error as { code?: string } | undefined)?.code ?? null;

export function apiImpersonationSource(client: ApiClient): ImpersonationSource {
  return {
    async start(schoolId, body) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/tenants/{id}/impersonate', { params: { path: { id: schoolId } }, body }),
      );
      if (!response.ok || !data) throw new ImpersonationError(response.status, codeOf(error));
      return data;
    },
    async end(schoolId, note) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/tenants/{id}/impersonate/end', {
          params: { path: { id: schoolId } },
          body: note === undefined ? {} : { note },
        }),
      );
      if (!response.ok || !data) throw new ImpersonationError(response.status, codeOf(error));
      return data;
    },
  };
}
