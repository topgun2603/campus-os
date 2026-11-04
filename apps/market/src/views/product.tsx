/**
 * A product: the gallery and the sticky buy box, then the story, the
 * specifications, what is in the box, the seller, and more to look at.
 * Sections rather than tabs, so everything is on the page for a reader and a
 * search engine alike.
 */
import { ArrowRight, Clock, MapPin, PackageCheck, Star } from 'lucide-react';
import type { Product, ProductSummary } from '../market-api.ts';
import type { BuyerKind } from '../auth/session.ts';
import { CATEGORY, BADGE_LABEL } from '../labels.ts';
import type { BuyerLocation } from '../geo.ts';
import { Gallery } from '../product/gallery.tsx';
import { BuyBox } from '../product/buy-box.tsx';
import { Reveal, StaggerGrid, StaggerItem } from '../ui/motion.tsx';
import { PageWrap, SeeAll, SellerMark, ShelfTitle, Verified } from '../ui/parts.tsx';
import { RatingPill } from '../ui/rating-pill.tsx';
import { ProductCard } from '../ui/product-card.tsx';

function SellerCard({ product, seller }: { product: Product; seller: { ordersServed?: number; onTimePct?: number; responseHours?: number; since?: number } }) {
  const s = product.seller;
  return (
    <a href={`/sellers/${s.slug}`} className="group block rounded-card border bg-card p-5 shadow-soft hover:border-foreground/20">
      <div className="flex items-center gap-4">
        <SellerMark seller={s} />
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium uppercase tracking-[0.1em] text-muted-foreground">Sold and shipped by</p>
          <p className="mt-0.5 text-[17px] font-semibold group-hover:underline group-hover:underline-offset-4">{s.name}</p>
          <Verified className="mt-0.5" />
        </div>
        <ArrowRight className="size-5 text-muted-foreground" aria-hidden="true" />
      </div>
      <dl className="mt-5 grid grid-cols-3 gap-3 border-t pt-4 text-[12.5px]">
        {s.rating ? (
          <div>
            <dt className="flex items-center gap-1 text-muted-foreground">
              <Star className="size-3" aria-hidden="true" /> Rating
            </dt>
            <dd className="mt-0.5 font-semibold tabular-nums">{s.rating.toFixed(1)} / 5</dd>
          </div>
        ) : null}
        {seller.onTimePct ? (
          <div>
            <dt className="flex items-center gap-1 text-muted-foreground">
              <PackageCheck className="size-3" aria-hidden="true" /> On time
            </dt>
            <dd className="mt-0.5 font-semibold tabular-nums">{seller.onTimePct}%</dd>
          </div>
        ) : null}
        <div>
          <dt className="flex items-center gap-1 text-muted-foreground">
            <MapPin className="size-3" aria-hidden="true" /> Ships from
          </dt>
          <dd className="mt-0.5 truncate font-semibold">{s.city || s.state || 'India'}</dd>
        </div>
      </dl>
      {seller.responseHours ? (
        <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <Clock className="size-3" aria-hidden="true" /> Usually replies within {seller.responseHours} hours
        </p>
      ) : null}
    </a>
  );
}

