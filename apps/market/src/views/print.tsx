'use client';

/**
 * Send something to a xerox shop: choose the files, say how each should print
 * (which pages of a PDF, what size a photo), and every shop near the buyer shows
 * what the whole job costs there and how far away it is. Nothing is sent until
 * the order: pages are read and drawn from the file in this browser.
 */
import { FileText, FileUp, ImageIcon, Lock, Minus, Plus, Printer, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { ShopCard } from '../market-api.ts';
import { useCart } from '../cart-store.tsx';
import { feeLabel, formatINR, taxableFor } from '../cart.ts';
import { formatKm, type BuyerLocation } from '../geo.ts';
import {
  ALLOWED_PRINT_FILE,
  BINDINGS,
  BINDING_LABEL,
  COLOURS,
  COLOUR_LABEL,
  IMAGE_FILE,
  IMAGE_FINISHES,
  IMAGE_FINISH_LABEL,
  IMAGE_FITS,
  IMAGE_FIT_LABEL,
  MAX_COPIES,
  MAX_JOB_FILES,
  MAX_PAGES,
  MAX_PRINT_BYTES,
  PAPERS,
  PAPER_LABEL,
  PRINT_GST_BP,
  SIDES,
  SIDES_LABEL,
  cannotPrint,
  countPdfPages,
  formatPageRange,
  printLabel,
  quoteJob,
  safeFileName,
  validPrintOptions,
  type ImageFinish,
  type ImageFit,
  type PrintBinding,
  type PrintColour,
  type PrintOptions,
  type PrintPaper,
  type PrintRates,
  type PrintSides,
} from '../print.ts';
import { cn } from '../lib/cn.ts';
import { openPdf } from '../print/pdf.ts';
import { PagePicker, type PageChoice } from '../print/page-picker.tsx';
import { ImagePreview, ImageSizePicker, sizedFor, type ImagePick } from '../print/image-size.tsx';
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
          <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)} className={cn('min-h-10 rounded-xl border px-3.5 py-1.5 text-[13.5px] font-medium', value === o ? 'border-foreground bg-foreground text-background' : 'bg-card hover:border-foreground/40')}>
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

/** One file in the job, with its own settings. The file itself stays here, in the browser. */
interface DocItem {
  kind: 'document';
  id: string;
  name: string;
  copies: number;
  file: File;
  doc: PDFDocumentProxy | null;
  /** Pages in the file, where they could be read. */
  total: number | null;
  /** Typed by the buyer for a file whose pages cannot be read here (Word, Excel). */
  typedPages: number;
  allPages: boolean;
  choice: PageChoice;
  colour: PrintColour;
  sides: PrintSides;
  paper: PrintPaper;
  binding: PrintBinding;
}

interface ImgItem {
  kind: 'image';
  id: string;
  name: string;
  copies: number;
  file: File;
  src: string;
  pxW: number;
  pxH: number;
  pick: ImagePick;
  colour: PrintColour;
  finish: ImageFinish;
  fit: ImageFit;
}

type Item = DocItem | ImgItem;

/** The item as the job the shop and the server read; null while its settings are incomplete. */
function jobOf(item: Item): PrintOptions | null {
  if (item.kind === 'image') {
    const job: PrintOptions = { kind: 'image', size: item.pick.size, widthMm: item.pick.widthMm, heightMm: item.pick.heightMm, colour: item.colour, finish: item.finish, fit: item.fit };
    return validPrintOptions(job) ? job : null;
  }
  const common = { kind: 'document' as const, colour: item.colour, sides: item.sides, paper: item.paper, binding: item.binding, totalPages: item.total };
  if (item.total === null) {
    const job: PrintOptions = { ...common, pages: item.typedPages };
    return validPrintOptions(job) ? job : null;
  }
  if (item.allPages || item.choice.pages?.length === item.total) return { ...common, pages: item.total };
  if (!item.choice.pages?.length) return null;
  const job: PrintOptions = { ...common, pages: item.choice.pages.length, pageRange: formatPageRange(item.choice.pages) };
  return validPrintOptions(job) ? job : null;
}

