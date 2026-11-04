/**
 * A shop as a buyer judges one from the pavement: how far, is it open, what
 * kind of shop, and that it delivers for cash and hands things over the counter.
 */
import { Banknote, Navigation, Printer, Store, Truck } from 'lucide-react';
import Image from 'next/image';
import type { ShopCard } from '../market-api.ts';
import { directionsUrl, formatKm, hoursText, isOpen } from '../geo.ts';
import { SELLER_KIND } from '../labels.ts';
import { formatINR } from '../cart.ts';
import { cn } from '../lib/cn.ts';
import { RatingPill } from '../ui/rating-pill.tsx';

export function OpenBadge({ shop, now, className }: { shop: Pick<ShopCard, 'hours'>; now: number; className?: string }) {
  const open = isOpen(shop.hours, now);
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[12.5px] font-medium', open ? 'text-success' : 'text-muted-foreground', className)}>
      <span className={cn('size-1.5 rounded-full', open ? 'bg-success' : 'bg-foreground/30')} aria-hidden="true" />
      {hoursText(shop.hours, now)}
    </span>
  );
}

export function ServiceChips({ shop, className }: { shop: Pick<ShopCard, 'services' | 'print'>; className?: string }) {
  const chip = 'inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11.5px] font-medium';
  return (
    <ul className={cn('flex flex-wrap gap-1', className)} aria-label="Services">
      {shop.services.cod ? (
        <li className={chip}>
          <Banknote className="size-3" aria-hidden="true" /> Cash on delivery
        </li>
      ) : null}
      {shop.services.pickup ? (
        <li className={chip}>
          <Store className="size-3" aria-hidden="true" /> Collect
        </li>
      ) : null}
      {shop.services.delivery ? (
        <li className={chip}>
          <Truck className="size-3" aria-hidden="true" /> Delivery
        </li>
      ) : null}
      {shop.print ? (
        <li className={chip}>
          <Printer className="size-3" aria-hidden="true" /> Print
        </li>
      ) : null}
    </ul>
  );
}

export function ShopTile({ shop: s, now, priority = false }: { shop: ShopCard; now: number; priority?: boolean }) {
  return (
    <article className="relative flex h-full flex-col overflow-hidden rounded-2xl border bg-card hover:shadow-card">
      <div className="relative h-[110px] bg-mat">
        <Image src={s.banner.src} alt="" fill sizes="(min-width: 1024px) 25vw, 250px" quality={70} priority={priority} className="object-cover" />
        {s.km !== null ? <span className="absolute left-2 top-2 rounded-md bg-ink px-2 py-0.5 text-[12.5px] font-bold tabular-nums text-white">{formatKm(s.km)}</span> : null}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <p className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-primary">{SELLER_KIND[s.kind].label}</p>
        <h3 className="line-clamp-1 text-[14.5px] font-semibold leading-tight">
          <a href={`/sellers/${s.slug}`} className="outline-none after:absolute after:inset-0 after:content-[''] hover:text-primary focus-visible:after:rounded-2xl focus-visible:after:ring-[3px] focus-visible:after:ring-ring/40">
            {s.name}
          </a>
        </h3>
        <p className="line-clamp-1 text-[12.5px] text-muted-foreground">
          {s.area}, {s.city}
        </p>
        <div className="flex items-center justify-between gap-2">
          <RatingPill rating={s.rating} count={s.reviews} />
        </div>
        <OpenBadge shop={s} now={now} />
        {s.print ? <p className="text-[12.5px] font-medium">Xerox {formatINR(s.print.bwPaise)} a page</p> : null}
        <ServiceChips shop={s} className="mt-auto pt-1" />
        <a href={directionsUrl(s)} target="_blank" rel="noreferrer" className="relative z-10 mt-1 inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-input text-[12.5px] font-semibold hover:border-foreground/40">
          <Navigation className="size-3.5" aria-hidden="true" /> Directions
        </a>
      </div>
    </article>
  );
}
