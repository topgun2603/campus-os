/**
 * The storefront's building blocks, on shadcn/ui primitives and Tailwind
 * (ADR-0023). Server components: plain markup, so a page is complete HTML
 * before any JavaScript arrives. Motion comes from the client wrappers in
 * ./motion.
 */
import { ArrowRight, BadgeCheck, Lock, PackageOpen, SearchX, Star, TriangleAlert, WifiOff, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { SellerRef, StockState } from '../market-api.ts';
import { formatINR, withGst } from '../cart.ts';
import { cn } from '../lib/cn.ts';
import { Button } from './button.tsx';
import { Skeleton } from './skeleton.tsx';

/** The mark: a folded paper bag with a teal seal - a parcel, packed with care. */
export function Logo({ name, onDark = false, compact = false }: { name: string; onDark?: boolean; compact?: boolean }) {
  const [first, ...rest] = name.split(' ');
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true" className="flex-none">
        <rect width="32" height="32" rx="9" fill={onDark ? '#FFFFFF' : 'var(--ink)'} />
        <path d="M9 12.5h14l-1.2 11.2a1.6 1.6 0 0 1-1.6 1.4h-8.4a1.6 1.6 0 0 1-1.6-1.4Z" fill="none" stroke={onDark ? 'var(--ink)' : '#FFFFFF'} strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M12.5 12.5V11a3.5 3.5 0 0 1 7 0v1.5" fill="none" stroke={onDark ? 'var(--ink)' : '#FFFFFF'} strokeWidth="1.7" strokeLinecap="round" />
        <circle cx="16" cy="18.6" r="2.4" fill="var(--primary)" />
      </svg>
      <span className={cn('whitespace-nowrap text-[19px] font-extrabold leading-none tracking-[-0.03em]', onDark ? 'text-white' : 'text-foreground', compact && 'max-[340px]:hidden')}>
        {first}
        {rest.length ? <span className={cn('ml-1', onDark ? 'text-cta' : 'text-primary')}>{rest.join(' ')}</span> : null}
      </span>
    </span>
  );
}

export function PageWrap({ children, className }: { children: ReactNode; className?: string | undefined }) {
  return <div className={cn('page-wrap', className)}>{children}</div>;
}

// ------------------------------------------------------------------ price

/**
 * A price as a buyer pays it: with GST, large; the taxable price beneath for a
 * school's books. `from` when bulk tiers go lower.
 */
export function Price({
  pricePaise,
  gstRateBp,
  mrpPaise,
  size = 'md',
  from = false,
  showTaxable = false,
  className,
}: {
  pricePaise: number;
  gstRateBp: number;
  mrpPaise?: number | null;
  size?: 'sm' | 'md' | 'lg';
  from?: boolean;
  showTaxable?: boolean;
  className?: string | undefined;
}) {
  const incl = withGst(pricePaise, gstRateBp);
  const mrp = mrpPaise ? withGst(mrpPaise, gstRateBp) : null;
  const off = mrp && mrp > incl ? Math.round(((mrp - incl) / mrp) * 100) : 0;
  return (
    <div className={cn('flex flex-col', className)}>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        {from ? <span className="text-[12px] font-medium text-muted-foreground">from</span> : null}
        <span className={cn('font-semibold tabular-nums tracking-[-0.02em] text-foreground', size === 'lg' ? 'text-[34px] leading-none sm:text-[40px]' : size === 'md' ? 'text-[17px]' : 'text-[15px]')}>
          {formatINR(incl)}
        </span>
        {mrp && off > 0 ? (
          <>
            <span className={cn('tabular-nums text-muted-foreground line-through', size === 'lg' ? 'text-base' : 'text-[13px]')}>{formatINR(mrp)}</span>
            <span className={cn('font-semibold text-primary', size === 'lg' ? 'text-base' : 'text-[12px]')}>{off}% off</span>
          </>
        ) : null}
      </p>
      {showTaxable ? (
        <p className="mt-1 text-[12px] tabular-nums text-muted-foreground">
          {formatINR(pricePaise)} + {gstRateBp / 100}% GST
        </p>
      ) : null}
    </div>
  );
}

