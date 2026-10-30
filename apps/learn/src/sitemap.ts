/**
 * The sitemap's entries. Pages through the catalogue (the API caps a page at
 * 50 and its cursor at an offset of 1000), so a sitemap holds up to about a
 * thousand courses before it needs splitting - far past where the catalogue is.
 * An API failure yields the static pages only, never an error: a sitemap that
 * 500s is worse for a crawler than a short one.
 */
import type { ApiOptions, MarketCourse } from './market.ts';
import { EMPTY_QUERY, listCategories, listCourses } from './market.ts';
import { absolute } from './site.ts';

export interface SitemapEntry {
  url: string;
  lastModified?: string;
  changeFrequency?: 'daily' | 'weekly';
  priority?: number;
}

export async function buildSitemap(opts?: ApiOptions, maxPages = 21): Promise<SitemapEntry[]> {
  const out: SitemapEntry[] = [
    { url: absolute('/'), changeFrequency: 'daily', priority: 1 },
    { url: absolute('/search'), changeFrequency: 'daily', priority: 0.6 },
    { url: absolute('/teach'), changeFrequency: 'weekly', priority: 0.5 },
  ];
  const categories = await listCategories({ ...opts, revalidate: 3600 });
  if (categories.kind === 'ok') {
    for (const c of categories.data.items) {
      if (c.courseCount > 0) out.push({ url: absolute(`/search?category=${c.slug}`), changeFrequency: 'weekly', priority: 0.7 });
    }
  }
  const courses: MarketCourse[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const result = await listCourses({ ...EMPTY_QUERY, sort: 'newest', cursor }, { ...opts, revalidate: 3600 }, 50);
    if (result.kind !== 'ok') break;
    courses.push(...result.data.items);
    cursor = result.data.nextCursor;
    if (!cursor) break;
  }
  const sellers = new Map<string, string>();
  for (const c of courses) {
    out.push({ url: absolute(`/courses/${c.slug}`), lastModified: c.listedAt, changeFrequency: 'weekly', priority: 0.8 });
    const seen = sellers.get(c.seller.slug);
    if (!seen || seen < c.listedAt) sellers.set(c.seller.slug, c.listedAt);
  }
  for (const [slug, lastModified] of sellers) {
    out.push({ url: absolute(`/creators/${slug}`), lastModified, changeFrequency: 'weekly', priority: 0.5 });
  }
  return out;
}

export interface RobotsRules {
  rules: { userAgent: string; allow?: string; disallow?: string | string[] }[];
  sitemap?: string;
  host?: string;
}

export function robotsFor(origin: URL | null): RobotsRules {
  if (!origin) return { rules: [{ userAgent: '*', disallow: '/' }] };
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/lang'] }],
    sitemap: new URL('/sitemap.xml', origin).toString(),
    host: origin.origin,
  };
}
