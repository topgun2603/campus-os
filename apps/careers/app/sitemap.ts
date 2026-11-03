import type { MetadataRoute } from 'next';
import { buildSitemap } from '../src/sitemap';

/** Rebuilt at most hourly: every open job and every school with one. */
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return buildSitemap();
}
