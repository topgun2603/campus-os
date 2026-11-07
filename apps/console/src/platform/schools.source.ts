import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Opening, reading and suspending a school from the platform console
 * (S4-PLT-10, 11, 12): `/v1/platform/schools/...`.
 */
export type CreateSchool = components['schemas']['CreateSchool'];
export type CreatedSchool = components['schemas']['CreatedSchool'];
export type SchoolProfile = components['schemas']['SchoolProfile'];
export type SetSchoolStatus = components['schemas']['SetSchoolStatus'];
export type SchoolState = components['schemas']['SchoolState'];
export type PlatformAuditEntry = components['schemas']['PlatformAuditEntry'];

export interface SchoolsSource {
  open(body: CreateSchool): Promise<CreatedSchool>;
  profile(id: string): Promise<SchoolProfile>;
  setStatus(id: string, body: SetSchoolStatus): Promise<SchoolProfile>;
  /** Every school's status and trial, for the platform home. Optional: the forms do not need it. */
  states?(): Promise<SchoolState[]>;
  /** What the platform did (S4-PLT-14). */
  audit?(range: { days: number } | { from: string; to: string }, signIns: boolean): Promise<PlatformAuditEntry[]>;
  /** Everything a school holds, as a file (S4-PLT-12). */
  exportData?(id: string): Promise<Blob>;
}

/** 0 is "never reached the server"; 400 a field the API refused; 409 a taken address or an unchanged status. */
export class SchoolsError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The schools API returned ${status}`);
    this.name = 'SchoolsError';
  }
}

const parse = (status: number, error: unknown): SchoolsError => {
  const body = error as { message?: string | string[] } | undefined;
  return new SchoolsError(status, Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? ''));
};

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new SchoolsError(0);
  }
}

export function apiSchoolsSource(client: ApiClient, fetcher?: (path: string) => Promise<Response>): SchoolsSource {
  return {
    ...(fetcher
      ? {
          async exportData(id: string) {
            let response: Response;
            try {
              response = await fetcher(`/v1/platform/schools/${id}/export`);
            } catch {
              throw new SchoolsError(0);
            }
            if (!response.ok) throw new SchoolsError(response.status);
            return response.blob();
          },
        }
      : {}),
    async open(body) {
      const { data, error, response } = await reach(() => client.POST('/v1/platform/schools', { body }));
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async profile(id) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/platform/schools/{id}/profile', { params: { path: { id } } }),
      );
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async audit(range, signIns) {
      const query = 'days' in range ? { days: String(range.days) } : { from: range.from, to: range.to };
      const { data, error, response } = await reach(() =>
        client.GET('/v1/platform/schools/audit', { params: { query: { ...query, signIns: String(signIns) } } }),
      );
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async states() {
      const { data, error, response } = await reach(() => client.GET('/v1/platform/schools/states'));
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async setStatus(id, body) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/schools/{id}/status', { params: { path: { id } }, body }),
      );
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
  };
}
