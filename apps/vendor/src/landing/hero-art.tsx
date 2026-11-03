'use client';

/**
 * The hero's product picture: the portal itself, drawn as layered cards - a
 * sales card with its line, an order that just came in, and a payout that
 * landed. Not a screenshot, so it stays sharp at every width and follows the
 * tokens. The cards drift a few pixels through Framer Motion; reduced motion
 * keeps them still.
 */
import { motion, useReducedMotion } from 'framer-motion';
import { BadgeIndianRupee, PackageCheck, School, TrendingUp, Truck } from 'lucide-react';
import type { ReactNode } from 'react';

function Drift({ children, delay = 0, distance = 8, className }: { children: ReactNode; delay?: number; distance?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 24 }}
      animate={reduce ? { opacity: 1, y: 0 } : { opacity: 1, y: [0, -distance, 0] }}
      transition={
        reduce
          ? { duration: 0.4, delay }
          : { opacity: { duration: 0.6, delay }, y: { duration: 6 + delay * 2, repeat: Infinity, ease: 'easeInOut', delay } }
      }
    >
      {children}
    </motion.div>
  );
}

/** A smooth sales line, drawn once. */
function SalesLine() {
  const reduce = useReducedMotion();
  const d = 'M0 74 C 26 70, 40 52, 64 56 S 104 72, 128 50 S 170 20, 196 30 S 238 18, 264 8';
  return (
    <svg viewBox="0 0 264 84" preserveAspectRatio="none" className="mt-2 h-24 w-full overflow-visible" aria-hidden="true">
      <defs>
        <linearGradient id="ha-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--ais-brand-vendor-base)" stopOpacity="0.28" />
          <stop offset="1" stopColor="var(--ais-brand-vendor-base)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L 264 84 L 0 84 Z`} fill="url(#ha-fill)" />
      <motion.path
        d={d}
        fill="none"
        stroke="var(--ais-brand-vendor-base)"
        strokeWidth="2.6"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        initial={{ pathLength: reduce ? 1 : 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.6, ease: [0.22, 1, 0.36, 1], delay: 0.3 }}
      />
    </svg>
  );
}

export function HeroArt() {
  return (
    <div className="relative mx-auto w-full max-w-[540px] lg:mx-0" aria-hidden="true">
      {/* The glow the cards sit in. */}
      <div className="absolute -inset-10 rounded-[48px] bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--hero-to)_70%,transparent),transparent)] blur-2xl" />

      <Drift delay={0.1} distance={6} className="relative">
        <div className="rounded-[22px] border border-white/60 bg-white p-5 pb-14 shadow-[0_30px_80px_-30px_rgb(10_4_30/0.75)] sm:p-6 sm:pb-16">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[13px] font-medium text-muted-foreground">Sales, last 30 days</p>
              <p className="mt-1 text-[28px] font-semibold tracking-[-0.03em] text-ink tabular sm:text-[32px]">₹8,46,250</p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-highlight px-2.5 py-1 text-xs font-semibold text-highlight-foreground">
              <TrendingUp className="size-3.5" /> 18.4%
            </span>
          </div>
          <SalesLine />
          <div className="mt-1 grid grid-cols-3 gap-2 border-t pt-4 text-[12px]">
            {[
              ['Orders', '312'],
              ['Schools', '14'],
              ['In escrow', '₹1.9L'],
            ].map(([k, v]) => (
              <div key={k}>
                <p className="text-muted-foreground">{k}</p>
                <p className="mt-0.5 text-[15px] font-semibold text-ink tabular">{v}</p>
              </div>
            ))}
          </div>
        </div>
      </Drift>

      <Drift delay={0.5} distance={10} className="relative -mt-6 ml-auto w-[88%] sm:-mt-8 sm:w-[78%]">
        <div className="flex items-start gap-3.5 rounded-[20px] border border-white/60 bg-white p-4 shadow-[0_24px_60px_-24px_rgb(10_4_30/0.7)]">
          <span className="grid size-11 flex-none place-items-center rounded-[14px] bg-accent text-primary">
            <School className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-[14px] font-semibold text-ink">New order · Greenwood Public School</p>
              <span className="flex-none text-[11px] text-muted-foreground">just now</span>
            </div>
            <p className="mt-0.5 text-[13px] text-muted-foreground">24 × Winter blazer, size 32 · ₹38,400</p>
            <div className="mt-3 flex gap-2">
              <span className="inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-primary px-3 text-[12px] font-semibold text-white">
                <PackageCheck className="size-3.5" /> Accept
              </span>
              <span className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[10px] border px-3 text-[12px] font-semibold text-ink">
                <Truck className="size-3.5" /> Dispatch later
              </span>
            </div>
          </div>
        </div>
      </Drift>

      <Drift delay={0.9} distance={7} className="relative -mt-4 w-[76%] sm:-mt-6 sm:w-[64%]">
        <div className="flex items-center gap-3.5 rounded-[20px] bg-ink p-4 text-white shadow-[0_24px_60px_-24px_rgb(10_4_30/0.9)] ring-1 ring-white/10">
          <span className="grid size-11 flex-none place-items-center rounded-[14px] bg-cta text-cta-foreground">
            <BadgeIndianRupee className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] text-white/65">Settled to HDFC ••4321</p>
            <p className="text-[20px] font-semibold tracking-[-0.02em] tabular">₹1,24,560.00</p>
          </div>
        </div>
      </Drift>
    </div>
  );
}
