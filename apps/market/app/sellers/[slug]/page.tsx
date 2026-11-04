import type { Metadata } from 'next';
import { getSeller } from '../../../src/market-api';
import { absolute } from '../../../src/site';
import { ldScript, sellerJsonLd } from '../../../src/seo';
import { SellerView } from '../../../src/views/seller';
import { StateView, stateForReason } from '../../../src/ui/parts';
import { currentVisitor } from '../../session';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const s = await getSeller(slug, {});
  return s.kind === 'ok' ? { title: `${s.data.name}, ${s.data.city}`, description: s.data.tagline, alternates: { canonical: `/sellers/${slug}` } } : { title: 'Seller', robots: { index: false } };
}

export default async function SellerPage({ params }: Props) {
  const { slug } = await params;
  const { audience, near } = await currentVisitor();
  const s = await getSeller(slug, audience ? { audience } : {});
  if (s.kind !== 'ok') return <StateView kind={s.kind === 'error' ? stateForReason(s.reason) : s.kind === 'noPermission' ? 'noPermission' : 'notFound'} action={{ href: '/nearby', label: 'All shops and sellers' }} />;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldScript(sellerJsonLd(s.data, absolute)) }} />
      <SellerView seller={s.data} location={near} now={Date.now()} />
    </>
  );
}
