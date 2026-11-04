'use client';

/**
 * Send something to a xerox shop: choose the file, say how it should be
 * printed, and every shop near the buyer shows what that job costs there and how far
 * away it is. Nothing is sent until the order: the page count is read from the
 * file in this browser.
 */
import { FileUp, Minus, Plus, Printer, X } from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { ShopCard } from '../market-api.ts';
import { useCart } from '../cart-store.tsx';
import { formatINR, taxableFor } from '../cart.ts';
import { formatKm, type BuyerLocation } from '../geo.ts';
import {
  ALLOWED_PRINT_FILE,
  BINDINGS,
  BINDING_LABEL,
  COLOURS,
  COLOUR_LABEL,
  MAX_COPIES,
  MAX_PAGES,
  MAX_PRINT_BYTES,
  PAPERS,
  PAPER_LABEL,
  PRINT_GST_BP,
  SIDES,
  SIDES_LABEL,
  countPdfPages,
  printLabel,
  printQuote,
  safeFileName,
  type PrintOptions,
} from '../print.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { PageWrap } from '../ui/parts.tsx';
import { OpenBadge } from '../shops/shop-tile.tsx';
import { SetLocationButton } from '../shops/set-location.tsx';

function Segments<T extends string>({ legend, value, options, labels, onChange }: { legend: string; value: T; options: readonly T[]; labels: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)} className={cn('h-10 rounded-xl border px-3.5 text-[13.5px] font-medium', value === o ? 'border-foreground bg-foreground text-background' : 'bg-card hover:border-foreground/40')}>
            {labels[o]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Stepper({ id, label, value, min, max, onChange }: { id: string; label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const clamp = (n: number) => Math.min(max, Math.max(min, Number.isFinite(n) ? Math.floor(n) : min));
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold">
        {label}
      </label>
      <div className="inline-flex h-11 items-center rounded-xl border border-input bg-card">
        <button type="button" onClick={() => onChange(clamp(value - 1))} disabled={value <= min} aria-label={`Fewer ${label.toLowerCase()}`} className="grid size-11 place-items-center disabled:opacity-35">
          <Minus className="size-4" aria-hidden="true" />
        </button>
        <input id={id} type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => onChange(clamp(Number.parseInt(e.target.value, 10)))} className="h-11 w-16 bg-transparent text-center text-[15px] font-semibold tabular-nums outline-none" />
        <button type="button" onClick={() => onChange(clamp(value + 1))} disabled={value >= max} aria-label={`More ${label.toLowerCase()}`} className="grid size-11 place-items-center disabled:opacity-35">
          <Plus className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function PrintStudio({ shops, location, now }: { shops: ShopCard[]; location: BuyerLocation | null; now: number }) {
  const cart = useCart();
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [counted, setCounted] = useState(false);
  const [opts, setOpts] = useState<PrintOptions>({ pages: 10, colour: 'bw', sides: 'double', paper: 'a4', binding: 'none' });
  const [copies, setCopies] = useState(1);
  const near = useMemo(() => (location ? shops.filter((s) => (s.km ?? Infinity) <= 50).slice(0, 8) : shops.slice(0, 8)), [shops, location]);
  const [shopSlug, setShopSlug] = useState<string | null>(near[0]?.slug ?? null);
  const shop = near.find((s) => s.slug === shopSlug) ?? near[0] ?? null;
  const set = <K extends keyof PrintOptions>(k: K, v: PrintOptions[K]) => setOpts((o) => ({ ...o, [k]: v }));

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!ALLOWED_PRINT_FILE.test(f.name)) {
      setFileError('Choose a PDF, a Word, PowerPoint or Excel file, or a photo.');
      return;
    }
    if (f.size > MAX_PRINT_BYTES) {
      setFileError('That file is over 50 MB. Compress it, or take it to the shop on a pen drive.');
      return;
    }
    setFileError(null);
    setFile(safeFileName(f.name));
    setCounted(false);
    if (/\.pdf$/i.test(f.name)) {
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const pages = countPdfPages(new TextDecoder('latin1').decode(bytes));
        if (pages > 0) {
          set('pages', pages);
          setCounted(true);
        }
      } catch {
        /* unreadable here: the buyer types the count */
      }
    } else if (/\.(jpe?g|png)$/i.test(f.name)) {
      set('pages', 1);
      setCounted(true);
    }
  };

  const add = () => {
    if (!shop?.print || !file) return;
    const q = printQuote(opts, shop.print);
    cart.add(
      {
        slug: 'print',
        variantId: `job-${Date.now().toString(36)}`,
        variantLabel: printLabel(opts),
        name: `Print: ${file}`,
        image: { src: '/demo/copier.jpg', alt: 'A photocopier' },
        sellerSlug: shop.slug,
        sellerName: shop.name,
        sellerNote: shop.km !== null ? `${shop.area}, ${formatKm(shop.km)}` : shop.area,
        tiers: [{ minQty: 1, unitPricePaise: taxableFor(q.perCopyPaise, PRINT_GST_BP) }],
        inclUnitPaise: q.perCopyPaise,
        gstRateBp: PRINT_GST_BP,
        quoteAboveQty: null,
        minOrderQty: 1,
        maxQty: MAX_COPIES,
        print: opts,
        fileName: file,
      },
      copies,
    );
    cart.setMethod(shop.slug, 'pickup');
    setFile(null);
    setCounted(false);
    setCopies(1);
  };

  const total = shop?.print ? printQuote(opts, shop.print).perCopyPaise * copies : 0;

  return (
    <PageWrap className="py-5 pb-28 sm:py-7 lg:pb-10">
      <h1 className="flex items-center gap-2.5 text-[26px] font-extrabold leading-tight tracking-[-0.02em] sm:text-[32px]">
        <Printer className="size-7 flex-none text-primary" aria-hidden="true" /> Xerox & print
      </h1>
      <p className="mt-1 text-[14.5px] text-muted-foreground">Send your notes, assignment or project to a shop near you, and collect it when it is ready.</p>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-7">
        <section aria-label="Your print job" className="space-y-5 rounded-2xl border bg-card p-4 sm:p-6">
          <div>
            <input ref={picker} type="file" className="sr-only" id="print-file" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.jpg,.jpeg,.png" onChange={onFile} />
            {file ? (
              <div className="flex items-center gap-3 rounded-xl border bg-muted/50 p-3.5">
                <FileUp className="size-6 flex-none text-primary" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold">{file}</p>
                  <p className="text-[12.5px] text-muted-foreground">{counted ? `We counted ${opts.pages} ${opts.pages === 1 ? 'page' : 'pages'}. Change it below if that is wrong.` : 'Enter the number of pages below.'}</p>
                </div>
                <button type="button" onClick={() => setFile(null)} aria-label="Remove this file" className="grid size-9 flex-none place-items-center rounded-lg hover:bg-muted">
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => picker.current?.click()} className="flex w-full flex-col items-center gap-1.5 rounded-xl border-2 border-dashed border-input p-7 text-center hover:border-primary hover:bg-accent/40">
                <FileUp className="size-8 text-primary" aria-hidden="true" strokeWidth={1.6} />
                <span className="text-[15px] font-semibold">Choose your file</span>
                <span className="text-[12.5px] text-muted-foreground">PDF, Word, PowerPoint, Excel or a photo, up to 50 MB</span>
              </button>
            )}
            {fileError ? (
              <p role="alert" className="mt-2 text-[13px] text-destructive">
                {fileError}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-5">
            <Stepper id="pages" label="Pages" value={opts.pages} min={1} max={MAX_PAGES} onChange={(n) => set('pages', n)} />
            <Stepper id="copies" label="Copies" value={copies} min={1} max={MAX_COPIES} onChange={setCopies} />
          </div>
          <Segments legend="Colour" value={opts.colour} options={COLOURS} labels={COLOUR_LABEL} onChange={(v) => set('colour', v)} />
          <Segments legend="Sides" value={opts.sides} options={SIDES} labels={SIDES_LABEL} onChange={(v) => set('sides', v)} />
          <Segments legend="Paper" value={opts.paper} options={PAPERS} labels={PAPER_LABEL} onChange={(v) => set('paper', v)} />
          <Segments legend="Binding, per copy" value={opts.binding} options={BINDINGS} labels={BINDING_LABEL} onChange={(v) => set('binding', v)} />
          <p className="rounded-xl bg-highlight px-3.5 py-2.5 text-[12.5px] leading-snug text-highlight-foreground">Preview: your file stays on this device for now and does not reach the shop yet. Sending files goes live with the shops themselves.</p>
        </section>

        <section aria-labelledby="print-shops" className="lg:sticky lg:top-[132px] lg:self-start">
          <div className="flex items-center justify-between gap-3">
            <h2 id="print-shops" className="text-[17px] font-bold">
              {location ? 'Shops near you' : 'Choose a shop'}
            </h2>
            {location ? null : <SetLocationButton label="See km" variant="outline" />}
          </div>
          {near.length === 0 ? (
            <div role="status" className="mt-3 rounded-2xl border bg-card p-5 text-[14px] text-muted-foreground">
              No print shops have joined near {location?.label ?? 'you'} yet. Try another location; more shops are joining every week.
            </div>
          ) : (
            <ul role="radiogroup" aria-label="Print shops" className="mt-3 space-y-2">
              {near.map((s) => {
                const on = s.slug === shop?.slug;
                const q = printQuote(opts, s.print!);
                return (
                  <li key={s.slug}>
                    <button type="button" role="radio" aria-checked={on} onClick={() => setShopSlug(s.slug)} className={cn('flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left', on ? 'border-primary shadow-[0_0_0_1px_var(--primary)]' : 'hover:border-foreground/30')}>
                      <span className={cn('grid size-5 flex-none place-items-center rounded-full border', on ? 'border-primary' : 'border-input')} aria-hidden="true">
                        {on ? <span className="size-2.5 rounded-full bg-primary" /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-semibold">{s.name}</span>
                        <span className="block truncate text-[12.5px] text-muted-foreground">
                          {s.km !== null ? `${formatKm(s.km)} · ` : ''}
                          {s.area} · ready in {s.print!.readyMinutes} min
                        </span>
                        <OpenBadge shop={s} now={now} />
                      </span>
                      <span className="flex-none text-right">
                        <span className="block text-[16px] font-bold tabular-nums">{formatINR(q.perCopyPaise * copies)}</span>
                        <span className="block text-[11.5px] tabular-nums text-muted-foreground">{formatINR(q.sidePaise)} a page</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:static lg:mt-3 lg:rounded-2xl lg:border lg:p-4">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] text-muted-foreground">Total, incl. 18% GST</p>
                <p className="text-[22px] font-extrabold tabular-nums tracking-[-0.02em]">{formatINR(total)}</p>
              </div>
              <Button size="lg" onClick={add} disabled={!file || !shop}>
                {file ? 'Add to cart' : 'Choose a file first'}
              </Button>
            </div>
          </div>
        </section>
      </div>
    </PageWrap>
  );
}
