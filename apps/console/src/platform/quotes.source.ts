import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Quotes (S4-PLT-36), from `/v1/platform/quotes`, with what the builder needs
 * to pick from: the module catalogue and its prices, the products and their
 * prices with the schools, and the leads.
 */
export type Quote = components['schemas']['Quote'];
export type QuoteList = components['schemas']['QuoteList'];
export type CreateQuote = components['schemas']['CreateQuote'];
export type ModuleCatalogue = components['schemas']['ModuleCatalogue'];
export type ProductOverview = components['schemas']['ProductOverview'];
export type Lead = components['schemas']['Lead'];

export interface QuoteBuilderData {
  quotes: QuoteList;
  catalogue: ModuleCatalogue;
  products: ProductOverview;
  leads: Lead[];
}

export interface QuotesSource {
  load(): Promise<QuoteBuilderData>;
  create(body: CreateQuote): Promise<Quote>;
}

/** 0 is "never reached the server"; 403 a caller without platform_tenants (W to save). */
export class QuotesError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The quotes API returned ${status}`);
    this.name = 'QuotesError';
  }
}

const parse = (status: number, error: unknown): QuotesError => {
  const body = error as { message?: string | string[] } | undefined;
  return new QuotesError(status, Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? ''));
};

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new QuotesError(0);
  }
}

export function apiQuotesSource(client: ApiClient): QuotesSource {
  return {
    async load() {
      const [q, c, p, l] = await Promise.all([
        reach(() => client.GET('/v1/platform/quotes')),
        reach(() => client.GET('/v1/platform/modules')),
        reach(() => client.GET('/v1/platform/products')),
        reach(() => client.GET('/v1/platform/leads')),
      ]);
      for (const r of [q, c, p, l]) if (!r.response.ok || !r.data) throw parse(r.response.status, r.error);
      return { quotes: q.data!, catalogue: c.data!, products: p.data!, leads: l.data!.items };
    },
    async create(body) {
      const { data, error, response } = await reach(() => client.POST('/v1/platform/quotes', { body }));
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
  };
}
