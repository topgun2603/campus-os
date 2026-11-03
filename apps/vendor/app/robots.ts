import type { MetadataRoute } from 'next';
import { configuredOrigin } from '../src/site';

/**
 * The landing is public; everything behind sign-in is not for an index. With
 * no VENDOR_ORIGIN configured nothing is crawled at all, so a deploy that
 * forgot it is never indexed under the wrong host.
 */
export default function robots(): MetadataRoute.Robots {
  const origin = configuredOrigin();
  if (!origin) return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/dashboard', '/kyc', '/orders', '/catalogue', '/payouts', '/sign-in', '/sign-up'] },
    host: origin.origin,
  };
}
