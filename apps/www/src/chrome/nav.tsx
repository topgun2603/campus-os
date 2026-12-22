'use client';

import { AnimatePresence, motion, useMotionValueEvent, useScroll } from 'framer-motion';
import { ArrowUpRight, Menu, X } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../lib/cn.ts';
import { PRODUCTS, type WorldKey } from '../products.ts';
import { Button } from '../ui/button.tsx';
import { Link } from '../ui/link.ts';

/**
 * A floating pill above every world. It starts see-through, so a hero runs to
 * the top of the screen, and frosts over once the page has moved.
 * `onDark` is for a world whose hero is dark.
 */
export function Nav({ name, current, onDark, ctaHref, ctaLabel }: { name: string; current?: WorldKey; onDark: boolean; ctaHref: string; ctaLabel: string }) {
  const { scrollY } = useScroll();
  const [stuck, setStuck] = useState(false);
  const [open, setOpen] = useState(false);
  useMotionValueEvent(scrollY, 'change', (y) => setStuck(y > 40));
  const dark = onDark && !stuck && !open;

  return (
    <header className="fixed inset-x-0 top-3 z-50 px-3">
      <div
        className={cn(
          'mx-auto max-w-[1240px] rounded-[26px] border transition-[background-color,border-color,box-shadow] duration-300',
          stuck || open ? 'border-black/10 bg-white/85 shadow-[0_12px_40px_-18px_rgb(0_0_0/0.35)] backdrop-blur-xl' : 'border-transparent bg-transparent',
        )}
      >
        <nav aria-label="Products" className="flex h-14 items-center gap-2 pl-4 pr-2">
          <Link href="/" className={cn('mr-3 flex items-center gap-2.5 font-display text-[19px] font-bold tracking-[-0.03em]', dark ? 'text-white' : 'text-[#14161f]')}>
            {/* The Realtime Schools mark on a white chip, so its navy cap holds on a dark hero (S4-WEB-136). */}
            <span aria-hidden="true" className="flex size-9 flex-none items-center justify-center rounded-xl bg-white p-1 shadow-sm">
              <img src="/brand/realtime-schools-mark.svg" alt="" width={28} height={20} className="h-auto w-full" />
            </span>
            {name}
          </Link>
          <ul className="hidden flex-1 items-center gap-1 md:flex">
            {PRODUCTS.map((p) => (
              <li key={p.key}>
                <Link
                  href={p.href}
                  aria-current={current === p.key ? 'page' : undefined}
                  className={cn(
                    'relative flex items-center gap-2 rounded-full px-3 py-2 text-sm font-medium transition-colors',
                    dark ? 'text-white/80 hover:text-white' : 'text-[#14161f]/70 hover:text-[#14161f]',
                  )}
                >
                  {current === p.key ? (
                    <motion.span layoutId="nav-current" className={cn('absolute inset-0 rounded-full', dark ? 'bg-white/15' : 'bg-black/[0.06]')} />
                  ) : null}
                  <span aria-hidden="true" className="relative size-2 rounded-full ring-1 ring-white/40" style={{ background: p.dot }} />
                  <span className="relative">{p.name}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Button asChild size="sm" className="ml-auto hidden md:inline-flex">
            <a href={ctaHref}>
              {ctaLabel} <ArrowUpRight />
            </a>
          </Button>
          <button
            type="button"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={cn('ml-auto grid size-11 place-items-center rounded-full md:hidden', dark ? 'text-white' : 'text-[#14161f]')}
          >
            {open ? <X /> : <Menu />}
          </button>
        </nav>
        <AnimatePresence initial={false}>
          {open ? (
            <motion.ul
              className="overflow-hidden px-2 md:hidden"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.3 }}
            >
              {PRODUCTS.map((p) => (
                <li key={p.key}>
                  <Link href={p.href} className="flex items-center gap-3 rounded-2xl px-3 py-3 hover:bg-black/5" onClick={() => setOpen(false)}>
                    <span aria-hidden="true" className="size-3 rounded-full" style={{ background: p.dot }} />
                    <span className="font-semibold text-[#14161f]">{p.name}</span>
                    <span className="ml-auto truncate text-xs text-[#14161f]/60">{p.line}</span>
                  </Link>
                </li>
              ))}
              <li className="p-2">
                <Button asChild className="w-full">
                  <a href={ctaHref}>
                    {ctaLabel} <ArrowUpRight />
                  </a>
                </Button>
              </li>
            </motion.ul>
          ) : null}
        </AnimatePresence>
      </div>
    </header>
  );
}
