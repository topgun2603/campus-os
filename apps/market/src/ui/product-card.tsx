'use client';

/**
 * A product in a grid, built to answer what a buyer asks in the order they ask
 * it: what is it, is it any good, what does it cost and what do I save, how do
 * I get it, and can I just add it. One tap adds a product with no sizes to
 * choose; one with sizes goes to its page to pick.
 *
 * The whole card is a link. The button sits above that link rather than inside
 * it, since a button cannot live inside an anchor.
 */
import { motion } from 'framer-motion';
import { Banknote, Check, MapPin, Plus, Truck } from 'lucide-react';
import Image from 'next/image';
import { useState } from 'react';
import type { ProductSummary } from '../market-api.ts';
import { COD_LIMIT_PAISE, discountPct, formatINR, withGst } from '../cart.ts';
import { useCart } from '../cart-store.tsx';
import { formatKm } from '../geo.ts';
import { BADGE_LABEL } from '../labels.ts';
import { cn } from '../lib/cn.ts';
import { RatingPill } from './rating-pill.tsx';

const SIZES = '(min-width: 1280px) 240px, (min-width: 1024px) 22vw, (min-width: 640px) 30vw, 46vw';

function AddButton({ product, href, fromShop }: { product: ProductSummary; href: string; fromShop: boolean }) {
  const cart = useCart();
  const [added, setAdded] = useState(false);
  const quick = product.quick;
  if (product.stock === 'out') return <span className="relative z-10 grid h-9 place-items-center rounded-lg bg-muted text-[13px] font-semibold text-muted-foreground">Out of stock</span>;
  // A shop's price is settled on its offer, so a card on a shop's page opens that offer to add.
  if (!quick || fromShop) {
    return (
      <a href={href} className="relative z-10 grid h-9 place-items-center rounded-lg border border-input text-[13px] font-semibold hover:border-foreground/40">
        {fromShop && quick ? 'View and buy' : 'Choose options'}
      </a>
    );
  }
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.97 }}
      onClick={() => {
        cart.add(
          {
            slug: product.slug,
            variantId: quick.variantId,
            variantLabel: null,
            name: product.name,
            image: product.images[0] ?? { src: '', alt: '' },
            sellerSlug: product.seller.slug,
            canCollect: product.seller.services.pickup,
            sellerName: product.seller.name,
            tiers: quick.tiers,
            gstRateBp: product.gstRateBp,
            quoteAboveQty: quick.quoteAboveQty,
            minOrderQty: product.minOrderQty,
            maxQty: Math.max(quick.stock, product.minOrderQty),
          },
          product.minOrderQty,
        );
        setAdded(true);
        setTimeout(() => setAdded(false), 1800);
      }}
      className={cn('relative z-10 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold', added ? 'bg-success text-white' : 'bg-cta text-cta-foreground hover:brightness-[1.04]')}
    >
      {added ? <Check className="size-4" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
      {added ? 'Added' : 'Add to cart'}
    </motion.button>
  );
}

export function ProductCard({ product, priority = false, className, showSeller = true, sellerSlug }: { product: ProductSummary; priority?: boolean; className?: string | undefined; showSeller?: boolean; sellerSlug?: string | undefined }) {
  // Seen on a shop's own page, a card opens that shop's offer rather than the maker's.
  const href = `/p/${product.slug}${sellerSlug ? `?seller=${sellerSlug}` : ''}`;
  const first = product.images[0];
  const out = product.stock === 'out';
  const off = discountPct(product);
  const price = withGst(product.pricePaise, product.gstRateBp);
  const mrp = product.mrpPaise ? withGst(product.mrpPaise, product.gstRateBp) : null;
  const near = product.nearest;
  const cash = product.seller.services.cod && price <= COD_LIMIT_PAISE;
  return (
    <article className={cn('group relative flex h-full flex-col overflow-hidden rounded-2xl border bg-card hover:shadow-card', className)}>
      <div className="relative aspect-square overflow-hidden bg-mat">
        {first ? <Image src={first.src} alt={first.alt} fill sizes={SIZES} quality={70} priority={priority} className={cn('object-cover', out && 'grayscale-[40%]')} /> : null}
        {off > 0 ? <span className="absolute left-2 top-2 rounded-md bg-sale px-1.5 py-0.5 text-[11.5px] font-bold text-sale-foreground">{off}% off</span> : product.badges.includes('bestseller') ? <span className="absolute left-2 top-2 rounded-md bg-ink px-1.5 py-0.5 text-[11.5px] font-semibold text-white">{BADGE_LABEL.bestseller}</span> : null}
        {product.stock === 'low' ? <span className="absolute bottom-2 left-2 rounded-md bg-card/95 px-1.5 py-0.5 text-[11.5px] font-semibold text-highlight-foreground">Only a few left</span> : null}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <h3 className="line-clamp-2 min-h-[2.5em] text-[13.5px] font-medium leading-[1.25]">
          {/* The name is the link; stretched over the card so a tap anywhere opens the product. */}
          <a href={href} className="outline-none after:absolute after:inset-0 after:content-[''] hover:text-primary focus-visible:after:rounded-2xl focus-visible:after:ring-[3px] focus-visible:after:ring-ring/40">
            {product.name}
          </a>
        </h3>
        <RatingPill rating={product.rating} count={product.reviewCount} />
        <p className="flex flex-wrap items-baseline gap-x-1.5">
          <span className="text-[18px] font-bold tabular-nums tracking-[-0.02em]">{formatINR(price)}</span>
          {mrp && off > 0 ? (
            <>
              <span className="text-[12.5px] tabular-nums text-muted-foreground line-through">
                <span className="sr-only">List price </span>
                {formatINR(mrp)}
              </span>
              <span className="text-[12.5px] font-semibold text-success">Save {formatINR(mrp - price)}</span>
            </>
          ) : null}
        </p>
        {product.bulkPricePaise !== null ? <p className="text-[12px] font-medium text-secondary-foreground">Bulk from {formatINR(withGst(product.bulkPricePaise, product.gstRateBp))}</p> : null}
        <ul className="mt-auto space-y-1 pt-1 text-[12px] leading-tight text-foreground/75">
          {near ? (
            <li className="flex items-center gap-1.5 font-medium text-foreground">
              <MapPin className="size-3.5 flex-none text-primary" aria-hidden="true" />
              <span className="truncate">
                Also at a shop · {formatKm(near.km)}
              </span>
            </li>
          ) : (
            <li className="flex items-center gap-1.5">
              <Truck className="size-3.5 flex-none" aria-hidden="true" />
              <span className="truncate">{showSeller && product.seller.city ? `Delivery from ${product.seller.city}` : 'Home delivery'}</span>
            </li>
          )}
          {cash ? (
            <li className="flex items-center gap-1.5">
              <Banknote className="size-3.5 flex-none" aria-hidden="true" /> Cash on delivery
            </li>
          ) : null}
        </ul>
        <div className="mt-1.5 grid">
          <AddButton product={product} href={href} fromShop={sellerSlug !== undefined} />
        </div>
      </div>
    </article>
  );
}
