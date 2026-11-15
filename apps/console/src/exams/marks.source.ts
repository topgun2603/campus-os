import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Where mark entry comes from (S4-WEB-103, on S4-API-106).
 *
 * Only the routes the teacher's own flow needs: read, write, release (the
 * teacher publishes, ADR-0034) and recall. The submit, sign-off, publish and
 * reopen routes of the old approval chain are deliberately not here.
 */
export type MarkSheet = components['schemas']['MarkSheet'];
export type MarkRow = components['schemas']['MarkRow'];
export type MarkEntry = components['schemas']['MarkEntry'];
export type DateSheet = components['schemas']['DateSheet'];
export type DateSheetRow = components['schemas']['DateSheetRow'];

export interface SectionChoice {
  id: string;
  name: string;
}

export class MarkError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The marks API returned ${status}`);
    this.name = 'MarkError';
  }
}

export interface MarkSource {
  dateSheet(examId: string): Promise<DateSheet>;
  /** The sections of a class, for the picker. A failure here only means the picker offers All. */
  sections(classId: string): Promise<SectionChoice[]>;
  sheet(paperId: string): Promise<MarkSheet>;
  save(paperId: string, entries: MarkEntry[]): Promise<MarkSheet>;
  release(paperId: string): Promise<MarkSheet>;
  recall(paperId: string, reason: string): Promise<MarkSheet>;
}

function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new MarkError(0);
  }
}

export function apiMarkSource(client: ApiClient): MarkSource {
  return {
    async dateSheet(examId) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/exams/{examId}/date-sheet', { params: { path: { examId } } }),
      );
      if (!response.ok || !data) throw new MarkError(response.status, said(error));
      return data;
    },
    async sections(classId) {
      const { data, response } = await reach(() => client.GET('/v1/academic', { params: { query: {} } }));
      if (!response.ok || !data) throw new MarkError(response.status);
      const klass = data.classes.find((c) => c.id === classId);
      return (klass?.sections ?? []).filter((s) => s.active).map((s) => ({ id: s.id, name: s.name }));
    },
    async sheet(paperId) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/exams/papers/{paperId}/marks', { params: { path: { paperId } } }),
      );
      if (!response.ok || !data) throw new MarkError(response.status, said(error));
      return data;
    },
    async save(paperId, entries) {
      const { data, error, response } = await reach(() =>
        client.PUT('/v1/exams/papers/{paperId}/marks', { params: { path: { paperId } }, body: { entries } }),
      );
      if (!response.ok || !data) throw new MarkError(response.status, said(error));
      return data;
    },
    async release(paperId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams/papers/{paperId}/marks/release', { params: { path: { paperId } } }),
      );
      if (!response.ok || !data) throw new MarkError(response.status, said(error));
      return data;
    },
    async recall(paperId, reason) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams/papers/{paperId}/marks/recall', { params: { path: { paperId } }, body: { reason } }),
      );
      if (!response.ok || !data) throw new MarkError(response.status, said(error));
      return data;
    },
  };
}
