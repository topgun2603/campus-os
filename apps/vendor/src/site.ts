/**
 * Where the vendor portal lives, what it is called, and which tenant its
 * accounts sit in.
 *
 * All three are configuration (META-90): the name and the domain are an open
 * owner question, so no page writes either as a literal and no code compares
 * a host against one.
 */

/** The portal's own origin, e.g. https://sell.example. Null when unset. */
export function configuredOrigin(): URL | null {
  const raw = process.env['VENDOR_ORIGIN'];
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? new URL(url.origin) : null;
  } catch {
    return null;
  }
}

/**
 * The origin for absolute links. Falls back to the dev server so `next dev`
 * works without setup; `robots.ts` refuses all crawling in that case, so a
 * deploy that forgot the variable is never indexed under the wrong host.
 */
export function siteOrigin(): URL {
  return configuredOrigin() ?? new URL(`http://localhost:${process.env['PORT'] ?? '3300'}`);
}

export const siteName = (): string => process.env['VENDOR_PORTAL_NAME']?.trim() || 'Campus Seller';

/** The API, reached from this server only: the browser never calls it. */
export const apiBase = (): string => process.env['API_URL'] ?? 'http://127.0.0.1:3000';

/**
 * The tenant every vendor account lives in (S4-MKT-02): the platform's own.
 * A vendor's people are platform users holding vendor_portal, linked to their
 * vendor by vendor_user.
 */
export const vendorTenantSlug = (): string => {
  const raw = process.env['VENDOR_TENANT_SLUG']?.trim();
  return raw && /^[a-z][a-z0-9-]{1,62}$/.test(raw) ? raw : 'platform';
};

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const absolute = (path: string): string => new URL(path, siteOrigin()).toString();
