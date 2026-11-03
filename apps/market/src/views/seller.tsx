/**
 * A seller's shopfront: their photograph, who they are and where, the numbers
 * a buyer judges a supplier by, and everything they sell.
 */
import Image from 'next/image';
import type { Seller } from '../market-api.ts';
import { CATEGORY } from '../labels.ts';
import { FadeIn, StaggerGrid, StaggerItem, LiftLink } from '../ui/motion.tsx';
import { PageWrap, SellerMark, Stars, StateView, Verified } from '../ui/parts.tsx';
import { ProductCard } from '../ui/product-card.tsx';

export function SellerView({ seller: s }: { seller: Seller }) {
  const facts = [
    [s.ordersServed.toLocaleString('en-IN'), 'school orders delivered'],
    [`${s.onTimePct}%`, 'delivered on the promised date'],
    [`${s.responseHours} h`, 'typical reply time'],
    [String(s.since), 'in business since'],
  ];
  return (
    <>
      <section className="relative">
        <div className="relative h-[240px] overflow-hidden bg-mat sm:h-[340px]">
          <Image src={s.banner.src} alt={s.banner.alt} fill priority sizes="100vw" quality={75} className="object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-background via-background/10 to-transparent" aria-hidden="true" />
        </div>
        <PageWrap className="relative -mt-20 sm:-mt-24">
          <FadeIn className="rounded-[28px] border bg-card p-6 shadow-card sm:p-10">
            <div className="flex flex-wrap items-start gap-5">
              <SellerMark seller={s} size="lg" />
              <div className="min-w-0 flex-1">
                <Verified />
                <h1 className="display mt-1 text-[42px] leading-none sm:text-[56px]">{s.name}</h1>
                <p className="mt-2 text-[15px] text-muted-foreground">
                  {s.city}, {s.state} · {s.categories.map((c) => CATEGORY[c].label).join(', ')}
                </p>
              </div>
              <Stars rating={s.rating} count={s.reviews} size="md" />
            </div>
            <p className="display mt-8 max-w-3xl text-[26px] italic leading-snug text-foreground/90 sm:text-[30px]">&ldquo;{s.tagline}&rdquo;</p>
            <div className="mt-6 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
              <div className="space-y-4 text-[15.5px] leading-[1.7] text-foreground/80">
                {s.about.map((p) => (
                  <p key={p.slice(0, 20)}>{p}</p>
                ))}
              </div>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-5 self-start rounded-2xl bg-muted p-5">
                {facts.map(([v, l]) => (
                  <div key={l}>
                    <dt className="sr-only">{l}</dt>
                    <dd className="display text-[30px] leading-none tabular-nums">{v}</dd>
                    <dd className="mt-1 text-[12.5px] text-muted-foreground">{l}</dd>
                  </div>
                ))}
                <div className="col-span-2 border-t pt-4 text-[12.5px] text-muted-foreground">
                  <dt className="sr-only">Legal name and GSTIN</dt>
                  <dd>
                    {s.legalName} · GSTIN {s.gstinMasked}
                  </dd>
                </div>
              </dl>
            </div>
          </FadeIn>
        </PageWrap>
      </section>
      <PageWrap className="py-16">
        <h2 className="display text-[36px] leading-none sm:text-[44px]">
          {s.products.length} {s.products.length === 1 ? 'product' : 'products'} <span className="italic">from {s.name}</span>
        </h2>
        {s.products.length === 0 ? (
          <StateView kind="empty" compact title="Nothing listed for you yet" body="This seller has no products in your school’s store." />
        ) : (
          <StaggerGrid as="ul" className="mt-10 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
            {s.products.map((p, i) => (
              <StaggerItem key={p.slug}>
                <ProductCard product={p} showSeller={false} priority={i < 4} />
              </StaggerItem>
            ))}
          </StaggerGrid>
        )}
      </PageWrap>
    </>
  );
}

export function SellersIndex({ sellers }: { sellers: (Omit<Seller, 'products'> & { count: number })[] }) {
  return (
    <PageWrap className="py-12 sm:py-16">
      <h1 className="display text-[48px] leading-none sm:text-[68px]">
        The sellers, <span className="italic">by name.</span>
      </h1>
      <p className="mt-4 max-w-xl text-[15.5px] leading-relaxed text-muted-foreground">Every one is a business with a GSTIN, a PAN and a bank account checked by two people before it could list a thing. These are the workshops behind the market.</p>
      <StaggerGrid as="ul" className="mt-12 grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
        {sellers.map((s) => (
          <StaggerItem key={s.slug}>
            <LiftLink href={`/sellers/${s.slug}`} className="group flex h-full flex-col overflow-hidden rounded-card border bg-card shadow-soft hover:shadow-card">
              <span className="relative block aspect-[16/8] overflow-hidden bg-mat">
                <Image src={s.banner.src} alt="" fill sizes="(min-width: 1024px) 30vw, (min-width: 640px) 50vw, 100vw" quality={70} className="object-cover" />
              </span>
              <span className="flex flex-1 flex-col p-5 pt-0">
                <SellerMark seller={s} className="-mt-6 ring-4 ring-card" />
                <span className="mt-3 flex items-baseline justify-between gap-3">
                  <span className="text-[17px] font-semibold">{s.name}</span>
                  <Stars rating={s.rating} />
                </span>
                <span className="mt-0.5 text-[13px] text-muted-foreground">
                  {s.city} · since {s.since}
                </span>
                <span className="mt-3 text-[14px] leading-relaxed text-foreground/80">{s.tagline}</span>
                <span className="mt-auto pt-4 text-[12.5px] text-muted-foreground">{s.count} products · {s.onTimePct}% on time</span>
              </span>
            </LiftLink>
          </StaggerItem>
        ))}
      </StaggerGrid>
    </PageWrap>
  );
}
