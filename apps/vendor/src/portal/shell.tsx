'use client';

/**
 * The signed-in frame: a sidebar with the business it acts for and its KYC
 * state, the five places a seller works, and a top bar with the page's name.
 * On a phone the sidebar becomes a drawer behind the menu button; the drawer
 * slides through Framer Motion, so reduced motion turns it into a fade.
 */
import { AnimatePresence, motion } from 'framer-motion';
import {
  BadgeIndianRupee,
  CircleHelp,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Printer,
  ShieldCheck,
  ShoppingBag,
  X,
  KeyRound,
  ReceiptText,
  Store,
  type LucideIcon,
} from 'lucide-react';
import { Link } from '../ui/link.ts';
import { usePathname } from 'next/navigation.js';
import { useEffect, useState, type ReactNode } from 'react';
import { SignOutButton } from '../auth/flows.tsx';
import { cn } from '../lib/cn.ts';
import { Logo } from '../ui/brand.tsx';
import { needsAction } from '../vendor/model.ts';
import { useOverview } from './data.ts';
import { KycPill } from './parts.tsx';
import { PlanNotice } from './plan.tsx';

interface NavItem {
  href: string;
  label: string;
  Icon: LucideIcon;
}

const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { href: '/orders', label: 'Orders', Icon: Package },
  { href: '/counter', label: 'Counter', Icon: KeyRound },
  { href: '/print', label: 'Print jobs', Icon: Printer },
  { href: '/catalogue', label: 'Catalogue', Icon: ShoppingBag },
  { href: '/shop', label: 'Your shop', Icon: Store },
  { href: '/payouts', label: 'Payouts', Icon: BadgeIndianRupee },
  { href: '/plan', label: 'Plan and charges', Icon: ReceiptText },
  { href: '/kyc', label: 'KYC and business', Icon: ShieldCheck },
];

export const TITLES: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/counter': 'Counter',
  '/print': 'Print jobs',
  '/print/rates': 'Your print rates',
  '/plan': 'Plan and charges',
  '/shop': 'Your shop',
  '/orders': 'Orders',
  '/catalogue': 'Catalogue',
  '/payouts': 'Payouts',
  '/kyc': 'KYC and business',
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || 'S';
}

