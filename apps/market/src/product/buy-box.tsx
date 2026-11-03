'use client';

/**
 * The buy box: variants, the bulk tier table with the current tier lit, the
 * stock for the chosen variant, the quantity, a delivery estimate by PIN,
 * and the buttons. Sticky beside the gallery on a desktop, with a slim bar
 * at the foot of a phone's screen once it scrolls away.
 */
import { AnimatePresence, motion, useInView } from 'framer-motion';
import { Check, FileText, MapPin, RotateCcw, ShieldCheck, Truck } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { Product } from '../market-api.ts';
import type { BuyerKind } from '../auth/session.ts';
import { formatINR, gstLabel, lineMoney, nextTier, sortedTiers, tierSavingPct, withGst } from '../cart.ts';
import { useCart } from '../cart-store.tsx';
import { estimateDelivery, estimateText, PIN_RE } from '../delivery.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { QtyStepper } from '../shell/cart-drawer.tsx';

function pickVariant(product: Product, chosen: Record<string, string>) {
  return product.variants.find((v) => Object.entries(chosen).every(([k, val]) => v.options[k] === val)) ?? product.variants[0]!;
}

export function BuyBox({ product, buyerKind, defaultPin, now }: { product: Product; buyerKind: BuyerKind | null; defaultPin: string; now: number }) {
  const cart = useCart();
  const firstInStock = product.variants.find((v) => v.stock > 0) ?? product.variants[0]!;
  const [chosen, setChosen] = useState<Record<string, string>>(firstInStock.options);
  const variant = pickVariant(product, chosen);
  const [qty, setQty] = useState(Math.max(product.minOrderQty, 1));
  const [pin, setPin] = useState(defaultPin);
  const [added, setAdded] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: '0px 0px -40% 0px' });

  const tiers = sortedTiers(product.tiers);
  const money = lineMoney(product, Math.max(1, qty));
  const up = nextTier(tiers, qty);
  const est = useMemo(() => (PIN_RE.test(pin) ? estimateDelivery(product.shipsFromPin, pin, product.dispatchDays, now) : null), [pin, product.shipsFromPin, product.dispatchDays, now]);
  const out = variant.stock <= 0;
  const quote = buyerKind !== 'parent' && product.quoteAboveQty !== null && qty > product.quoteAboveQty;
  const maxQty = quote || buyerKind !== 'parent' ? 10_000 : variant.stock;

  const add = (go: boolean) => {
    cart.add(
      {
        slug: product.slug,
        variantId: variant.id,
        variantLabel: Object.values(variant.options).join(' · ') || null,
        name: product.name,
        image: product.images[0] ?? { src: '', alt: '' },
        sellerSlug: product.seller.slug,
        sellerName: product.seller.name,
        tiers: product.tiers,
        gstRateBp: product.gstRateBp,
        quoteAboveQty: product.quoteAboveQty,
        minOrderQty: product.minOrderQty,
        maxQty: quote ? 10_000 : Math.max(variant.stock, product.quoteAboveQty ?? 0),
      },
      qty,
    );
    setAdded(true);
    setTimeout(() => setAdded(false), 2200);
    if (go) {
      cart.setOpen(false);
      window.location.href = '/checkout';
    }
  };

  const stockLine = out ? 'Out of stock in this option' : variant.stock < 25 ? `Only ${variant.stock} left in this option` : `In stock · ${variant.stock.toLocaleString('en-IN')} ready to ship`;

  return (
    <div ref={ref}>
      {/* Price */}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <p className="flex items-baseline gap-3">
            <span className="text-[36px] font-semibold leading-none tracking-[-0.03em] tabular-nums sm:text-[40px]">{formatINR(withGst(money.unitPricePaise, product.gstRateBp))}</span>
            {product.mrpPaise && money.tierMinQty === tiers[0]!.minQty ? <span className="text-base tabular-nums text-muted-foreground line-through">{formatINR(withGst(product.mrpPaise, product.gstRateBp))}</span> : null}
          </p>
          <p className="mt-2 text-[13px] text-muted-foreground">
            {product.unit}, incl. {gstLabel(product.gstRateBp)} GST · {formatINR(money.unitPricePaise)} before tax
          </p>
        </div>
      </div>

      {/* Bulk tiers */}
      {tiers.length > 1 ? (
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
              Over {product.quoteAboveQty} units, {product.seller.name} quotes a price for your order. Add to basket and send a quote request at checkout; they reply within two working days.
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
        <Button size="lg" onClick={() => add(false)} disabled={out && !quote} className="w-full">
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
                'Add to basket'
              )}
            </motion.span>
          </AnimatePresence>
        </Button>
        <Button size="lg" variant="ink" onClick={() => add(true)} disabled={out && !quote} className="w-full">
          {quote ? 'Request a quote' : 'Buy now'}
        </Button>
      </div>

      {/* Delivery */}
      <div className="mt-6 rounded-2xl border bg-card p-4">
        <label htmlFor="pin" className="flex items-center gap-2 text-[13px] font-medium">
          <MapPin className="size-4" aria-hidden="true" /> Delivery to
        </label>
        <div className="mt-2 flex items-center gap-3">
          <input
            id="pin"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="PIN code"
            className="h-10 w-28 rounded-xl border border-input bg-background px-3 text-[15px] tabular-nums tracking-wider outline-none focus-visible:border-foreground/40 focus-visible:ring-[3px] focus-visible:ring-ring/15"
            aria-describedby="pin-est"
          />
          <p id="pin-est" className="text-[13px] leading-snug" aria-live="polite">
            {est && est.kind === 'ok' ? (
              <>
                <span className="font-semibold">{estimateText(est)}</span>
                <span className="block text-muted-foreground">
                  {est.zone === 'local' ? 'Nearby' : est.zone === 'regional' ? 'Same region' : 'Across India'} · ships from {product.seller.city}
                </span>
              </>
            ) : (
              <span className="text-muted-foreground">Enter a PIN code for a delivery date.</span>
            )}
          </p>
        </div>
      </div>

      <ul className="mt-5 space-y-2.5 text-[13.5px] text-foreground/80">
        <li className="flex gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> Paid into escrow. {product.seller.name} is paid only once it ships to you.
        </li>
        <li className="flex gap-2.5">
          <FileText className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> GST invoice from the seller, HSN {product.hsn}{buyerKind === 'school' ? ', in your school’s GSTIN' : ''}.
        </li>
        <li className="flex gap-2.5">
          <RotateCcw className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> {product.returns}.
        </li>
        <li className="flex gap-2.5">
          <Truck className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> Free delivery from this seller on orders over ₹999.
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
              <Button onClick={() => add(false)} disabled={out && !quote}>
                {added ? 'Added' : quote ? 'Add for a quote' : 'Add to basket'}
              </Button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
