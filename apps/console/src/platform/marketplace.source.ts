import type { ApiClient, components } from '@ai-school/api-client';

/**
 * The platform's marketplace numbers (S4-WEB-16), from S4-API-18's
 * `/v1/platform/market/analytics` on the marketplace_analytics cell.
 */
export type MarketAnalytics = components['schemas']['MarketAnalytics'];
export type AnalyticsPeriod = MarketAnalytics['period'];

export interface MarketplaceSource {
  read(from: string, to: string, period: AnalyticsPeriod): Promise<MarketAnalytics>;
}

/** 0 is "never reached the server"; 403 a caller without the cell. */
export class MarketplaceError extends Error {
  constructor(readonly status: number) {
    super(`The marketplace analytics API returned ${status}`);
    this.name = 'MarketplaceError';
  }
}

export function apiMarketplaceSource(client: ApiClient): MarketplaceSource {
  return {
    async read(from, to, period) {
      let result;
      try {
        result = await client.GET('/v1/platform/market/analytics', { params: { query: { from, to, period } } });
      } catch {
        throw new MarketplaceError(0);
      }
      if (!result.response.ok || !result.data) throw new MarketplaceError(result.response.status);
      return result.data;
    },
  };
}