/** What the whole job costs at a shop, or why that shop cannot do it. */
function jobTotal(items: Item[], rates: PrintRates): { totalPaise: number } | { cannot: string } {
  let totalPaise = 0;
  for (const item of items) {
    const job = jobOf(item);
    if (!job) continue;
    const why = cannotPrint(job, rates);
    if (why) return { cannot: why };
    const q = quoteJob(job, rates);
    if (!q) return { cannot: 'Cannot print this' };
    totalPaise += q.perCopyPaise * item.copies;
  }
  return { totalPaise };
}

const PDF_TROUBLE = {
  locked: 'is locked with a password. Remove the password and choose it again.',
  unreadable: 'could not be opened. It may be damaged; try saving it as a PDF again.',
} as const;

const newId = (): string => `f${Math.random().toString(36).slice(2, 10)}`;

function readImage(file: File): Promise<{ src: string; pxW: number; pxH: number } | null> {
  const src = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ src, pxW: img.naturalWidth, pxH: img.naturalHeight });
    img.onerror = () => {
      URL.revokeObjectURL(src);
      resolve(null);
    };
    img.src = src;
  });
}

function letGo(item: Item): void {
  if (item.kind === 'image') URL.revokeObjectURL(item.src);
  else void item.doc?.destroy();
}

function ItemCard({ item, priced, onChange, onRemove }: { item: Item; priced: number | null; onChange: (patch: Partial<DocItem> | Partial<ImgItem>) => void; onRemove: () => void }) {
  const Icon = item.kind === 'image' ? ImageIcon : FileText;
  const job = jobOf(item);
  return (
    <article aria-label={item.name} className="rounded-2xl border bg-card">
      <header className="flex items-center gap-3 border-b p-3 sm:px-4">
        <Icon className="size-5 flex-none text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[14px] font-semibold">{item.name}</h3>
          <p className="truncate text-[12.5px] text-muted-foreground">{job ? printLabel(job) : 'Finish the settings below'}</p>
        </div>
        {priced !== null ? <span className="flex-none text-[15px] font-bold tabular-nums">{formatINR(priced)}</span> : null}
        <button type="button" onClick={onRemove} aria-label={`Remove ${item.name}`} className="grid size-9 flex-none place-items-center rounded-lg hover:bg-muted">
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>
      <div className="space-y-4 p-3 sm:p-4">
        {item.kind === 'image' ? (
          <>
            <ImagePreview src={item.src} alt={`Preview of ${item.name}`} widthMm={item.pick.widthMm} heightMm={item.pick.heightMm} fit={item.fit} greyscale={item.colour === 'bw'} />
            <ImageSizePicker idPrefix={item.id} value={item.pick} pxW={item.pxW} pxH={item.pxH} onChange={(pick) => onChange({ pick })} />
            <Segments legend="Fit on the paper" value={item.fit} options={IMAGE_FITS} labels={IMAGE_FIT_LABEL} onChange={(fit) => onChange({ fit })} />
            <Segments legend="Colour" value={item.colour} options={COLOURS} labels={COLOUR_LABEL} onChange={(colour) => onChange({ colour })} />
            <Segments legend="Paper" value={item.finish} options={IMAGE_FINISHES} labels={IMAGE_FINISH_LABEL} onChange={(finish) => onChange({ finish })} />
            <Stepper id={`${item.id}-copies`} label="Prints" value={item.copies} min={1} max={MAX_COPIES} onChange={(copies) => onChange({ copies })} />
          </>
        ) : (
          <>
            {item.total !== null ? (
              <>
                <fieldset>
                  <legend className="mb-1.5 text-[13px] font-semibold">Which pages? This file has {item.total} {item.total === 1 ? 'page' : 'pages'}.</legend>
                  <div className="flex flex-wrap gap-2">
                    {[true, false].map((all) => (
                      <button key={String(all)} type="button" aria-pressed={item.allPages === all} onClick={() => onChange({ allPages: all })} className={cn('min-h-10 rounded-xl border px-3.5 py-1.5 text-[13.5px] font-medium', item.allPages === all ? 'border-foreground bg-foreground text-background' : 'bg-card hover:border-foreground/40')}>
                        {all ? 'All pages' : 'Choose pages'}
                      </button>
                    ))}
                  </div>
                </fieldset>
                {item.allPages ? null : <PagePicker doc={item.doc} total={item.total} value={item.choice} idPrefix={item.id} onChange={(choice) => onChange({ choice })} />}
              </>
            ) : (
              <div>
                <Stepper id={`${item.id}-pages`} label="Pages" value={item.typedPages} min={1} max={MAX_PAGES} onChange={(typedPages) => onChange({ typedPages })} />
                <p className="mt-1.5 text-[12.5px] text-muted-foreground">We can’t read the pages of this kind of file here, so enter how many to print. The shop checks the count against the file.</p>
              </div>
            )}
            <Segments legend="Colour" value={item.colour} options={COLOURS} labels={COLOUR_LABEL} onChange={(colour) => onChange({ colour })} />
            <Segments legend="Sides" value={item.sides} options={SIDES} labels={SIDES_LABEL} onChange={(sides) => onChange({ sides })} />
            <Segments legend="Paper" value={item.paper} options={PAPERS} labels={PAPER_LABEL} onChange={(paper) => onChange({ paper })} />
            <Segments legend="Binding, per copy" value={item.binding} options={BINDINGS} labels={BINDING_LABEL} onChange={(binding) => onChange({ binding })} />
            <Stepper id={`${item.id}-copies`} label="Copies" value={item.copies} min={1} max={MAX_COPIES} onChange={(copies) => onChange({ copies })} />
          </>
        )}
      </div>
    </article>
  );
}

