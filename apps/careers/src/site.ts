/**
 * Where the careers portal lives and what it is called.
 *
 * Both are configuration: the name and the domain are the owner's call, so no
 * page writes either as a literal and no code compares a host against one.
 */

/** The site's own origin, e.g. https://careers.example. Null when unset. */
export function configuredOrigin(): URL | null {
  const raw = process.env['CAREERS_ORIGIN'];
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? new URL(url.origin) : null;
  } catch {
    return null;
  }
}

/**
 * The origin for absolute links (canonical, sitemap, structured data). Falls
 * back to the dev server so `next dev` works without setup; robots.ts refuses
 * all crawling in that case, so a deploy that forgot the variable is never
 * indexed under the wrong host.
 */
export function siteOrigin(): URL {
  return configuredOrigin() ?? new URL(`http://localhost:${process.env['PORT'] ?? '3400'}`);
}

export const siteName = (): string => process.env['CAREERS_NAME']?.trim() || 'Campus Careers';

export const absolute = (path: string): string => new URL(path, siteOrigin()).toString();
