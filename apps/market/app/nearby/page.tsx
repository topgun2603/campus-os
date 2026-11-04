import type { Metadata } from 'next';
import { isDemo, listShops, parseShopQuery } from '../../src/market-api';
import { NearbyView } from '../../src/views/nearby';
import { PageWrap, StateView, stateForReason } from '../../src/ui/parts';
import { currentVisitor } from '../session';

export const metadata: Metadata = {
  title: 'Shops near you',
  description: 'Xerox, stationery, uniform, book and sports shops near you, in km. Order online, then collect from the shop or have it delivered. Cash on delivery from every seller.',
  alternates: { canonical: '/nearby' },
};
export const dynamic = 'force-dynamic';

export default async function NearbyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { near } = await currentVisitor();
  const query = parseShopQuery(await searchParams);
  const r = await listShops(query, { near, demo: isDemo() });
  if (r.kind !== 'ok') {
    return (
      <PageWrap>
        <StateView kind={r.kind === 'error' ? stateForReason(r.reason) : 'empty'} action={{ href: '/nearby', label: 'Try again' }} />
      </PageWrap>
    );
  }
  return <NearbyView query={query} page={r.data} location={near} now={Date.now()} />;
}
