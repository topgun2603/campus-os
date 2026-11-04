import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CATEGORIES, type Category } from '../../../src/market-api';
import { CATEGORY } from '../../../src/labels';
import { loadListing } from '../../../src/load';
import { ListingHead, ListingView } from '../../../src/views/listing';
import { StateView, stateForReason } from '../../../src/ui/parts';
import { currentVisitor } from '../../session';

type Props = { params: Promise<{ category: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const known = (c: string): c is Category => (CATEGORIES as readonly string[]).includes(c);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { category } = await params;
  if (!known(category)) return { title: 'Not found' };
  const c = CATEGORY[category];
  return { title: `${c.label}`, description: `${c.blurb} From verified sellers and shops near you. Cash on delivery, or collect from the shop.`, alternates: { canonical: `/c/${category}` } };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { category } = await params;
  if (!known(category)) notFound();
  const { audience, near } = await currentVisitor();
  const { query, results } = await loadListing(await searchParams, category, { ...(audience ? { audience } : {}), near });
  if (results.kind !== 'ok') {
    return (
      <>
        <ListingHead query={query} total={null} />
        <StateView kind={results.kind === 'error' ? stateForReason(results.reason) : results.kind === 'noPermission' ? 'noPermission' : 'empty'} action={{ href: `/c/${category}`, label: 'Try again' }} />
      </>
    );
  }
  if (results.data.total === 0 && !query.price && !query.seller && !query.inStock && !query.bulk && !query.within) {
    return (
      <>
        <ListingHead query={query} total={0} />
        <StateView kind={audience === 'parent' ? 'notInStore' : 'empty'} body={audience === 'parent' ? 'Your school does not sell anything from this aisle to parents yet. Uniforms, books and stationery are a good place to start.' : undefined} action={{ href: audience === 'parent' ? '/c/uniforms' : '/search', label: audience === 'parent' ? 'Shop uniforms' : 'See everything' }} />
      </>
    );
  }
  return <ListingView query={query} page={results.data} showCategory={false} location={near} />;
}
