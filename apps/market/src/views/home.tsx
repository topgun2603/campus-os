/**
 * The storefront's front page: an editorial hero, the category mosaic, three
 * collections, the best sellers, how escrow protects a buyer, the sellers
 * schools rate highest, and what is new.
 */
import { ArrowRight, BadgeCheck, FileText, PackageCheck, ShieldCheck, Truck, Wallet } from 'lucide-react';
import Image from 'next/image';
import type { ReactNode } from 'react';
import type { Category, HomeFeed, ProductSummary } from '../market-api.ts';
import type { BuyerKind } from '../auth/session.ts';
import { CATEGORY } from '../labels.ts';
import { EDITORIAL } from '../fixtures/photos.ts';
import { formatINR, withGst } from '../cart.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { FadeIn, Reveal, RiseWords, StaggerGrid, StaggerItem, LiftLink } from '../ui/motion.tsx';
import { Eyebrow, PageWrap, SectionHeading, SeeAll, SellerMark, Stars } from '../ui/parts.tsx';
import { ProductCard } from '../ui/product-card.tsx';
import { Rail } from '../ui/rail.tsx';

function Hero({ feed, kind, schoolName }: { feed: HomeFeed; kind: BuyerKind | null; schoolName: string | null }) {
  const hero = EDITORIAL['hero']!;
  const pick = feed.collections[0]?.products[0] ?? feed.bestSellers[0];
  const parent = kind === 'parent';
  return (
    <section className="relative overflow-hidden">
      <PageWrap className="grid items-center gap-10 pb-16 pt-10 sm:pt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:gap-16 lg:pb-24 lg:pt-20">
        <div className="relative z-10">
          <FadeIn>
            <Eyebrow>{parent && schoolName ? `${schoolName} store` : 'The marketplace for schools'}</Eyebrow>
          </FadeIn>
          <h1 className="display mt-5 max-w-[12ch] text-[50px] leading-[0.95] tracking-[-0.02em] text-foreground sm:text-[72px] xl:text-[84px]">
            {parent ? (
              <>
                <RiseWords>Ready for term,</RiseWords> <RiseWords delay={0.08} className="italic text-primary">without the queue.</RiseWords>
              </>
            ) : (
              <>
                <RiseWords>Everything a school needs,</RiseWords> <RiseWords delay={0.1} className="italic text-primary">from the people who make it.</RiseWords>
              </>
            )}
          </h1>
          <FadeIn delay={0.25}>
            <p className="mt-6 max-w-lg text-[17px] leading-relaxed text-muted-foreground">
              {parent
                ? 'Uniforms in your school’s colours, the right textbooks for each class and a full pencil case, delivered home or to the school gate.'
                : 'Lab glass from Ambala, willow from Jalandhar, notebooks from Sivakasi. Bulk prices, a GST invoice from every seller, and your money held in escrow until it arrives.'}
            </p>
          </FadeIn>
          <FadeIn delay={0.35} className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <a href={parent ? '/c/uniforms' : '/search'}>
                {parent ? 'Shop uniforms' : 'Start shopping'} <ArrowRight aria-hidden="true" />
              </a>
            </Button>
            <Button asChild size="lg" variant="outline">
              <a href={parent ? '/c/books' : kind === 'school' ? '/search?bulk=1' : '/sign-in'}>{parent ? 'Books by class' : kind === 'school' ? 'Bulk prices' : 'Sign in to buy'}</a>
            </Button>
          </FadeIn>
          <FadeIn delay={0.45}>
            <dl className="mt-12 grid max-w-md grid-cols-3 gap-6 border-t pt-6">
              {[
                [String(feed.stats.sellers), 'Verified sellers'],
                [String(feed.stats.products), 'Products'],
                [String(feed.stats.schools), 'Schools buying'],
              ].map(([v, l]) => (
                <div key={l}>
                  <dt className="sr-only">{l}</dt>
                  <dd className="display text-[34px] leading-none tabular-nums">{v}</dd>
                  <dd className="mt-1.5 text-[12.5px] text-muted-foreground">{l}</dd>
                </div>
              ))}
            </dl>
          </FadeIn>
        </div>
        <FadeIn delay={0.15} className="relative">
          <div className="relative aspect-[5/4] overflow-hidden rounded-[28px] bg-mat shadow-lift sm:aspect-[4/3] lg:aspect-[5/5.2]">
            <Image src={hero.src} alt={hero.alt} fill priority sizes="(min-width: 1024px) 52vw, 100vw" quality={80} className="object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent" aria-hidden="true" />
          </div>
          {pick ? (
            <a
              href={`/p/${pick.slug}`}
              className="absolute -bottom-6 left-4 flex w-[min(20rem,calc(100%-2rem))] items-center gap-3 rounded-2xl border bg-card/95 p-3 shadow-lift backdrop-blur hover:border-foreground/20 sm:-left-8 sm:bottom-10"
            >
              <span className="relative size-16 flex-none overflow-hidden rounded-xl bg-mat">
                <Image src={pick.images[0]!.src} alt="" fill sizes="64px" className="object-cover" />
              </span>
              <span className="min-w-0">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-primary">{feed.collections[0]?.title ?? "Bestseller"}</span>
                <span className="mt-0.5 block truncate text-[14px] font-medium">{pick.name}</span>
                <span className="mt-0.5 block text-[13px] tabular-nums text-muted-foreground">
                  from <span className="font-semibold text-foreground">{formatINR(withGst(pick.bulkPricePaise ?? pick.pricePaise, pick.gstRateBp))}</span> in bulk
                </span>
              </span>
            </a>
          ) : null}
        </FadeIn>
      </PageWrap>
    </section>
  );
}

