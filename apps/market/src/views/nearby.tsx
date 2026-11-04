/**
 * Shops near the buyer: the filters, the list with distances, and the map. Every
 * filter is a link, so a result has a URL and works before JavaScript arrives.
 */
import { ChevronLeft, ChevronRight, MapPin, Search } from 'lucide-react';
import type { ReactNode } from 'react';
import type { SellerKind, ShopPage, ShopQuery } from '../market-api.ts';
import { RADII, shopsHref } from '../market-api.ts';
import type { BuyerLocation } from '../geo.ts';
import { SELLER_KIND } from '../labels.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { PageWrap, StateView } from '../ui/parts.tsx';
import { SetLocationButton } from '../shops/set-location.tsx';
import { ShopMap } from '../shops/shop-map.tsx';
import { ShopTile } from '../shops/shop-tile.tsx';

function Chip({ href, on, children }: { href: string; on: boolean; children: ReactNode }) {
  return (
    <a href={href} aria-current={on ? 'true' : undefined} className={cn('inline-flex h-9 flex-none items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium', on ? 'border-foreground bg-foreground text-background' : 'bg-card hover:border-foreground/40')}>
      {children}
    </a>
  );
}

export function NearbyView({ query, page, location, now }: { query: ShopQuery; page: ShopPage; location: BuyerLocation | null; now: number }) {
  return (
    <PageWrap className="py-5 sm:py-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-extrabold leading-tight tracking-[-0.02em] sm:text-[32px]">{location ? `Shops near ${location.label.split(',')[0]}` : 'Shops and sellers'}</h1>
          <p className="mt-1 text-[14px] text-muted-foreground">
            {page.total} {page.total === 1 ? 'shop' : 'shops'}
            {location ? ', nearest first. Distances are in a straight line.' : '. Set your location to see how far each one is.'}
          </p>
        </div>
        {location ? null : <SetLocationButton />}
      </div>

      <form action="/nearby" method="get" role="search" className="relative mt-4 max-w-md">
        <label htmlFor="shop-q" className="sr-only">
          Search shops by name or area
        </label>
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input id="shop-q" name="q" type="search" defaultValue={query.q} maxLength={60} placeholder="Search shops by name or area" className="h-11 w-full rounded-xl border border-input bg-card pl-11 pr-4 text-[15px] outline-none placeholder:text-muted-foreground focus-visible:border-foreground/40 focus-visible:ring-[3px] focus-visible:ring-ring/15" />
        {query.kind ? <input type="hidden" name="type" value={query.kind} /> : null}
        {query.within ? <input type="hidden" name="within" value={query.within} /> : null}
        {query.open ? <input type="hidden" name="open" value="1" /> : null}
      </form>

      <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Filter by type of shop">
        <Chip href={shopsHref(query, { kind: null })} on={!query.kind}>
          All
        </Chip>
        {page.kinds.map((k) => (
          <Chip key={k.value} href={shopsHref(query, { kind: query.kind === k.value ? null : (k.value as SellerKind) })} on={query.kind === k.value}>
            {SELLER_KIND[k.value as SellerKind].plural} <span className="tabular-nums opacity-70">{k.count}</span>
          </Chip>
        ))}
      </div>
      <div className="no-scrollbar -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Filter by distance and hours">
        {location
          ? RADII.map((r) => (
              <Chip key={r} href={shopsHref(query, { within: query.within === r ? null : r })} on={query.within === r}>
                <MapPin className="size-3.5" aria-hidden="true" /> Within {r} km
              </Chip>
            ))
          : null}
        <Chip href={shopsHref(query, { open: !query.open })} on={query.open}>
          Open now
        </Chip>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-6">
        <div className="lg:sticky lg:top-[132px] lg:order-2 lg:self-start">
          <ShopMap shops={page.pins} location={location} className="h-[280px] sm:h-[360px] lg:h-[calc(100dvh-160px)]" />
        </div>
        <div className="lg:order-1">
          {page.items.length === 0 ? (
            <StateView
              kind="empty"
              compact
              title="No shops match that"
              body={query.within ? 'Try a wider distance. New shops are joining every week.' : 'Try another type of shop, or clear the filters.'}
              action={{ href: query.within && query.within < 25 ? shopsHref(query, { within: 25 }) : '/nearby', label: query.within && query.within < 25 ? 'Widen to 25 km' : 'Clear the filters' }}
            />
          ) : (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {page.items.map((s, i) => (
                <li key={s.slug}>
                  <ShopTile shop={s} now={now} priority={i < 2} />
                </li>
              ))}
            </ul>
          )}
          {page.pages > 1 ? (
            <nav className="mt-6 flex items-center justify-center gap-3" aria-label="Pages">
              <Button asChild variant="outline" size="icon" aria-disabled={page.page <= 1}>
                <a href={shopsHref(query, { page: Math.max(1, page.page - 1) })} aria-label="Previous page">
                  <ChevronLeft aria-hidden="true" />
                </a>
              </Button>
              <span className="text-[14px] tabular-nums text-muted-foreground">
                Page {page.page} of {page.pages}
              </span>
              <Button asChild variant="outline" size="icon" aria-disabled={page.page >= page.pages}>
                <a href={shopsHref(query, { page: Math.min(page.pages, page.page + 1) })} aria-label="Next page">
                  <ChevronRight aria-hidden="true" />
                </a>
              </Button>
            </nav>
          ) : null}
        </div>
      </div>
    </PageWrap>
  );
}
