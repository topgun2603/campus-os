/**
 * Where the marketplace lives and what it is called.
 *
 * Both are configuration (ADR-0020 section 1): the name and the domain are an
 * open owner question, so no page writes either as a literal and no code
 * compares a host against one.
 */

/** The site's own origin, e.g. https://learn.example. Null when unset. */
export function configuredOrigin(): URL | null {
  const raw = process.env['MARKETPLACE_ORIGIN'];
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
 * back to the dev server so `next dev` works without setup; `robots.ts` refuses
 * all crawling in that case, so a deploy that forgot the variable is never
 * indexed under the wrong host.
 */
export function siteOrigin(): URL {
  return configuredOrigin() ?? new URL(`http://localhost:${process.env['PORT'] ?? '3200'}`);
}

export const siteName = (): string => process.env['MARKETPLACE_NAME']?.trim() || 'Learn';

/**
 * Where to send a visitor back to: the path of `referer` when it is this
 * site's own page, `/` otherwise. Never another origin, never a
 * protocol-relative `//evil.example`.
 */
export function safeReturnPath(referer: string | null, origin: string): string {
  if (!referer) return '/';
  try {
    const url = new URL(referer);
    if (url.origin !== origin) return '/';
    const path = `${url.pathname}${url.search}`;
    return path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/lang') ? path : '/';
  } catch {
    return '/';
  }
}

export const absolute =(path: string): string => new URL(path, siteOrigin()).toString();