/** A 4 by 3 bento on a desktop, 2 columns on a phone; every cell filled. */
const MOSAIC: { key: Category; span: string }[] = [
  { key: 'lab', span: 'col-span-2 row-span-2 lg:col-start-1 lg:row-start-1' },
  { key: 'sports', span: 'lg:col-start-3 lg:row-start-1' },
  { key: 'stationery', span: 'lg:col-start-4 lg:row-start-1' },
  { key: 'uniforms', span: 'lg:col-start-3 lg:row-start-2 lg:row-span-2' },
  { key: 'furniture', span: 'lg:col-start-4 lg:row-start-2' },
  { key: 'books', span: 'lg:col-start-1 lg:row-start-3' },
  { key: 'tech', span: 'lg:col-start-2 lg:row-start-3' },
  { key: 'housekeeping', span: 'max-lg:col-span-2 lg:col-start-4 lg:row-start-3' },
];

function Mosaic({ counts }: { counts: Record<Category, number> }) {
  const tiles = MOSAIC.filter((t) => counts[t.key] > 0);
  // A parent's store has fewer aisles: a plain grid then, still with no holes.
  const full = tiles.length === MOSAIC.length;
  return (
    <section aria-labelledby="cats" className="py-12 sm:py-16">
      <PageWrap>
        <SectionHeading id="cats" eyebrow="Shop by category" title={<>Eight aisles, <span className="italic">one checkout.</span></>} />
        <StaggerGrid as="ul" className="grid auto-rows-[170px] grid-cols-2 gap-3 sm:auto-rows-[220px] sm:gap-4 lg:grid-flow-dense lg:grid-cols-4 lg:auto-rows-[230px]">
          {tiles.map((t, i) => {
            const c = CATEGORY[t.key];
            const img = EDITORIAL[c.cover]!;
            const big = full && i === 0;
            return (
              <StaggerItem key={t.key} className={full ? t.span : i === tiles.length - 1 && tiles.length % 2 === 1 ? 'col-span-2' : undefined}>
                <LiftLink href={`/c/${t.key}`} className="group relative block h-full overflow-hidden rounded-card bg-mat">
                  <Image src={img.src} alt="" fill loading="eager" sizes={big ? '(min-width: 1024px) 40vw, 100vw' : '(min-width: 1024px) 20vw, 50vw'} quality={70} className="object-cover" />
                  <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" aria-hidden="true" />
                  <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4 sm:p-5">
                    <span>
                      <span className={cn('display block leading-none text-white', big ? 'text-[34px] sm:text-[44px]' : 'text-[24px] sm:text-[28px]')}>
                        <span className={big ? undefined : 'sm:hidden'}>{big ? c.label : c.short}</span>
                        {big ? null : <span className="max-sm:hidden">{c.label}</span>}
                      </span>
                      {big ? <span className="mt-2 block max-w-xs text-[14px] text-white/80 max-sm:hidden">{c.blurb}</span> : null}
                    </span>
                    <span className="flex-none rounded-full bg-white/15 px-2.5 py-1 text-[12px] font-medium text-white backdrop-blur-md">{counts[t.key]}</span>
                  </span>
                </LiftLink>
              </StaggerItem>
            );
          })}
        </StaggerGrid>
      </PageWrap>
    </section>
  );
}

