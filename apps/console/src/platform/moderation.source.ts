import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Reported courses (S4-WEB-17, ADR-0020), from S4-API-19's API on the
 * market_moderation cell: the queue by status, one report beside its course
 * and review history, and the three decisions - dismiss, delist and suspend
 * the creator - each with a reason the audit trail keeps.
 */
export type MarketReport = components['schemas']['MarketReport'];
export type MarketReportDetail = components['schemas']['MarketReportDetail'];
export type ReportStatus = MarketReport['status'];
export type ReportReason = MarketReport['reason'];

/** The shortest reason the API accepts for any decision. */
export const DECISION_MIN = 3;

export interface ModerationSource {
  queue(status: ReportStatus): Promise<MarketReport[]>;
  detail(id: string): Promise<MarketReportDetail>;
  dismiss(id: string, reason: string): Promise<MarketReport>;
  delist(id: string, reason: string): Promise<MarketReport>;
  /** Every course of the creator leaves the shelf. Returns how many did. */
  suspend(sellerTenantId: string, reason: string): Promise<number>;
}

/** 0 is "never reached the server"; 403 a caller who may not; 409 decided already. */
export class ModerationError extends Error {
  constructor(readonly status: number) {
    super(`The moderation API returned ${status}`);
    this.name = 'ModerationError';
  }
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new ModerationError(0);
  }
}

export function apiModerationSource(client: ApiClient): ModerationSource {
  const decide = async (id: string, action: 'dismiss' | 'delist', reason: string): Promise<MarketReport> => {
    const params = { path: { id } };
    const { data, response } = await reach(() =>
      action === 'dismiss'
        ? client.POST('/v1/platform/market/reports/{id}/dismiss', { params, body: { reason } })
        : client.POST('/v1/platform/market/reports/{id}/delist', { params, body: { reason } }),
    );
    if (!response.ok || !data) throw new ModerationError(response.status);
    return data;
  };
  return {
    async queue(status) {
      const { data, response } = await reach(() => client.GET('/v1/platform/market/reports', { params: { query: { status } } }));
      if (!response.ok || !data) throw new ModerationError(response.status);
      return data;
    },
    async detail(id) {
      const { data, response } = await reach(() => client.GET('/v1/platform/market/reports/{id}', { params: { path: { id } } }));
      if (!response.ok || !data) throw new ModerationError(response.status);
      return data;
    },
    dismiss: (id, reason) => decide(id, 'dismiss', reason),
    delist: (id, reason) => decide(id, 'delist', reason),
    async suspend(sellerTenantId, reason) {
      const { data, response } = await reach(() =>
        client.POST('/v1/platform/market/creators/{sellerTenantId}/suspend', {
          params: { path: { sellerTenantId } },
          body: { reason },
        }),
      );
      if (!response.ok || !data) throw new ModerationError(response.status);
      return data.delisted;
    },
  };
}
