import type { ApiClient, components } from '@ai-school/api-client';

/**
 * The ops console's one job: choose a school, and open it.
 *
 * Nothing here reads a student or an invoice. Support does that with
 * the school's own console, using the token this returns.
 */
export type School = components['schemas']['School'];
export type SupportSession = components['schemas']['SupportSession'];
export type SessionRecord = components['schemas']['SessionRecord'];

export interface PlatformSource {
  schools(): Promise<School[]>;
  open(schoolId: string, reason: string, minutes?: number): Promise<SupportSession>;
  close(schoolId: string, note?: string): Promise<void>;
}

export function apiPlatformSource(client: ApiClient): PlatformSource {
  return {
    async schools() {
      const { data, response } = await client.GET('/v1/platform/schools', {});
      if (!response.ok || !data) throw new PlatformError(response.status);
      return data;
    },

    async open(schoolId, reason, minutes) {
      const { data, response } = await client.POST('/v1/platform/schools/{id}/open', {
        params: { path: { id: schoolId } },
        body: { reason, ...(minutes === undefined ? {} : { minutes }) },
      });
      if (!response.ok || !data) throw new PlatformError(response.status);
      return data;
    },

    async close(schoolId, note) {
      const { response } = await client.POST('/v1/platform/schools/{id}/close', {
        params: { path: { id: schoolId } },
        body: note === undefined ? {} : { note },
      });
      if (!response.ok) throw new PlatformError(response.status);
    },
  };
}

export class PlatformError extends Error {
  constructor(readonly status: number) {
    super(`The platform API returned ${status}`);
    this.name = 'PlatformError';
  }
}
