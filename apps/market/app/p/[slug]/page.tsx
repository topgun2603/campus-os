import type { Metadata } from 'next';
import { loadBuyer, loadProduct } from '../../../src/load';
import { getProduct, getSeller } from '../../../src/market-api';
import { absolute } from '../../../src/site';
import { ldScript, productJsonLd } from '../../../src/seo';
import { ProductView } from '../../../src/views/product';
import { StateView, stateForReason } from '../../../src/ui/parts';
import { currentVisitor } from '../../session';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const p = await getProduct(slug, {});
  if (p.kind !== 'ok') return { title: 'Product', robots: { index: false } };
  const img = p.data.images[0];
  return {
    title: p.data.name,
    description: `${p.data.tagline} Sold by ${p.data.seller.name}, ${p.data.seller.city}. GST invoice and escrow on every order.`,
    alternates: { canonical: `/p/${slug}` },
    openGraph: { title: p.data.name, description: p.data.tagline, ...(img ? { images: [{ url: img.src, alt: img.alt }] } : {}) },
  };
}

export default async function ProductPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const wanted = (await searchParams)['seller'];
  const { who, audience, session, near } = await currentVisitor();
  const opts = { ...(audience ? { audience } : {}), near };
  const data = await loadProduct(slug, opts);
  if (data.product.kind !== 'ok') {
    const k = data.product.kind;
    if (k === 'noPermission') return <StateView kind="notInStore" action={{ href: '/', label: 'Back to your school store' }} />;
    return <StateView kind={k === 'error' ? stateForReason(data.product.reason) : 'notFound'} action={{ href: '/search', label: 'Browse the market' }} />;
  }
  const p = data.product.data;
  const [buyer, seller] = await Promise.all([who ? loadBuyer(session) : Promise.resolve(null), getSeller(p.seller.slug, opts)]);
  const defaultPin = near?.pin ?? (buyer?.kind === 'ok' ? (buyer.data.campuses[0]?.pin ?? '') : '');
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldScript(productJsonLd(p, absolute)) }} />
      <ProductView
        product={p}
        related={data.related}
        fromSeller={data.fromSeller}
        buyerKind={who?.kind ?? null}
        defaultPin={defaultPin}
        location={near}
        initialSeller={typeof wanted === 'string' ? wanted : null}
        now={Date.now()}
        sellerFacts={seller.kind === 'ok' ? { onTimePct: seller.data.onTimePct, responseHours: seller.data.responseHours } : {}}
      />
    </>
  );
}
