/**
 * The front page, in the order a buyer's attention goes: every aisle a tap
 * away, what is on offer, how it can reach them, and then shelves to browse.
 * There is no brand story here. The offer is the page.
 */
import { ArrowRight, BadgeCheck, Banknote, FileText, MapPin, PackageCheck, Printer, RotateCcw, Store } from 'lucide-react';
import Image from 'next/image';
import type { ReactNode } from 'react';
import type { Category, HomeFeed, ProductSummary, ShopCard } from '../market-api.ts';
import type { BuyerKind } from '../auth/session.ts';
import type { BuyerLocation } from '../geo.ts';
import { CATEGORY } from '../labels.ts';
import { EDITORIAL, PHOTOS } from '../fixtures/photos.ts';
import { discountPct, formatINR } from '../cart.ts';
import { Button } from '../ui/button.tsx';
import { PageWrap, SeeAll, ShelfTitle } from '../ui/parts.tsx';
import { ProductCard } from '../ui/product-card.tsx';
import { Rail } from '../ui/rail.tsx';
import { SetLocationButton } from '../shops/set-location.tsx';
import { ShopTile } from '../shops/shop-tile.tsx';
import { cn } from '../lib/cn.ts';

/** Every aisle on one row, photographs first: a thumb finds a picture faster than a word. */
function Aisles({ counts }: { counts: Record<Category, number> }) {
  const aisles = (Object.keys(CATEGORY) as Category[]).filter((k) => counts[k] > 0);
  return (
    <section aria-label="Shop by aisle" className="border-b bg-card">
      <ul className="page-wrap no-scrollbar flex gap-3 overflow-x-auto py-3.5 sm:gap-5">
        <Aisle href="/nearby" label="Near you" icon={<Store className="size-7" strokeWidth={1.6} aria-hidden="true" />} />
        <Aisle href="/print" label="Xerox & print" icon={<Printer className="size-7" strokeWidth={1.6} aria-hidden="true" />} />
        {aisles.map((k) => (
          <Aisle key={k} href={`/c/${k}`} label={CATEGORY[k].short} image={EDITORIAL[CATEGORY[k].cover]!.src} />
        ))}
      </ul>
    </section>
  );
}

function Aisle({ href, label, image, icon }: { href: string; label: string; image?: string; icon?: ReactNode }) {
  return (
    <li className="flex-none">
      <a href={href} className="group flex w-[72px] flex-col items-center gap-1.5 text-center sm:w-[86px]">
        <span className="relative grid size-[60px] place-items-center overflow-hidden rounded-full bg-accent text-primary ring-1 ring-border group-hover:ring-primary sm:size-[70px]">
          {image ? <Image src={image} alt="" fill sizes="70px" quality={70} loading="eager" className="object-cover" /> : icon}
        </span>
        <span className="line-clamp-2 text-[12px] font-medium leading-tight">{label}</span>
      </a>
    </li>
  );
}