export function PrintStudio({ shops, location, now, live = false, signedIn = true }: { shops: ShopCard[]; location: BuyerLocation | null; now: number; live?: boolean; signedIn?: boolean }) {
  const cart = useCart();
  const picker = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [trouble, setTrouble] = useState<string[]>([]);
  const [reading, setReading] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const near = useMemo(() => (location ? shops.filter((s) => (s.km ?? Infinity) <= 50).slice(0, 8) : shops.slice(0, 8)), [shops, location]);
  const [shopSlug, setShopSlug] = useState<string | null>(near[0]?.slug ?? null);

  const held = useRef<Item[]>([]);
  held.current = items;
  useEffect(() => () => held.current.forEach(letGo), []);

  const costs = useMemo(() => new Map(near.map((s) => [s.slug, jobTotal(items, s.print!)])), [near, items]);
  const canDo = (slug: string) => 'totalPaise' in (costs.get(slug) ?? { cannot: '' });
  // The chosen shop, or the nearest that can do this job once the job outgrows it.
  const shop = near.find((s) => s.slug === shopSlug && canDo(s.slug)) ?? near.find((s) => canDo(s.slug)) ?? null;

  const addFiles = useCallback(async (files: File[]) => {
    const problems: string[] = [];
    const room = MAX_JOB_FILES - held.current.length;
    if (files.length > room) problems.push(`A job can hold ${MAX_JOB_FILES} files. Add the rest as a second job.`);
    const accepted = files.slice(0, Math.max(room, 0));
    setReading((n) => n + accepted.length);
    for (const file of accepted) {
      const name = safeFileName(file.name) || 'Your file';
      try {
        if (!ALLOWED_PRINT_FILE.test(file.name)) {
          problems.push(`${name}: send a PDF or a photo. Save a Word, PowerPoint or Excel file as a PDF first.`);
        } else if (file.size > MAX_PRINT_BYTES) {
          problems.push(`${name} is over 50 MB. Compress it, or take it to the shop on a pen drive.`);
        } else if (IMAGE_FILE.test(file.name)) {
          const img = await readImage(file);
          if (!img) {
            problems.push(`${name} could not be opened as a picture.`);
          } else {
            const item: ImgItem = { kind: 'image', id: newId(), name, file, copies: 1, ...img, pick: sizedFor('r4x6', img.pxW, img.pxH), colour: 'colour', finish: 'plain', fit: 'fit' };
            setItems((list) => [...list, item]);
          }
        } else {
          const base = { kind: 'document' as const, id: newId(), name, file, copies: 1, doc: null, total: null, typedPages: 1, allPages: true, choice: { text: '', pages: null }, colour: 'bw' as const, sides: 'single' as const, paper: 'a4' as const, binding: 'none' as const };
          if (/\.pdf$/i.test(file.name)) {
            const opened = await openPdf(file);
            if (opened.ok) {
              const total = Math.min(opened.doc.numPages, MAX_PAGES);
              setItems((list) => [...list, { ...base, doc: opened.doc, total, choice: { text: formatPageRange(Array.from({ length: total }, (_, i) => i + 1)), pages: Array.from({ length: total }, (_, i) => i + 1) } }]);
            } else if (opened.reason === 'unavailable') {
              // The reader itself did not load (a dropped connection): the job still works by count.
              const hint = countPdfPages(new TextDecoder('latin1').decode(new Uint8Array(await file.arrayBuffer())));
              setItems((list) => [...list, { ...base, typedPages: hint || 1 }]);
            } else {
              problems.push(`${name} ${PDF_TROUBLE[opened.reason]}`);
            }
          } else {
            setItems((list) => [...list, base]);
          }
        }
      } finally {
        setReading((n) => n - 1);
      }
    }
    setTrouble(problems);
  }, []);

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (files.length) void addFiles(files);
  };
  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragging(false);
    const files = [...e.dataTransfer.files];
    if (files.length) void addFiles(files);
  };

  const patch = (id: string, next: Partial<DocItem> | Partial<ImgItem>) => setItems((list) => list.map((i) => (i.id === id ? ({ ...i, ...next } as Item) : i)));
  const remove = (id: string) =>
    setItems((list) => {
      const gone = list.find((i) => i.id === id);
      if (gone) letGo(gone);
      return list.filter((i) => i.id !== id);
    });

  const ready = items.length > 0 && items.every((i) => jobOf(i) !== null);
  const cost = shop ? costs.get(shop.slug) : undefined;
  const total = cost && 'totalPaise' in cost ? cost.totalPaise : 0;
  const unfinished = items.some((i) => jobOf(i) === null);

  /** On the live site each file goes up first: the server reads and scans it, and an order names what it kept. */
  const uploadAll = async (): Promise<Map<string, string> | null> => {
    const ids = new Map<string, string>();
    for (const item of items) {
      const form = new FormData();
      form.append('file', item.file, item.name);
      let status = 0;
      let data: Record<string, unknown> = {};
      try {
        const r = await fetch('/api/print-files', { method: 'POST', body: form });
        status = r.status;
        data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
      } catch {
        /* status stays 0 */
      }
      if (status !== 201 || typeof data['id'] !== 'string') {
        setTrouble([status === 401 ? 'You have been signed out. Sign in again to send your files.' : status === 0 ? `${item.name} could not be sent. Check your connection and try again.` : `${item.name}: ${typeof data['message'] === 'string' ? data['message'] : 'it could not be sent. Try again.'}`]);
        return null;
      }
      ids.set(item.id, data['id']);
    }
    return ids;
  };

  const add = async () => {
    if (!shop?.print || !ready || sending) return;
    let fileIds = new Map<string, string>();
    if (live) {
      setSending(true);
      setTrouble([]);
      const sent = await uploadAll();
      setSending(false);
      if (!sent) return;
      fileIds = sent;
    }
    for (const item of items) {
      const job = jobOf(item)!;
      const q = quoteJob(job, shop.print);
      if (!q) return;
      cart.add(
        {
          slug: 'print',
          variantId: `job-${newId()}`,
          variantLabel: printLabel(job),
          name: `Print: ${item.name}`,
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
          print: job,
          fileName: item.name,
          fileId: fileIds.get(item.id),
        },
        item.copies,
      );
    }
    cart.setMethod(shop.slug, 'pickup');
    items.forEach(letGo);
    setItems([]);
    setTrouble([]);
  };

  return (
    <PageWrap className="py-5 pb-28 sm:py-7 lg:pb-10">
      <h1 className="flex items-center gap-2.5 text-[26px] font-extrabold leading-tight tracking-[-0.02em] sm:text-[32px]">
        <Printer className="size-7 flex-none text-primary" aria-hidden="true" /> Xerox & print
      </h1>
      <p className="mt-1 text-[14.5px] text-muted-foreground">Send PDFs and photos to a shop near you. Choose the pages or the size, pay online, and collect when it is ready.</p>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-7">
        <section aria-label="Your print job" className="min-w-0 space-y-4">
          <input ref={picker} type="file" multiple className="sr-only" id="print-file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={onPick} />
          <button
            type="button"
            onClick={() => picker.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn('flex w-full flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed bg-card text-center hover:border-primary hover:bg-accent/40', items.length ? 'p-4' : 'p-8', dragging ? 'border-primary bg-accent/40' : 'border-input')}
          >
            <FileUp className="size-8 text-primary" aria-hidden="true" strokeWidth={1.6} />
            <span className="text-[15px] font-semibold">{items.length ? 'Add another file' : 'Choose your files'}</span>
            <span className="text-[12.5px] text-muted-foreground">PDFs and photos, up to 50 MB each. Save a Word file as a PDF first.</span>
          </button>
          {reading > 0 ? (
            <p role="status" className="text-[13px] text-muted-foreground">
              Reading your file…
            </p>
          ) : null}
          {trouble.length ? (
            <ul role="alert" className="space-y-1 rounded-xl border border-destructive/40 bg-destructive/5 px-3.5 py-2.5 text-[13px] text-destructive">
              {trouble.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          ) : null}
          {items.map((item) => {
            const job = jobOf(item);
            const q = job && shop?.print ? quoteJob(job, shop.print) : null;
            return <ItemCard key={item.id} item={item} priced={q ? q.perCopyPaise * item.copies : null} onChange={(next) => patch(item.id, next)} onRemove={() => remove(item.id)} />;
          })}
          <p className="flex items-start gap-2 rounded-xl border bg-card px-3.5 py-2.5 text-[12.5px] leading-snug text-muted-foreground">
            <Lock className="mt-0.5 size-3.5 flex-none text-primary" aria-hidden="true" />
            The shop can open your file only after you pay, and only the shop you chose.
          </p>
          {live ? (
            <p className="text-[12.5px] leading-snug text-muted-foreground">Your file is deleted within a week of collecting your order, or within a day if you do not order.</p>
          ) : (
            <p className="rounded-xl bg-highlight px-3.5 py-2.5 text-[12.5px] leading-snug text-highlight-foreground">Preview: your files stay on this device for now and do not reach the shop yet. Sending files goes live with the shops themselves.</p>
          )}
        </section>

        <section aria-labelledby="print-shops" className="min-w-0 lg:sticky lg:top-[132px] lg:self-start">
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
                const c = costs.get(s.slug);
                const cannot = c && 'cannot' in c ? c.cannot : null;
                return (
                  <li key={s.slug}>
                    <button type="button" role="radio" aria-checked={on} disabled={cannot !== null} onClick={() => setShopSlug(s.slug)} className={cn('flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left', on ? 'border-primary shadow-[0_0_0_1px_var(--primary)]' : cannot ? 'opacity-55' : 'hover:border-foreground/30')}>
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
                        {cannot ? (
                          <span className="block max-w-[6.5rem] text-[12px] font-medium leading-tight text-muted-foreground">{cannot}</span>
                        ) : items.length && c && 'totalPaise' in c ? (
                          <span className="block text-[16px] font-bold tabular-nums">{formatINR(c.totalPaise)}</span>
                        ) : (
                          <>
                            <span className="block text-[14px] font-bold tabular-nums">{formatINR(s.print!.bwPaise)}</span>
                            <span className="block text-[11.5px] text-muted-foreground">a B&W page</span>
                          </>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {items.length > 0 && !shop && near.length > 0 ? (
            <p role="alert" className="mt-2 text-[13px] text-destructive">
              No shop nearby can do all of this. Try black and white, or plain paper.
            </p>
          ) : null}
          <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:static lg:mt-3 lg:rounded-2xl lg:border lg:p-4">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] text-muted-foreground">Total, incl. 18% GST</p>
                <p className="text-[22px] font-extrabold tabular-nums tracking-[-0.02em]">{formatINR(total)}</p>
                {cart.fee && cart.fee.rateBp > 0 ? <p className="text-[11.5px] text-muted-foreground">{feeLabel(cart.fee)} platform fee added in the cart</p> : null}
              </div>
              {live && !signedIn ? (
                <Button asChild size="lg">
                  <a href="/sign-in?next=/print">Sign in to send files</a>
                </Button>
              ) : (
                <Button size="lg" onClick={() => void add()} disabled={!ready || !shop || sending}>
                  {sending ? 'Sending your files…' : items.length === 0 ? 'Choose a file first' : unfinished ? 'Finish the settings' : 'Add to cart'}
                </Button>
              )}
            </div>
          </div>
        </section>
      </div>
    </PageWrap>
  );
}
