import type { ApiClient, components } from '@campus-os/api-client';

/**
 * White-label brands (S4-PLT-08), from S4-PUB-24's API on the white_label
 * cell: the brands, creating and changing one, and checking a domain's TXT
 * record. Nothing is served for a domain until that check passes.
 */
export type Brand = components['schemas']['Brand'];
export type BrandColours = components['schemas']['BrandColours'];
export type CreateBrand = components['schemas']['CreateBrand'];
export type UpdateBrand = components['schemas']['UpdateBrand'];

/** Someone a brand can be made for: a seller, or a school with nothing on sale yet. */
export type Seller = components['schemas']['BrandCandidate'];

export interface BrandsSource {
  list(): Promise<Brand[]>;
  create(body: CreateBrand): Promise<Brand>;
  update(id: string, body: UpdateBrand): Promise<Brand>;
  verify(id: string): Promise<Brand>;
  /** Sellers with a course on sale, and schools opened for a brand (S4-PLT-52). */
  sellers(): Promise<Seller[]>;
}

/**
 * 0 is "never reached the server"; 403 a caller who may not; 409 a conflict
 * (that seller or domain is taken); 422 a refusal whose words are [message].
 */
export class BrandsError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string | null = null,
  ) {
    super(`The brands API returned ${status}`);
    this.name = 'BrandsError';
  }
}

/** The API's own words for a refusal, when it gave any. */
function words(error: unknown): string | null {
  const message = (error as { message?: unknown } | undefined)?.message;
  if (typeof message === 'string') return message;
  if (Array.isArray(message) && typeof message[0] === 'string') return message.join(' ');
  return null;
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new BrandsError(0);
  }
}

export function apiBrandsSource(client: ApiClient): BrandsSource {
  return {
    async list() {
      const { data, error, response } = await reach(() => client.GET('/v1/platform/brands'));
      if (!response.ok || !data) throw new BrandsError(response.status, words(error));
      return data.items;
    },
    async create(body) {
      const { data, error, response } = await reach(() => client.POST('/v1/platform/brands', { body }));
      if (!response.ok || !data) throw new BrandsError(response.status, words(error));
      return data;
    },
    async update(id, body) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/platform/brands/{id}', { params: { path: { id } }, body }),
      );
      if (!response.ok || !data) throw new BrandsError(response.status, words(error));
      return data;
    },
    async verify(id) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/platform/brands/{id}/verify', { params: { path: { id } } }),
      );
      if (!response.ok || !data) throw new BrandsError(response.status, words(error));
      return data;
    },
    async sellers() {
      const { data, error, response } = await reach(() => client.GET('/v1/platform/brands/sellers'));
      if (!response.ok || !data) throw new BrandsError(response.status, words(error));
      return data.items;
    },
  };
}
