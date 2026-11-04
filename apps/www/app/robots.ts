import type { MetadataRoute } from 'next';
import { configuredOrigin } from '../src/site';

/** With no WWW_ORIGIN nothing is crawled, so a deploy that forgot it is never indexed under the wrong host. */
export default function robots(): MetadataRoute.Robots {
  const origin = configuredOrigin();
  if (!origin) return { rules: { userAgent: '*', disallow: '/' } };
  return { rules: { userAgent: '*', allow: '/' }, host: origin.origin, sitemap: new URL('/sitemap.xml', origin).toString() };
}
