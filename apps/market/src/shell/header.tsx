'use client';

/**
 * The storefront's header, built around buying: the location, a search as wide
 * as the page allows, orders and the basket with its count in words. Beneath
 * it the aisles, starting with the two things a shop down the road does best:
 * shops near you, and print. On a phone the same jobs sit in a bar at the foot
 * of the screen, under the thumb.
 */
import { motion } from 'framer-motion';
import { Grid2x2, Home, LogOut, MapPin, Package, Printer, Search, ShoppingCart, Store, UserRound } from 'lucide-react';
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import type { Who } from '../auth/session.ts';
import { useCart } from '../cart-store.tsx';
import type { Category } from '../market-api.ts';
import { CATEGORY } from '../labels.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Logo } from '../ui/parts.tsx';
import { LocationPill } from './location.tsx';

export function SearchBox({ className, defaultValue = '', id }: { className?: string; defaultValue?: string; id: string }) {
  return (
    <form action="/search" method="get" role="search" className={cn('flex', className)}>
      <label htmlFor={id} className="sr-only">
        Search for products
      </label>
      <input
        id={id}
        name="q"
        type="search"
        defaultValue={defaultValue}
        maxLength={80}
        placeholder="Search notebooks, uniforms, cricket bats…"
        className="h-11 min-w-0 flex-1 rounded-l-xl border border-r-0 border-input bg-card pl-4 pr-3 text-[15px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/15 [&::-webkit-search-cancel-button]:appearance-none"
      />
      <button type="submit" aria-label="Search" className="grid h-11 w-13 flex-none place-items-center rounded-r-xl bg-primary text-primary-foreground hover:bg-deep">
        <Search className="size-5" aria-hidden="true" />
      </button>
    </form>
  );
}

function Count({ n, className }: { n: number; className?: string }) {
  if (n <= 0) return null;
  return (
    <motion.span
      key={n}
      initial={{ scale: 0.4, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 520, damping: 22 }}
      className={cn('absolute grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 text-[10px] font-bold tabular-nums text-primary-foreground', className)}
      aria-hidden="true"
    >
      {n > 99 ? '99+' : n}
    </motion.span>
  );
}

export function CartButton() {
  const { totals, ready, setOpen } = useCart();
  const n = ready ? totals.items : 0;
  return (
    <button type="button" onClick={() => setOpen(true)} aria-label={n ? `Cart, ${n} items` : 'Cart, empty'} className="relative flex h-11 items-center gap-2 rounded-xl px-2.5 hover:bg-muted">
      <span className="relative">
        <ShoppingCart className="size-6" aria-hidden="true" strokeWidth={1.8} />
        <Count n={n} className="-right-2 -top-1.5" />
      </span>
      <span className="text-[14px] font-semibold max-md:hidden">Cart</span>
    </button>
  );
}

function SignOut() {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="ghost"
      size="iconSm"
      aria-label="Sign out"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await fetch('/api/auth/sign-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
        } finally {
          window.location.href = '/';
        }
      }}
    >
      <LogOut aria-hidden="true" />
    </Button>
  );
}

const KIND_LABEL: Record<Who['kind'], string> = { school: 'School buyer', parent: 'Parent', shopper: 'Your account' };

