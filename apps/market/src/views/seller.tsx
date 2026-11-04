/**
 * A shop's page: where it is and how far, whether it is open, how to get there,
 * what it charges to print if it prints, and everything it keeps.
 */
import { ArrowRight, MapPin, Navigation, Printer } from 'lucide-react';
import Image from 'next/image';
import type { Seller } from '../market-api.ts';
import { formatINR } from '../cart.ts';
import { directionsUrl, formatKm, haversineKm, hoursRange, type BuyerLocation } from '../geo.ts';
import { BINDING_LABEL } from '../print.ts';
import { CATEGORY, SELLER_KIND } from '../labels.ts';
import { Button } from '../ui/button.tsx';
import { StaggerGrid, StaggerItem } from '../ui/motion.tsx';
import { PageWrap, SellerMark, ShelfTitle, StateView, Verified } from '../ui/parts.tsx';
import { ProductCard } from '../ui/product-card.tsx';
import { RatingPill } from '../ui/rating-pill.tsx';
import { OpenBadge, ServiceChips } from '../shops/shop-tile.tsx';

export function SellerView({ seller: s, location, now }: { seller: Seller; location: BuyerLocation | null; now: number }) {
  const km = location ? haversineKm(location, s) : null;
  const facts = [
    [s.ordersServed, s.ordersServed.toLocaleString('en-IN'), 'orders served'],
    [s.onTimePct, `${s.onTimePct}%`, 'ready on time'],
    [s.responseHours, `${s.responseHours} h`, 'typical reply'],
    [s.since, String(s.since), 'in business since'],
  ]
    // 0 is "not known yet": a new seller's page says nothing rather than a zero.
    .filter(([known]) => known)
    .map(([, value, label]) => [value, label] as const);
  return (
    <>
      <section className="border-b bg-card">
        <div className="relative h-[120px] overflow-hidden bg-mat sm:h-[180px]">
          <Image src={s.banner.src} alt={s.banner.alt} fill priority sizes="100vw" quality={75} className="object-cover" />
        </div>
        <PageWrap className="py-4 sm:py-5">
          <div className="flex flex-wrap items-start gap-4">
            <SellerMark seller={s} size="lg" className="relative z-10 -mt-10 ring-4 ring-card sm:-mt-12" />
            <div className="min-w-0 flex-1 basis-64">
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-primary">{SELLER_KIND[s.kind].label}</p>
              <h1 className="text-[24px] font-extrabold leading-tight tracking-[-0.02em] sm:text-[30px]">{s.name}</h1>
              <p className="mt-1 flex items-start gap-1.5 text-[14px] text-muted-foreground">
                <MapPin className="mt-0.5 size-4 flex-none" aria-hidden="true" />
                <span>
                  {km !== null ? <span className="font-semibold text-foreground">{formatKm(km)} away · </span> : null}
                  {s.pin ? `${s.address}, ${s.pin}` : s.state || 'India'}
                </span>
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <RatingPill rating={s.rating} count={s.reviews} />
                {s.pin ? (
                  <>
                    <OpenBadge shop={s} now={now} />
                    <span className="text-[12.5px] text-muted-foreground">{hoursRange(s.hours)}</span>
                  </>
                ) : null}
                <Verified />
              </div>
              <ServiceChips shop={s} className="mt-2.5" />
            </div>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <Button asChild className="max-sm:flex-1">
                <a href={directionsUrl(s)} target="_blank" rel="noreferrer">
                  <Navigation aria-hidden="true" /> Directions
                </a>
              </Button>
              {s.print ? (
                <Button asChild variant="outline" className="max-sm:flex-1">
                  <a href="/print">
                    <Printer aria-hidden="true" /> Print here
                  </a>
                </Button>
              ) : null}
            </div>
          </div>
        </PageWrap>
      </section>

      {s.print ? (
        <PageWrap className="pt-5">
          <section aria-labelledby="rates" className="rounded-2xl border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="rates" className="text-[17px] font-bold">
                Xerox and print rates
              </h2>
              <p className="text-[13px] text-muted-foreground">A4, per page, incl. GST · ready in about {s.print.readyMinutes} minutes</p>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {(
                [
                  ['Black & white', s.print.bwPaise],
                  ['B&W, both sides', s.print.bwDoublePaise],
                  ['Colour', s.print.colourPaise],
                  [BINDING_LABEL.staple, s.print.staplePaise],
                  [`${BINDING_LABEL.spiral} binding`, s.print.spiralPaise],
                  [`${BINDING_LABEL.soft} binding`, s.print.softPaise],
                ] as const
              ).map(([label, paise]) => (
                <div key={label} className="rounded-xl bg-muted p-3">
                  <dt className="text-[12.5px] text-muted-foreground">{label}</dt>
                  <dd className="mt-0.5 text-[17px] font-bold tabular-nums">{formatINR(paise)}</dd>
                </div>
              ))}
            </dl>
            <Button asChild className="mt-4">
              <a href="/print">
                Send a file to print <ArrowRight aria-hidden="true" />
              </a>
            </Button>
          </section>
        </PageWrap>
      ) : null}

      <PageWrap className="pt-6">
        <ShelfTitle title={s.products.length ? `${s.products.length} ${s.products.length === 1 ? 'product' : 'products'} from this ${s.kind === 'maker' ? 'seller' : 'shop'}` : 'Products'} />
        {s.products.length === 0 ? (
          <StateView kind="empty" compact title={s.print ? 'This shop prints rather than stocks' : 'Nothing listed for you yet'} body={s.print ? 'Send it a file to print and collect it when it is ready.' : 'This seller has no products in your store yet.'} />
        ) : (
          <StaggerGrid as="ul" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {s.products.map((p, i) => (
              <StaggerItem key={p.slug}>
                <ProductCard product={p} showSeller={false} priority={i < 4} sellerSlug={s.kind === 'maker' ? undefined : s.slug} />
              </StaggerItem>
            ))}
          </StaggerGrid>
        )}
      </PageWrap>
      <PageWrap className="pt-8">
        <section aria-label={`About ${s.name}`} className="grid gap-6 rounded-2xl border bg-card p-4 sm:p-5 lg:grid-cols-[1.4fr_1fr]">
          <div>
            <h2 className="text-[17px] font-bold">About this {s.kind === 'maker' ? 'seller' : 'shop'}</h2>
            <p className="mt-1 text-[14px] font-medium">{s.tagline}</p>
            <div className="mt-2 space-y-2 text-[14px] leading-relaxed text-foreground/80">
              {s.about.map((para) => (
                <p key={para.slice(0, 20)}>{para}</p>
              ))}
            </div>
            <p className="mt-2 text-[13px] text-muted-foreground">Sells: {s.categories.map((c) => CATEGORY[c].label).join(', ')}</p>
          </div>
          <dl className="grid grid-cols-2 gap-3 self-start">
            {facts.map(([v, l]) => (
              <div key={l} className="rounded-xl bg-muted p-3">
                <dt className="text-[12px] text-muted-foreground">{l}</dt>
                <dd className="text-[18px] font-bold tabular-nums">{v}</dd>
              </div>
            ))}
            <div className="col-span-2 text-[12px] text-muted-foreground">
              <dt className="sr-only">Legal name and GSTIN</dt>
              <dd>
                {s.legalName} · GSTIN {s.gstinMasked}
              </dd>
            </div>
          </dl>
        </section>
      </PageWrap>
    </>
  );
}