function Collections({ feed }: { feed: HomeFeed }) {
  if (feed.collections.length === 0) return null;
  const [lead, ...rest] = feed.collections;
  return (
    <section aria-labelledby="cols" className="py-12 sm:py-16">
      <PageWrap>
        <SectionHeading id="cols" eyebrow="Collections" title={<>Put together <span className="italic">by people who&rsquo;ve done it.</span></>} body="Starting points for the jobs every school has, chosen with the teachers who do them." />
        {lead ? (
          <Reveal>
            <div className="grid overflow-hidden rounded-[28px] border bg-card shadow-soft lg:grid-cols-[1.15fr_1fr]">
              <a href={`/collections/${lead.slug}`} className="group relative block min-h-[280px] overflow-hidden bg-mat sm:min-h-[380px]">
                <Image src={lead.image.src} alt={lead.image.alt} fill loading="eager" fetchPriority="high" sizes="(min-width: 1024px) 55vw, 100vw" quality={75} className="object-cover" />
              </a>
              <div className="flex flex-col p-6 sm:p-10">
                <Eyebrow>Collection</Eyebrow>
                <h3 className="display mt-3 text-[38px] leading-[1.02] sm:text-[48px]">{lead.title}</h3>
                <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted-foreground">{lead.blurb}</p>
                <ul className="mt-6 grid grid-cols-3 gap-3">
                  {lead.products.slice(0, 3).map((p) => (
                    <li key={p.slug}>
                      <a href={`/p/${p.slug}`} className="group block">
                        <span className="relative block aspect-square overflow-hidden rounded-2xl bg-mat">
                          <Image src={p.images[0]!.src} alt={p.images[0]!.alt} fill loading="eager" sizes="140px" className="object-cover" />
                        </span>
                        <span className="mt-2 line-clamp-2 block text-[12.5px] leading-snug text-foreground/80 group-hover:text-foreground">{p.name}</span>
                      </a>
                    </li>
                  ))}
                </ul>
                <div className="mt-auto pt-8">
                  <Button asChild variant="ink">
                    <a href={`/collections/${lead.slug}`}>
                      Shop the collection <ArrowRight aria-hidden="true" />
                    </a>
                  </Button>
                </div>
              </div>
            </div>
          </Reveal>
        ) : null}
        <div className="mt-4 grid gap-4 sm:mt-6 sm:gap-6 md:grid-cols-2">
          {rest.map((c, i) => (
            <Reveal key={c.slug} delay={i * 0.08}>
              <LiftLink href={`/collections/${c.slug}`} className="group relative block aspect-[4/3] overflow-hidden rounded-[28px] bg-mat sm:aspect-[16/11]">
                <Image src={c.image.src} alt={c.image.alt} fill loading="eager" sizes="(min-width: 768px) 50vw, 100vw" quality={75} className={cn('object-cover', c.slug === 'new-academic-year' && 'object-[50%_30%]')} />
                <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" aria-hidden="true" />
                <span className="absolute inset-x-0 bottom-0 p-6 sm:p-8">
                  <span className="text-[12px] font-semibold uppercase tracking-[0.16em] text-white/70">Collection · {c.products.length} picks</span>
                  <span className="display mt-2 block text-[34px] leading-none text-white sm:text-[42px]">{c.title}</span>
                  <span className="mt-2 block max-w-md text-[14px] leading-relaxed text-white/80">{c.blurb}</span>
                  <span className="mt-4 inline-flex items-center gap-1.5 text-[14px] font-semibold text-white underline decoration-white/40 underline-offset-[6px]">
                    Shop the collection <ArrowRight className="size-4" aria-hidden="true" />
                  </span>
                </span>
              </LiftLink>
            </Reveal>
          ))}
        </div>
      </PageWrap>
    </section>
  );
}