export function Stars({ rating, count, className, size = 'sm' }: { rating: number; count?: number; className?: string | undefined; size?: 'sm' | 'md' }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <span className="inline-flex items-center gap-0.5" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => {
          const fill = Math.max(0, Math.min(1, rating - i));
          return (
            <span key={i} className={cn('relative inline-block', size === 'md' ? 'size-4' : 'size-3')}>
              <Star className="absolute inset-0 size-full text-foreground/15" fill="currentColor" strokeWidth={0} />
              <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
                <Star className={cn('text-foreground', size === 'md' ? 'size-4' : 'size-3')} fill="currentColor" strokeWidth={0} />
              </span>
            </span>
          );
        })}
      </span>
      <span className={cn('tabular-nums text-muted-foreground', size === 'md' ? 'text-sm' : 'text-[12px]')}>
        <span className="sr-only">Rated </span>
        <span className="font-semibold text-foreground">{rating.toFixed(1)}</span>
        {count !== undefined ? <span> ({count.toLocaleString('en-IN')})</span> : null}
        <span className="sr-only"> out of 5</span>
      </span>
    </span>
  );
}

const STOCK: Record<StockState, { label: string; dot: string }> = {
  in_stock: { label: 'In stock', dot: 'bg-success' },
  low: { label: 'Only a few left', dot: 'bg-cta' },
  out: { label: 'Out of stock', dot: 'bg-foreground/30' },
};

export function StockPill({ stock, count, className }: { stock: StockState; count?: number; className?: string | undefined }) {
  const s = STOCK[stock];
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[13px] font-medium text-foreground/80', className)}>
      <span className={cn('size-2 rounded-full', s.dot)} aria-hidden="true" />
      {stock === 'low' && count !== undefined && count > 0 ? `Only ${count} left` : s.label}
    </span>
  );
}

// ----------------------------------------------------------------- seller

export function SellerMark({ seller, size = 'md', className }: { seller: Pick<SellerRef, 'initials' | 'palette'>; size?: 'sm' | 'md' | 'lg'; className?: string | undefined }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-grid flex-none place-items-center font-semibold tracking-wide text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.2)]',
        `cover-${seller.palette % 6}`,
        size === 'sm' ? 'size-8 rounded-[10px] text-[11px]' : size === 'md' ? 'size-11 rounded-[13px] text-[14px]' : 'size-16 rounded-[18px] text-xl sm:size-20 sm:text-2xl',
        className,
      )}
    >
      {seller.initials}
    </span>
  );
}

export function Verified({ className }: { className?: string | undefined }) {
  return (
    <span className={cn('inline-flex items-center gap-1 text-[12px] font-medium text-secondary-foreground', className)} title="KYC verified by the platform">
      <BadgeCheck className="size-3.5" aria-hidden="true" /> Verified seller
    </span>
  );
}

// --------------------------------------------------------------- headings

export function Eyebrow({ children, className, onDark = false }: { children: ReactNode; className?: string | undefined; onDark?: boolean }) {
  return <p className={cn('text-[12px] font-semibold uppercase tracking-[0.16em]', onDark ? 'text-white/60' : 'text-primary', className)}>{children}</p>;
}

