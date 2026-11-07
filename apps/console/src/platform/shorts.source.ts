import type { ApiClient, components } from '@campus-os/api-client';

/**
 * The platform's shorts queue (S4-WEB-21, ADR-0024), from S4-API-27's API on
 * the market_moderation cell: the queue by status, a signed playback URL and
 * the thumbnail for watching, and approve, reject and delist.
 */
export type PlatformShort = components['schemas']['PlatformShortDto'];
export type ShortStatus = PlatformShort['status'];

/** The shortest reason the API accepts, for a rejection or a delisting. */
export const REASON_MIN = 5;

export interface ShortsSource {
  queue(status: ShortStatus): Promise<PlatformShort[]>;
  /** A short-lived HLS URL for watching the short under review. */
  playback(id: string): Promise<string>;
  /** The thumbnail as an object URL, or null when there is none yet. The caller revokes it. */
  thumbnail(id: string): Promise<string | null>;
  approve(id: string): Promise<PlatformShort>;
  reject(id: string, reason: string): Promise<PlatformShort>;
  delist(id: string, reason: string): Promise<PlatformShort>;
}

/** 0 is "never reached the server"; 403 a caller who may not; 409 a short decided already. */
export class ShortsError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The shorts API returned ${status}`);
    this.name = 'ShortsError';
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
    throw new ShortsError(0);
  }
}

export function apiShortsSource(client: ApiClient): ShortsSource {
  const decide = async (id: string, action: 'approve' | 'reject' | 'delist', reason = ''): Promise<PlatformShort> => {
    const params = { path: { id } };
    const { data, error, response } = await reach(() => {
      switch (action) {
        case 'approve':
          return client.POST('/v1/platform/market/shorts/{id}/approve', { params });
        case 'reject':
          return client.POST('/v1/platform/market/shorts/{id}/reject', { params, body: { reason } });
        default:
          return client.POST('/v1/platform/market/shorts/{id}/delist', { params, body: { reason } });
      }
    });
    if (!response.ok || !data) throw new ShortsError(response.status, said(error));
    return data;
  };
  return {
    async queue(status) {
      const { data, response } = await reach(() => client.GET('/v1/platform/market/shorts', { params: { query: { status } } }));
      if (!response.ok || !data) throw new ShortsError(response.status);
      return data;
    },
    async playback(id) {
      const { data, response } = await reach(() =>
        client.GET('/v1/platform/market/shorts/{id}/playback', { params: { path: { id } } }),
      );
      if (!response.ok || !data) throw new ShortsError(response.status);
      return data.url;
    },
    async thumbnail(id) {
      const { data, response } = await reach(() =>
        client.GET('/v1/platform/market/shorts/{id}/thumbnail', { params: { path: { id } }, parseAs: 'blob' }),
      );
      if (response.status === 404) return null;
      if (!response.ok || !data) throw new ShortsError(response.status);
      return URL.createObjectURL(data);
    },
    approve: (id) => decide(id, 'approve'),
    reject: (id, reason) => decide(id, 'reject', reason),
    delist: (id, reason) => decide(id, 'delist', reason),
  };
}
