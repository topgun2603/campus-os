import type { ApiClient, components } from '@ai-school/api-client';

/**
 * Creator payouts (S4-WEB-17, ADR-0020), from S4-PAY-03's API on the
 * creator_payouts cell: every creator's payout lines, failed and reversed
 * first, one creator's lines as their statement, and a flag for follow-up.
 * Nothing here moves money; the aggregator settles and a flag only marks.
 */
export type CreatorPayout = components['schemas']['PlatformCreatorPayout'];
export type PayoutState = CreatorPayout['state'];

/** The shortest note the API accepts on a flag. */
export const FLAG_MIN = 3;

export interface PayoutsSource {
  list(filter: { state?: PayoutState; sellerTenantId?: string }): Promise<CreatorPayout[]>;
  flag(id: string, note: string): Promise<CreatorPayout>;
}

/** 0 is "never reached the server"; 403 a caller who may not; 409 flagged already. */
export class PayoutsError extends Error {
  constructor(readonly status: number) {
    super(`The payouts API returned ${status}`);
    this.name = 'PayoutsError';
  }
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new PayoutsError(0);
  }
}

export function apiPayoutsSource(client: ApiClient): PayoutsSource {
  return {
    async list(filter) {
      const { data, response } = await reach(() => client.GET('/v1/platform/market/payouts', { params: { query: filter } }));
      if (!response.ok || !data) throw new PayoutsError(response.status);
      return data;
    },
    async flag(id, note) {
      const { data, response } = await reach(() =>
        client.POST('/v1/platform/market/payouts/{id}/flag', { params: { path: { id } }, body: { note } }),
      );
      if (!response.ok || !data) throw new PayoutsError(response.status);
      return data;
    },
  };
}
