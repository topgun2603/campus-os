import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Where the finance screen's three numbers come from.
 *
 * Three calls rather than one, because the API answers three questions and
 * they are asked at different moments: a head glances at collection every
 * morning, an accounts clerk works down the outstanding list all day, and
 * the settlement panel is a reconciliation somebody does once a week
 * against a bank statement. Folding them into one endpoint would make the
 * slowest of the three decide how fast the fastest one appears.
 */
export type CollectionSummary = components['schemas']['CollectionSummary'];
export type OutstandingPage = components['schemas']['OutstandingPage'];
export type OutstandingRow = components['schemas']['OutstandingRow'];
export type SettlementSummary = components['schemas']['SettlementSummary'];

export type OutstandingSort = 'amount' | 'overdue' | 'name';

export interface FinanceScope {
  /** One campus, or every campus this person acts in. */
  branchId?: string | undefined;
  /** The academic year invoices belong to. The shell's term chooses it. */
  academicYear?: string | undefined;
}

export interface OutstandingQuery extends FinanceScope {
  page?: number | undefined;
  pageSize?: number | undefined;
  sort?: OutstandingSort | undefined;
}

export interface FinanceSource {
  collection(scope: FinanceScope): Promise<CollectionSummary>;
  outstanding(query: OutstandingQuery): Promise<OutstandingPage>;
  settlements(scope: FinanceScope): Promise<SettlementSummary>;
}

const scopeQuery = ({ branchId, academicYear }: FinanceScope) => ({
  ...(branchId ? { branchId } : {}),
  ...(academicYear ? { academicYear } : {}),
});

export function apiFinanceSource(client: ApiClient): FinanceSource {
  return {
    async collection(scope) {
      const { data, response } = await client.GET('/v1/finance/collection', {
        params: { query: scopeQuery(scope) },
      });
      if (!response.ok || !data) throw new FinanceError(response.status);
      return data;
    },

    async outstanding({ page, pageSize, sort, ...scope }) {
      const { data, response } = await client.GET('/v1/finance/outstanding', {
        params: {
          query: {
            ...scopeQuery(scope),
            ...(page ? { page } : {}),
            ...(pageSize ? { pageSize } : {}),
            // Sorting is the server's. Ordering one page of twenty out of
            // ninety-six would look like a sort and not be one.
            ...(sort ? { sort } : {}),
          },
        },
      });
      if (!response.ok || !data) throw new FinanceError(response.status);
      return data;
    },

    async settlements(scope) {
      const { data, response } = await client.GET('/v1/finance/settlements', {
        params: { query: scopeQuery(scope) },
      });
      if (!response.ok || !data) throw new FinanceError(response.status);
      return data;
    },
  };
}

export class FinanceError extends Error {
  constructor(readonly status: number) {
    super(`The finance API returned ${status}`);
    this.name = 'FinanceError';
  }
}
