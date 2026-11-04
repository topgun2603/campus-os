/**
 * A category, a search or a collection: the facets down the side (a Sheet on
 * a phone), the sort, the active filters as chips, and the grid. Every filter
 * is a link, so the page works before JavaScript and every result has a URL.
 */
import { ChevronLeft, ChevronRight, MapPin, SlidersHorizontal, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Category, ProductPage, ProductQuery } from '../market-api.ts';
import { PRICE_BANDS, RADII, SORTS, activeFilterCount, listingHref } from '../market-api.ts';
import { CATEGORY } from '../labels.ts';
import type { BuyerLocation } from '../geo.ts';
import { SetLocationButton } from '../shops/set-location.tsx';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { StaggerGrid, StaggerItem } from '../ui/motion.tsx';
import { PageWrap, StateView } from '../ui/parts.tsx';
import { ProductCard } from '../ui/product-card.tsx';
import { Sheet } from '../ui/sheet.tsx';
import { SortSelect } from '../ui/sort-select.tsx';

function FacetLink({ href, on, children, count }: { href: string; on: boolean; children: ReactNode; count?: number }) {
  return (
    <a href={href} aria-current={on ? 'true' : undefined} className="group flex items-center gap-3 rounded-lg py-1.5 text-[14px] text-foreground/80 hover:text-foreground">
      <span className={cn('grid size-[18px] flex-none place-items-center rounded-[5px] border', on ? 'border-foreground bg-foreground text-background' : 'border-input bg-card group-hover:border-foreground/50')} aria-hidden="true">
        {on ? (
          <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M2.5 6.2 5 8.5l4.5-5" />
          </svg>
        ) : null}
      </span>
      <span className={cn('min-w-0 flex-1 truncate', on && 'font-medium text-foreground')}>{children}</span>
      {count !== undefined ? <span className="text-[12px] tabular-nums text-muted-foreground">{count}</span> : null}
    </a>
  );
}

function FacetGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="border-t py-5 first:border-t-0 first:pt-0">
      <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-foreground">{title}</p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function Facets({ query, page, showCategory, location }: { query: ProductQuery; page: ProductPage; showCategory: boolean; location: BuyerLocation | null }) {
  return (
    <div>
      <FacetGroup title="Collect from a shop">
        {location ? (
          RADII.map((r) => (
            <FacetLink key={r} href={listingHref(query, { within: query.within === r ? null : r })} on={query.within === r}>
              Within {r} km
            </FacetLink>
          ))
        ) : (
          <div className="pt-1">
            <SetLocationButton label="Set location" variant="outline" />
          </div>
        )}
      </FacetGroup>
      {showCategory && page.facets.category.length > 1 ? (
        <FacetGroup title="Category">
          {page.facets.category.map((f) => (
            <FacetLink key={f.value} href={listingHref(query, { category: query.category === f.value ? null : (f.value as Category) })} on={query.category === f.value} count={f.count}>
              {CATEGORY[f.value as Category]?.label ?? f.value}
            </FacetLink>
          ))}
        </FacetGroup>
      ) : null}
      <FacetGroup title="Price, incl. GST">
        {(Object.keys(PRICE_BANDS) as (keyof typeof PRICE_BANDS)[]).map((k) => (
          <FacetLink key={k} href={listingHref(query, { price: query.price === k ? null : k })} on={query.price === k}>
            {PRICE_BANDS[k].label}
          </FacetLink>
        ))}
      </FacetGroup>
      {page.facets.seller.length > 0 ? (
        <FacetGroup title="Seller">
          {page.facets.seller.map((f) => (
            <FacetLink key={f.value} href={listingHref(query, { seller: query.seller === f.value ? null : f.value })} on={query.seller === f.value} count={f.count}>
              {f.label}
            </FacetLink>
          ))}
        </FacetGroup>
      ) : null}
      <FacetGroup title="Buying">
        <FacetLink href={listingHref(query, { inStock: !query.inStock })} on={query.inStock}>
          In stock now
        </FacetLink>
        <FacetLink href={listingHref(query, { bulk: !query.bulk })} on={query.bulk}>
          Has bulk prices
        </FacetLink>
      </FacetGroup>
    </div>
  );
}

function Chips({ query }: { query: ProductQuery }) {
  const chips: { label: string; href: string }[] = [];
  if (query.q && query.category) chips.push({ label: CATEGORY[query.category].label, href: listingHref(query, { category: null }) });
  if (query.price) chips.push({ label: PRICE_BANDS[query.price].label, href: listingHref(query, { price: null }) });
  if (query.seller) chips.push({ label: `Seller: ${query.seller.replace(/-/g, ' ')}`, href: listingHref(query, { seller: null }) });
  if (query.within) chips.push({ label: `Within ${query.within} km`, href: listingHref(query, { within: null }) });
  if (query.inStock) chips.push({ label: 'In stock now', href: listingHref(query, { inStock: false }) });
  if (query.bulk) chips.push({ label: 'Has bulk prices', href: listingHref(query, { bulk: false }) });
  if (chips.length === 0) return null;
  return (
    <ul className="mb-3 flex flex-wrap items-center gap-2" aria-label="Active filters">
      {chips.map((c) => (
        <li key={c.label}>
          <a href={c.href} className="inline-flex items-center gap-1.5 rounded-full border bg-card py-1.5 pl-3 pr-2 text-[13px] capitalize hover:border-foreground/40" aria-label={`Remove filter: ${c.label}`}>
            {c.label} <X className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </a>
        </li>
      ))}
      <li>
        <a href={listingHref({ ...query, price: null, seller: null, inStock: false, bulk: false, within: null, category: query.q ? null : query.category })} className="px-2 text-[13px] font-medium underline underline-offset-4">
          Clear all
        </a>
      </li>
    </ul>
  );
}

