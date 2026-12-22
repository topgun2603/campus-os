import type { ApiClient, components } from '@campus-os/api-client';

/**
 * The library, from `/v1/library` (S4-API-01; the screen is S4-WEB-03).
 *
 * Money is whole paise, an integer. A fine is a due recorded on the loan for the
 * school's own counter: nothing here collects it.
 *
 * `error` is read for the API's own sentence on a 400, 403 or 409, which the
 * contract does not enumerate in full - "already out on loan" is the API's to say.
 */
export type LibraryOverview = components['schemas']['LibraryOverview'];
export type TitlePage = components['schemas']['TitlePage'];
export type TitleView = components['schemas']['TitleView'];
export type CopyView = components['schemas']['CopyView'];
export type LoanPage = components['schemas']['LoanPage'];
export type LoanView = components['schemas']['LoanView'];
export type LoanFilter = 'open' | 'overdue' | 'returned' | 'owed' | 'all';
export type ImportResult = components['schemas']['ImportCatalogueResult'];
export type HoldView = components['schemas']['HoldView'];
export type HoldPage = components['schemas']['HoldPage'];
/** The console's three views of the holds: in play, ready at the counter, and done with. */
export type HoldFilter = 'active' | 'ready' | 'closed';
export type ImportOutcome = components['schemas']['ImportCatalogueOutcome'];

/** A pupil to issue to, found by name or admission number. */
export interface Pupil {
  id: string;
  name: string;
  admissionNo: string;
  label: string;
}

/** A member of staff to issue to, found by name or employee number through the library's own search. */
export interface StaffPerson {
  id: string;
  name: string;
  employeeNo: string;
  /** The campus they work at. */
  label: string;
}

/** Who a copy goes to: the API takes a studentId or a staffId, never both. */
export interface BorrowerRef {
  kind: 'student' | 'staff';
  id: string;
}

export interface NewCopy {
  accessionNo: string;
  pricePaise?: number;
}

export interface TitleDraft {
  branchId: string;
  title: string;
  author?: string;
  isbn?: string;
  subject?: string;
  language?: string;
  copies: NewCopy[];
}

/** A correction: a field left out is kept, null clears it. */
export interface TitlePatch {
  title?: string;
  author?: string | null;
  isbn?: string | null;
  subject?: string | null;
  language?: string | null;
}

export interface CatalogueImport {
  branchId: string;
  dryRun: boolean;
  fileName?: string;
  rows: {
    title: string;
    author?: string;
    isbn?: string;
    subject?: string;
    language?: string;
    accessionNo: string;
    pricePaise?: number;
  }[];
}

export interface LibrarySnapshot {
  overview: LibraryOverview;
  titles: TitlePage;
  loans: LoanPage;
  holds: HoldPage;
}

export interface LibrarySource {
  /** Everything the screen shows at once. */
  read(query: { q?: string; loans: LoanFilter }): Promise<LibrarySnapshot>;
  /** Just the catalogue, for a search box. */
  titles(q: string): Promise<TitlePage>;
  loans(filter: LoanFilter): Promise<LoanPage>;
  pupils(q: string): Promise<Pupil[]>;
  /** Library-only staff search (`GET /v1/library/borrowers/staff`, library W, no HR access needed). */
  staff(q: string): Promise<StaffPerson[]>;
  addTitle(draft: TitleDraft): Promise<TitleView>;
  issue(copyId: string, borrower: BorrowerRef): Promise<LoanView>;
  returnLoan(loanId: string, lost: boolean): Promise<LoanView>;
  settleFine(loanId: string): Promise<LoanView>;
  waiveFine(loanId: string, reason: string): Promise<LoanView>;
  // Upkeep (S4-API-127). Each copy change answers the copy's whole title.
  updateTitle(titleId: string, patch: TitlePatch): Promise<TitleView>;
  addCopies(titleId: string, copies: NewCopy[]): Promise<TitleView>;
  repriceCopy(copyId: string, pricePaise: number | null): Promise<TitleView>;
  withdrawCopy(copyId: string, reason: string): Promise<TitleView>;
  reinstateCopy(copyId: string, reason: string): Promise<TitleView>;
  importCatalogue(body: CatalogueImport): Promise<ImportResult>;
  // Renewals and holds (S4-API-128).
  renew(loanId: string): Promise<LoanView>;
  holds(filter: HoldFilter): Promise<HoldPage>;
  placeHold(titleId: string, borrower: BorrowerRef): Promise<HoldView>;
  cancelHold(holdId: string, reason: string): Promise<HoldView>;
}

