import type { Metadata } from 'next';
import { getSeller, isDemo, read, type Seller } from '../../src/market-api';
import { fixtureSellers } from '../../src/fixtures/index';
import { SellersIndex } from '../../src/views/seller';
import { StateView, stateForReason } from '../../src/ui/parts';
import { currentVisitor } from '../session';

export const metadata: Metadata = { title: 'Sellers', description: 'The verified workshops and suppliers behind the school marketplace.' };

export default async function SellersPage() {
  const { audience } = await currentVisitor();
  if (!isDemo()) {
    const list = await read<{ items: (Omit<Seller, 'products'> & { count: number })[] }>('/v1/market/sellers');
    if (list.kind !== 'ok') return <StateView kind={list.kind === 'error' ? stateForReason(list.reason) : 'empty'} action={{ href: '/sellers', label: 'Try again' }} />;
    return list.data.items.length ? <SellersIndex sellers={list.data.items} /> : <StateView kind="empty" title="No sellers yet" />;
  }
  const sellers = await Promise.all(
    fixtureSellers().map(async (s) => {
      const full = await getSeller(s.slug, audience ? { audience } : {});
      return { ...s, count: full.kind === 'ok' ? full.data.products.length : 0 };
    }),
  );
  return <SellersIndex sellers={sellers.filter((s) => s.count > 0)} />;
}
