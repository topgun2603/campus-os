import type { MetadataRoute } from 'next';
import { buildSitemap } from '../src/sitemap';

/** Rebuilt at most hourly; every course on sale, every seller, every category. */
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return buildSitemap();
}
