import createOpenApiFetch from 'openapi-fetch';
import type { paths } from './schema.js';

/**
 * The only supported way for TypeScript code to call the Campus OS API.
 *
 * `schema.d.ts` is generated from contracts/openapi.json at build time and is
 * not committed, so a route that no longer exists in the contract fails to
 * compile here rather than 404ing in a browser. That is the whole point of the
 * package: the console and the public sites cannot drift from the API by
 * accident, only by editing the contract.
 */
export interface ApiClientOptions {
  baseUrl: string;
  /** Returns the current access token, or null when signed out. Called per request
   *  rather than captured, because the token is refreshed underneath us. */
  getAccessToken?: () => string | null | Promise<string | null>;
}

export function createApiClient({ baseUrl, getAccessToken }: ApiClientOptions) {
  const client = createOpenApiFetch<paths>({ baseUrl });

  if (getAccessToken) {
    client.use({
      async onRequest({ request }) {
        const token = await getAccessToken();
        if (token) request.headers.set('Authorization', `Bearer ${token}`);
        return request;
      },
    });
  }

  return client;
}

export type ApiClient = ReturnType<typeof createApiClient>;
export type { paths, components, operations } from './schema.js';
