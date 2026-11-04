'use client';

/**
 * The catalogue (S4-PUB-28): every SKU the seller lists, active and retired,
 * as a DataTable. A SKU is created and edited in a dialog that shows the
 * price a parent pays with GST as it is typed; retiring takes it out of every
 * school's store (orders that name it keep it), and there is no delete.
 *
 * A SKU can only be in a category the seller's KYC names; the form offers
 * only those. Parents see it once the seller is approved and a school
 * offers it.
 */
import { useQueryClient } from '@tanstack/react-query';
import { Archive, Armchair, BookOpen, FlaskConical, Laptop, PencilLine, PencilRuler, Plus, RotateCcw, Shirt, ShoppingBag, SprayCan, Trophy, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { postJson } from '../auth/client.ts';
import { DataTable, type Column, type Facet } from '../data/data-table.tsx';
import type { ListSpec } from '../data/list-state.ts';
import type { Page } from '../data/use-list.ts';
import { cn } from '../lib/cn.ts';
import { Badge, StatusDot } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Alert, Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Spinner } from '../ui/motion.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import type { Category, KycState, VendorSku } from '../vendor/model.ts';
import { CATEGORIES, GST_SLABS, gstOn, parseRupees, percent, rupees } from '../vendor/model.ts';
import { PageHead } from './parts.tsx';

export interface SkusPage extends Page<VendorSku> {
  counts: Record<string, Record<string, number>>;
  categories: Category[];
  kycState: KycState | null;
  summary: { active: number; retired: number };
}

export const SKU_SPEC: ListSpec = {
  pageSizes: [10, 25, 50],
  defaultPageSize: 10,
  defaultSort: { id: 'product', desc: false },
  sorts: {
    product: { asc: 'name', desc: 'name' },
    price: { asc: 'lowest', desc: 'highest' },
    updated: { asc: 'newest', desc: 'newest' },
    code: { asc: 'code', desc: 'code' },
  },
  filters: ['category', 'state', 'from', 'to'],
};

export const CATEGORY_LOOK: Record<Category, { label: string; Icon: LucideIcon; cover: string }> = {
  uniforms: { label: 'Uniforms', Icon: Shirt, cover: 'cover-0' },
  books: { label: 'Books', Icon: BookOpen, cover: 'cover-1' },
  stationery: { label: 'Stationery', Icon: PencilRuler, cover: 'cover-3' },
  lab_science: { label: 'Lab and science', Icon: FlaskConical, cover: 'cover-2' },
  sports: { label: 'Sports', Icon: Trophy, cover: 'cover-4' },
  furniture: { label: 'Furniture', Icon: Armchair, cover: 'cover-5' },
  tech: { label: 'Tech', Icon: Laptop, cover: 'cover-0' },
  housekeeping: { label: 'Housekeeping', Icon: SprayCan, cover: 'cover-1' },
};

