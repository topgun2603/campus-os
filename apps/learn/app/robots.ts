import type { MetadataRoute } from 'next';
import { configuredOrigin } from '../src/site';
import { robotsFor } from '../src/sitemap';

/**
 * Crawl everything public, except the language switch. A deployment without
 * MARKETPLACE_ORIGIN refuses all crawling: a staging box or a misconfigured
 * deploy must not be indexed under whatever host it happens to answer on.
 */
export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  return robotsFor(configuredOrigin());
}
