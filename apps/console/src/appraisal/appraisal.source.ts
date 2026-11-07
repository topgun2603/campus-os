import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Teacher appraisal, from `/v1/appraisals` (S4-API-08; the screen is S4-WEB-07).
 *
 * Appraisals are sensitive HR data. The API decides who may see a cycle and
 * answers 404 for one that is not the caller's; this file only says what to
 * ask for. Nothing here can send a figure of evidence: the API computes it
 * from the ERP and the request bodies have no field for it.
 *
 * `error` is read for the API's own sentence on a 400, 403 or 409.
 */
export type CycleSummary = components['schemas']['CycleSummary'];
export type CycleDetail = components['schemas']['CycleDetail'];
export type EvidenceItem = components['schemas']['EvidenceItem'];
export type EvidenceView = components['schemas']['EvidenceView'];
export type ScoreView = components['schemas']['ScoreView'];
export type AppraisalOptions = components['schemas']['AppraisalOptions'];
export type TeacherOption = components['schemas']['TeacherOption'];
export type AppraiserOption = components['schemas']['AppraiserOption'];

export type Competency = ScoreView['competency'];

export interface CycleDraft {
  staffId: string;
  appraiserUserId: string;
  title: string;
  periodStart: string;
  periodEnd: string;
}

export interface AppraisalSource {
  list(): Promise<CycleSummary[]>;
  detail(cycleId: string): Promise<CycleDetail>;
  /** Teachers and appraisers to open a cycle with (appraisal A). */
  options(): Promise<AppraisalOptions>;
  open(draft: CycleDraft): Promise<CycleDetail>;
  selfReview(cycleId: string, text: string): Promise<CycleDetail>;
  score(cycleId: string, competency: Competency, score: number, comment: string): Promise<CycleDetail>;
  finalise(cycleId: string, summary: string): Promise<CycleDetail>;
  acknowledge(cycleId: string, note: string): Promise<CycleDetail>;
}

/** 0 is "never reached the server"; 403 no grant; 404 not yours to see; 409 locked, repeated or incomplete. */
export class AppraisalError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The appraisal API returned ${status}`);
    this.name = 'AppraisalError';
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
    throw new AppraisalError(0);
  }
}

export function apiAppraisalSource(client: ApiClient): AppraisalSource {
  return {
    async list() {
      const { data, response } = await reach(() => client.GET('/v1/appraisals', { params: { query: {} } }));
      if (!response.ok || !data) throw new AppraisalError(response.status);
      return data.items;
    },
    async detail(cycleId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/appraisals/{cycleId}', { params: { path: { cycleId } } }),
      );
      if (!response.ok || !data) throw new AppraisalError(response.status);
      return data;
    },
    async options() {
      const { data, response } = await reach(() => client.GET('/v1/appraisals/options', { params: { query: {} } }));
      if (!response.ok || !data) throw new AppraisalError(response.status);
      return data;
    },
    async open(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/appraisals', { body: draft }));
      if (!response.ok || !data) throw new AppraisalError(response.status, said(error));
      return data;
    },
    async selfReview(cycleId, text) {
      const { data, error, response } = await reach(() =>
        client.PUT('/v1/appraisals/{cycleId}/self-review', { params: { path: { cycleId } }, body: { text } }),
      );
      if (!response.ok || !data) throw new AppraisalError(response.status, said(error));
      return data;
    },
    async score(cycleId, competency, score, comment) {
      const { data, error, response } = await reach(() =>
        client.PUT('/v1/appraisals/{cycleId}/scores/{competency}', {
          params: { path: { cycleId, competency } },
          body: { score, ...(comment.trim() ? { comment: comment.trim() } : {}) },
        }),
      );
      if (!response.ok || !data) throw new AppraisalError(response.status, said(error));
      return data;
    },
    async finalise(cycleId, summary) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/appraisals/{cycleId}/finalise', { params: { path: { cycleId } }, body: { summary } }),
      );
      if (!response.ok || !data) throw new AppraisalError(response.status, said(error));
      return data;
    },
    async acknowledge(cycleId, note) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/appraisals/{cycleId}/acknowledge', {
          params: { path: { cycleId } },
          body: note.trim() ? { note: note.trim() } : {},
        }),
      );
      if (!response.ok || !data) throw new AppraisalError(response.status, said(error));
      return data;
    },
  };
}
