import type { Metadata } from 'next';
import { SkuEditor } from '../../../../src/portal/sku-editor';

export const metadata: Metadata = { title: 'Edit product', robots: { index: false, follow: false } };

/** One product: what a buyer sees, edited beside a preview of it (S4-PUB-31). */
export default async function SkuPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SkuEditor id={id} />;
}