/** 0 is "never reached the server"; 403 no grant or no reach; 409 the book is not where it was thought. */
export class LibraryError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The library API returned ${status}`);
    this.name = 'LibraryError';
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
    throw new LibraryError(0);
  }
}

export function apiLibrarySource(client: ApiClient): LibrarySource {
  const titles = async (q: string): Promise<TitlePage> => {
    const { data, response } = await reach(() =>
      client.GET('/v1/library/titles', { params: { query: { ...(q.trim() ? { query: q.trim() } : {}), pageSize: 25 } } }),
    );
    if (!response.ok || !data) throw new LibraryError(response.status);
    return data;
  };
  const loans = async (filter: LoanFilter): Promise<LoanPage> => {
    const { data, response } = await reach(() =>
      client.GET('/v1/library/loans', { params: { query: { status: filter, pageSize: 25 } } }),
    );
    if (!response.ok || !data) throw new LibraryError(response.status);
    return data;
  };
  const holds = async (filter: HoldFilter): Promise<HoldPage> => {
    const { data, response } = await reach(() =>
      client.GET('/v1/library/holds', { params: { query: { status: filter, pageSize: 25 } } }),
    );
    if (!response.ok || !data) throw new LibraryError(response.status);
    return data;
  };
  return {
    titles,
    loans,
    holds,
    async read({ q, loans: filter }) {
      const [overview, catalogue, onLoan, held] = await Promise.all([
        reach(() => client.GET('/v1/library/overview')),
        titles(q ?? ''),
        loans(filter),
        holds('active'),
      ]);
      if (!overview.response.ok) throw new LibraryError(overview.response.status);
      if (!overview.data) throw new LibraryError(overview.response.status);
      return { overview: overview.data, titles: catalogue, loans: onLoan, holds: held };
    },
    async renew(loanId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/library/loans/{loanId}/renew', { params: { path: { loanId } } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async placeHold(titleId, borrower) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/library/holds', {
          body: { titleId, ...(borrower.kind === 'staff' ? { staffId: borrower.id } : { studentId: borrower.id }) },
        }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async cancelHold(holdId, reason) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/library/holds/{holdId}/cancel', { params: { path: { holdId } }, body: { reason } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async pupils(q) {
      const { data, response } = await reach(() =>
        client.GET('/v1/students', { params: { query: { q, pageSize: 6 } } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status);
      return data.items.map((s) => ({
        id: s.id,
        name: s.fullName,
        admissionNo: s.admissionNo,
        label: [s.className, s.sectionName].filter(Boolean).join(' '),
      }));
    },
    async staff(q) {
      const { data, response } = await reach(() =>
        client.GET('/v1/library/borrowers/staff', { params: { query: { query: q, pageSize: 6 } } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status);
      return data.items.map((m) => ({
        id: m.id,
        name: m.displayName,
        employeeNo: m.staffCode,
        label: m.branchName,
      }));
    },
    async addTitle(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/library/titles', { body: draft }));
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async issue(copyId, borrower) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/library/loans', {
          body: { copyId, ...(borrower.kind === 'staff' ? { staffId: borrower.id } : { studentId: borrower.id }) },
        }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async returnLoan(loanId, lost) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/library/loans/{loanId}/return', { params: { path: { loanId } }, body: { lost } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async settleFine(loanId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/library/loans/{loanId}/fine/settle', { params: { path: { loanId } } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async waiveFine(loanId, reason) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/library/loans/{loanId}/fine/waive', { params: { path: { loanId } }, body: { reason } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async updateTitle(titleId, patch) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/library/titles/{titleId}', { params: { path: { titleId } }, body: patch }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async addCopies(titleId, copies) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/library/titles/{titleId}/copies', { params: { path: { titleId } }, body: { copies } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async repriceCopy(copyId, pricePaise) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/library/copies/{copyId}', { params: { path: { copyId } }, body: { pricePaise } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async withdrawCopy(copyId, reason) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/library/copies/{copyId}/withdraw', { params: { path: { copyId } }, body: { reason } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async reinstateCopy(copyId, reason) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/library/copies/{copyId}/reinstate', { params: { path: { copyId } }, body: { reason } }),
      );
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
    async importCatalogue(body) {
      const { data, error, response } = await reach(() => client.POST('/v1/library/import', { body }));
      if (!response.ok || !data) throw new LibraryError(response.status, said(error));
      return data;
    },
  };
}
