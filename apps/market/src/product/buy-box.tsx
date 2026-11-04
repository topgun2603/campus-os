'use client';

/**
 * The buy box: the price and what it saves, variants, the bulk tier table, the
 * quantity and the buttons, then who sells it and how it reaches the buyer:
 * delivered, or collected from a shop, each with its distance, and cash on
 * delivery wherever the amount allows. A slim bar sits at the foot of a phone's
 * screen once the buttons scroll away.
 */
import { AnimatePresence, motion, useInView } from 'framer-motion';
import { Banknote, Check, FileText, MapPin, Navigation, RotateCcw, ShieldCheck, Store, Truck } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { Product } from '../market-api.ts';
import type { BuyerKind } from '../auth/session.ts';
import { COD_LIMIT_PAISE, LIVE_ORDERS, formatINR, gstLabel, lineMoney, nextTier, sortedTiers, tierSavingPct, tiersForVariant, withGst } from '../cart.ts';
import { useCart } from '../cart-store.tsx';
import { estimateDelivery, estimateText, PIN_RE } from '../delivery.ts';
import { directionsUrl, formatKm, hoursText, isOpen, type BuyerLocation } from '../geo.ts';
import { useLocation } from '../shell/location.tsx';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { QtyStepper } from '../shell/cart-drawer.tsx';

function pickVariant(product: Product, chosen: Record<string, string>) {
  return product.variants.find((v) => Object.entries(chosen).every(([k, val]) => v.options[k] === val)) ?? product.variants[0]!;
}