/** The product's cover photograph, or its category's face until it has one. */
export function SkuThumb({ sku, size = 'size-11' }: { sku: VendorSku; size?: string }) {
  const cover = sku.images?.find((i) => i.cover) ?? sku.images?.[0];
  const look = CATEGORY_LOOK[sku.category];
  if (cover) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/api/vendor/skus/${sku.id}/images/${cover.id}`} alt="" className={cn(size, 'flex-none rounded-[12px] object-cover shadow-soft', sku.state === 'retired' && 'opacity-45 grayscale')} />;
  }
  return (
    <span className={cn('grid flex-none place-items-center rounded-[12px] text-white shadow-soft', size, look.cover, sku.state === 'retired' && 'opacity-45 grayscale')}>
      <look.Icon className="size-5" aria-hidden="true" />
    </span>
  );
}

interface Form {
  skuCode: string;
  name: string;
  category: Category | '';
  variant: string;
  hsn: string;
  gstRateBp: string;
  price: string;
}

const FIELD_WORDS: Record<string, string> = {
  skuCode: 'Letters, digits, dot, dash or underscore - up to 40, starting with a letter or digit.',
  name: 'Give it a name, up to 160 characters.',
  category: 'Choose a category your KYC lists.',
  variant: 'Up to 80 characters.',
  hsn: 'An HSN is 4, 6 or 8 digits.',
  gstRateBp: 'Choose the GST slab for this HSN.',
  unitPricePaise: 'Enter a price between ₹0.01 and ₹1,00,000.',
};

function SkuDialog({ open, onOpenChange, sku, categories, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; sku: VendorSku | null; categories: Category[]; onSaved: (s: VendorSku, created: boolean) => void }) {
  const blank: Form = { skuCode: '', name: '', category: categories[0] ?? '', variant: '', hsn: '', gstRateBp: '500', price: '' };
  const [f, setF] = useState<Form>(blank);
  const [busy, setBusy] = useState(false);
  const [field, setField] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setField(null);
    setError(null);
    setF(
      sku
        ? { skuCode: sku.skuCode, name: sku.name, category: sku.category, variant: sku.variant ?? '', hsn: sku.hsn, gstRateBp: String(sku.gstRateBp), price: (sku.unitPricePaise / 100).toFixed(2) }
        : { ...blank, category: categories[0] ?? '' },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sku]);

  const paise = parseRupees(f.price);
  const rate = Number(f.gstRateBp);
  const save = async () => {
    setError(null);
    setField(null);
    if (paise === null) return setField('unitPricePaise');
    setBusy(true);
    const body = sku
      ? { name: f.name, variant: f.variant || null, hsn: f.hsn, gstRateBp: rate, unitPricePaise: paise }
      : { skuCode: f.skuCode.trim(), name: f.name, category: f.category, variant: f.variant || null, hsn: f.hsn, gstRateBp: rate, unitPricePaise: paise };
    const r = await postJson<VendorSku>(sku ? `/api/vendor/skus/${sku.id}` : '/api/vendor/skus', body);
    setBusy(false);
    if (r.ok) {
      onSaved(r.data, !sku);
      onOpenChange(false);
      return;
    }
    const bad = r.detail?.['field'];
    if (typeof bad === 'string') setField(bad);
    if (r.error === 'conflict') setField('skuCode');
    setError(
      r.error === 'conflict'
        ? 'You already have a SKU with that code.'
        : r.error === 'invalid' && bad === 'category'
          ? 'Your KYC does not list this category.'
          : r.error === 'offline'
            ? 'You are offline. Nothing was saved.'
            : typeof bad === 'string'
              ? null
              : 'That did not save. Try again in a moment.',
    );
  };
  const fe = (k: string) => (field === k ? (k === 'skuCode' && error ? error : FIELD_WORDS[k]) ?? null : null);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      className="sm:max-w-xl"
      title={sku ? `Edit ${sku.name}` : 'List a new SKU'}
      description={sku ? 'A new price applies to the next order; orders already placed keep theirs.' : 'It goes on sale at the schools that choose to offer it.'}
      closeLabel="Close"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy || categories.length === 0}>
            {busy ? <Spinner /> : null}
            {sku ? 'Save changes' : 'List SKU'}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {error && field !== 'skuCode' ? <Alert>{error}</Alert> : null}
        {categories.length === 0 ? <Alert tone="info">Choose what you sell in KYC first - a SKU can only be in a category your KYC lists.</Alert> : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="sku-name" label="Product name" error={fe('name')} className="sm:col-span-2">
            <Input id="sku-name" value={f.name} placeholder="Winter blazer, navy" onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field id="sku-code" label="SKU code" hint={sku ? 'A code never changes.' : 'Your own code, unique to you.'} error={fe('skuCode')}>
            <Input id="sku-code" value={f.skuCode} disabled={!!sku} placeholder="SLU-BLZ-32" onChange={(e) => setF({ ...f, skuCode: e.target.value })} className="font-mono" />
          </Field>
          <Field id="sku-variant" label="Variant" hint="Size, colour or age, if any." error={fe('variant')}>
            <Input id="sku-variant" value={f.variant} placeholder="Size 32" onChange={(e) => setF({ ...f, variant: e.target.value })} />
          </Field>
          <Field id="sku-category" label="Category" error={fe('category')}>
            <Select value={f.category} onValueChange={(v) => setF({ ...f, category: v as Category })} disabled={!!sku}>
              <SelectTrigger id="sku-category" className="h-11 w-full rounded-control">
                <SelectValue placeholder="Choose" />
              </SelectTrigger>
              <SelectContent>
                {(sku ? [sku.category] : categories).map((c) => (
                  <SelectItem key={c} value={c}>
                    {CATEGORY_LOOK[c].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field id="sku-hsn" label="HSN" error={fe('hsn')}>
            <Input id="sku-hsn" inputMode="numeric" value={f.hsn} placeholder="6203" maxLength={8} onChange={(e) => setF({ ...f, hsn: e.target.value.replace(/\D/g, '').slice(0, 8) })} className="font-mono" />
          </Field>
          <Field id="sku-gst" label="GST slab" error={fe('gstRateBp')}>
            <Select value={f.gstRateBp} onValueChange={(v) => setF({ ...f, gstRateBp: v })}>
              <SelectTrigger id="sku-gst" className="h-11 w-full rounded-control">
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
          <Field id="sku-price" label="Price before GST" error={fe('unitPricePaise')}>
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground">₹</span>
              <Input id="sku-price" inputMode="decimal" value={f.price} placeholder="1,600.00" onChange={(e) => setF({ ...f, price: e.target.value })} className="pl-8 tabular" />
            </div>
          </Field>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-[16px] border bg-gradient-to-r from-accent/70 to-card p-4" aria-live="polite">
          <div>
            <p className="text-[13px] text-muted-foreground">A parent pays</p>
            <p className="text-[22px] font-semibold tracking-[-0.02em] text-ink tabular">{paise ? rupees(paise + gstOn(paise, rate)) : '₹0.00'}</p>
          </div>
          <p className="text-right text-[13px] text-muted-foreground">
            {paise ? `${rupees(paise)} + ${rupees(gstOn(paise, rate))} GST` : 'Enter a price'}
            <br />
            at {percent(rate)}
          </p>
        </div>
      </form>
    </Dialog>
  );
}

function RetireButton({ sku, onDone }: { sku: VendorSku; onDone: (s: VendorSku) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retiring = sku.state === 'active';
  const go = async () => {
    setBusy(true);
    setError(null);
    const r = await postJson<VendorSku>(`/api/vendor/skus/${sku.id}`, { state: retiring ? 'retired' : 'active' });
    setBusy(false);
    if (r.ok) {
      setOpen(false);
      onDone(r.data);
    } else setError(r.error === 'offline' ? 'You are offline. Nothing changed.' : 'That did not go through. Try again.');
  };
  return (
    <>
      <Button variant="ghost" size="xs" onClick={() => setOpen(true)} data-action={retiring ? 'retire' : 'restore'}>
        {retiring ? <Archive aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}
        {retiring ? 'Retire' : 'Restore'}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={retiring ? `Retire ${sku.name}?` : `Put ${sku.name} back on sale?`}
        description={retiring ? 'It leaves every school’s store at once. Orders already placed keep it.' : 'Schools that offered it before can offer it again.'}
        closeLabel="Close"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant={retiring ? 'danger' : 'default'} onClick={() => void go()} disabled={busy}>
              {busy ? <Spinner /> : null}
              {retiring ? 'Retire SKU' : 'Restore SKU'}
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-muted-foreground">
          {sku.skuCode}
          {sku.variant ? ` · ${sku.variant}` : ''} · {rupees(sku.unitTotalPaise)} with GST
        </p>
        {error ? <Alert className="mt-4">{error}</Alert> : null}
      </Dialog>
    </>
  );
}

export function CatalogueApp({ startNew = false }: { startNew?: boolean }) {
  const client = useQueryClient();
  const [creating, setCreating] = useState(startNew);
  const [categories, setCategories] = useState<Category[]>([...CATEGORIES]);
  const [toast, setToast] = useState<string | null>(null);
  const refresh = (msg: string) => {
    setToast(msg);
    void client.invalidateQueries({ queryKey: ['list'] });
  };

  const columns: Column<VendorSku>[] = [
    {
      id: 'product',
      header: 'Product',
      enableHiding: false,
      cell: ({ row }) => {
        const s = row.original;
        const look = CATEGORY_LOOK[s.category];
        return (
          <div className="flex min-w-[14rem] items-center gap-3">
            <SkuThumb sku={s} />
            <div className="min-w-0">
              <p className={cn('truncate font-semibold', s.state === 'retired' ? 'text-muted-foreground' : 'text-ink')}>{s.name}</p>
              <p className="truncate text-[13px] text-muted-foreground">{s.variant ?? look.label}</p>
            </div>
          </div>
        );
      },
    },
    { id: 'code', header: 'SKU', cell: ({ row }) => <span className="font-mono text-[13px] text-ink">{row.original.skuCode}</span> },
    { id: 'category', header: 'Category', cell: ({ row }) => <span className="text-ink">{CATEGORY_LOOK[row.original.category].label}</span> },
    {
      id: 'tax',
      header: 'HSN · GST',
      cell: ({ row }) => (
        <span className="text-[13px] text-muted-foreground">
          <span className="font-mono text-ink">{row.original.hsn}</span> · {percent(row.original.gstRateBp)}
        </span>
      ),
    },
    {
      id: 'price',
      header: 'Parent pays',
      className: 'text-right',
      cell: ({ row }) => (
        <div className="text-right">
          <p className="font-semibold text-ink tabular">{rupees(row.original.unitTotalPaise)}</p>
          <p className="text-[12px] text-muted-foreground tabular">{rupees(row.original.unitPricePaise)} + GST</p>
        </div>
      ),
    },
    {
      id: 'state',
      header: 'State',
      cell: ({ row }) => (
        <Badge variant={row.original.state === 'active' ? 'mint' : 'neutral'}>
          <StatusDot />
          {row.original.state === 'active' ? 'On sale' : 'Retired'}
        </Badge>
      ),
    },
    {
      id: 'updated',
      header: 'Updated',
      hiddenByDefault: true,
      cell: ({ row }) => <span className="text-[13px] text-muted-foreground">{new Date(row.original.updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>,
    },
    {
      id: 'actions',
      header: '',
      enableHiding: false,
      cell: ({ row }) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="xs" asChild data-action="edit">
            <a href={`/catalogue/${row.original.id}`}>
              <PencilLine aria-hidden="true" /> Edit
            </a>
          </Button>
          <RetireButton sku={row.original} onDone={(s) => refresh(s.state === 'retired' ? `${s.name} is retired. It has left every school’s store.` : `${s.name} is back on sale.`)} />
        </div>
      ),
    },
  ];

  const facets: Facet<SkusPage>[] = [
    { name: 'category', title: 'Category', options: CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LOOK[c].label })), counts: (p) => p.counts['category'] ?? {} },
    { name: 'state', title: 'State', options: [{ value: 'active', label: 'On sale' }, { value: 'retired', label: 'Retired' }], counts: (p) => p.counts['state'] ?? {} },
  ];

  return (
    <div data-view="catalogue">
      <PageHead
        title="Catalogue"
        body="What you sell, priced before GST. Each school chooses which of these its parents can buy."
        actions={
          <Button onClick={() => setCreating(true)} data-action="new">
            <Plus aria-hidden="true" /> New SKU
          </Button>
        }
      />
      {toast ? (
        <Alert tone="success" className="mb-5">
          {toast}
        </Alert>
      ) : null}
      <DataTable<VendorSku, SkusPage>
        id="catalogue"
        url="/api/vendor/skus"
        label="Catalogue"
        spec={SKU_SPEC}
        columns={columns}
        rowId={(s) => s.id}
        facets={facets}
        dates
        searchPlaceholder="Search name, code or HSN"
        signInHref="/sign-in?reason=expired&next=/catalogue"
        above={(p) => {
          if (p && p.categories.join() !== categories.join()) queueMicrotask(() => setCategories(p.categories));
          return p && p.kycState && p.kycState !== 'approved' ? (
            <Alert tone="info">Your SKUs are saved, but no school can offer them until your KYC is approved.</Alert>
          ) : null;
        }}
        card={(s) => (
          <div className="flex items-center gap-3">
            <SkuThumb sku={s} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-ink">{s.name}</p>
              <p className="truncate text-[13px] text-muted-foreground">
                {s.skuCode}
                {s.variant ? ` · ${s.variant}` : ''}
              </p>
            </div>
            <div className="text-right">
              <p className="font-semibold text-ink tabular">{rupees(s.unitTotalPaise)}</p>
              <a href={`/catalogue/${s.id}`} className="text-[13px] font-semibold text-primary">
                Edit
              </a>
            </div>
          </div>
        )}
        empty={{
          title: 'Your catalogue is empty',
          body: 'List your first SKU',
          view: (
            <div className="grid place-items-center gap-3 px-6 py-16 text-center" data-state="empty">
              <span className="grid size-14 place-items-center rounded-2xl bg-accent text-primary">
                <ShoppingBag className="size-6" aria-hidden="true" />
              </span>
              <p className="text-lg font-semibold text-ink">Your catalogue is empty</p>
              <p className="max-w-sm text-[15px] text-muted-foreground">List what you sell - a blazer in each size, a notebook, a geometry box. Schools pick from here.</p>
              <Button size="sm" onClick={() => setCreating(true)}>
                <Plus aria-hidden="true" /> List your first SKU
              </Button>
            </div>
          ),
        }}
      />
      <SkuDialog
        open={creating}
        onOpenChange={(o) => {
          if (!o) setCreating(false);
        }}
        sku={null}
        categories={categories}
        onSaved={(s, created) => {
          if (created) window.location.assign(`/catalogue/${s.id}?new=1`);
          else refresh(`${s.name} is saved. The new price applies to the next order.`);
        }}
      />
    </div>
  );
}
