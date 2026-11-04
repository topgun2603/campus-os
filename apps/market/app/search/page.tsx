import type { Metadata } from 'next';
import { loadListing } from '../../src/load';
import { ListingHead, ListingView } from '../../src/views/listing';
import { StateView, stateForReason } from '../../src/ui/parts';
import { currentVisitor } from '../session';

type Params = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ searchParams }: { searchParams: Params }): Promise<Metadata> {
  const q = (await searchParams)['q'];
  const words = typeof q === 'string' ? q.trim().slice(0, 60) : '';
  return { title: words ? `${words} – search` : 'All products', robots: { index: !words, follow: true }, alternates: { canonical: '/search' } };
}

export default async function SearchPage({ searchParams }: { searchParams: Params }) {
  const { audience, near } = await currentVisitor();
  const { query, results } = await loadListing(await searchParams, null, { ...(audience ? { audience } : {}), near });
  if (results.kind !== 'ok') {
    return (
      <>
        <ListingHead query={query} total={null} />
        <StateView kind={results.kind === 'error' ? stateForReason(results.reason) : results.kind === 'noPermission' ? 'noPermission' : 'empty'} action={{ href: '/search', label: 'Try again' }} />
      </>
    );
  }
  return <ListingView query={query} page={results.data} showCategory location={near} />;
}