export function SectionHeading({ eyebrow, title, body, action, id }: { eyebrow?: string; title: ReactNode; body?: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-4 sm:mb-10">
      <div className="max-w-2xl">
        {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
        <h2 id={id} className="display mt-2.5 text-[36px] leading-[1.02] text-foreground sm:text-[52px]">
          {title}
        </h2>
        {body ? <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-muted-foreground sm:text-base">{body}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** A shelf's title: plain and bold, because the shelf is what matters. */
export function ShelfTitle({ title, action, id }: { title: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-4">
      <h2 id={id} className="text-[19px] font-extrabold leading-tight tracking-[-0.02em] sm:text-[22px]">
        {title}
      </h2>
      {action}
    </div>
  );
}

export function SeeAll({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="inline-flex flex-none items-center gap-1 text-[13.5px] font-semibold text-primary hover:underline hover:underline-offset-4">
      {children} <ArrowRight className="size-3.5" aria-hidden="true" />
    </a>
  );
}

// ------------------------------------------------------------------ states

export type StateKind = 'empty' | 'noResults' | 'notFound' | 'error' | 'offline' | 'noPermission' | 'busy' | 'notInStore';

const STATE: Record<StateKind, { icon: LucideIcon; title: string; body: string; tone: 'calm' | 'warn' }> = {
  empty: { icon: PackageOpen, title: 'Nothing here yet', body: 'Sellers add new products every week. Check back soon, or browse another category.', tone: 'calm' },
  noResults: { icon: SearchX, title: 'Nothing matches those filters', body: 'Try a wider price band or another seller. Every filter you remove widens the search.', tone: 'calm' },
  notFound: { icon: SearchX, title: 'That page has moved on', body: 'The product may have been withdrawn by its seller. There is plenty more in the market.', tone: 'calm' },
  error: { icon: TriangleAlert, title: 'We could not load this', body: 'Something went wrong on our side, not yours. Try again in a moment.', tone: 'warn' },
  busy: { icon: TriangleAlert, title: 'A lot of people are shopping right now', body: 'Give it a few seconds and try again.', tone: 'warn' },
  offline: { icon: WifiOff, title: 'You are offline', body: 'Check your connection. Your basket is saved on this device and will be here when you are back.', tone: 'warn' },
  noPermission: { icon: Lock, title: 'Sign in to see this', body: 'Your orders are private to you. Sign in to see them.', tone: 'calm' },
  notInStore: { icon: Lock, title: 'Not in your school’s store', body: 'Your school chooses what parents can buy. This item is sold to schools only.', tone: 'calm' },
};

/** One of the five states (and their cousins), drawn the same way on every screen. */
export function StateView({ kind, action, title, body, compact = false }: { kind: StateKind; action?: { href: string; label: string } | ReactNode; title?: string | undefined; body?: string | undefined; compact?: boolean }) {
  const s = STATE[kind];
  const Icon = s.icon;
  return (
    <section role={kind === 'error' || kind === 'offline' ? 'alert' : 'status'} data-state={kind} className={cn('mx-auto flex max-w-lg flex-col items-center text-center', compact ? 'py-10' : 'py-16 sm:py-24')}>
      <span className={cn('grid size-20 place-items-center rounded-full border', s.tone === 'warn' ? 'border-cta/40 bg-highlight text-highlight-foreground' : 'bg-card text-foreground shadow-soft')}>
        <Icon className="size-8" aria-hidden="true" strokeWidth={1.5} />
      </span>
      <h2 className="mt-5 text-[24px] font-extrabold leading-tight tracking-[-0.02em] text-foreground">{title ?? s.title}</h2>
      <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{body ?? s.body}</p>
      {action ? (
        <div className="mt-7">
          {typeof action === 'object' && action !== null && 'href' in action && 'label' in action ? (
            <Button asChild variant={kind === 'noPermission' ? 'default' : 'outline'} size="lg">
              <a href={(action as { href: string }).href}>
                {(action as { label: string }).label} <ArrowRight aria-hidden="true" />
              </a>
            </Button>
          ) : (
            (action as ReactNode)
          )}
        </div>
      ) : null}
    </section>
  );
}

export const stateForReason = (reason: 'unreachable' | 'busy' | 'server' | 'invalid'): StateKind => (reason === 'busy' ? 'busy' : 'error');

/**
 * The fixture is in use: a small, honest pill. It sits in the top strip, in
 * the page's own flow, so it can never cover a product or a button.
 */
export function DemoBadge() {
  return (
    <span
      className="inline-flex flex-none items-center gap-1.5 rounded-full border border-white/20 px-2.5 py-0.5 text-[11px] font-semibold text-white"
      title="Sample sellers, products and buyers until the catalogue API is live (S4-MKT-05)."
    >
      <span className="size-1.5 rounded-full bg-cta" aria-hidden="true" />
      Demo data
    </span>
  );
}

// --------------------------------------------------------------- skeletons

export function ProductCardSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="overflow-hidden rounded-2xl border bg-card">
        <Skeleton className="aspect-square w-full rounded-none" />
        <div className="space-y-2 p-3">
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="mt-2 h-9 w-full rounded-lg" />
        </div>
      </div>
    </div>
  );
}

export function GridSkeleton({ count = 8, className }: { count?: number; className?: string | undefined }) {
  return (
    <div className={cn('grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5', className)} aria-busy="true" aria-label="Loading products">
      {Array.from({ length: count }, (_, i) => (
        <ProductCardSkeleton key={i} />
      ))}
    </div>
  );
}
