import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { EMPTY_QUERY } from '../../../src/market-api';
import { loadHome } from '../../../src/load';
import { ListingHead, ListingView } from '../../../src/views/listing';
import { StateView, stateForReason } from '../../../src/ui/parts';
import { currentVisitor } from '../../session';

type Props = { params: Promise<{ slug: string }> };

const COVER: Record<string, string> = { 'science-lab': 'col-lab', 'sports-day': 'col-sports', 'new-academic-year': 'col-new-year' };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const feed = await loadHome({});
  const c = feed.kind === 'ok' ? feed.data.collections.find((x) => x.slug === slug) : null;
  return c ? { title: c.title, description: c.blurb } : { title: 'Collection' };
}

/** A collection: a short, hand-picked listing with its own photograph. */
export default async function CollectionPage({ params }: Props) {
  const { slug } = await params;
  const { audience } = await currentVisitor();
  const feed = await loadHome(audience ? { audience } : {});
  if (feed.kind !== 'ok') return <StateView kind={feed.kind === 'error' ? stateForReason(feed.reason) : 'empty'} action={{ href: `/collections/${slug}`, label: 'Try again' }} />;
  const c = feed.data.collections.find((x) => x.slug === slug);
  if (!c) notFound();
  const query = { ...EMPTY_QUERY };
  const page = { items: c.products, total: c.products.length, page: 1, pages: 1, facets: { category: [], seller: [], price: { min: 0, max: 0 } } };
  return <ListingView plain query={query} page={page} showCategory={false} head={<ListingHead query={query} total={c.products.length} title={c.title} blurb={c.blurb} {...(COVER[slug] ? { cover: COVER[slug] } : {})} />} />;
}