function Offers({ feed, kind, schoolName }: { feed: HomeFeed; kind: BuyerKind | null; schoolName: string | null }) {
  const top = Math.max(0, ...feed.deals.map(discountPct));
  const back = EDITORIAL['col-new-year']!;
  const parent = kind === 'parent';
  return (
    <section aria-label="Offers">
      <PageWrap className="grid gap-3 pt-4 sm:gap-4 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <a href={parent ? '/c/uniforms' : '/search?sort=discount'} className="group relative flex min-h-[230px] items-end overflow-hidden rounded-2xl bg-ink sm:min-h-[340px]">
          <Image src={back.src} alt="" fill priority sizes="(min-width: 1024px) 66vw, 100vw" quality={75} className="object-cover" />
          <span className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/45 to-transparent" aria-hidden="true" />
          <span className="relative max-w-xl p-5 sm:p-9">
            <span className="inline-block rounded-md bg-cta px-2 py-1 text-[12px] font-bold text-cta-foreground">{parent && schoolName ? `${schoolName} store` : 'School season'}</span>
            <span className="mt-3 block text-[30px] font-extrabold leading-[1.05] tracking-[-0.02em] text-white sm:text-[46px]">{top > 0 ? `Up to ${top}% off` : 'Everything for school'} uniforms, books and bags</span>
            <span className="mt-2 block text-[15px] text-white/85">{feed.printFromPaise ? 'Cash on delivery to your home, or paid online and ready at a shop near you.' : 'From verified sellers, delivered to you, with a GST invoice from the seller.'}</span>
            <span className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-white px-5 text-[14px] font-bold text-foreground">
              Shop the offers <ArrowRight className="size-4" aria-hidden="true" />
            </span>
          </span>
        </a>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-1">
          <a href="/print" className="group relative flex min-h-[165px] items-end overflow-hidden rounded-2xl bg-ink">
            <Image src="/demo/xerox-stand.jpg" alt="" fill sizes="(min-width: 1024px) 30vw, 50vw" quality={70} className="object-cover" />
            <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" aria-hidden="true" />
            <span className="relative p-3.5 sm:p-5">
              <span className="block text-[19px] font-extrabold leading-tight text-white sm:text-[24px]">{feed.printFromPaise ? <>Xerox from {formatINR(feed.printFromPaise)} a page</> : 'Xerox and print'}</span>
              <span className="mt-1 block text-[12.5px] text-white/85 sm:text-[14px]">{feed.printFromPaise ? 'Upload it, collect it from the nearest shop' : 'Coming as local shops join'}</span>
            </span>
          </a>
          <a href="/nearby" className="flex min-h-[165px] flex-col justify-end rounded-2xl bg-primary p-3.5 text-primary-foreground sm:p-5">
            <MapPin className="mb-auto size-7" aria-hidden="true" />
            <span className="block text-[19px] font-extrabold leading-tight sm:text-[24px]">{feed.printFromPaise ? 'Shops near you, in km' : 'Our sellers'}</span>
            <span className="mt-1 block text-[12.5px] text-white/85 sm:text-[14px]">{feed.printFromPaise ? 'Order now, collect on your way home' : 'Every one checked before they can sell'}</span>
          </a>
        </div>
      </PageWrap>
    </section>
  );
}

function Promises({ shops }: { shops: boolean }) {
  const items = shops
    ? [
        { icon: Banknote, title: 'Cash on delivery', body: 'From every seller' },
        { icon: Store, title: 'Collect from the shop', body: 'No delivery charge' },
        { icon: BadgeCheck, title: 'Verified sellers', body: 'GST and bank checked' },
        { icon: RotateCcw, title: 'Easy returns', body: 'Most items, 10 days' },
      ]
    : [
        { icon: BadgeCheck, title: 'Verified sellers', body: 'GST and bank checked' },
        { icon: Store, title: 'Direct from the seller', body: 'A GST invoice with every order' },
      ];
  return (
    <PageWrap className="pt-3 sm:pt-4">
      <ul className={cn('grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border', shops && 'lg:grid-cols-4')}>
        {items.map((i) => (
          <li key={i.title} className="flex items-center gap-2.5 bg-card p-3 sm:px-4">
            <i.icon className="size-6 flex-none text-primary" aria-hidden="true" strokeWidth={1.7} />
            <span className="min-w-0 leading-tight">
              <span className="block text-[13px] font-semibold">{i.title}</span>
              <span className="block text-[12px] text-muted-foreground">{i.body}</span>
            </span>
          </li>
        ))}
      </ul>
    </PageWrap>
  );
}

