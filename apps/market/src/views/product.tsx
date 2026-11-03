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
import { Gallery } from '../product/gallery.tsx';
import { BuyBox } from '../product/buy-box.tsx';
import { Reveal, StaggerGrid, StaggerItem } from '../ui/motion.tsx';
import { PageWrap, SectionHeading, SeeAll, SellerMark, Stars, Verified } from '../ui/parts.tsx';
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
        <div>
          <dt className="flex items-center gap-1 text-muted-foreground">
            <Star className="size-3" aria-hidden="true" /> Rating
          </dt>
          <dd className="mt-0.5 font-semibold tabular-nums">{s.rating.toFixed(1)} / 5</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1 text-muted-foreground">
            <PackageCheck className="size-3" aria-hidden="true" /> On time
          </dt>
          <dd className="mt-0.5 font-semibold tabular-nums">{seller.onTimePct ?? '–'}%</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1 text-muted-foreground">
            <MapPin className="size-3" aria-hidden="true" /> Ships from
          </dt>
          <dd className="mt-0.5 truncate font-semibold">{s.city}</dd>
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
}: {
  product: Product;
  related: ProductSummary[];
  fromSeller: ProductSummary[];
  buyerKind: BuyerKind | null;
  defaultPin: string;
  now: number;
  sellerFacts: { onTimePct?: number; responseHours?: number };
}) {
  const cat = CATEGORY[p.category];
  return (
    <>
      <PageWrap className="pt-6 sm:pt-8">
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
      <PageWrap className="grid gap-8 pb-16 pt-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-14 xl:gap-20">
        <div className="lg:sticky lg:top-[150px] lg:self-start">
          <Gallery images={p.images} name={p.name} />
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <a href={`/sellers/${p.seller.slug}`} className="text-[12.5px] font-semibold uppercase tracking-[0.12em] text-primary hover:underline hover:underline-offset-4">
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
          <h1 className="display mt-3 text-[38px] leading-[1.02] tracking-[-0.01em] sm:text-[50px]">{p.name}</h1>
          <p className="mt-3 text-[16px] leading-relaxed text-muted-foreground">{p.tagline}</p>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1">
            <Stars rating={p.rating} count={p.reviewCount} size="md" />
            <span className="text-[13px] text-muted-foreground">{p.sold.toLocaleString('en-IN')} bought by schools and families</span>
          </div>
          <div className="mt-7 border-t pt-7">
            <BuyBox product={p} buyerKind={buyerKind} defaultPin={defaultPin} now={now} />
          </div>
          <div className="mt-8">
            <SellerCard product={p} seller={sellerFacts} />
          </div>
        </div>
      </PageWrap>

      <section className="border-y bg-card py-16 sm:py-20">
        <PageWrap className="grid gap-12 lg:grid-cols-[1fr_1fr] lg:gap-20">
          <Reveal>
            <h2 className="display text-[36px] leading-[1.05] sm:text-[44px]">About this product</h2>
            <div className="mt-5 space-y-4 text-[16px] leading-[1.7] text-foreground/80">
              {p.description.map((para) => (
                <p key={para.slice(0, 24)}>{para}</p>
              ))}
            </div>
            <ul className="mt-8 space-y-3">
              {p.highlights.map((h) => (
                <li key={h} className="flex gap-3 text-[15px]">
                  <span className="mt-2 size-1.5 flex-none rounded-full bg-primary" aria-hidden="true" />
                  {h}
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal delay={0.08}>
            <h2 className="text-[13px] font-semibold uppercase tracking-[0.14em]">Specifications</h2>
            <dl className="mt-4 divide-y border-y">
              {p.specs.map((s) => (
                <div key={s.label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 py-3 text-[14.5px]">
                  <dt className="text-muted-foreground">{s.label}</dt>
                  <dd className="font-medium">{s.value}</dd>
                </div>
              ))}
              {p.warranty ? (
                <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 py-3 text-[14.5px]">
                  <dt className="text-muted-foreground">Warranty</dt>
                  <dd className="font-medium">{p.warranty}</dd>
                </div>
              ) : null}
            </dl>
            <h2 className="mt-10 text-[13px] font-semibold uppercase tracking-[0.14em]">In the box</h2>
            <ul className="mt-4 flex flex-wrap gap-2">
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
        <section aria-labelledby="more-seller" className="py-16">
          <PageWrap>
            <SectionHeading id="more-seller" eyebrow={p.seller.name} title={<>More from <span className="italic">this workshop.</span></>} action={<SeeAll href={`/sellers/${p.seller.slug}`}>Visit the seller</SeeAll>} />
            <StaggerGrid as="ul" className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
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
        <section aria-labelledby="related" className="py-16">
          <PageWrap>
            <SectionHeading id="related" eyebrow={cat.label} title={<>You may <span className="italic">also need.</span></>} action={<SeeAll href={`/c/${p.category}`}>All of {cat.short.toLowerCase()}</SeeAll>} />
            <StaggerGrid as="ul" className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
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
