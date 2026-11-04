import type { MetadataRoute } from 'next';
import { CATEGORIES, EMPTY_QUERY, listProducts } from '../src/market-api';
import { absolute } from '../src/site';

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const out: MetadataRoute.Sitemap = [{ url: absolute('/'), priority: 1 }, { url: absolute('/nearby'), priority: 0.9 }, { url: absolute('/print'), priority: 0.9 }, ...CATEGORIES.map((c) => ({ url: absolute(`/c/${c}`), priority: 0.8 }))];
  const sellers = new Set<string>();
  for (let page = 1; page <= 20; page++) {
    const r = await listProducts({ ...EMPTY_QUERY, page });
    if (r.kind !== 'ok') break;
    for (const p of r.data.items) {
      out.push({ url: absolute(`/p/${p.slug}`), priority: 0.6 });
      sellers.add(p.seller.slug);
    }
    if (page >= r.data.pages) break;
  }
  out.push(...[...sellers].map((s) => ({ url: absolute(`/sellers/${s}`), priority: 0.5 })));
  return out;
}
