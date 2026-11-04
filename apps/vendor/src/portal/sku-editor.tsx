'use client';

/**
 * One product, edited beside a preview of how buyers see it (S4-PUB-31, on
 * S4-MKT-05): photographs dragged into order with a cover, the description and
 * specifications, variants with stock each, bulk price tiers and the basics.
 *
 * Every save answers with the whole product, and the page redraws from that,
 * so the preview shows what is saved rather than what was typed. What has not
 * been saved says so beside its own button.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check, ImagePlus, PackageCheck, Plus, Star, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { csrfToken, postJson } from '../auth/client.ts';
import { cn } from '../lib/cn.ts';
import { Badge, StatusDot } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Alert, Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Spinner, useOnline } from '../ui/motion.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { StateView } from '../ui/states.tsx';
import type { SkuImage, SkuPriceTier, SkuSpecification, SkuVariant, VendorSku } from '../vendor/model.ts';
import { GST_SLABS, gstOn, parseRupees, percent, rupees } from '../vendor/model.ts';
import { CATEGORY_LOOK, SkuThumb } from './catalogue.tsx';
import { ReadError, getJson, useSignInOnExpiry } from './data.ts';
import { PageHead, Panel } from './parts.tsx';

const MAX_IMAGES = 8;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_TIERS = 6;

type Apply = (sku: VendorSku) => void;
type Act = (body: Record<string, unknown>) => Promise<string | null>;

const FIELD_WORDS: Record<string, string> = {
  description: 'A description can be up to 5,000 characters.',
  specifications: 'Each specification needs a name (up to 60) and a value (up to 300).',
  size: 'Give it a size or a colour, up to 40 characters.',
  colour: 'Give it a size or a colour, up to 40 characters.',
  stock: 'Stock is a whole number, 0 or more.',
  unitPricePaise: 'Enter a price between ₹0.01 and ₹1,00,000.',
  change: 'Enter how many units, as a whole number.',
  tiers: 'Each tier needs a different quantity of 2 or more, and a price.',
  altText: 'Describe the photograph, up to 200 characters.',
  name: 'Give it a name, up to 160 characters.',
  hsn: 'An HSN is 4, 6 or 8 digits.',
};

function wordsFor(error: string, field?: unknown): string {
  if (typeof field === 'string' && FIELD_WORDS[field]) return FIELD_WORDS[field] as string;
  switch (error) {
    case 'offline':
      return 'You are offline. Nothing was saved.';
    case 'tooLarge':
      return 'That photograph is over 5 MB.';
    case 'notAPicture':
      return 'That is not a JPEG, PNG or WebP picture.';
    case 'tooMany':
      return `A product has at most ${MAX_IMAGES} photographs.`;
    case 'conflict':
      return 'That clashes with something already on this product.';
    case 'forbidden':
      return 'This account cannot change the catalogue.';
    case 'busy':
      return 'Too many changes at once. Wait a moment and try again.';
    default:
      return 'That did not save. Try again in a moment.';
  }
}

function Saved({ at }: { at: number | null }) {
  if (!at) return null;
  return (
    <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="inline-flex items-center gap-1 text-[13px] font-medium text-success" role="status">
      <Check className="size-3.5" aria-hidden="true" /> Saved
    </motion.span>
  );
}

function SaveRow({ busy, dirty, at, error, onSave, label = 'Save' }: { busy: boolean; dirty: boolean; at: number | null; error: string | null; onSave: () => void; label?: string }) {
  return (
    <div className="mt-5 grid gap-3">
      {error ? <Alert>{error}</Alert> : null}
      <div className="flex items-center gap-3">
        <Button size="sm" onClick={onSave} disabled={busy || !dirty}>
          {busy ? <Spinner /> : null}
          {label}
        </Button>
        {dirty ? <span className="text-[13px] text-muted-foreground">Not saved yet</span> : <Saved at={at} />}
      </div>
    </div>
  );
}

/** One section's save: its busy flag, its error, and when it last went through. */
function useSave(act: Act) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const run = async (body: Record<string, unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const problem = await act(body);
    setBusy(false);
    if (problem) {
      setError(problem);
      return false;
    }
    setAt(Date.now());
    return true;
  };
  return { busy, error, at, run, setError };
}

// ---------------------------------------------------------------- photographs

const imageUrl = (skuId: string, image: SkuImage): string => `/api/vendor/skus/${skuId}/images/${image.id}`;

