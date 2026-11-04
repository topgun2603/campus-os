'use client';

/**
 * Your shop (S4-PUB-33): what kind it is, where it is, when it is open and what
 * it offers. It is the shop owner's own to change, on a phone, with no one
 * else's review; orders already placed keep the place they named.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, BookOpen, Check, Factory, PenLine, Printer, Shirt, Store, Trophy, Truck, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { postJson } from '../auth/client.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Alert, CheckboxField, Field } from '../ui/form.tsx';
import { Input } from '../ui/input.tsx';
import { Spinner, useOnline } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { StateView, stateOf } from '../ui/states.tsx';
import { SHOP_KINDS, checkShop, clockToMinutes, minutesToClock, type ShopField, type ShopKind, type VendorShop } from '../vendor/model.ts';
import { errorKind, getJson, useSignInOnExpiry } from './data.ts';
import { PageHead, Panel } from './parts.tsx';
import { ShopPin } from './shop-pin.tsx';

const KIND: Record<ShopKind, { label: string; Icon: LucideIcon }> = {
  xerox: { label: 'Xerox and print', Icon: Printer },
  stationery: { label: 'Stationery', Icon: PenLine },
  uniforms: { label: 'Uniforms', Icon: Shirt },
  books: { label: 'Books', Icon: BookOpen },
  sports: { label: 'Sports', Icon: Trophy },
  maker: { label: 'Maker or wholesaler', Icon: Factory },
};

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const READY: [number, string][] = [
  [15, '15 min'],
  [30, '30 min'],
  [60, '1 hour'],
  [120, '2 hours'],
  [240, '4 hours'],
  [1440, 'Next day'],
];

const chip = (on: boolean) => cn('min-h-10 rounded-[12px] border px-3 py-1.5 text-[14px] font-medium', on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-ink hover:border-primary/40');

export function ShopApp() {
  const client = useQueryClient();
  const online = useOnline();
  const q = useQuery({ queryKey: ['shop'], queryFn: () => getJson<VendorShop>('/api/vendor/shop') });
  useSignInOnExpiry(q.error);
  const [draft, setDraft] = useState<VendorShop | null>(null);
  const [errors, setErrors] = useState<Partial<Record<ShopField, string>>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (q.data && !draft) setDraft(q.data);
  }, [q.data, draft]);

  if (q.isError) {
    const kind = stateOf(errorKind(q.error, online));
    return (
      <div data-view="shop">
        <PageHead title="Your shop" />
        <div className="rounded-card border bg-card shadow-soft">
          <StateView kind={kind} onRetry={kind === 'forbidden' ? undefined : () => void q.refetch()} />
        </div>
      </div>
    );
  }
  if (!draft) return <ShopSkeleton />;

  const set = <K extends keyof VendorShop>(k: K, v: VendorShop[K]) => {
    setDraft((d) => (d ? { ...d, [k]: v } : d));
    // What was wrong with a field stops being said the moment it is changed; saving checks it again.
    setErrors((e) => {
      const { [k as ShopField]: _gone, ...rest } = e;
      return rest;
    });
    setNotice(null);
  };

  const save = async () => {
    const problems = checkShop(draft);
    setErrors(problems);
    if (Object.keys(problems).length > 0) {
      setNotice({ tone: 'error', text: Object.values(problems)[0] as string });
      return;
    }
    setBusy(true);
    setNotice(null);
    const r = await postJson<VendorShop>('/api/vendor/shop', draft);
    setBusy(false);
    if (r.ok) {
      setDraft(r.data);
      client.setQueryData(['shop'], r.data);
      setNotice({ tone: 'success', text: 'Saved. Buyers near you can now see this.' });
    } else {
      setNotice({ tone: 'error', text: r.error === 'offline' ? 'You are offline. Nothing was saved.' : r.error === 'forbidden' ? 'Your account cannot change this shop.' : 'That did not save. Check the details and try again.' });
    }
  };

  const placed = draft.lat !== null && draft.lng !== null;

  return (
    <div data-view="shop" className="pb-24 lg:pb-0">
      <PageHead title="Your shop" body="Tell buyers what you sell, where you are and when you are open." />
      {!online ? (
        <Alert tone="offline" className="mb-5">
          You are offline. You can keep editing, but saving needs a connection.
        </Alert>
      ) : null}
      <div className="grid gap-5">
        <Panel title="What kind of shop is it?">
          <div role="radiogroup" aria-label="Kind of shop" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {SHOP_KINDS.map((k) => {
              const { label, Icon } = KIND[k];
              const on = draft.kind === k;
              return (
                <button key={k} type="button" role="radio" aria-checked={on} onClick={() => set('kind', k)} className={cn('flex min-h-[4.5rem] flex-col items-start justify-between gap-2 rounded-[14px] border p-3 text-left', on ? 'border-primary bg-accent' : 'bg-card hover:border-primary/40')}>
                  <span className="flex w-full items-center justify-between">
                    <Icon className={cn('size-5', on ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
                    {on ? <Check className="size-4 text-primary" aria-hidden="true" /> : null}
                  </span>
                  <span className="text-[14px] font-medium leading-tight text-ink">{label}</span>
                </button>
              );
            })}
          </div>
          {errors.kind ? (
            <p role="alert" className="mt-2 text-[13px] text-destructive">
              {errors.kind}
            </p>
          ) : null}
        </Panel>

        <Panel title="Where is it?" description="Buyers see this, and how far it is from them in km.">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field id="shop-address" label="Door number and street" error={errors.address}>
                <Input id="shop-address" autoComplete="street-address" maxLength={200} value={draft.address ?? ''} onChange={(e) => set('address', e.target.value)} placeholder="12, Main Road, opposite the bus stand" />
              </Field>
            </div>
            <Field id="shop-area" label="Area" error={errors.area}>
              <Input id="shop-area" maxLength={80} value={draft.area ?? ''} onChange={(e) => set('area', e.target.value)} placeholder="Whitefield" />
            </Field>
            <Field id="shop-city" label="City or town" error={errors.city}>
              <Input id="shop-city" maxLength={80} value={draft.city ?? ''} onChange={(e) => set('city', e.target.value)} placeholder="Bengaluru" />
            </Field>
            <Field id="shop-pin" label="PIN code" error={errors.pin}>
              <Input id="shop-pin" inputMode="numeric" autoComplete="postal-code" maxLength={6} value={draft.pin ?? ''} onChange={(e) => set('pin', e.target.value.replace(/\D/g, ''))} placeholder="560066" />
            </Field>
          </div>
          <div className="mt-5">
            <ShopPin
              lat={draft.lat}
              lng={draft.lng}
              error={errors.place}
              onChange={(lat, lng) => {
                setDraft((d) => (d ? { ...d, lat, lng } : d));
                setErrors((e) => {
                  const { place: _gone, ...rest } = e;
                  return rest;
                });
                setNotice(null);
              }}
            />
          </div>
        </Panel>

        <Panel title="When are you open?">
          <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
            <Field id="shop-opens" label="Opens">
              <Input id="shop-opens" type="time" value={minutesToClock(draft.opensMin)} onChange={(e) => { const m = clockToMinutes(e.target.value); if (m !== null) set('opensMin', m); }} />
            </Field>
            <Field id="shop-closes" label="Closes" error={errors.closesMin}>
              <Input id="shop-closes" type="time" value={minutesToClock(draft.closesMin)} onChange={(e) => { const m = clockToMinutes(e.target.value); if (m !== null && m > 0) set('closesMin', m); }} />
            </Field>
          </div>
          <fieldset className="mt-4">
            <legend className="mb-1.5 text-[14px] font-medium text-ink">Closed one day a week?</legend>
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={draft.closedOn === null} onClick={() => set('closedOn', null)} className={chip(draft.closedOn === null)}>
                Open every day
              </button>
              {DAYS.map((d, i) => (
                <button key={d} type="button" aria-pressed={draft.closedOn === i} onClick={() => set('closedOn', i)} className={chip(draft.closedOn === i)}>
                  {d}
                </button>
              ))}
            </div>
          </fieldset>
        </Panel>

        <Panel title="What do you offer?" description="Switch off anything you do not want. You can change this at any time.">
          <div className="grid gap-2.5">
            <CheckboxField id="offers-pickup" checked={draft.offersPickup} onChange={(v) => set('offersPickup', v)}>
              <Service Icon={Store} title="Collect from the shop" body={placed ? 'Buyers order, then show a code at your counter.' : 'Buyers order, then show a code at your counter. Needs the pin on the map.'} />
            </CheckboxField>
            <CheckboxField id="offers-delivery" checked={draft.offersDelivery} onChange={(v) => set('offersDelivery', v)}>
              <Service Icon={Truck} title="Delivery" body="You send the order to the buyer." />
            </CheckboxField>
            <CheckboxField id="offers-cod" checked={draft.offersCod} onChange={(v) => set('offersCod', v)}>
              <Service Icon={Banknote} title="Cash on delivery" body="Buyers pay you in hand when it reaches them, up to ₹50,000 an order. Anything collected from your shop is paid online first. Cash orders start once the marketplace opens them." />
            </CheckboxField>
          </div>
          <fieldset className="mt-5">
            <legend className="mb-1.5 text-[14px] font-medium text-ink">How soon is a collection order ready?</legend>
            <div className="flex flex-wrap gap-2">
              {READY.map(([m, label]) => (
                <button key={m} type="button" aria-pressed={draft.readyMinutes === m} onClick={() => set('readyMinutes', m)} className={chip(draft.readyMinutes === m)}>
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
          <a href="/print/rates" className="mt-5 flex items-center gap-3 rounded-[14px] border p-3.5 hover:border-primary/40" data-part="print-rates-link">
            <Printer className="size-5 flex-none text-primary" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-[14.5px] font-medium text-ink">Xerox and printing</span>
              <span className="block text-[13px] text-muted-foreground">{draft.printRates ? 'You are taking print jobs. See your rates.' : 'Set your rates to take print jobs from buyers near you.'}</span>
            </span>
          </a>
        </Panel>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:static lg:mt-5 lg:rounded-card lg:border lg:p-4">
        {notice ? (
          <Alert tone={notice.tone} className="mb-3">
            {notice.text}
          </Alert>
        ) : null}
        <Button size="lg" className="w-full lg:w-auto" onClick={() => void save()} disabled={busy} data-action="save-shop">
          {busy ? <Spinner /> : null}
          Save your shop
        </Button>
      </div>
    </div>
  );
}

function Service({ Icon, title, body }: { Icon: LucideIcon; title: string; body: string }) {
  return (
    <span className="flex items-start gap-2.5">
      <Icon className="mt-0.5 size-[18px] flex-none text-primary" aria-hidden="true" />
      <span>
        <span className="block text-[14.5px] font-medium text-ink">{title}</span>
        <span className="block text-[13px] text-muted-foreground">{body}</span>
      </span>
    </span>
  );
}

function ShopSkeleton() {
  return (
    <div data-view="shop" data-state="loading">
      <PageHead title="Your shop" body="Tell buyers what you sell, where you are and when you are open." />
      <div className="grid gap-5">
        <Skeleton className="h-44 w-full rounded-card" />
        <Skeleton className="h-96 w-full rounded-card" />
        <Skeleton className="h-44 w-full rounded-card" />
      </div>
    </div>
  );
}
