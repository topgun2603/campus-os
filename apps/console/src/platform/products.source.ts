import type { ApiClient, components } from '@campus-os/api-client';

/**
 * The five products, their prices, who holds which, and the MRR by product,
 * from `/v1/platform/products` and `/v1/platform/tenants/{id}/products`
 * (S4-API-37).
 */
export type ProductOverview = components['schemas']['ProductOverview'];
export type Product = components['schemas']['Product'];
export type SchoolProducts = components['schemas']['SchoolProducts'];
export type ChangeProduct = components['schemas']['ChangeProduct'];
export type ProductChange = components['schemas']['ProductChange'];
export type ProductKey = Product['key'];
export type SchoolProductHistory = components['schemas']['SchoolProductHistory'];
export type ProductHistoryEntry = components['schemas']['ProductHistoryEntry'];

export const PRODUCT_ORDER: readonly ProductKey[] = ['school_erp', 'lms', 'transport', 'marketplace', 'careers'];

export interface ProductsSource {
  products(): Promise<ProductOverview>;
  setPrice(key: ProductKey, perStudentMonthPaise: number): Promise<Product>;
  /** Add or end one, or - dryRun - ask what it would open and close (S4-PLT-50). */
  change(schoolId: string, body: ChangeProduct): Promise<ProductChange>;
  /** Every product change for one school, newest first (S4-PLT-50). */
  history(schoolId: string): Promise<SchoolProductHistory>;
}

/**
 * 0 is "never reached the server". 403 is a caller without platform_tenants
 * (or without A, on a write). 409 with `code: closes_modules_with_data`
 * carries the modules a change would close while the school holds data in
 * them; any other 409 means it changes nothing or the moment is taken.
 */
export class ProductsError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
    readonly code: string | null = null,
    readonly modules: readonly string[] = [],
  ) {
    super(said || `The products API returned ${status}`);
    this.name = 'ProductsError';
  }
}

const parse = (status: number, error: unknown): ProductsError => {
  const body = error as { message?: string | string[]; code?: string; modules?: string[] } | undefined;
  const said = Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
  return new ProductsError(status, said, body?.code ?? null, body?.modules ?? []);
};

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new ProductsError(0);
  }
}

export function apiProductsSource(client: ApiClient): ProductsSource {
  return {
    async products() {
      const { data, error, response } = await reach(() => client.GET('/v1/platform/products'));
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async setPrice(key, perStudentMonthPaise) {
      const { data, error, response } = await reach(() =>
        client.PUT('/v1/platform/products/{key}/price', {
          params: { path: { key } },
          body: { perStudentMonthPaise },
        }),
      );
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async history(schoolId) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/platform/tenants/{id}/products', { params: { path: { id: schoolId } } }),
      );
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
    async change(schoolId, body) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/tenants/{id}/products', { params: { path: { id: schoolId } }, body }),
      );
      if (!response.ok || !data) throw parse(response.status, error);
      return data;
    },
  };
}