function NearYou({ shops, location, now }: { shops: ShopCard[]; location: BuyerLocation | null; now: number }) {
  if (!location) {
    return (
      <PageWrap className="pt-6">
        <div className="flex flex-col gap-4 rounded-2xl border bg-accent p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-start gap-3.5">
            <span className="grid size-11 flex-none place-items-center rounded-full bg-primary text-primary-foreground">
              <MapPin className="size-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-[18px] font-bold tracking-[-0.01em]">Which shops are near you?</h2>
              <p className="mt-0.5 text-[14px] text-foreground/75">Set your location to see xerox and school shops in km, and what you can collect today.</p>
            </div>
          </div>
          <SetLocationButton />
        </div>
      </PageWrap>
    );
  }
  return (
    <section aria-labelledby="near" className="pt-7">
      <PageWrap>
        <ShelfTitle id="near" title={`Shops near ${location.label.split(',')[0]}`} action={<SeeAll href="/nearby">See all on the map</SeeAll>} />
        {shops.length === 0 ? (
          <p role="status" className="rounded-2xl border bg-card p-5 text-[14px] text-muted-foreground">
            No shops have joined near you yet. Everything below still delivers to your door.
          </p>
        ) : (
          <ul className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
            {shops.map((s, i) => (
              <li key={s.slug} className="w-[250px] flex-none snap-start lg:w-[calc((100%-3*0.75rem)/4)]">
                <ShopTile shop={s} now={now} priority={i < 2} />
              </li>
            ))}
          </ul>
        )}
      </PageWrap>
    </section>
  );
}

function Shelf({ id, title, items, href, linkText }: { id: string; title: string; items: ProductSummary[]; href: string; linkText: string }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={id} className="pt-7">
      <PageWrap>
        <ShelfTitle id={id} title={title} action={<SeeAll href={href}>{linkText}</SeeAll>} />
      </PageWrap>
      <Rail items={items} label={title} />
    </section>
  );
}

function ForSchools({ kind }: { kind: BuyerKind | null }) {
  if (kind === 'parent' || kind === 'shopper') return null;
  const img = PHOTOS['classroom-desk']?.[0] ?? EDITORIAL['cat-furniture']!;
  return (
    <PageWrap className="pt-8">
      <section aria-labelledby="schools" className="grid overflow-hidden rounded-2xl border bg-card md:grid-cols-[1.2fr_1fr]">
        <div className="p-5 sm:p-8">
          <h2 id="schools" className="text-[24px] font-extrabold leading-tight tracking-[-0.02em] sm:text-[30px]">
            Buying for a school?
          </h2>
          <ul className="mt-4 space-y-2.5 text-[14.5px]">
            <li className="flex gap-2.5">
              <PackageCheck className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> Bulk prices that drop as your quantity grows
            </li>
            <li className="flex gap-2.5">
              <FileText className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> Your PO number and GSTIN on every invoice
            </li>
            <li className="flex gap-2.5">
              <BadgeCheck className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> Pay online into escrow: the seller is paid once it ships
            </li>
          </ul>
          <div className="mt-5 flex flex-wrap gap-2.5">
            <Button asChild>
              <a href="/search?bulk=1">See bulk prices</a>
            </Button>
            {kind ? null : (
              <Button asChild variant="outline">
                <a href="/sign-in?as=school">School sign in</a>
              </Button>
            )}
          </div>
        </div>
        <div className="relative min-h-[180px]">
          <Image src={img.src} alt={img.alt} fill sizes="(min-width: 768px) 45vw, 100vw" quality={70} className="object-cover" />
        </div>
      </section>
    </PageWrap>
  );
}

export function HomeView({ feed, kind, schoolName, location, now }: { feed: HomeFeed; kind: BuyerKind | null; schoolName: string | null; location: BuyerLocation | null; now: number }) {
  return (
    <>
      <Aisles counts={feed.categoryCounts} />
      <Offers feed={feed} kind={kind} schoolName={schoolName} />
      <Promises shops={feed.printFromPaise > 0} />
      <NearYou shops={feed.nearbyShops} location={location} now={now} />
      <Shelf id="deals" title="Today's biggest savings" items={feed.deals} href="/search?sort=discount" linkText="See all offers" />
      <Shelf id="budget" title="Everyday things under ₹500" items={feed.underBudget} href="/search?price=under-500" linkText="See all" />
      {feed.rails.map((r) => (
        <Shelf key={r.category} id={`rail-${r.category}`} title={CATEGORY[r.category].label} items={r.items} href={`/c/${r.category}`} linkText="See all" />
      ))}
      <ForSchools kind={kind} />
      <Shelf id="best" title="Best sellers" items={feed.bestSellers} href="/search" linkText="Shop everything" />
      <Shelf id="new" title="New this month" items={feed.newArrivals} href="/search?sort=newest" linkText="See what's new" />
    </>
  );
}
