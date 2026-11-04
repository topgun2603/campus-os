'use client';

/**
 * The basket, as a drawer from the right (a shadcn Sheet). Lines grouped by
 * seller because each seller ships and invoices their own parcel; quantities
 * step within the minimum order and the stock; the totals are the same pure
 * arithmetic checkout and the server use.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Banknote, Minus, Plus, ShoppingCart, Store, Trash2, Truck } from 'lucide-react';
import Image from 'next/image';
import { useCart } from '../cart-store.tsx';
import { formatINR, nextTier, withGst, type CartLine } from '../cart.ts';
import type { BuyerKind } from '../auth/session.ts';
import { Button } from '../ui/button.tsx';
import { Sheet } from '../ui/sheet.tsx';

export function QtyStepper({ value, min, max, onChange, label, size = 'sm' }: { value: number; min: number; max: number; onChange: (n: number) => void; label: string; size?: 'sm' | 'md' }) {
  const h = size === 'md' ? 'h-12' : 'h-9';
  const w = size === 'md' ? 'w-12' : 'w-9';
  return (
    <div className={`inline-flex ${h} items-center rounded-button border border-input bg-card`} role="group" aria-label={label}>
      <button type="button" className={`grid ${h} ${w} place-items-center rounded-l-button text-foreground hover:bg-muted disabled:opacity-35`} onClick={() => onChange(value - 1)} disabled={value <= min} aria-label="One fewer">
        <Minus className="size-3.5" aria-hidden="true" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        className={`${h} ${size === 'md' ? 'w-14 text-base' : 'w-10 text-sm'} bg-transparent text-center font-semibold tabular-nums outline-none`}
        value={value}
        min={min}
        max={max}
        aria-label="Quantity"
        onChange={(e) => {
          const n = Number.parseInt(e.target.value, 10);
          if (Number.isFinite(n)) onChange(n);
        }}
      />
      <button type="button" className={`grid ${h} ${w} place-items-center rounded-r-button text-foreground hover:bg-muted disabled:opacity-35`} onClick={() => onChange(value + 1)} disabled={value >= max} aria-label="One more">
        <Plus className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

function Line({ line, money }: { line: CartLine; money: { totalPaise: number; unitPricePaise: number; savedPaise: number } }) {
  const { setQty, remove, justAdded } = useCart();
  const up = nextTier(line.tiers, line.qty);
  return (
    <motion.li layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, backgroundColor: justAdded === line.key ? 'rgba(232,163,61,0.10)' : 'rgba(0,0,0,0)' }} exit={{ opacity: 0, x: 40 }} className="-mx-3 flex gap-4 rounded-2xl p-3">
      <a href={line.print ? '/print' : `/p/${line.slug}`} className="relative size-20 flex-none overflow-hidden rounded-xl bg-mat">
        <Image src={line.image.src} alt={line.image.alt} fill sizes="80px" className="object-cover" />
      </a>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <a href={line.print ? '/print' : `/p/${line.slug}`} className="line-clamp-2 text-[14px] font-medium leading-snug hover:underline">
            {line.name}
          </a>
          <p className="flex-none text-[14px] font-semibold tabular-nums">{formatINR(money.totalPaise)}</p>
        </div>
        {line.variantLabel ? <p className="mt-0.5 text-[12.5px] text-muted-foreground">{line.variantLabel}</p> : null}
        <p className="mt-0.5 text-[12.5px] tabular-nums text-muted-foreground">{formatINR(line.inclUnitPaise ?? withGst(money.unitPricePaise, line.gstRateBp))} {line.print ? 'a copy' : 'each'}, incl. GST</p>
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <QtyStepper value={line.qty} min={line.minOrderQty} max={line.maxQty} onChange={(n) => setQty(line.key, n)} label={`Quantity of ${line.name}`} />
          <button type="button" onClick={() => remove(line.key)} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12.5px] text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Remove ${line.name}`}>
            <Trash2 className="size-3.5" aria-hidden="true" /> Remove
          </button>
        </div>
        {up && line.tiers.length > 1 ? (
          <p className="mt-2 text-[12px] text-secondary-foreground">
            Add {up.more} more for {formatINR(withGst(up.tier.unitPricePaise, line.gstRateBp))} each
          </p>
        ) : money.savedPaise > 0 ? (
          <p className="mt-2 text-[12px] font-medium text-secondary-foreground">Bulk price applied: you save {formatINR(money.savedPaise)}</p>
        ) : null}
      </div>
    </motion.li>
  );
}

export function CartDrawer({ buyerKind }: { buyerKind: BuyerKind | null }) {
  const { open, setOpen, totals, lines, methods, setMethod } = useCart();
  const empty = lines.length === 0;
  const quote = buyerKind === 'school' && totals.needsQuote;
  return (
    <Sheet
      open={open}
      onOpenChange={setOpen}
      side="right"
      closeLabel="Close cart"
      title={
        <span className="flex items-baseline gap-2">
          Your cart {totals.items ? <span className="text-sm font-normal text-muted-foreground">{totals.items} {totals.items === 1 ? 'item' : 'items'}</span> : null}
        </span>
      }
      footer={
        empty ? null : (
          <div>
            <dl className="space-y-1.5 text-[14px]">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Items, incl. GST</dt>
                <dd className="tabular-nums">{formatINR(totals.taxablePaise + totals.gstPaise)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Delivery</dt>
                <dd className="tabular-nums">{totals.deliveryPaise ? formatINR(totals.deliveryPaise) : 'Free'}</dd>
              </div>
              {totals.feePaise > 0 ? (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Platform fee, incl. GST</dt>
                  <dd className="tabular-nums">{formatINR(totals.feePaise + totals.feeGstPaise)}</dd>
                </div>
              ) : null}
              {totals.savedPaise > 0 ? (
                <div className="flex justify-between text-secondary-foreground">
                  <dt>You save</dt>
                  <dd className="tabular-nums">−{formatINR(totals.savedPaise)}</dd>
                </div>
              ) : null}
              <div className="flex items-baseline justify-between border-t pt-3">
                <dt className="font-semibold">Total</dt>
                <dd className="text-[22px] font-semibold tabular-nums tracking-tight">{formatINR(totals.totalPaise)}</dd>
              </div>
              <p className="text-[12px] text-muted-foreground">Includes {formatINR(totals.gstPaise + totals.feeGstPaise)} GST.</p>
            </dl>
            {quote ? <p className="mt-3 rounded-xl bg-highlight px-3 py-2 text-[12.5px] text-highlight-foreground">Some lines are over the seller&rsquo;s quote limit, so this goes as a quote request. Sellers reply within two working days.</p> : null}
            <Button asChild size="lg" className="mt-4 w-full">
              <a href="/checkout">
                {quote ? 'Request a quote' : 'Checkout'} <ArrowRight aria-hidden="true" />
              </a>
            </Button>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[12px] text-muted-foreground">
              <Banknote className="size-3.5" aria-hidden="true" /> {lines.some((l) => l.print) || totals.shares.some((s) => methods[s.sellerSlug] === 'pickup') ? 'Pay online at the next step' : 'Pay online or in cash at the next step'}
            </p>
          </div>
        )
      }
    >
      {empty ? (
        <div className="flex h-full flex-col items-center justify-center py-12 text-center" role="status">
          <span className="grid size-16 place-items-center rounded-full bg-muted">
            <ShoppingCart className="size-7 text-foreground/70" aria-hidden="true" strokeWidth={1.5} />
          </span>
          <p className="mt-5 text-[20px] font-bold leading-tight">Your cart is empty</p>
          <p className="mt-2 max-w-[18rem] text-[14px] text-muted-foreground">Everything you add stays here on this device, even if you close the tab.</p>
          <Button variant="outline" className="mt-6" onClick={() => setOpen(false)}>
            Keep browsing
          </Button>
        </div>
      ) : (
        <div className="space-y-6">
          {totals.shares.map((s) => (
            <section key={s.sellerSlug} aria-label={`From ${s.sellerName}`}>
              <div className="mb-1">
                <h3 className="text-[13px] font-semibold">From {s.sellerName}</h3>
                {s.lines[0]?.sellerNote ? <p className="text-[12px] text-muted-foreground">{s.lines[0].sellerNote}</p> : null}
                <div role="radiogroup" aria-label={`How ${s.sellerName} gets it to you`} className="mt-2 grid grid-cols-2 gap-1.5">
                  <button type="button" role="radio" aria-checked={methods[s.sellerSlug] !== 'pickup'} onClick={() => setMethod(s.sellerSlug, 'delivery')} className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[12.5px] font-medium ${methods[s.sellerSlug] !== 'pickup' ? 'border-foreground bg-foreground text-background' : 'bg-card'}`}>
                    <Truck className="size-3.5" aria-hidden="true" /> {methods[s.sellerSlug] !== 'pickup' && s.deliveryPaise ? `Deliver ${formatINR(s.deliveryPaise)}` : 'Deliver'}
                  </button>
                  <button type="button" role="radio" aria-checked={methods[s.sellerSlug] === 'pickup'} onClick={() => setMethod(s.sellerSlug, 'pickup')} className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[12.5px] font-medium ${methods[s.sellerSlug] === 'pickup' ? 'border-foreground bg-foreground text-background' : 'bg-card'}`}>
                    <Store className="size-3.5" aria-hidden="true" /> Collect, free
                  </button>
                </div>
              </div>
              <ul>
                <AnimatePresence initial={false}>
                  {s.lines.map((l) => (
                    <Line key={l.key} line={l} money={l.money} />
                  ))}
                </AnimatePresence>
              </ul>
            </section>
          ))}
        </div>
      )}
    </Sheet>
  );
}
