'use client';

/**
 * The storefront's header: a quiet ivory bar with the search in the middle,
 * the account and the basket on the right, and the eight categories beneath
 * it. It turns a little more opaque once the page scrolls under it.
 */
import { motion, useMotionValueEvent, useScroll } from 'framer-motion';
import { LogOut, Package, Search, ShoppingBag, UserRound } from 'lucide-react';
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import type { Who } from '../auth/session.ts';
import { useCart } from '../cart-store.tsx';
import type { Category } from '../market-api.ts';
import { CATEGORY } from '../labels.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Logo } from '../ui/parts.tsx';

export function SearchBox({ className, defaultValue = '', id }: { className?: string; defaultValue?: string; id: string }) {
  return (
    <form action="/search" method="get" role="search" className={cn('relative', className)}>
      <label htmlFor={id} className="sr-only">
        Search the market
      </label>
      <Search className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input
        id={id}
        name="q"
        type="search"
        defaultValue={defaultValue}
        maxLength={80}
        placeholder="Search microscopes, blazers, cricket bats…"
        className="h-11 w-full rounded-button border border-transparent bg-muted pl-11 pr-4 text-[15px] text-foreground outline-none placeholder:text-muted-foreground hover:border-border focus-visible:border-foreground/30 focus-visible:bg-card focus-visible:ring-[3px] focus-visible:ring-ring/15 [&::-webkit-search-cancel-button]:appearance-none"
      />
    </form>
  );
}

export function CartButton() {
  const { totals, ready, setOpen } = useCart();
  const n = ready ? totals.items : 0;
  return (
    <Button variant="ghost" size="icon" className="relative" onClick={() => setOpen(true)} aria-label={n ? `Basket, ${n} items` : 'Basket, empty'}>
      <ShoppingBag aria-hidden="true" strokeWidth={1.7} />
      {n > 0 ? (
        <motion.span
          key={n}
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 520, damping: 22 }}
          className="absolute right-0.5 top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 text-[10px] font-bold tabular-nums text-primary-foreground"
          aria-hidden="true"
        >
          {n > 99 ? '99+' : n}
        </motion.span>
      ) : null}
    </Button>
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

export function Header({ name, who }: { name: string; who: Who | null }) {
  const path = usePathname() ?? '';
  const current = path.startsWith('/c/') ? path.slice(3).split('/')[0] : null;
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  useMotionValueEvent(scrollY, 'change', (y) => setScrolled(y > 8));
  const categories = Object.entries(CATEGORY) as [Category, (typeof CATEGORY)[Category]][];
  return (
    <motion.header
      className="sticky top-0 z-40 border-b backdrop-blur-xl backdrop-saturate-150"
      initial={false}
      animate={{ backgroundColor: scrolled ? 'rgba(250,247,241,0.92)' : 'rgba(250,247,241,0.98)', boxShadow: scrolled ? '0 10px 30px -24px rgba(27,24,20,0.5)' : '0 0 0 0 rgba(0,0,0,0)' }}
      transition={{ duration: 0.25 }}
    >
      <div className="page-wrap flex h-16 items-center gap-3 sm:gap-6">
        <a href="/" className="flex-none rounded-lg" aria-label={`${name} – home`}>
          <Logo name={name} compact />
        </a>
        <SearchBox id="search-desktop" className="mx-auto hidden w-full max-w-xl md:block" />
        <nav className="ml-auto flex flex-none items-center gap-1 md:ml-0" aria-label="Your account">
          {who ? (
            <>
              <Button asChild variant="ghost" size="sm" className="gap-2 pl-1.5 max-sm:px-1.5">
                <a href="/orders" aria-label={`Your orders${who.name ? `, ${who.name}` : ''}`}>
                  <span className="grid size-7 place-items-center rounded-full bg-ink text-[11px] font-bold text-white">{(who.name || 'Y').slice(0, 1).toUpperCase()}</span>
                  <span className="flex flex-col items-start leading-none max-sm:hidden">
                    <span className="text-[13px] font-semibold">{who.name || 'Your account'}</span>
                    <span className="mt-0.5 text-[11px] font-medium text-muted-foreground">{who.kind === 'school' ? 'School buyer' : 'Parent'}</span>
                  </span>
                </a>
              </Button>
              <Button asChild variant="ghost" size="icon" className="max-sm:hidden">
                <a href="/orders" aria-label="Your orders">
                  <Package aria-hidden="true" strokeWidth={1.7} />
                </a>
              </Button>
              <SignOut />
            </>
          ) : (
            <Button asChild variant="ghost" size="sm" className="gap-2">
              <a href="/sign-in">
                <UserRound aria-hidden="true" strokeWidth={1.7} /> <span className="max-[400px]:sr-only">Sign in</span>
              </a>
            </Button>
          )}
          <CartButton />
        </nav>
      </div>
      <div className="page-wrap pb-3 md:hidden">
        <SearchBox id="search-mobile" />
      </div>
      <nav aria-label="Categories" className="border-t border-border/70">
        <ul className="page-wrap no-scrollbar flex h-11 items-center gap-1 overflow-x-auto">
          {categories.map(([key, c]) => (
            <li key={key} className="flex-none">
              <a
                href={`/c/${key}`}
                aria-current={current === key ? 'page' : undefined}
                className={cn(
                  'relative inline-flex h-11 items-center px-3 text-[13.5px] font-medium text-foreground/70 hover:text-foreground',
                  current === key && 'text-foreground after:absolute after:inset-x-3 after:bottom-0 after:h-[2px] after:rounded-full after:bg-foreground',
                )}
              >
                {c.label}
              </a>
            </li>
          ))}
          <li className="ml-auto flex-none max-lg:hidden">
            <a href="/sellers" className="inline-flex h-11 items-center px-3 text-[13.5px] font-medium text-foreground/70 hover:text-foreground">
              All sellers
            </a>
          </li>
        </ul>
      </nav>
    </motion.header>
  );
}