function Photos({ sku, act, apply }: { sku: VendorSku; act: Act; apply: Apply }) {
  const images = sku.images ?? [];
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const upload = async (files: File[]) => {
    setError(null);
    const room = MAX_IMAGES - images.length;
    if (files.length > room) setError(`A product has at most ${MAX_IMAGES} photographs. The first ${Math.max(room, 0)} went up.`);
    for (const file of files.slice(0, Math.max(room, 0))) {
      if (file.size > MAX_IMAGE_BYTES) {
        setError(`${file.name} is over 5 MB.`);
        continue;
      }
      setUploading((n) => n + 1);
      const token = await csrfToken();
      const form = new FormData();
      form.set('image', file);
      form.set('altText', sku.name);
      try {
        const response = await fetch(`/api/vendor/skus/${sku.id}/images`, { method: 'POST', credentials: 'same-origin', headers: { 'x-csrf-token': token ?? '' }, body: form });
        const data = (await response.json()) as VendorSku & { error?: string };
        if (response.ok) apply(data);
        else setError(wordsFor(data.error ?? 'server'));
      } catch {
        setError(wordsFor(navigator.onLine ? 'server' : 'offline'));
      }
      setUploading((n) => n - 1);
    }
  };

  const reorder = async (from: number, to: number) => {
    if (from === to || to < 0 || to >= images.length) return;
    const ids = images.map((i) => i.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved as string);
    const problem = await act({ action: 'orderImages', imageIds: ids });
    if (problem) setError(problem);
  };

  const run = async (body: Record<string, unknown>) => {
    setError(null);
    const problem = await act(body);
    if (problem) setError(problem);
  };

  return (
    <Panel title="Photographs" description={`Up to ${MAX_IMAGES}, 5 MB each. Drag to put them in order; the cover is what buyers see first.`}>
      {error ? <Alert className="mb-4">{error}</Alert> : null}
      <div
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          // Files dropped from the desktop; a photograph being reordered has none.
          const files = [...e.dataTransfer.files];
          if (files.length) {
            e.preventDefault();
            void upload(files);
          }
        }}
      >
        {images.map((image, i) => (
          <motion.figure
            key={image.id}
            layout
            className={cn('group relative overflow-hidden rounded-[14px] border bg-muted', image.cover && 'ring-2 ring-primary')}
            data-image={image.id}
          >
            <div
              draggable
              onDragStart={() => setDragged(i)}
              onDragEnd={() => setDragged(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                if (dragged !== null) {
                  e.preventDefault();
                  e.stopPropagation();
                  void reorder(dragged, i);
                  setDragged(null);
                }
              }}
              className="aspect-square cursor-grab active:cursor-grabbing"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(sku.id, image)} alt={image.altText} className="size-full object-cover" draggable={false} />
            </div>
            {image.cover ? <Badge variant="default" className="absolute left-2 top-2">Cover</Badge> : null}
            <figcaption className="grid gap-1.5 p-2">
              <Input
                aria-label={`Description of photograph ${i + 1}`}
                defaultValue={image.altText}
                maxLength={200}
                className="h-9 text-[13px]"
                onBlur={(e) => {
                  const next = e.target.value.trim();
                  if (next && next !== image.altText) void run({ action: 'altText', imageId: image.id, altText: next });
                }}
              />
              <div className="flex items-center justify-between">
                <span className="flex">
                  <Button variant="ghost" size="icon" className="size-9" aria-label={`Move photograph ${i + 1} earlier`} disabled={i === 0} onClick={() => void reorder(i, i - 1)}>
                    <ArrowLeft aria-hidden="true" />
                  </Button>
                  <Button variant="ghost" size="icon" className="size-9" aria-label={`Move photograph ${i + 1} later`} disabled={i === images.length - 1} onClick={() => void reorder(i, i + 1)}>
                    <ArrowRight aria-hidden="true" />
                  </Button>
                </span>
                <span className="flex">
                  <Button variant="ghost" size="icon" className="size-9" aria-label={`Make photograph ${i + 1} the cover`} aria-pressed={image.cover} disabled={image.cover} onClick={() => void run({ action: 'cover', imageId: image.id })}>
                    <Star aria-hidden="true" />
                  </Button>
                  <Button variant="ghost" size="icon" className="size-9 text-destructive" aria-label={`Remove photograph ${i + 1}`} onClick={() => void run({ action: 'removeImage', imageId: image.id })}>
                    <Trash2 aria-hidden="true" />
                  </Button>
                </span>
              </div>
            </figcaption>
          </motion.figure>
        ))}
        {images.length < MAX_IMAGES ? (
          <button
            type="button"
            onClick={() => picker.current?.click()}
            disabled={uploading > 0}
            className="grid min-h-[12rem] place-items-center gap-2 rounded-[14px] border-2 border-dashed border-input bg-card p-4 text-center transition-colors hover:border-primary/50 hover:bg-accent/50"
            data-action="add-photo"
          >
            <span className="grid justify-items-center gap-2">
              {uploading ? <Spinner className="text-primary" /> : <ImagePlus className="size-7 text-primary" aria-hidden="true" />}
              <span className="text-[14px] font-semibold text-ink">{uploading ? 'Uploading' : 'Add photographs'}</span>
              <span className="text-[12px] text-muted-foreground">or drop them here</span>
            </span>
          </button>
        ) : null}
        <input
          ref={picker}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="sr-only"
          aria-label="Choose photographs"
          tabIndex={-1}
          onChange={(e) => {
            void upload([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>
    </Panel>
  );
}

// -------------------------------------------------------------------- details

function Details({ sku, act }: { sku: VendorSku; act: Act }) {
  const [description, setDescription] = useState(sku.description ?? '');
  const [specs, setSpecs] = useState<SkuSpecification[]>(sku.specifications ?? []);
  const save = useSave(act);
  const held = sku.specifications ?? [];
  const dirty = description.trim() !== (sku.description ?? '') || JSON.stringify(specs) !== JSON.stringify(held);
  return (
    <Panel title="What it is" description="Plain words on the product page, then the facts a buyer compares.">
      <Field id="sku-description" label="Description">
        <textarea
          id="sku-description"
          rows={5}
          maxLength={5000}
          value={description}
          placeholder="Single-breasted winter blazer in navy wool blend, with the school's crest stitched on the pocket."
          onChange={(e) => setDescription(e.target.value)}
          className="w-full rounded-control border border-input bg-card px-3.5 py-2.5 text-[15px] text-ink outline-none transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"
        />
      </Field>
      <div className="mt-5">
        <p className="mb-2 text-sm font-semibold text-ink">Specifications</p>
        <ul className="grid gap-2">
          {specs.map((s, i) => (
            <li key={i} className="grid grid-cols-[1fr_1.4fr_auto] items-center gap-2">
              <Input aria-label={`Specification ${i + 1} name`} value={s.name} maxLength={60} placeholder="Material" onChange={(e) => setSpecs(specs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <Input aria-label={`Specification ${i + 1} value`} value={s.value} maxLength={300} placeholder="65% polyester, 35% cotton" onChange={(e) => setSpecs(specs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
              <Button variant="ghost" size="icon" aria-label={`Remove specification ${i + 1}`} onClick={() => setSpecs(specs.filter((_, j) => j !== i))}>
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => setSpecs([...specs, { name: '', value: '' }])} data-action="add-spec">
          <Plus aria-hidden="true" /> Add a specification
        </Button>
      </div>
      <SaveRow busy={save.busy} dirty={dirty} at={save.at} error={save.error} onSave={() => void save.run({ action: 'details', description, specifications: specs })} />
    </Panel>
  );
}

// ------------------------------------------------------------- variants, stock

function VariantRow({ skuId, variant, act }: { skuId: string; variant: SkuVariant; act: Act }) {
  const [size, setSize] = useState(variant.size ?? '');
  const [colour, setColour] = useState(variant.colour ?? '');
  const [stock, setStock] = useState(String(variant.stock));
  const [price, setPrice] = useState(variant.unitPricePaise === null ? '' : (variant.unitPricePaise / 100).toFixed(2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paise = price.trim() ? parseRupees(price) : null;
  const dirty =
    size.trim() !== (variant.size ?? '') || colour.trim() !== (variant.colour ?? '') || Number(stock) !== variant.stock || paise !== variant.unitPricePaise;

  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const problem = await act(body);
    setBusy(false);
    if (problem) setError(problem);
  };
  return (
    <li className="grid gap-2 rounded-[14px] border bg-card p-3" data-variant={skuId}>
      <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_6rem_8rem_auto]">
        <Field id={`v-size-${variant.id}`} label="Size">
          <Input id={`v-size-${variant.id}`} value={size} maxLength={40} onChange={(e) => setSize(e.target.value)} />
        </Field>
        <Field id={`v-colour-${variant.id}`} label="Colour">
          <Input id={`v-colour-${variant.id}`} value={colour} maxLength={40} onChange={(e) => setColour(e.target.value)} />
        </Field>
        <Field id={`v-stock-${variant.id}`} label="Stock">
          <Input id={`v-stock-${variant.id}`} inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value.replace(/\D/g, ''))} className="tabular" />
        </Field>
        <Field id={`v-price-${variant.id}`} label="Own price">
          <Input id={`v-price-${variant.id}`} inputMode="decimal" value={price} placeholder="Same" onChange={(e) => setPrice(e.target.value)} className="tabular" />
        </Field>
        <div className="col-span-2 flex gap-1 sm:col-span-1">
          <Button size="sm" disabled={busy || !dirty} onClick={() => void send({ action: 'updateVariant', variantId: variant.id, size, colour, stock: Number(stock), unitPricePaise: paise })}>
            {busy ? <Spinner /> : 'Save'}
          </Button>
          <Button variant="ghost" size="icon" aria-label={`Remove ${[variant.size, variant.colour].filter(Boolean).join(' ')}`} disabled={busy} onClick={() => void send({ action: 'removeVariant', variantId: variant.id })}>
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      </div>
      {error ? <Alert>{error}</Alert> : null}
    </li>
  );
}

function Stock({ sku, act }: { sku: VendorSku; act: Act }) {
  const variants = sku.variants ?? [];
  const blank = { size: '', colour: '', stock: '0', price: '' };
  const [draft, setDraft] = useState(blank);
  const [change, setChange] = useState('');
  const add = useSave(act);
  const adjust = useSave(act);
  const units = Number(change);
  const paise = draft.price.trim() ? parseRupees(draft.price) : null;

  return (
    <Panel title="Sizes and stock" description="Give each size or colour its own stock, and a price if it differs. Sold out means it cannot be ordered.">
      {variants.length === 0 ? (
        <div className="mb-5 flex flex-wrap items-end gap-3 rounded-[14px] bg-accent/50 p-4">
          <div>
            <p className="text-[13px] text-muted-foreground">In stock</p>
            <p className="text-[26px] font-semibold leading-none tracking-[-0.02em] text-ink tabular" data-stock>
              {(sku.stock ?? 0).toLocaleString('en-IN')}
            </p>
          </div>
          <Field id="stock-change" label="Units" className="w-24">
            <Input id="stock-change" inputMode="numeric" value={change} placeholder="50" onChange={(e) => setChange(e.target.value.replace(/\D/g, ''))} className="tabular" />
          </Field>
          <Button
            size="sm"
            variant="outline"
            disabled={adjust.busy || !units}
            data-action="stock-in"
            onClick={() => void adjust.run({ action: 'stock', change: units }).then((done) => done && setChange(''))}
          >
            <PackageCheck aria-hidden="true" /> Received
          </Button>
          <Button size="sm" variant="ghost" disabled={adjust.busy || !units} onClick={() => void adjust.run({ action: 'stock', change: -units }).then((done) => done && setChange(''))}>
            Gone
          </Button>
          {adjust.error ? <Alert className="w-full">{adjust.error}</Alert> : null}
        </div>
      ) : null}

      <ul className="grid gap-2">
        {variants.map((v) => (
          <VariantRow key={v.id} skuId={sku.id} variant={v} act={act} />
        ))}
      </ul>

      <form
        className="mt-3 grid grid-cols-2 items-end gap-2 rounded-[14px] border border-dashed border-input p-3 sm:grid-cols-[1fr_1fr_6rem_8rem_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          void add.run({ action: 'addVariant', size: draft.size, colour: draft.colour, stock: Number(draft.stock), unitPricePaise: paise }).then((done) => done && setDraft(blank));
        }}
      >
        <Field id="v-new-size" label="Size">
          <Input id="v-new-size" value={draft.size} maxLength={40} placeholder="32" onChange={(e) => setDraft({ ...draft, size: e.target.value })} />
        </Field>
        <Field id="v-new-colour" label="Colour">
          <Input id="v-new-colour" value={draft.colour} maxLength={40} placeholder="Navy" onChange={(e) => setDraft({ ...draft, colour: e.target.value })} />
        </Field>
        <Field id="v-new-stock" label="Stock">
          <Input id="v-new-stock" inputMode="numeric" value={draft.stock} onChange={(e) => setDraft({ ...draft, stock: e.target.value.replace(/\D/g, '') })} className="tabular" />
        </Field>
        <Field id="v-new-price" label="Own price">
          <Input id="v-new-price" inputMode="decimal" value={draft.price} placeholder="Same" onChange={(e) => setDraft({ ...draft, price: e.target.value })} className="tabular" />
        </Field>
        <Button type="submit" size="sm" variant="outline" className="col-span-2 sm:col-span-1" disabled={add.busy} data-action="add-variant">
          {add.busy ? <Spinner /> : <Plus aria-hidden="true" />} Add
        </Button>
      </form>
      {add.error ? <Alert className="mt-3">{add.error}</Alert> : null}
    </Panel>
  );
}

// ------------------------------------------------------------------- bulk tiers

function Tiers({ sku, act }: { sku: VendorSku; act: Act }) {
  type Row = { quantity: string; price: string };
  const fromSku = (t: SkuPriceTier[] = []): Row[] => t.map((x) => ({ quantity: String(x.minQuantity), price: (x.unitPricePaise / 100).toFixed(2) }));
  const [rows, setRows] = useState<Row[]>(fromSku(sku.tiers));
  const save = useSave(act);
  const dirty = JSON.stringify(rows) !== JSON.stringify(fromSku(sku.tiers));
  const parsed = rows.map((r) => ({ minQuantity: Number(r.quantity), unitPricePaise: parseRupees(r.price) ?? 0 }));
  return (
    <Panel title="Bulk prices" description={`A school buying more pays less. Up to ${MAX_TIERS} steps, priced before GST; the list price is ${rupees(sku.unitPricePaise)}.`}>
      <ul className="grid gap-2">
        {rows.map((r, i) => {
          const paise = parseRupees(r.price);
          return (
            <li key={i} className="grid grid-cols-[6rem_1fr_auto] items-end gap-2 sm:grid-cols-[7rem_10rem_1fr_auto]">
              <Field id={`t-qty-${i}`} label="From">
                <Input id={`t-qty-${i}`} inputMode="numeric" value={r.quantity} placeholder="50" onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, quantity: e.target.value.replace(/\D/g, '') } : x)))} className="tabular" />
              </Field>
              <Field id={`t-price-${i}`} label="Each">
                <Input id={`t-price-${i}`} inputMode="decimal" value={r.price} placeholder="1,450.00" onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} className="tabular" />
              </Field>
              <p className="col-span-3 row-start-2 text-[13px] text-muted-foreground sm:col-span-1 sm:row-start-auto sm:pb-3">{paise ? `${rupees(paise + gstOn(paise, sku.gstRateBp))} with GST` : ''}</p>
              <Button variant="ghost" size="icon" aria-label={`Remove step ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          );
        })}
      </ul>
      <Button variant="outline" size="sm" className="mt-3" disabled={rows.length >= MAX_TIERS} onClick={() => setRows([...rows, { quantity: '', price: '' }])} data-action="add-tier">
        <Plus aria-hidden="true" /> Add a step
      </Button>
      <SaveRow busy={save.busy} dirty={dirty} at={save.at} error={save.error} onSave={() => void save.run({ action: 'tiers', tiers: parsed })} />
    </Panel>
  );
}

// ----------------------------------------------------------------------- basics

function Basics({ sku, apply }: { sku: VendorSku; apply: Apply }) {
  const [name, setName] = useState(sku.name);
  const [hsn, setHsn] = useState(sku.hsn);
  const [rate, setRate] = useState(String(sku.gstRateBp));
  const [price, setPrice] = useState((sku.unitPricePaise / 100).toFixed(2));
  const paise = parseRupees(price);
  const dirty = name.trim() !== sku.name || hsn !== sku.hsn || Number(rate) !== sku.gstRateBp || paise !== sku.unitPricePaise;
  const save = useSave(async (body) => {
    const r = await postJson<VendorSku>(`/api/vendor/skus/${sku.id}`, body);
    if (r.ok) {
      apply(r.data);
      return null;
    }
    return wordsFor(r.error, r.detail?.['field']);
  });
  return (
    <Panel title="Name, tax and price" description="A new price applies to the next order; orders already placed keep theirs.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="b-name" label="Product name" className="sm:col-span-2">
          <Input id="b-name" value={name} maxLength={160} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field id="b-hsn" label="HSN">
          <Input id="b-hsn" inputMode="numeric" value={hsn} maxLength={8} onChange={(e) => setHsn(e.target.value.replace(/\D/g, ''))} className="font-mono" />
        </Field>
        <Field id="b-gst" label="GST slab">
          <Select value={rate} onValueChange={setRate}>
            <SelectTrigger id="b-gst" className="h-11 w-full rounded-control">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GST_SLABS.map((s) => (
                <SelectItem key={s} value={String(s)}>
                  {percent(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field id="b-price" label="Price before GST" hint={paise ? `${rupees(paise + gstOn(paise, Number(rate)))} with GST` : undefined} error={paise === null && price.trim() ? FIELD_WORDS['unitPricePaise'] : null}>
          <Input id="b-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className="tabular" />
        </Field>
      </div>
      <SaveRow busy={save.busy} dirty={dirty && paise !== null} at={save.at} error={save.error} onSave={() => void save.run({ name, hsn, gstRateBp: Number(rate), unitPricePaise: paise })} />
    </Panel>
  );
}

// ---------------------------------------------------------------------- preview

function Preview({ sku }: { sku: VendorSku }) {
  const images = sku.images ?? [];
  const cover = images.find((i) => i.cover) ?? images[0];
  const variants = sku.variants ?? [];
  const tiers = sku.tiers ?? [];
  const stock = sku.totalStock ?? sku.stock ?? 0;
  const lowest = tiers.length ? tiers[tiers.length - 1] : null;
  const missing = [
    images.length === 0 ? 'Add a photograph' : null,
    sku.description ? null : 'Write a description',
    (sku.specifications ?? []).length ? null : 'Add a specification or two',
    stock > 0 ? null : 'Add stock: it shows as sold out',
  ].filter((m): m is string => m !== null);
  const look = CATEGORY_LOOK[sku.category];
  return (
    <aside className="grid gap-4 lg:sticky lg:top-24" aria-label="How buyers see this product" data-view="preview">
      <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">How buyers see it</p>
      <div className="overflow-hidden rounded-[18px] border bg-card shadow-card">
        <div className={cn('relative grid aspect-[4/3] place-items-center', cover ? 'bg-muted' : look.cover)}>
          {cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageUrl(sku.id, cover)} alt={cover.altText} className="absolute inset-0 size-full object-cover" />
          ) : (
            <look.Icon className="size-12 text-white/85" aria-hidden="true" />
          )}
          {stock === 0 ? <Badge variant="neutral" className="absolute left-3 top-3">Sold out</Badge> : null}
        </div>
        <div className="p-4">
          <p className="text-[12px] font-medium text-muted-foreground">{look.label}</p>
          <p className="mt-0.5 font-semibold leading-snug text-ink">{sku.name}</p>
          <p className="mt-2 text-[22px] font-semibold tracking-[-0.02em] text-ink tabular">{rupees(sku.unitTotalPaise)}</p>
          <p className="text-[12px] text-muted-foreground">including {percent(sku.gstRateBp)} GST</p>
          {lowest ? (
            <p className="mt-2 rounded-lg bg-accent px-2.5 py-1.5 text-[13px] font-medium text-accent-foreground">
              {rupees(lowest.unitTotalPaise)} each at {lowest.minQuantity.toLocaleString('en-IN')}+
            </p>
          ) : null}
          {variants.length ? (
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {variants.slice(0, 8).map((v) => (
                <li key={v.id} className={cn('rounded-md border px-2 py-0.5 text-[12px] font-medium', v.stock === 0 ? 'border-dashed text-muted-foreground line-through' : 'text-ink')}>
                  {[v.size, v.colour].filter(Boolean).join(' · ')}
                </li>
              ))}
              {variants.length > 8 ? <li className="px-1 py-0.5 text-[12px] text-muted-foreground">+{variants.length - 8}</li> : null}
            </ul>
          ) : null}
          {sku.description ? <p className="mt-3 line-clamp-3 text-[13px] text-muted-foreground">{sku.description}</p> : null}
          {(sku.specifications ?? []).length ? (
            <dl className="mt-3 grid gap-1 border-t pt-3 text-[13px]">
              {(sku.specifications ?? []).slice(0, 4).map((s, i) => (
                <div key={i} className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">{s.name}</dt>
                  <dd className="text-right font-medium text-ink">{s.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      </div>
      {missing.length ? (
        <div className="rounded-[14px] border bg-card p-4" data-view="missing">
          <p className="text-sm font-semibold text-ink">Before it sells well</p>
          <ul className="mt-2 grid gap-1.5 text-[13px] text-muted-foreground">
            {missing.map((m) => (
              <li key={m} className="flex items-center gap-2">
                <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
                {m}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <Alert tone="success">This product has everything a buyer looks for.</Alert>
      )}
    </aside>
  );
}

// ------------------------------------------------------------------------- page

function Back({ children }: { children?: ReactNode }) {
  return (
    <a href="/catalogue" className="inline-flex items-center gap-1.5 text-[14px] font-medium text-muted-foreground hover:text-ink">
      <ArrowLeft className="size-4" aria-hidden="true" /> {children ?? 'Catalogue'}
    </a>
  );
}

export function SkuEditorSkeleton() {
  return (
    <div data-state="loading" aria-busy="true">
      <Skeleton className="h-5" width={90} />
      <Skeleton className="mt-4 h-9" width={320} />
      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid gap-5">
          <Skeleton className="h-64 rounded-card" />
          <Skeleton className="h-72 rounded-card" />
        </div>
        <Skeleton className="h-96 rounded-card" />
      </div>
    </div>
  );
}

export function SkuEditor({ id }: { id: string }) {
  const online = useOnline();
  const client = useQueryClient();
  const key = ['sku', id];
  const q = useQuery<VendorSku, Error>({ queryKey: key, queryFn: () => getJson<VendorSku>(`/api/vendor/skus/${id}`), staleTime: 30_000, retry: false });
  useSignInOnExpiry(q.error);
  const { refetch, error: readError } = q;
  useEffect(() => {
    if (online && readError instanceof ReadError && readError.kind === 'offline') void refetch();
  }, [online, readError, refetch]);

  const apply: Apply = (sku) => client.setQueryData(key, sku);
  const act: Act = async (body) => {
    const r = await postJson<VendorSku>(`/api/vendor/skus/${id}/detail`, body);
    if (r.ok) {
      apply(r.data);
      return null;
    }
    return wordsFor(r.error, r.detail?.['field']);
  };

  if (q.isPending) return <SkuEditorSkeleton />;
  if (q.isError) {
    const kind = q.error instanceof ReadError ? q.error.kind : 'server';
    return (
      <div>
        <Back />
        <StateView
          className="mt-6"
          kind={kind === 'notFound' ? 'notFound' : kind === 'forbidden' ? 'forbidden' : !online || kind === 'offline' ? 'offline' : 'error'}
          {...(kind === 'notFound' ? { title: 'That product is not in your catalogue', body: 'It may belong to another seller, or the link may be wrong.' } : {})}
          {...(kind === 'notFound' || kind === 'forbidden' ? {} : { onRetry: () => void refetch() })}
        />
      </div>
    );
  }

  const sku = q.data;
  return (
    <div data-view="sku-editor">
      <div className="mb-4">
        <Back />
      </div>
      <PageHead
        title={
          <span className="flex items-center gap-3">
            <SkuThumb sku={sku} />
            <span className="min-w-0">{sku.name}</span>
          </span>
        }
        body={`${sku.skuCode} · ${CATEGORY_LOOK[sku.category].label}`}
        actions={
          <Badge variant={sku.state === 'active' ? 'mint' : 'neutral'}>
            <StatusDot />
            {sku.state === 'active' ? 'On sale' : 'Retired'}
          </Badge>
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid gap-5">
          <Photos sku={sku} act={act} apply={apply} />
          <Details sku={sku} act={act} />
          <Stock sku={sku} act={act} />
          <Tiers sku={sku} act={act} />
          <Basics sku={sku} apply={apply} />
        </div>
        <Preview sku={sku} />
      </div>
      <p className="mt-6 flex items-center gap-2 text-[13px] text-muted-foreground">
        <Upload className="size-3.5" aria-hidden="true" /> Photographs are re-encoded when they arrive, so the location and camera details in the file are removed.
      </p>
    </div>
  );
}
