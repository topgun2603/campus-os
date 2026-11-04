import type { MetadataRoute } from 'next';
import { PRODUCTS } from '../src/products';
import { siteOrigin } from '../src/site';

export default function sitemap(): MetadataRoute.Sitemap {
  return ['/', ...PRODUCTS.map((p) => p.href)].map((path) => ({ url: new URL(path, siteOrigin()).toString() }));
}