export function Header({ name, who }: { name: string; who: Who | null }) {
  const path = usePathname() ?? '';
  const current = path.startsWith('/c/') ? path.slice(3).split('/')[0] : null;
  const categories = Object.entries(CATEGORY) as [Category, (typeof CATEGORY)[Category]][];
  return (
    <header className="sticky top-0 z-40 border-b bg-card">
      <div className="page-wrap flex h-16 items-center gap-2 sm:gap-4">
        <a href="/" className="flex-none rounded-lg" aria-label={`${name} – home`}>
          <Logo name={name} compact />
        </a>
        <LocationPill className="flex-none max-lg:hidden" />
        <SearchBox id="search-desktop" className="mx-auto hidden w-full max-w-3xl md:flex" />
        <nav className="ml-auto flex flex-none items-center gap-1 md:ml-0" aria-label="Your account">
          {who ? (
            <>
              <a href="/orders" className="flex h-11 items-center gap-2 rounded-xl px-2 hover:bg-muted" aria-label={`Your orders${who.name ? `, ${who.name}` : ''}`}>
                <span className="grid size-7 place-items-center rounded-full bg-ink text-[11px] font-bold text-white">{(who.name || 'Y').slice(0, 1).toUpperCase()}</span>
                <span className="flex flex-col items-start leading-tight max-xl:hidden">
                  <span className="text-[13px] font-semibold">{who.name || 'Your account'}</span>
                  <span className="text-[11px] font-medium text-muted-foreground">{KIND_LABEL[who.kind]}</span>
                </span>
              </a>
              <a href="/orders" className="flex h-11 items-center gap-2 rounded-xl px-2.5 text-[14px] font-semibold hover:bg-muted max-md:hidden">
                <Package className="size-5" aria-hidden="true" strokeWidth={1.8} /> Orders
              </a>
              <SignOut />
            </>
          ) : (
            <a href="/sign-in" className="flex h-11 items-center gap-2 rounded-xl px-2.5 text-[14px] font-semibold hover:bg-muted">
              <UserRound className="size-5" aria-hidden="true" strokeWidth={1.8} /> <span className="max-[400px]:sr-only">Sign in</span>
            </a>
          )}
          <CartButton />
        </nav>
      </div>
      <div className="page-wrap space-y-2 pb-2.5 md:hidden">
        <SearchBox id="search-mobile" />
      </div>
      <div className="border-t lg:hidden">
        <div className="page-wrap py-1">
          <LocationPill wide className="bg-transparent !px-0 py-1.5" />
        </div>
      </div>
      <nav aria-label="Aisles" className="border-t max-md:hidden">
        <ul className="page-wrap no-scrollbar flex h-10 items-center gap-0.5 overflow-x-auto">
          <li className="flex-none">
            <a href="/nearby" aria-current={path === '/nearby' ? 'page' : undefined} className={cn('inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13.5px] font-semibold text-primary hover:bg-accent', path === '/nearby' && 'bg-accent')}>
              <MapPin className="size-4" aria-hidden="true" /> Shops near you
            </a>
          </li>
          <li className="flex-none">
            <a href="/print" aria-current={path === '/print' ? 'page' : undefined} className={cn('inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13.5px] font-semibold text-primary hover:bg-accent', path === '/print' && 'bg-accent')}>
              <Printer className="size-4" aria-hidden="true" /> Xerox & print
            </a>
          </li>
          <li className="mx-1.5 h-5 w-px flex-none bg-border" aria-hidden="true" />
          {categories.map(([key, c]) => (
            <li key={key} className="flex-none">
              <a
                href={`/c/${key}`}
                aria-current={current === key ? 'page' : undefined}
                className={cn('inline-flex h-8 items-center rounded-lg px-2.5 text-[13.5px] font-medium text-foreground/75 hover:bg-muted hover:text-foreground', current === key && 'bg-muted font-semibold text-foreground')}
              >
                {c.short}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}

/** A phone's foot bar. It steps aside on the pages that have a buy bar of their own. */
export function BottomNav() {
  const path = usePathname() ?? '';
  const { totals, ready, setOpen } = useCart();
  if (path.startsWith('/p/') || path === '/checkout' || path === '/print') return null;
  const items = [
    { href: '/', label: 'Home', icon: Home, on: path === '/' },
    { href: '/search', label: 'Shop', icon: Grid2x2, on: path === '/search' || path.startsWith('/c/') },
    { href: '/nearby', label: 'Nearby', icon: Store, on: path === '/nearby' || path.startsWith('/sellers') },
    { href: '/print', label: 'Print', icon: Printer, on: false },
  ];
  return (
    <>
      <div className="h-16 md:hidden" aria-hidden="true" />
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden">
        {items.map((i) => (
          <a key={i.href} href={i.href} aria-current={i.on ? 'page' : undefined} className={cn('flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium', i.on ? 'text-primary' : 'text-foreground/70')}>
            <i.icon className="size-[22px]" aria-hidden="true" strokeWidth={i.on ? 2.2 : 1.8} />
            {i.label}
          </a>
        ))}
        <button type="button" onClick={() => setOpen(true)} className="relative flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-foreground/70" aria-label={ready && totals.items ? `Cart, ${totals.items} items` : 'Cart, empty'}>
          <span className="relative">
            <ShoppingCart className="size-[22px]" aria-hidden="true" strokeWidth={1.8} />
            <Count n={ready ? totals.items : 0} className="-right-2.5 -top-1.5" />
          </span>
          Cart
        </button>
      </nav>
    </>
  );
}
