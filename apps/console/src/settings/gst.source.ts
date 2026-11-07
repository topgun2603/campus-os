import type { ApiClient, components } from '@campus-os/api-client';

/**
 * The GST registration, from `/v1/settings/gst` (S3-API-19).
 *
 * `error` is not destructured, for the reason `settings.source.ts` gives: a
 * 403 or 422 is a real response the contract does not enumerate in full.
 */
export type GstRegistration = components['schemas']['GstRegistration'];
export type GstCampusRegistration = components['schemas']['GstCampusRegistration'];

/** What is sent. Null clears; absent leaves the state to be read from the GSTIN. */
export interface GstDraft {
  gstin: string | null;
  stateCode?: string | null | undefined;
}

export interface GstSource {
  read(): Promise<GstRegistration>;
  setSchool(draft: GstDraft): Promise<GstRegistration>;
  setCampus(branchId: string, draft: GstDraft | { gstin: null; stateCode: null }): Promise<GstRegistration>;
}

/** 0 is "never reached the server"; 403 no grant; 422 not a GSTIN, with the API's sentence in `said`. */
export class GstError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The GST API returned ${status}`);
    this.name = 'GstError';
  }
}

function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new GstError(0);
  }
}

export function apiGstSource(client: ApiClient): GstSource {
  return {
    async read() {
      const { data, response } = await reach(() => client.GET('/v1/settings/gst'));
      if (!response.ok || !data) throw new GstError(response.status);
      return data;
    },
    async setSchool(draft) {
      const { data, error, response } = await reach(() =>
        client.PUT('/v1/settings/gst', { body: draft as never }),
      );
      if (!response.ok || !data) throw new GstError(response.status, said(error));
      return data;
    },
    async setCampus(branchId, draft) {
      const { data, error, response } = await reach(() =>
        client.PUT('/v1/settings/gst/campuses/{branchId}', {
          params: { path: { branchId } },
          body: draft as never,
        }),
      );
      if (!response.ok || !data) throw new GstError(response.status, said(error));
      return data;
    },
  };
}
