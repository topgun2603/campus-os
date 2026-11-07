import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Consolidated finance, from `GET /v1/group/finance` and its CSV twin
 * (S4-GRP-02).
 *
 * The API decides which campuses the caller's grant reaches, what each line
 * is read from, and which lines the school keeps no record of; this file only
 * carries the period there and the answer back.
 */
export type GroupFinance = components['schemas']['GroupFinance'];
export type BranchFinance = components['schemas']['BranchFinance'];
export type FinanceTotals = components['schemas']['FinanceTotals'];
export type FinanceMonth = components['schemas']['FinanceMonth'];
export type FinanceLine = components['schemas']['FinanceLine'];
export type Receivables = components['schemas']['Receivables'];

export interface FinancePeriod {
  readonly from: string;
  readonly to: string;
}

export interface FinanceSource {
  read(period: FinancePeriod): Promise<GroupFinance>;
  csv(period: FinancePeriod): Promise<string>;
}

/** 0 is "never reached the server"; 400 a period the API refused; 403 no group_finance R. */
export class GroupFinanceError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The group finance API returned ${status}`);
    this.name = 'GroupFinanceError';
  }
}

function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

export function apiGroupFinanceSource(client: ApiClient): FinanceSource {
  return {
    async read(period) {
      let result;
      try {
        result = await client.GET('/v1/group/finance', { params: { query: { from: period.from, to: period.to } } });
      } catch {
        throw new GroupFinanceError(0);
      }
      const { data, error, response } = result;
      if (!response.ok || !data) throw new GroupFinanceError(response.status, said(error));
      return data;
    },
    async csv(period) {
      let result;
      try {
        result = await client.GET('/v1/group/finance/csv', {
          params: { query: { from: period.from, to: period.to } },
          parseAs: 'text',
        });
      } catch {
        throw new GroupFinanceError(0);
      }
      const { data, response } = result;
      if (!response.ok || typeof data !== 'string') throw new GroupFinanceError(response.status);
      return data;
    },
  };
}
