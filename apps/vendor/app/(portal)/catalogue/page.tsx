import type { Metadata } from 'next';
import { CatalogueApp } from '../../../src/portal/catalogue';

export const metadata: Metadata = { title: 'Catalogue', robots: { index: false, follow: false } };

/** The seller's SKUs: list, edit, retire (S4-PUB-28). `?new=1` opens the new SKU form. */
export default async function CataloguePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  return <CatalogueApp startNew={params['new'] === '1'} />;
}