function Sidebar({ name, siteName, onNavigate }: { name: string; siteName: string; onNavigate?: () => void }) {
  const path = usePathname();
  const overview = useOverview();
  const kyc = overview.data?.kyc;
  const toAct = overview.data?.orders?.filter(needsAction).length ?? 0;
  const atCounter = overview.data?.orders?.filter((o) => o.status === 'ready_for_pickup').length ?? 0;
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-[68px] items-center px-5">
        <Link href="/dashboard" onClick={() => onNavigate?.()} className="rounded-xl" aria-label={`${siteName} dashboard`}>
          <Logo name={siteName} size={32} />
        </Link>
      </div>
      <div className="px-3">
        <div className="flex items-center gap-3 rounded-[16px] border bg-gradient-to-b from-card to-background p-3 shadow-[0_1px_2px_rgb(23_12_51/0.05)]">
          <span className="grid size-10 flex-none place-items-center rounded-[12px] bg-gradient-to-br from-primary to-deep text-[14px] font-semibold text-white">
            {initials(kyc?.displayName ?? name)}
          </span>
          <div className="min-w-0 flex-1">
            {kyc ? (
              <p className="truncate text-[14px] font-semibold text-ink">{kyc.displayName}</p>
            ) : (
              <span className="block h-4 w-28 rounded bg-muted" aria-hidden="true" />
            )}
            <div className="mt-1">{kyc ? <KycPill state={kyc.kycState} small /> : <span className="block h-3.5 w-16 rounded bg-muted" aria-hidden="true" />}</div>
          </div>
        </div>
      </div>
      <nav aria-label="Portal" className="mt-5 grid gap-0.5 px-3">
        <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Sell</p>
        {NAV.map(({ href, label, Icon }) => {
          const on = path === href || path.startsWith(`${href}/`);
          const badge = href === '/orders' && toAct > 0 ? String(toAct) : href === '/counter' && atCounter > 0 ? String(atCounter) : href === '/kyc' && kyc && kyc.kycState !== 'approved' ? '!' : null;
          return (
            <Link
              key={href}
              href={href}
              onClick={() => onNavigate?.()}
              aria-current={on ? 'page' : undefined}
              className={cn(
                'group relative flex h-10 items-center gap-3 rounded-nav px-3 text-[14px] font-medium transition-colors',
                on ? 'text-accent-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-ink',
              )}
            >
              {on ? (
                <motion.span
                  layoutId="nav-on"
                  className="absolute inset-0 rounded-nav bg-accent shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--primary)_14%,transparent)]"
                  transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                />
              ) : null}
              <Icon className={cn('relative size-[18px]', on ? 'text-primary' : '')} aria-hidden="true" />
              <span className="relative flex-1">{label}</span>
              {badge ? (
                <span
                  className={cn(
                    'relative grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-bold tabular',
                    badge === '!' ? 'bg-[color-mix(in_oklab,var(--warning)_16%,white)] text-[color-mix(in_oklab,var(--warning)_78%,black)]' : 'bg-primary text-white',
                  )}
                >
                  {badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto grid gap-3 p-3">
        <div className="band relative overflow-hidden rounded-[18px] p-4 text-white">
          <CircleHelp className="size-5 text-cta" aria-hidden="true" />
          <p className="mt-3 text-[14px] font-semibold">Seller support</p>
          <p className="mt-0.5 text-[13px] leading-snug text-white/70">Questions on KYC, GST or a payout? Write to the seller team from your registered email.</p>
        </div>
        <div className="flex items-center gap-3 rounded-[14px] px-2 py-2">
          <span className="grid size-9 flex-none place-items-center rounded-full bg-ink text-[13px] font-semibold text-white">{initials(name)}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-ink">{name || 'Signed in'}</p>
            <p className="text-[12px] text-muted-foreground">Owner</p>
          </div>
          <SignOutButton className="grid size-9 place-items-center rounded-[10px] text-muted-foreground transition-colors hover:bg-accent hover:text-ink">
            <LogOut className="size-[18px]" aria-label="Sign out" />
          </SignOutButton>
        </div>
      </div>
    </div>
  );
}

export function PortalShell({ name, siteName, children }: { name: string; siteName: string; children: ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const title = TITLES[Object.keys(TITLES).sort((a, b) => b.length - a.length).find((k) => path === k || path.startsWith(`${k}/`)) ?? ''] ?? 'Dashboard';
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[264px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh border-r bg-card lg:block">
        <Sidebar name={name} siteName={siteName} />
      </aside>
      <AnimatePresence>
        {open ? (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
            <motion.button
              type="button"
              aria-label="Close menu"
              className="absolute inset-0 bg-ink/50 backdrop-blur-[2px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
            />
            <motion.div
              className="absolute inset-y-0 left-0 w-[86%] max-w-[300px] bg-card shadow-card"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 420, damping: 40 }}
            >
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="absolute right-3 top-4 z-10 grid size-9 place-items-center rounded-[10px] text-muted-foreground hover:bg-accent"
                aria-label="Close menu"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
              <Sidebar name={name} siteName={siteName} onNavigate={() => setOpen(false)} />
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 border-b bg-background/80 backdrop-blur-xl backdrop-saturate-150">
          <div className="flex h-[64px] items-center gap-3 px-4 sm:px-6 lg:px-10">
            <button
              type="button"
              className="grid size-10 place-items-center rounded-[12px] border bg-card text-ink lg:hidden"
              onClick={() => setOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="size-5" aria-hidden="true" />
            </button>
            <nav aria-label="Breadcrumb" className="min-w-0 text-[14px]">
              <ol className="flex items-center gap-2">
                <li className="hidden text-muted-foreground sm:block">Seller portal</li>
                <li className="hidden text-muted-foreground/60 sm:block" aria-hidden="true">
                  /
                </li>
                <li className="truncate font-semibold text-ink" aria-current="page">
                  {title}
                </li>
              </ol>
            </nav>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden rounded-full border bg-card px-3 py-1.5 text-[13px] font-medium text-muted-foreground sm:inline">{today}</span>
              <Link
                href="/catalogue?new=1"
                className="hidden h-9 items-center gap-2 rounded-button bg-ink px-3.5 text-[14px] font-semibold text-white transition-colors hover:bg-deep md:inline-flex"
              >
                <ShoppingBag className="size-4" aria-hidden="true" />
                New SKU
              </Link>
            </div>
          </div>
        </header>
        <main id="main" className="px-4 pb-20 pt-6 sm:px-6 sm:pt-8 lg:px-10">
          <div className="mx-auto w-full max-w-[1280px]">
            <PlanNotice />
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
