import type { MetadataRoute } from 'next';
import { configuredOrigin } from '../src/site';
import { robotsFor } from '../src/sitemap';

/**
 * Crawl the board, the jobs and the schools; never a candidate's own screens.
 * A deployment without CAREERS_ORIGIN refuses all crawling, so a staging box
 * is never indexed under whatever host it answers on.
 */
export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  return robotsFor(configuredOrigin());
}
