'use client';

/**
 * A product in a grid: the photograph large on its mat, the second shot
 * fading in under the pointer, then the seller, the name and the price - and
 * nothing else. A shop's calm comes from what it leaves out.
 */
import { AnimatePresence, motion } from 'framer-motion';
import Image from 'next/image';
import { useState } from 'react';
import type { ProductSummary } from '../market-api.ts';
import { BADGE_LABEL } from '../labels.ts';
import { cn } from '../lib/cn.ts';
import { Price, Stars } from './parts.tsx';

const SIZES = '(min-width: 1280px) 300px, (min-width: 1024px) 23vw, (min-width: 640px) 45vw, 46vw';

export function ProductCard({ product, priority = false, className, showSeller = true }: { product: ProductSummary; priority?: boolean; className?: string | undefined; showSeller?: boolean }) {
  const [hover, setHover] = useState(false);
  const [first, second] = product.images;
  const badge = product.badges.includes('new') ? 'new' : product.badges.includes('bestseller') ? 'bestseller' : null;
  const out = product.stock === 'out';
  return (
    <motion.a
      href={`/p/${product.slug}`}
      className={cn('group block rounded-card outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:ring-offset-4 focus-visible:ring-offset-background', className)}
      onHoverStart={() => setHover(true)}
      onHoverEnd={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      whileTap={{ scale: 0.985 }}
    >
      <div className="relative aspect-[4/5] overflow-hidden rounded-card bg-mat">
        {first ? (
          <motion.div className="absolute inset-0" animate={{ scale: hover && !second ? 1.04 : 1 }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}>
            <Image src={first.src} alt={first.alt} fill sizes={SIZES} quality={70} priority={priority} className={cn('object-cover', out && 'grayscale-[40%]')} />
          </motion.div>
        ) : null}
        <AnimatePresence>
          {second && hover ? (
            <motion.div key="second" className="absolute inset-0" initial={{ opacity: 0, scale: 1.03 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>
              <Image src={second.src} alt="" fill sizes={SIZES} quality={70} className="object-cover" />
            </motion.div>
          ) : null}
        </AnimatePresence>
        <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
          {badge ? (
            <span className={cn('rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-wide shadow-sm', badge === 'new' ? 'bg-ink text-white' : 'bg-white/95 text-foreground backdrop-blur')}>{BADGE_LABEL[badge]}</span>
          ) : (
            <span />
          )}
          {out ? <span className="rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-foreground">Out of stock</span> : null}
        </div>
        {product.bulkPricePaise !== null ? (
          <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-foreground shadow-sm backdrop-blur">Bulk prices</span>
        ) : null}
      </div>
      <div className="mt-4 px-0.5">
        {showSeller ? <p className="truncate text-[12px] font-medium uppercase tracking-[0.08em] text-muted-foreground">{product.seller.name}</p> : null}
        <h3 className="mt-1 line-clamp-2 text-[15px] font-medium leading-snug text-foreground group-hover:underline group-hover:decoration-foreground/30 group-hover:underline-offset-4">{product.name}</h3>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <Price pricePaise={product.pricePaise} gstRateBp={product.gstRateBp} mrpPaise={product.mrpPaise} size="sm" />
          <Stars rating={product.rating} />
        </div>
      </div>
    </motion.a>
  );
}
