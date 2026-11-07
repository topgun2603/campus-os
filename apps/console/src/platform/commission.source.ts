import type { ApiClient, components } from '@campus-os/api-client';

/**
 * The network commission rate, set by two platform operators (S2-PAY-16,
 * ADR-0015), from `/v1/platform/network/commission`.
 */
export type CommissionOverview = components['schemas']['CommissionOverview'];
export type CommissionRate = components['schemas']['CommissionRate'];
export type CommissionProposal = components['schemas']['CommissionProposal'];
export type ProposeCommissionRate = components['schemas']['ProposeCommissionRate'];
export type CommissionTargets = components['schemas']['CommissionTargets'];
export type CommissionTargetCourse = components['schemas']['CommissionTargetCourse'];
export type CommissionPreview = components['schemas']['CommissionPreview'];
export type CommissionScope = CommissionRate['scope'];
export type SellerKind = CommissionRate['sellerKind'];

/** Most specific first: the order the checkout tries them in (S4-PAY-02). */
export const SCOPES: readonly CommissionScope[] = ['course', 'creator', 'category', 'default'];

/** The API's bounds (0100, 0113), checked here so a refusal is plain. */
export const MAX_RATE_BP = 5000;
export const MAX_GST_RATE_BP = 2800;
export const ACCOUNT_SHAPE = /^acc_[A-Za-z0-9_]+$/;

export interface CommissionSource {
  overview(): Promise<CommissionOverview>;
  propose(body: ProposeCommissionRate): Promise<CommissionProposal>;
  approve(id: string): Promise<CommissionProposal>;
  withdraw(id: string): Promise<CommissionProposal>;
  /** What a rule can name, for the pickers (S4-API-39). */
  targets(sellerKind: SellerKind | null, q: string): Promise<CommissionTargets>;
  /** Which rule would price a sale of this course at this moment, by the checkout's own resolver. */
  preview(entryId: string, at: string | null): Promise<CommissionPreview>;
}

/**
 * 0 is "never reached the server". 403 is a caller without the platform's
 * network_commission cell, or the proposer approving their own. 409 is a
 * proposal somebody else decided first, or one that lapsed.
 */
export class CommissionError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The commission API returned ${status}`);
    this.name = 'CommissionError';
  }
}

const said = (error: unknown): string => {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
};

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new CommissionError(0);
  }
}

export function apiCommissionSource(client: ApiClient): CommissionSource {
  return {
    async overview() {
      const { data, response } = await reach(() => client.GET('/v1/platform/network/commission'));
      if (!response.ok || !data) throw new CommissionError(response.status);
      return data;
    },

    async propose(body) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/network/commission/proposals', { body }),
      );
      if (!response.ok || !data) throw new CommissionError(response.status, said(error));
      return data;
    },

    async approve(id) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/network/commission/proposals/{id}/approve', { params: { path: { id } } }),
      );
      if (!response.ok || !data) throw new CommissionError(response.status, said(error));
      return data;
    },

    async targets(sellerKind, q) {
      const { data, response } = await reach(() =>
        client.GET('/v1/platform/network/commission/targets', {
          params: { query: { ...(sellerKind ? { sellerKind } : {}), ...(q.trim() ? { q: q.trim() } : {}) } },
        }),
      );
      if (!response.ok || !data) throw new CommissionError(response.status);
      return data;
    },

    async preview(entryId, at) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/platform/network/commission/preview', {
          params: { query: { entryId, ...(at ? { at } : {}) } },
        }),
      );
      if (!response.ok || !data) throw new CommissionError(response.status, said(error));
      return data;
    },

    async withdraw(id) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/network/commission/proposals/{id}/withdraw', { params: { path: { id } } }),
      );
      if (!response.ok || !data) throw new CommissionError(response.status, said(error));
      return data;
    },
  };
}
