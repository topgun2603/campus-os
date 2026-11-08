import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Careers network oversight (S4-PLT-04), from `/v1/platform/careers`, on the
 * careers_moderation cell: every live posting across schools, taking one down
 * with a reason, and the reports candidates send about a posting.
 *
 * A report never carries who sent it - not in the API, so not here.
 */
export type OversightPosting = components['schemas']['PlatformPostingDto'];
export type OversightPostingPage = components['schemas']['PlatformPostingPageDto'];
export type OversightReport = components['schemas']['PlatformReportDto'];
export type OversightReportPage = components['schemas']['PlatformReportPageDto'];
export type PostingScope = 'live' | 'taken_down';
export type ReportScope = OversightReport['status'];
export type ReportReason = OversightReport['reason'];
export type CloseOutcome = 'dismissed' | 'actioned';

/** The shortest and longest reason the API accepts for a take-down. */
export const TAKE_DOWN_MIN = 3;
export const TAKE_DOWN_MAX = 500;
/** The same for the note on closing a report. */
export const NOTE_MIN = 3;
export const NOTE_MAX = 1000;

export const POSTING_SCOPES: readonly PostingScope[] = ['live', 'taken_down'];
export const REPORT_SCOPES: readonly ReportScope[] = ['open', 'actioned', 'dismissed'];

export interface OversightSource {
  postings(query: { status: PostingScope; q: string; cursor?: string | null }): Promise<OversightPostingPage>;
  takeDown(id: string, reason: string): Promise<OversightPosting>;
  reports(query: { status: ReportScope; cursor?: string | null }): Promise<OversightReportPage>;
  closeReport(id: string, outcome: CloseOutcome, note: string): Promise<OversightReport>;
}

/** 0 never reached the server; 403 a caller without the cell; 404 gone; 409 the rule said no (its words are in `said`). */
export class OversightError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The careers oversight API returned ${status}`);
    this.name = 'OversightError';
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
    throw new OversightError(0);
  }
}

export function apiOversightSource(client: ApiClient): OversightSource {
  return {
    async postings({ status, q, cursor }) {
      const query = { status, limit: 20, ...(q.trim() ? { q: q.trim() } : {}), ...(cursor ? { cursor } : {}) };
      const { data, error, response } = await reach(() => client.GET('/v1/platform/careers/postings', { params: { query } }));
      if (!response.ok || !data) throw new OversightError(response.status, said(error));
      return data;
    },
    async takeDown(id, reason) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/careers/postings/{id}/take-down', { params: { path: { id } }, body: { reason } }),
      );
      if (!response.ok || !data) throw new OversightError(response.status, said(error));
      return data;
    },
    async reports({ status, cursor }) {
      const query = { status, limit: 20, ...(cursor ? { cursor } : {}) };
      const { data, error, response } = await reach(() => client.GET('/v1/platform/careers/reports', { params: { query } }));
      if (!response.ok || !data) throw new OversightError(response.status, said(error));
      return data;
    },
    async closeReport(id, outcome, note) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/careers/reports/{id}/close', { params: { path: { id } }, body: { outcome, note } }),
      );
      if (!response.ok || !data) throw new OversightError(response.status, said(error));
      return data;
    },
  };
}
