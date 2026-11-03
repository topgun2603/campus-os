import type { MetadataRoute } from 'next';
import { configuredOrigin } from '../src/site';

/** Crawl only under the configured origin: a deploy without MARKET_ORIGIN is never indexed. */
export default function robots(): MetadataRoute.Robots {
  const origin = configuredOrigin();
  if (!origin) return { rules: { userAgent: '*', disallow: '/' } };
  return { rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/checkout', '/orders', '/sign-in'] }, sitemap: new URL('/sitemap.xml', origin).toString() };
}