function Grid({ id, eyebrow, title, items, href, linkText }: { id: string; eyebrow: string; title: ReactNode; items: ProductSummary[]; href: string; linkText: string }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={id} className="py-12 sm:py-16">
      <PageWrap>
        <SectionHeading id={id} eyebrow={eyebrow} title={title} action={<SeeAll href={href}>{linkText}</SeeAll>} />
        <StaggerGrid as="ul" className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
          {items.map((p) => (
            <StaggerItem key={p.slug}>
              <ProductCard product={p} />
            </StaggerItem>
          ))}
        </StaggerGrid>
      </PageWrap>
    </section>
  );
}

function Trust() {
  const steps = [
    { icon: Wallet, title: 'You pay. We hold it.', body: 'Your payment waits in an escrow account with our payment partner. It never rests with us, and the seller cannot touch it yet.' },
    { icon: Truck, title: 'The seller ships.', body: 'They pack and dispatch to your campus or your home, and you can follow every parcel from your orders page.' },
    { icon: PackageCheck, title: 'Delivered. Then they’re paid.', body: 'Only once the goods are on their way is the seller’s share released. Something wrong? It comes back to you.' },
  ];
  return (
    <section aria-labelledby="trust" className="py-12 sm:py-16">
      <PageWrap>
        <div className="band relative overflow-hidden rounded-[32px] px-6 py-12 sm:px-12 sm:py-16">
          <div className="grid gap-12 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
            <Reveal>
              <Eyebrow onDark>Escrow on every order</Eyebrow>
              <h2 id="trust" className="display mt-3 text-[40px] leading-[1.02] text-white sm:text-[56px]">
                The seller is paid <span className="italic text-cta">after</span> it arrives.
              </h2>
              <p className="mt-4 max-w-md text-[15px] leading-relaxed text-white/70">
                Schools spend public trust as well as money. So every rupee on this market is held until the goods are on their way, and every seller is KYC-verified before they list a single product.
              </p>
              <ul className="mt-8 space-y-3 text-[14px] text-white/80">
                <li className="flex items-center gap-2.5"><BadgeCheck className="size-4 text-cta" aria-hidden="true" /> Every seller checked: GSTIN, PAN and bank, by two people</li>
                <li className="flex items-center gap-2.5"><FileText className="size-4 text-cta" aria-hidden="true" /> A GST invoice from the seller, with HSN and place of supply</li>
                <li className="flex items-center gap-2.5"><ShieldCheck className="size-4 text-cta" aria-hidden="true" /> Free returns within 10 days on most products</li>
              </ul>
            </Reveal>
            <ol className="grid gap-4 sm:grid-cols-3 lg:gap-5">
              {steps.map((s, i) => (
                <Reveal key={s.title} delay={0.1 * i}>
                  <li className="flex h-full flex-col rounded-3xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur">
                    <span className="flex items-center justify-between">
                      <span className="grid size-11 place-items-center rounded-2xl bg-cta text-cta-foreground">
                        <s.icon className="size-5" aria-hidden="true" />
                      </span>
                      <span className="display text-[40px] leading-none text-white/25">0{i + 1}</span>
                    </span>
                    <span className="mt-8 block text-[17px] font-semibold text-white">{s.title}</span>
                    <span className="mt-2 block text-[14px] leading-relaxed text-white/65">{s.body}</span>
                  </li>
                </Reveal>
              ))}
            </ol>
          </div>
        </div>
      </PageWrap>
    </section>
  );
}