export function ProductView({
  product: p,
  related,
  fromSeller,
  buyerKind,
  defaultPin,
  now,
  sellerFacts,
  location,
  initialSeller,
}: {
  product: Product;
  related: ProductSummary[];
  fromSeller: ProductSummary[];
  buyerKind: BuyerKind | null;
  defaultPin: string;
  now: number;
  sellerFacts: { onTimePct?: number; responseHours?: number };
  location: BuyerLocation | null;
  initialSeller: string | null;
}) {
  const cat = CATEGORY[p.category];
  return (
    <>
      <PageWrap className="pt-3">
        <nav aria-label="Breadcrumb" className="text-[13px] text-muted-foreground">
          <a href="/" className="hover:text-foreground">
            Home
          </a>
          <span className="mx-2" aria-hidden="true">
            /
          </span>
          <a href={`/c/${p.category}`} className="hover:text-foreground">
            {cat.label}
          </a>
          <span className="mx-2" aria-hidden="true">
            /
          </span>
          <span className="text-foreground">{p.name}</span>
        </nav>
      </PageWrap>
      <PageWrap className="grid gap-5 pb-8 pt-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-8">
        <div className="lg:sticky lg:top-[132px] lg:self-start">
          <Gallery images={p.images} name={p.name} />
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <a href={`/sellers/${p.seller.slug}`} className="text-[13px] font-semibold text-primary hover:underline hover:underline-offset-4">
              {p.seller.name}
            </a>
            {p.badges
              .filter((b) => b === 'bestseller' || b === 'new')
              .map((b) => (
                <span key={b} className="rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  {BADGE_LABEL[b]}
                </span>
              ))}
          </div>
          <h1 className="mt-1.5 text-[22px] font-bold leading-[1.2] tracking-[-0.015em] sm:text-[26px]">{p.name}</h1>
          {p.tagline ? <p className="mt-1 text-[14px] leading-snug text-muted-foreground">{p.tagline}</p> : null}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <RatingPill rating={p.rating} count={p.reviewCount} />
            {p.sold > 0 ? <span className="text-[12.5px] text-muted-foreground">{p.sold.toLocaleString('en-IN')} bought</span> : null}
          </div>
          <div className="mt-4 rounded-2xl border bg-card p-4 sm:p-5">
            <BuyBox product={p} buyerKind={buyerKind} defaultPin={defaultPin} now={now} location={location} initialSeller={initialSeller} />
          </div>
          <div className="mt-4">
            <SellerCard product={p} seller={sellerFacts} />
          </div>
        </div>
      </PageWrap>

      <section className="border-y bg-card py-8">
        <PageWrap className="grid gap-8 lg:grid-cols-[1fr_1fr] lg:gap-12">
          <Reveal>
            <h2 className="text-[19px] font-extrabold tracking-[-0.02em]">About this product</h2>
            <div className="mt-3 space-y-3 text-[14.5px] leading-[1.6] text-foreground/80">
              {p.description.map((para) => (
                <p key={para.slice(0, 24)}>{para}</p>
              ))}
            </div>
            <ul className="mt-4 space-y-2">
              {p.highlights.map((h) => (
                <li key={h} className="flex gap-3 text-[14px]">
                  <span className="mt-2 size-1.5 flex-none rounded-full bg-primary" aria-hidden="true" />
                  {h}
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal delay={0.08}>
            <h2 className="text-[19px] font-extrabold tracking-[-0.02em]">Specifications</h2>
            <dl className="mt-4 divide-y border-y">
              {p.specs.map((s) => (
                <div key={s.label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 py-2 text-[13.5px]">
                  <dt className="text-muted-foreground">{s.label}</dt>
                  <dd className="font-medium">{s.value}</dd>
                </div>
              ))}
              {p.warranty ? (
                <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 py-2 text-[13.5px]">
                  <dt className="text-muted-foreground">Warranty</dt>
                  <dd className="font-medium">{p.warranty}</dd>
                </div>
              ) : null}
            </dl>
            <h2 className="mt-6 text-[15px] font-bold">In the box</h2>
            <ul className="mt-2 flex flex-wrap gap-2">
              {p.inTheBox.map((b) => (
                <li key={b} className="rounded-full border bg-background px-3.5 py-1.5 text-[13.5px]">
                  {b}
                </li>
              ))}
            </ul>
          </Reveal>
        </PageWrap>
      </section>

      {fromSeller.length ? (
        <section aria-labelledby="more-seller" className="pt-7">
          <PageWrap>
            <ShelfTitle id="more-seller" title={`More from ${p.seller.name}`} action={<SeeAll href={`/sellers/${p.seller.slug}`}>Visit the seller</SeeAll>} />
            <StaggerGrid as="ul" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {fromSeller.map((x) => (
                <StaggerItem key={x.slug}>
                  <ProductCard product={x} showSeller={false} />
                </StaggerItem>
              ))}
            </StaggerGrid>
          </PageWrap>
        </section>
      ) : null}
      {related.length ? (
        <section aria-labelledby="related" className="pt-7">
          <PageWrap>
            <ShelfTitle id="related" title="You may also need" action={<SeeAll href={`/c/${p.category}`}>All of {cat.short.toLowerCase()}</SeeAll>} />
            <StaggerGrid as="ul" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {related.map((x) => (
                <StaggerItem key={x.slug}>
                  <ProductCard product={x} />
                </StaggerItem>
              ))}
            </StaggerGrid>
          </PageWrap>
        </section>
      ) : null}
    </>
  );
}
