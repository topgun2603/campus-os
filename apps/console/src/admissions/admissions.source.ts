import type { ApiClient, components } from '@ai-school/api-client';

/**
 * Where the admissions pipeline comes from.
 *
 * Two reads and one write. The pipeline counts and the applicant list are
 * separate calls because the strip is the shape of the whole funnel and the
 * list is one slice of it - filtering the list must not change the counts
 * above it, or the strip stops being a funnel and becomes a description of
 * whatever is on screen.
 */
export type Pipeline = components['schemas']['Pipeline'];
export type StageCount = components['schemas']['StageCount'];
export type PipelinePage = components['schemas']['PipelinePage'];
export type Applicant = components['schemas']['Applicant'];
export type ApplicantDetail = components['schemas']['ApplicantDetail'];
export type AllowedMove = components['schemas']['AllowedMove'];
export type TimelineEntry = components['schemas']['TimelineEntry'];

export interface PipelineQuery {
  branchId?: string | undefined;
  stage?: string | undefined;
  q?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

export interface AdmissionsSource {
  /** Counts per stage, for the strip. Never narrowed by the stage filter. */
  pipeline(scope: { branchId?: string | undefined }): Promise<Pipeline>;
  list(query: PipelineQuery): Promise<PipelinePage>;
  get(id: string): Promise<ApplicantDetail>;
  advance(id: string, stage: string, reason?: string): Promise<ApplicantDetail>;
}

export function apiAdmissionsSource(client: ApiClient): AdmissionsSource {
  return {
    async pipeline({ branchId }) {
      const { data, response } = await client.GET('/v1/admissions/pipeline', {
        params: { query: { ...(branchId ? { branchId } : {}) } },
      });
      if (!response.ok || !data) throw new AdmissionsError(response.status);
      return data;
    },

    async list({ branchId, stage, q, page, pageSize }) {
      const { data, response } = await client.GET('/v1/admissions', {
        params: {
          query: {
            ...(branchId ? { branchId } : {}),
            ...(stage ? { stage } : {}),
            ...(q ? { q } : {}),
            ...(page ? { page } : {}),
            ...(pageSize ? { pageSize } : {}),
          },
        },
      });
      if (!response.ok || !data) throw new AdmissionsError(response.status);
      return data;
    },

    async get(id) {
      const { data, response } = await client.GET('/v1/admissions/{id}', {
        params: { path: { id } },
      });
      if (!response.ok || !data) throw new AdmissionsError(response.status);
      return data;
    },

    async advance(id, stage, reason) {
      const { data, response } = await client.POST('/v1/admissions/{id}/stage', {
        params: { path: { id } },
        body: { stage, ...(reason ? { reason } : {}) },
      });
      if (!response.ok || !data) throw new AdmissionsError(response.status);
      return data;
    },
  };
}

/**
 * The status, carried through.
 *
 * Three of them mean different things here and the screen shows three
 * different faces: 409 is a move the pipeline does not allow, 422 is a
 * move that needed a reason, and 403 is somebody who may read the funnel
 * and not push anybody along it.
 */
export class AdmissionsError extends Error {
  constructor(readonly status: number) {
    super(`The admissions API returned ${status}`);
    this.name = 'AdmissionsError';
  }
}