function TopSellers({ feed }: { feed: HomeFeed }) {
  if (feed.topSellers.length === 0) return null;
  return (
    <section aria-labelledby="sellers" className="py-12 sm:py-16">
      <PageWrap>
        <SectionHeading id="sellers" eyebrow="Top sellers" title={<>Workshops with <span className="italic">a name to keep.</span></>} body="The businesses schools rate highest for quality, honest delivery dates and answering the phone." action={<SeeAll href="/sellers">All sellers</SeeAll>} />
        <StaggerGrid as="ul" className="grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
          {feed.topSellers.map((s) => (
            <StaggerItem key={s.slug}>
              <LiftLink href={`/sellers/${s.slug}`} className="group flex h-full flex-col overflow-hidden rounded-card border bg-card shadow-soft hover:shadow-card">
                <span className="relative block aspect-[16/7] overflow-hidden bg-mat">
                  <Image src={s.banner.src} alt="" fill sizes="(min-width: 1024px) 30vw, (min-width: 640px) 50vw, 100vw" quality={70} className="object-cover" />
                </span>
                <span className="relative flex flex-1 flex-col p-5 pt-0">
                  <SellerMark seller={s} className="-mt-6 ring-4 ring-card" />
                  <span className="mt-3 flex items-baseline justify-between gap-3">
                    <span className="text-[17px] font-semibold">{s.name}</span>
                    <Stars rating={s.rating} />
                  </span>
                  <span className="mt-0.5 text-[13px] text-muted-foreground">
                    {s.city}, {s.state}
                  </span>
                  <span className="mt-3 text-[14px] leading-relaxed text-foreground/80">{s.tagline}</span>
                  <span className="mt-auto pt-4 text-[12.5px] text-muted-foreground">{s.ordersServed.toLocaleString('en-IN')} school orders delivered</span>
                </span>
              </LiftLink>
            </StaggerItem>
          ))}
        </StaggerGrid>
      </PageWrap>
    </section>
  );
}

function Parents({ kind }: { kind: BuyerKind | null }) {
  if (kind === 'school') return null;
  const img = EDITORIAL['cat-uniforms']!;
  return (
    <section aria-labelledby="parents" className="py-12 sm:py-16">
      <PageWrap>
        <Reveal>
          <div className="grid items-center gap-8 overflow-hidden rounded-[28px] bg-secondary lg:grid-cols-2">
            <div className="p-6 sm:p-12">
              <Eyebrow className="text-secondary-foreground">For parents</Eyebrow>
              <h2 id="parents" className="display mt-3 text-[38px] leading-[1.02] text-foreground sm:text-[50px]">
                Your school&rsquo;s store, <span className="italic">open all year.</span>
              </h2>
              <p className="mt-4 max-w-md text-[15px] leading-relaxed text-foreground/75">
                Your school chooses what you can buy here: its own uniform, the textbooks for each class, the kit the PE teacher asked for. Pick your child, and only the right sizes and books appear.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Button asChild variant="ink" size="lg">
                  <a href={kind === 'parent' ? '/c/uniforms' : '/sign-in?as=parent'}>
                    {kind === 'parent' ? 'Shop your school store' : 'Sign in as a parent'} <ArrowRight aria-hidden="true" />
                  </a>
                </Button>
              </div>
            </div>
            <div className="relative h-64 sm:h-80 lg:h-full lg:min-h-[420px]">
              <Image src={img.src} alt={img.alt} fill sizes="(min-width: 1024px) 50vw, 100vw" quality={70} className="object-cover" />
            </div>
          </div>
        </Reveal>
      </PageWrap>
    </section>
  );
}

export function HomeView({ feed, kind, schoolName }: { feed: HomeFeed; kind: BuyerKind | null; schoolName: string | null }) {
  return (
    <>
      <Hero feed={feed} kind={kind} schoolName={schoolName} />
      <Mosaic counts={feed.categoryCounts} />
      <Collections feed={feed} />
      <Grid id="best" eyebrow="Best sellers" title={<>What schools <span className="italic">reorder.</span></>} items={feed.bestSellers} href="/search" linkText="Shop everything" />
      <Trust />
      <TopSellers feed={feed} />
      {feed.newArrivals.length ? (
        <section aria-labelledby="new" className="py-12 sm:py-16">
          <PageWrap>
            <SectionHeading id="new" eyebrow="Just in" title={<>New this <span className="italic">month.</span></>} action={<SeeAll href="/search?sort=newest">See what&rsquo;s new</SeeAll>} />
          </PageWrap>
          <Rail items={feed.newArrivals} label="New this month" />
        </section>
      ) : null}
      <Parents kind={kind} />
    </>
  );
}

