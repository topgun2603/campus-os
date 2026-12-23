import type { ApiClient, components } from '@campus-os/api-client';
import { LibraryError } from './library.source.js';

/**
 * The library's reports and stock check (S4-WEB-147), on S4-API-130. Its own
 * source rather than more of LibrarySource: the desk's screen reads the
 * catalogue and loans at once, and these two tabs read nothing until opened.
 */
export type LibraryReport = components['schemas']['LibraryReport'];
export type StockCheckView = components['schemas']['StockCheckView'];
export type StockCheckList = components['schemas']['StockCheckList'];
export type ScanOutcome = components['schemas']['ScanOutcome'];
export type StockCopy = components['schemas']['StockCopy'];

export interface ReportRange {
  from: string;
  to: string;
  /** One campus; omitted for every campus the grant reaches. */
  branchId?: string | undefined;
}

export interface LibraryReportsSource {
  report(range: ReportRange): Promise<LibraryReport>;
  /** The overdue list as a file. Each download is audited by the server. */
  overdueCsv(branchId?: string): Promise<{ blob: Blob; fileName: string }>;
  checks(branchId?: string): Promise<StockCheckList>;
  check(id: string): Promise<StockCheckView>;
  startCheck(branchId: string): Promise<StockCheckView>;
  scan(checkId: string, accessionNo: string): Promise<ScanOutcome>;
  closeCheck(checkId: string, markMissingLost: boolean, note: string): Promise<StockCheckView>;
}

function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new LibraryError(0);
  }
}

const campus = (branchId?: string) => (branchId ? { branchId } : {});

export function apiLibraryReportsSource(client: ApiClient): LibraryReportsSource {
  return {
    async report({ from, to, branchId }) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/library/reports', { params: { query: { from, to, ...campus(branchId) } } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async overdueCsv(branchId) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/library/reports/overdue.csv', { params: { query: campus(branchId) }, parseAs: 'blob' }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      const named = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1];
      return { blob: data, fileName: named ?? 'library-overdue.csv' };
    },
    async checks(branchId) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/library/stock-checks', { params: { query: campus(branchId) } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async check(id) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/library/stock-checks/{checkId}', { params: { path: { checkId: id } } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async startCheck(branchId) {
      const { data, error, response } = await reach(() => client.POST('/v1/library/stock-checks', { body: { branchId } }));
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async scan(checkId, accessionNo) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/library/stock-checks/{checkId}/scan', { params: { path: { checkId } }, body: { accessionNo } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async closeCheck(checkId, markMissingLost, note) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/library/stock-checks/{checkId}/close', {
          params: { path: { checkId } },
          body: { markMissingLost, ...(note.trim() ? { note: note.trim() } : {}) },
        }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
  };
}
