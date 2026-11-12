/**
 * The sitemap's entries: the home, the board, every open job and every
 * school with one. An API failure yields the static pages only, never an
 * error: a sitemap that 500s is worse for a crawler than a short one.
 */
import type { ApiOptions, JobSummary } from './careers-api.ts';
import { EMPTY_QUERY, listJobs } from './careers-api.ts';
import { absolute } from './site.ts';

export interface SitemapEntry {
  url: string;
  lastModified?: string;
  changeFrequency?: 'daily' | 'weekly';
  priority?: number;
}

export async function buildSitemap(opts?: ApiOptions, maxPages = 50): Promise<SitemapEntry[]> {
  const out: SitemapEntry[] = [
    { url: absolute('/'), changeFrequency: 'daily', priority: 1 },
    { url: absolute('/jobs'), changeFrequency: 'daily', priority: 0.9 },
  ];
  const jobs: JobSummary[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page++) {
    const result = await listJobs({ ...EMPTY_QUERY, sort: 'newest', cursor }, { ...opts, revalidate: 3600 }, 50);
    if (result.kind !== 'ok') break;
    jobs.push(...result.data.items);
    cursor = result.data.nextCursor;
    if (!cursor) break;
  }
  const schools = new Map<string, string>();
  for (const j of jobs) {
    out.push({ url: absolute(`/jobs/${j.slug}`), lastModified: j.postedAt, changeFrequency: 'daily', priority: 0.8 });
    const seen = schools.get(j.school.slug);
    if (!seen || seen < j.postedAt) schools.set(j.school.slug, j.postedAt);
  }
  for (const [slug, lastModified] of schools) {
    out.push({ url: absolute(`/schools/${slug}`), lastModified, changeFrequency: 'weekly', priority: 0.6 });
  }
  return out;
}

export interface RobotsRules {
  rules: { userAgent: string; allow?: string; disallow?: string | string[] }[];
  sitemap?: string;
  host?: string;
}

/** Crawl the board and the pages; never a candidate's own screens or the API. No origin: crawl nothing. */
export function robotsFor(origin: URL | null): RobotsRules {
  if (!origin) return { rules: [{ userAgent: '*', disallow: '/' }] };
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/me', '/sign-in', '/jobs/*/apply', '/go/'] }],
    sitemap: new URL('/sitemap.xml', origin).toString(),
    host: origin.origin,
  };
}