export function BuyBox({ product, buyerKind, defaultPin, now, location, initialSeller }: { product: Product; buyerKind: BuyerKind | null; defaultPin: string; now: number; location: BuyerLocation | null; initialSeller: string | null }) {
  const cart = useCart();
  const { choose } = useLocation();
  const [sellerSlug, setSellerSlug] = useState(() => (product.offers.some((o) => o.seller.slug === initialSeller) ? initialSeller! : product.seller.slug));
  const offer = product.offers.find((o) => o.seller.slug === sellerSlug) ?? product.offers[0]!;
  const fromShop = !offer.isMaker;
  const [method, setMethod] = useState<'delivery' | 'pickup'>(fromShop ? 'pickup' : 'delivery');
  // A shop has its own price and its own shelf; the maker has tiers and stock per variant.
  const firstInStock = product.variants.find((v) => v.stock > 0) ?? product.variants[0]!;
  const [chosen, setChosen] = useState<Record<string, string>>(firstInStock.options);
  const variant = pickVariant(product, chosen);
  const variantTiers = fromShop ? offer.tiers : tiersForVariant(offer.tiers, variant.unitPricePaise);
  const priced = { tiers: variantTiers, gstRateBp: product.gstRateBp, quoteAboveQty: fromShop ? null : product.quoteAboveQty };
  const [qty, setQty] = useState(Math.max(product.minOrderQty, 1));
  const [pin, setPin] = useState(defaultPin);
  const [added, setAdded] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: '0px 0px -40% 0px' });

  const tiers = sortedTiers(variantTiers);
  const money = lineMoney(priced, Math.max(1, qty));
  const up = nextTier(tiers, qty);
  const fromPin = fromShop ? offer.seller.pin : product.shipsFromPin;
  const est = useMemo(() => (PIN_RE.test(pin) ? estimateDelivery(fromPin, pin, fromShop ? 0 : product.dispatchDays, now) : null), [pin, fromPin, fromShop, product.dispatchDays, now]);
  const stock = fromShop ? offer.stock : variant.stock;
  const out = stock <= 0;
  // Only a school buys at a volume that needs a quote; everyone else buys what is on the shelf.
  const quote = buyerKind === 'school' && !fromShop && product.quoteAboveQty !== null && qty > product.quoteAboveQty;
  const maxQty = quote || (buyerKind === 'school' && !fromShop) ? 10_000 : Math.max(stock, product.minOrderQty);
  const cashOk = money.totalPaise <= COD_LIMIT_PAISE;
  const shops = product.offers.filter((o) => !o.isMaker);

  const add = (go: boolean) => {
    cart.add(
      {
        slug: product.slug,
        variantId: variant.id,
        variantLabel: Object.values(variant.options).join(' · ') || null,
        name: product.name,
        image: product.images[0] ?? { src: '', alt: '' },
        sellerSlug: offer.seller.slug,
        canCollect: offer.seller.services.pickup,
        sellerName: offer.seller.name,
        fromShop,
        sellerNote: offer.km !== null ? `${offer.seller.area}, ${formatKm(offer.km)}` : offer.seller.area,
        tiers: variantTiers,
        gstRateBp: product.gstRateBp,
        quoteAboveQty: priced.quoteAboveQty,
        minOrderQty: product.minOrderQty,
        maxQty: quote ? 10_000 : Math.max(stock, priced.quoteAboveQty ?? 0),
      },
      qty,
    );
    cart.setMethod(offer.seller.slug, method);
    setAdded(true);
    setTimeout(() => setAdded(false), 2200);
    if (go) {
      cart.setOpen(false);
      window.location.href = '/checkout';
    }
  };

  const stockLine = out ? 'Out of stock in this option' : stock < 25 ? `Only ${stock} left` : `In stock · ${stock.toLocaleString('en-IN')} available`;
  const inclNow = withGst(money.unitPricePaise, product.gstRateBp);
  const mrp = product.mrpPaise ? withGst(product.mrpPaise, product.gstRateBp) : null;
  const off = mrp && mrp > inclNow ? Math.round(((mrp - inclNow) / mrp) * 100) : 0;

  return (
    <div ref={ref}>
      {/* Price */}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            {off > 0 ? <span className="text-[22px] font-medium text-sale">−{off}%</span> : null}
            <span className="text-[34px] font-extrabold leading-none tracking-[-0.03em] tabular-nums">{formatINR(inclNow)}</span>
            {off > 0 && mrp ? (
              <span className="text-[14px] tabular-nums text-muted-foreground">
                M.R.P. <span className="line-through">{formatINR(mrp)}</span>
              </span>
            ) : null}
          </p>
          {off > 0 && mrp ? <p className="mt-1 text-[14px] font-semibold text-success">You save {formatINR(mrp - inclNow)}</p> : null}
          <p className="mt-1 text-[12.5px] text-muted-foreground">
            {product.unit}, incl. {gstLabel(product.gstRateBp)} GST
          </p>
        </div>
      </div>

      {/* Who sells it */}
      {shops.length > 0 ? (
        <fieldset className="mt-5">
          <legend className="mb-2 text-[14px] font-bold">Buy from</legend>
          <div role="radiogroup" className="space-y-2">
            {product.offers.slice(0, 5).map((o) => {
              const on = o.seller.slug === offer.seller.slug;
              return (
                <button
                  key={o.seller.slug}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setSellerSlug(o.seller.slug);
                    setMethod(o.isMaker ? 'delivery' : 'pickup');
                  }}
                  className={cn('flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left', on ? 'border-primary shadow-[0_0_0_1px_var(--primary)]' : 'hover:border-foreground/30')}
                >
                  <span className={cn('grid size-5 flex-none place-items-center rounded-full border', on ? 'border-primary' : 'border-input')} aria-hidden="true">
                    {on ? <span className="size-2.5 rounded-full bg-primary" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold">{o.seller.name}</span>
                    <span className="block truncate text-[12.5px] text-muted-foreground">
                      {o.isMaker ? `Ships from ${o.seller.city}` : `${o.km !== null ? `${formatKm(o.km)} · ` : ''}${o.seller.area} · ${hoursText(o.seller.hours, now)}`}
                    </span>
                  </span>
                  <span className="flex-none text-[15px] font-bold tabular-nums">{formatINR(withGst(sortedTiers(o.tiers)[0]!.unitPricePaise, product.gstRateBp))}</span>
                </button>
              );
            })}
          </div>
          {shops.length > 4 ? <p className="mt-2 text-[12.5px] text-muted-foreground">Nearest shops shown, of {shops.length} that keep it.</p> : null}
        </fieldset>
      ) : !location && !LIVE_ORDERS ? (
        <button type="button" onClick={choose} className="mt-6 flex w-full items-center gap-3 rounded-xl border border-dashed border-input bg-card p-3 text-left hover:border-primary">
          <MapPin className="size-5 flex-none text-primary" aria-hidden="true" />
          <span className="min-w-0 flex-1 text-[13.5px]">
            <span className="block font-semibold">Is it at a shop near you?</span>
            <span className="block text-muted-foreground">Set your location to see shops that keep it, in km.</span>
          </span>
        </button>
      ) : null}

      {/* Bulk tiers */}
      {tiers.length > 1 && buyerKind !== 'school' ? (
        <p className="mt-4 rounded-xl bg-muted px-3.5 py-2.5 text-[13px]">
          <span className="font-semibold">Buying more?</span> {formatINR(withGst(tiers[tiers.length - 1]!.unitPricePaise, product.gstRateBp))} each from {tiers[tiers.length - 1]!.minQty} units.
        </p>
      ) : null}
      {tiers.length > 1 && buyerKind === 'school' ? (
        <div className="mt-6 overflow-hidden rounded-2xl border">
          <p className="flex items-center justify-between bg-muted px-4 py-2.5 text-[12px] font-semibold uppercase tracking-[0.1em]">
            <span>Bulk pricing</span>
            <span className="font-medium normal-case tracking-normal text-muted-foreground">per unit, incl. GST</span>
          </p>
          <table className="w-full text-[14px]">
            <caption className="sr-only">Price per unit by quantity</caption>
            <tbody>
              {tiers.map((t, i) => {
                const nextMin = tiers[i + 1]?.minQty;
                const on = money.tierMinQty === t.minQty;
                const save = tierSavingPct(tiers, t);
                return (
                  <tr key={t.minQty} className={cn('border-t first:border-t-0', on && 'bg-accent/60')}>
                    <th scope="row" className="px-4 py-2.5 text-left font-normal">
                      <span className="inline-flex items-center gap-2">
                        <span className={cn('grid size-4 place-items-center rounded-full', on ? 'bg-primary text-primary-foreground' : 'border border-input')} aria-hidden="true">
                          {on ? <Check className="size-2.5" strokeWidth={3} /> : null}
                        </span>
                        {nextMin ? `${t.minQty}–${nextMin - 1}` : `${t.minQty}+`} units
                      </span>
                    </th>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatINR(withGst(t.unitPricePaise, product.gstRateBp))}</td>
                    <td className="w-20 py-2.5 pr-4 text-right text-[12px] font-semibold text-secondary-foreground">{save ? `−${save}%` : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* Variants */}
      {product.axes.map((axis) => (
        <fieldset key={axis.name} className="mt-6">
          <legend className="mb-2.5 text-[13px] font-medium">
            {axis.name}: <span className="text-muted-foreground">{chosen[axis.name]}</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {axis.values.map((v) => {
              const trial = pickVariant(product, { ...chosen, [axis.name]: v.value });
              const none = trial.options[axis.name] !== v.value || trial.stock <= 0;
              const on = chosen[axis.name] === v.value;
              return v.swatch ? (
                <button
                  key={v.value}
                  type="button"
                  onClick={() => setChosen((c) => ({ ...c, [axis.name]: v.value }))}
                  aria-pressed={on}
                  aria-label={`${v.value}${none ? ', out of stock' : ''}`}
                  title={v.value}
                  className={cn('relative grid size-10 place-items-center rounded-full ring-offset-2 ring-offset-background', on ? 'ring-2 ring-foreground' : 'ring-1 ring-border hover:ring-foreground/40')}
                >
                  <span className="size-8 rounded-full border border-black/10" style={{ background: v.swatch }} />
                  {none ? <span className="absolute h-px w-9 rotate-45 bg-foreground/50" aria-hidden="true" /> : null}
                </button>
              ) : (
                <button
                  key={v.value}
                  type="button"
                  onClick={() => setChosen((c) => ({ ...c, [axis.name]: v.value }))}
                  aria-pressed={on}
                  aria-label={`${v.value}${none ? ', out of stock' : ''}`}
                  className={cn(
                    'h-10 min-w-12 rounded-xl border px-3.5 text-[14px] font-medium tabular-nums',
                    on ? 'border-foreground bg-foreground text-background' : 'bg-card hover:border-foreground/50',
                    none && !on && 'text-muted-foreground line-through decoration-foreground/40',
                  )}
                >
                  {v.value}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}

      {/* Quantity and buy */}
      <div className="mt-6 flex items-center gap-3">
        <QtyStepper size="md" value={qty} min={product.minOrderQty} max={maxQty} onChange={(n) => setQty(Math.min(Math.max(n, product.minOrderQty), maxQty))} label="Quantity" />
        <p className={cn('text-[13px]', out ? 'text-destructive' : 'text-foreground/80')}>
          <span className={cn('mr-1.5 inline-block size-2 rounded-full', out ? 'bg-destructive' : variant.stock < 25 ? 'bg-cta' : 'bg-success')} aria-hidden="true" />
          {stockLine}
        </p>
      </div>
      <AnimatePresence initial={false}>
        {up && !quote ? (
          <motion.p key="up" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden text-[13px] text-secondary-foreground">
            <span className="block pt-3">
              Add {up.more} more to pay {formatINR(withGst(up.tier.unitPricePaise, product.gstRateBp))} each.
            </span>
          </motion.p>
        ) : null}
        {quote ? (
          <motion.p key="quote" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <span className="mt-3 block rounded-xl bg-highlight px-3.5 py-2.5 text-[13px] text-highlight-foreground">
              Over {product.quoteAboveQty} units, {product.seller.name} quotes a price for your order. Add to cart and send a quote request at checkout; they reply within two working days.
            </span>
          </motion.p>
        ) : null}
      </AnimatePresence>

      <div className="mt-5 flex items-baseline justify-between border-t pt-4 text-[14px]">
        <span className="text-muted-foreground">
          {qty} × {formatINR(withGst(money.unitPricePaise, product.gstRateBp))}
          {money.savedPaise > 0 ? <span className="ml-2 font-medium text-secondary-foreground">you save {formatINR(money.savedPaise)}</span> : null}
        </span>
        <span className="text-[18px] font-semibold tabular-nums">{formatINR(money.totalPaise)}</span>
      </div>

      <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
        <Button size="lg" variant="cta" onClick={() => add(false)} disabled={out && !quote} className="w-full">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={added ? 'added' : 'add'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="inline-flex items-center gap-2">
              {added ? (
                <>
                  <Check className="size-5" aria-hidden="true" /> Added
                </>
              ) : quote ? (
                'Add for a quote'
              ) : out ? (
                'Out of stock'
              ) : (
                'Add to cart'
              )}
            </motion.span>
          </AnimatePresence>
        </Button>
        <Button size="lg" onClick={() => add(true)} disabled={out && !quote} className="w-full">
          {quote ? 'Request a quote' : 'Buy now'}
        </Button>
      </div>

      {/* How it reaches you */}
      <fieldset className="mt-5">
        <legend className="mb-2 text-[14px] font-bold">How you get it</legend>
        <div role="radiogroup" className={cn('grid gap-2', offer.seller.services.pickup && 'sm:grid-cols-2')}>
          <button type="button" role="radio" aria-checked={method === 'delivery'} onClick={() => setMethod('delivery')} className={cn('rounded-xl border bg-card p-3 text-left', method === 'delivery' ? 'border-primary shadow-[0_0_0_1px_var(--primary)]' : 'hover:border-foreground/30')}>
            <span className="flex items-center gap-2 text-[14px] font-semibold">
              <Truck className="size-4" aria-hidden="true" /> Home delivery
            </span>
            <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">{fromPin ? est && est.kind === 'ok' ? `Arrives ${estimateText(est)}` : 'Free over ₹999' : 'The seller confirms the delivery date'}</span>
          </button>
          {offer.seller.services.pickup ? (
          <button type="button" role="radio" aria-checked={method === 'pickup'} onClick={() => setMethod('pickup')} className={cn('rounded-xl border bg-card p-3 text-left', method === 'pickup' ? 'border-primary shadow-[0_0_0_1px_var(--primary)]' : 'hover:border-foreground/30')}>
            <span className="flex items-center gap-2 text-[14px] font-semibold">
              <Store className="size-4" aria-hidden="true" /> Collect from the shop
            </span>
            <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">
              Free{offer.km !== null ? ` · ${formatKm(offer.km)} away` : ''} · {fromShop ? 'ready today' : `ready in ${product.dispatchDays + 1} days`}
            </span>
          </button>
          ) : null}
        </div>
        {method === 'pickup' ? (
          <div className="mt-2 flex items-start gap-3 rounded-xl bg-muted p-3 text-[13px]">
            <MapPin className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{offer.seller.name}</p>
              <p className="text-muted-foreground">{offer.seller.address}</p>
              <p className={isOpen(offer.seller.hours, now) ? 'font-medium text-success' : 'text-muted-foreground'}>{hoursText(offer.seller.hours, now)}</p>
            </div>
            <a href={directionsUrl(offer.seller)} target="_blank" rel="noreferrer" className="inline-flex flex-none items-center gap-1 rounded-lg border border-input bg-card px-2 py-1.5 text-[12.5px] font-semibold hover:border-foreground/40">
              <Navigation className="size-3.5" aria-hidden="true" /> Directions
            </a>
          </div>
        ) : fromPin ? (
          <div className="mt-2 flex items-center gap-3 rounded-xl bg-muted p-3">
            <label htmlFor="pin" className="flex flex-none items-center gap-1.5 text-[13px] font-semibold">
              <MapPin className="size-4" aria-hidden="true" /> Deliver to
            </label>
            <input
              id="pin"
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="PIN code"
              className="h-9 w-24 rounded-lg border border-input bg-card px-2.5 text-[14px] tabular-nums tracking-wider outline-none focus-visible:border-foreground/40 focus-visible:ring-[3px] focus-visible:ring-ring/15"
              aria-describedby="pin-est"
            />
            <p id="pin-est" className="min-w-0 text-[12.5px] leading-snug" aria-live="polite">
              {est && est.kind === 'ok' ? <span className="font-semibold">{estimateText(est)}</span> : <span className="text-muted-foreground">Enter a PIN for a delivery date.</span>}
            </p>
          </div>
        ) : null}
      </fieldset>

      <ul className="mt-4 space-y-2 text-[13px] text-foreground/80">
        {offer.seller.services.cod ? (
        <li className="flex gap-2.5">
          <Banknote className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" />
          {method === 'pickup' ? 'Pay online now, then collect it with your code.' : cashOk ? 'Cash on delivery available, or pay online now.' : `Cash is available up to ${formatINR(COD_LIMIT_PAISE)}. Pay online for this amount.`}
        </li>
        ) : null}
        <li className="flex gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> Pay online and your money is held until {offer.seller.name} ships it.
        </li>
        {product.returns ? (
        <li className="flex gap-2.5">
          <RotateCcw className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> {product.returns}.
        </li>
        ) : null}
        <li className="flex gap-2.5">
          <FileText className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> GST invoice from the seller, HSN {product.hsn}{buyerKind === 'school' ? ', in your school’s GSTIN' : ''}.
        </li>
      </ul>

      {/* The phone's buy bar, once the buttons above scroll away. */}
      <AnimatePresence>
        {!inView ? (
          <motion.div
            key="bar"
            initial={{ y: '110%' }}
            animate={{ y: 0 }}
            exit={{ y: '110%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 38 }}
            className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 px-4 py-3 shadow-[0_-12px_30px_-20px_rgba(0,0,0,0.4)] backdrop-blur lg:hidden"
          >
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] text-muted-foreground">{Object.values(variant.options).join(' · ') || product.name}</p>
                <p className="text-[17px] font-semibold tabular-nums">{formatINR(money.totalPaise)}</p>
              </div>
              <Button variant="cta" onClick={() => add(false)} disabled={out && !quote}>
                {added ? 'Added' : quote ? 'Add for a quote' : 'Add to cart'}
              </Button>
              <Button onClick={() => add(true)} disabled={out && !quote}>
                Buy now
              </Button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