function Pager({ query, page }: { query: ProductQuery; page: ProductPage }) {
  if (page.pages <= 1) return null;
  return (
    <nav className="mt-14 flex items-center justify-center gap-2" aria-label="Pages">
      <Button asChild variant="outline" size="icon" aria-disabled={page.page <= 1}>
        <a href={listingHref(query, { page: Math.max(1, page.page - 1) })} aria-label="Previous page">
          <ChevronLeft aria-hidden="true" />
        </a>
      </Button>
      {Array.from({ length: page.pages }, (_, i) => i + 1).map((n) => (
        <a key={n} href={listingHref(query, { page: n })} aria-current={n === page.page ? 'page' : undefined} className={cn('grid size-11 place-items-center rounded-full text-[14px] font-medium tabular-nums', n === page.page ? 'bg-ink text-white' : 'hover:bg-muted')}>
          {n}
        </a>
      ))}
      <Button asChild variant="outline" size="icon" aria-disabled={page.page >= page.pages}>
        <a href={listingHref(query, { page: Math.min(page.pages, page.page + 1) })} aria-label="Next page">
          <ChevronRight aria-hidden="true" />
        </a>
      </Button>
    </nav>
  );
}

/** The title: a line, so the first row of products sits above the fold. */
export function ListingHead({ query, total, title, blurb }: { query: ProductQuery; total: number | null; title?: string; blurb?: string }) {
  const cat = query.category && !query.q ? CATEGORY[query.category] : null;
  const heading = title ?? (cat ? cat.label : query.q ? `Results for “${query.q}”` : 'All products');
  return (
    <section className="border-b bg-card">
      <PageWrap className="py-3.5">
        <nav aria-label="Breadcrumb" className="text-[12.5px] text-muted-foreground">
          <a href="/" className="hover:text-foreground">
            Home
          </a>
          <span className="mx-1.5" aria-hidden="true">
            /
          </span>
          <span className="text-foreground">{cat ? cat.label : query.q ? 'Search' : (title ?? 'All products')}</span>
        </nav>
        <h1 className="mt-1 text-[22px] font-extrabold leading-tight tracking-[-0.02em] sm:text-[26px]">{heading}</h1>
        <p className="mt-0.5 text-[13.5px] text-muted-foreground">
          {total !== null ? `${total.toLocaleString('en-IN')} ${total === 1 ? 'product' : 'products'}` : ''}
          {total !== null && blurb ? ' · ' : ''}
          {blurb ?? ''}
        </p>
      </PageWrap>
    </section>
  );
}

const GRID = 'grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4';

export function ListingView({ query, page, showCategory, head, plain = false, location = null }: { query: ProductQuery; page: ProductPage; showCategory: boolean; head?: ReactNode; plain?: boolean; location?: BuyerLocation | null }) {
  const n = activeFilterCount(query);
  if (plain) {
    return (
      <>
        {head}
        <PageWrap className="py-4">
          <StaggerGrid as="ul" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {page.items.map((p, i) => (
              <StaggerItem key={p.slug}>
                <ProductCard product={p} priority={i < 4} />
              </StaggerItem>
            ))}
          </StaggerGrid>
        </PageWrap>
      </>
    );
  }
  return (
    <>
      {head ?? <ListingHead query={query} total={page.total} />}
      <PageWrap className="grid gap-5 py-4 lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-6">
        <aside className="hidden lg:block" aria-label="Filters">
          <div className="sticky top-[132px] max-h-[calc(100dvh-148px)] overflow-y-auto rounded-2xl border bg-card p-4">
            <Facets query={query} page={page} showCategory={showCategory} location={location} />
          </div>
        </aside>
        <div>
          <div className="mb-3 flex items-center justify-between gap-3">
            <Sheet
              side="bottom"
              closeLabel="Close filters"
              title="Filters"
              description={`${page.total} products`}
              trigger={
                <Button variant="outline" size="sm" className="lg:hidden">
                  <SlidersHorizontal aria-hidden="true" /> Filters{n ? ` (${n})` : ''}
                </Button>
              }
            >
              <Facets query={query} page={page} showCategory={showCategory} location={location} />
            </Sheet>
            <p className="text-[14px] text-muted-foreground max-lg:hidden">
              Showing <span className="font-medium text-foreground">{page.items.length}</span> of {page.total}
            </p>
            <SortSelect value={query.sort} nearAvailable={location !== null} hrefs={Object.fromEntries(SORTS.map((s) => [s, listingHref(query, { sort: s })]))} />
          </div>
          <Chips query={query} />
          {page.items.length === 0 ? (
            <StateView kind="noResults" compact action={{ href: listingHref({ ...query, price: null, seller: null, inStock: false, bulk: false, within: null }), label: 'Clear the filters' }} />
          ) : (
            <StaggerGrid as="ul" className={GRID}>
              {page.items.map((p, i) => (
                <StaggerItem key={p.slug}>
                  <ProductCard product={p} priority={i < 3} />
                </StaggerItem>
              ))}
            </StaggerGrid>
          )}
          <Pager query={query} page={page} />
        </div>
      </PageWrap>
    </>
  );
}
