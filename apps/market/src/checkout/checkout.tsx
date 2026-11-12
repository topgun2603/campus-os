'use client';

/**
 * Checkout, in three steps. Every buyer says how each seller's parcel reaches
 * them (delivered, or collected from the shop) and how they will pay, cash
 * included. Then it asks each what their world needs: a school gives a campus,
 * a purchase order and its GSTIN, and can send a quote request; a parent picks
 * a child, school gate or home; anyone else just an address, if anything is
 * being delivered.
 *
 * The order goes to this site's /api/orders with an idempotency key made once
 * per checkout, so a double tap or a retry after a dropped connection places
 * one order, never two. Prices are not sent: the server prices the lines.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Banknote, Building2, Check, CreditCard, FileText, Home, Landmark, Lock, School, ShieldCheck, Smartphone, Store, Truck, WifiOff } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Buyer, ParentBuyer, SchoolBuyer, ShopperBuyer } from '../market-api.ts';
import { useCart } from '../cart-store.tsx';
import { COD_LIMIT_PAISE, PICKUP_ONLINE_ONLY, PRINT_ONLINE_ONLY, cashAllowed, feeLabel, formatINR, type CartTotals, type FeeTerms, LIVE_ORDERS } from '../cart.ts';
import { GST_STATES, GSTIN_RE, PHONE_RE, PO_RE, type FieldErrors } from '../checkout.ts';
import { PIN_RE } from '../delivery.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { Appear, Spinner, StepSwap, useOnline } from '../ui/motion.tsx';
import { ProductCardSkeleton } from '../ui/parts.tsx';

const input = 'h-12 w-full rounded-xl border border-input bg-card px-4 text-[15px] outline-none placeholder:text-muted-foreground focus-visible:border-foreground/40 focus-visible:ring-[3px] focus-visible:ring-ring/15 aria-[invalid=true]:border-destructive';

function Field({ label, error, hint, children, id }: { label: string; error?: string | undefined; hint?: string | undefined; children: ReactNode; id: string }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium">
        {label}
      </label>
      {children}
      <Appear show={Boolean(error)} id={`${id}-err`}>
        <p id={`${id}-error`} className="pt-1.5 text-[13px] text-destructive">
          {error}
        </p>
      </Appear>
      {hint && !error ? <p className="pt-1.5 text-[12.5px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Choice({ on, onClick, icon: Icon, title, sub, children, disabled = false }: { on: boolean; onClick: () => void; icon: typeof Building2; title: string; sub?: string; children?: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-disabled={disabled}
      disabled={disabled}
      onClick={onClick}
      className={cn('flex w-full items-start gap-3.5 rounded-2xl border bg-card p-4 text-left disabled:cursor-not-allowed disabled:opacity-60', on ? 'border-foreground shadow-[0_0_0_1px_var(--ink)]' : 'enabled:hover:border-foreground/30')}
    >
      <span className={cn('grid size-10 flex-none place-items-center rounded-xl', on ? 'bg-ink text-white' : 'bg-muted text-foreground')}>
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">{title}</span>
        {sub ? <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{sub}</span> : null}
        {children}
      </span>
      <span className={cn('mt-1 grid size-5 flex-none place-items-center rounded-full border', on ? 'border-foreground bg-foreground text-background' : 'border-input')} aria-hidden="true">
        {on ? <Check className="size-3" strokeWidth={3} /> : null}
      </span>
    </button>
  );
}

function Stepper({ steps, at, onJump }: { steps: string[]; at: number; onJump: (i: number) => void }) {
  return (
    <ol className="flex items-center gap-2 sm:gap-3" aria-label="Checkout steps">
      {steps.map((s, i) => (
        <li key={s} className={cn('flex items-center gap-2 sm:gap-3', i < steps.length - 1 ? 'min-w-0 flex-1' : 'flex-none')}>
          <button type="button" onClick={() => i < at && onJump(i)} disabled={i >= at} aria-current={i === at ? 'step' : undefined} className="flex min-w-0 items-center gap-2 disabled:cursor-default">
            <motion.span
              className="grid size-8 flex-none place-items-center rounded-full border text-[13px] font-semibold tabular-nums"
              animate={{ backgroundColor: i <= at ? 'var(--ink)' : 'rgba(0,0,0,0)', color: i <= at ? '#FFFFFF' : 'var(--ink)', borderColor: i <= at ? 'var(--ink)' : 'var(--input)' }}
              transition={{ duration: 0.3 }}
            >
              {i < at ? <Check className="size-4" strokeWidth={2.5} aria-hidden="true" /> : i + 1}
            </motion.span>
            <span className={cn('whitespace-nowrap text-[13.5px] font-medium', i === at ? 'text-foreground' : 'text-muted-foreground', i !== at && 'max-sm:hidden')}>{s}</span>
          </button>
          {i < steps.length - 1 ? (
            <span className="relative h-px min-w-4 flex-1 overflow-hidden bg-border">
              <motion.span className="absolute inset-0 origin-left bg-foreground" initial={false} animate={{ scaleX: i < at ? 1 : 0 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }} />
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function Summary({ totals, fee, quote, parent, cash }: { totals: CartTotals; fee: FeeTerms | null; quote: boolean; parent: boolean; cash: boolean }) {
  return (
    <div className="rounded-[24px] border bg-card p-5 shadow-soft sm:p-6">
      <h2 className="flex items-baseline justify-between text-[15px] font-semibold">
        {quote ? 'Your quote request' : 'Your order'} <span className="text-[13px] font-normal text-muted-foreground">{totals.items} {totals.items === 1 ? 'item' : 'items'}</span>
      </h2>
      <ul className="mt-4 max-h-[320px] space-y-4 overflow-y-auto pr-1">
        {totals.shares.flatMap((s) =>
          s.lines.map((l) => (
            <li key={l.key} className="flex gap-3">
              <span className="relative size-14 flex-none overflow-hidden rounded-xl bg-mat">
                <Image src={l.image.src} alt="" fill sizes="56px" className="object-cover" />
                <span className="absolute -right-0 -top-0 grid h-5 min-w-5 place-items-center rounded-bl-lg bg-ink px-1 text-[10px] font-bold tabular-nums text-white">{l.qty}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 block text-[13.5px] leading-snug">{l.name}</span>
                <span className="block truncate text-[12px] text-muted-foreground">{l.variantLabel ? `${l.variantLabel} · ` : ''}{l.sellerName}</span>
              </span>
              <span className="text-[13.5px] font-medium tabular-nums">{formatINR(l.money.totalPaise)}</span>
            </li>
          )),
        )}
      </ul>
      <dl className="mt-5 space-y-2 border-t pt-4 text-[14px]">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Taxable value</dt>
          <dd className="tabular-nums">{formatINR(totals.taxablePaise)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">GST</dt>
          <dd className="tabular-nums">{formatINR(totals.gstPaise)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Delivery</dt>
          <dd className="tabular-nums">{quote ? 'In the quote' : totals.deliveryPaise ? formatINR(totals.deliveryPaise) : 'Free'}</dd>
        </div>
        {totals.feePaise > 0 && fee ? (
          <>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Platform fee ({feeLabel(fee)})</dt>
              <dd className="tabular-nums">{formatINR(totals.feePaise)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">GST on the fee</dt>
              <dd className="tabular-nums">{formatINR(totals.feeGstPaise)}</dd>
            </div>
          </>
        ) : null}
        {totals.savedPaise > 0 ? (
          <div className="flex justify-between text-secondary-foreground">
            <dt>{parent ? 'You save' : 'Bulk savings'}</dt>
            <dd className="tabular-nums">−{formatINR(totals.savedPaise)}</dd>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between border-t pt-3">
          <dt className="font-semibold">{quote ? 'Estimate' : 'Total'}</dt>
          <dd className="text-[24px] font-semibold tabular-nums tracking-tight">{formatINR(quote ? totals.totalPaise - totals.deliveryPaise : totals.totalPaise)}</dd>
        </div>
      </dl>
      <p className="mt-4 flex gap-2 rounded-xl bg-muted px-3 py-2.5 text-[12.5px] leading-snug text-foreground/75">
        {cash ? <Banknote className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> : <ShieldCheck className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" />}
        {quote ? 'Nothing is charged for a quote. Accept it and you pay into escrow like any order.' : cash ? 'You pay each seller in cash when your order reaches you, with the platform fee on their part.' : 'Your payment is held. Each seller is paid only once your goods are on their way.'}
      </p>
    </div>
  );
}

/** One seller's parcel, and how it reaches the buyer. Quotes settle delivery in the quote, so they do not ask. */
function Fulfilment({ totals }: { totals: CartTotals }) {
  const { methods, setMethod } = useCart();
  return (
    <fieldset>
      <legend className="mb-3 text-[15px] font-bold">How do you want to get it?</legend>
      <div className="space-y-3">
        {totals.shares.map((s) => {
          const pickup = methods[s.sellerSlug] === 'pickup';
          return (
            <div key={s.sellerSlug} className="rounded-2xl border bg-card p-3.5">
              <p className="text-[14px] font-semibold">
                {s.sellerName}
                {s.lines[0]?.sellerNote ? <span className="font-normal text-muted-foreground"> · {s.lines[0].sellerNote}</span> : null}
              </p>
              <p className="text-[12.5px] text-muted-foreground">
                {s.lines.reduce((n, l) => n + l.qty, 0)} {s.lines.reduce((n, l) => n + l.qty, 0) === 1 ? 'item' : 'items'}
              </p>
              <div role="radiogroup" aria-label={`How ${s.sellerName} gets it to you`} className="mt-2.5 grid gap-2 sm:grid-cols-2">
                <Choice on={!pickup} onClick={() => setMethod(s.sellerSlug, 'delivery')} icon={Truck} title="Deliver it" sub={s.deliveryPaise || pickup ? 'Free over ₹999' : 'Free for this order'} />
                {s.lines.some((l) => l.canCollect === false) ? null : <Choice on={pickup} onClick={() => setMethod(s.sellerSlug, 'pickup')} icon={Store} title="Collect from the shop" sub="Free. We give you a code to show at the counter." />}
              </div>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');

export function Checkout({ buyer }: { buyer: Buyer }) {
  const cart = useCart();
  const online = useOnline();
  const [key] = useState(newKey);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const school = buyer.kind === 'school' ? buyer : null;
  const parent = buyer.kind === 'parent' ? buyer : null;
  const shopper = buyer.kind === 'shopper' ? buyer : null;

  const [form, setForm] = useState(() => ({
    campusId: school?.campuses[0]?.id ?? '',
    contactName: buyer.name,
    contactPhone: school ? '' : (parent?.phone ?? shopper?.phone ?? ''),
    notes: '',
    poNumber: '',
    gstin: school?.school.gstin ?? '',
    schoolPayment: (LIVE_ORDERS ? 'escrow-online' : 'escrow-neft') as 'escrow-online' | 'escrow-neft' | 'cod',
    childId: parent?.children[0]?.id ?? '',
    deliverTo: 'school' as 'school' | 'home',
    address: '',
    pincode: '',
    parentPayment: 'cod' as 'upi' | 'card' | 'netbanking' | 'cod',
    state: '',
  }));
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const quote = Boolean(school) && cart.totals.needsQuote;
  const steps = school ? ['Delivery', 'Purchase order', 'Review'] : ['Delivery', 'Payment', 'Review'];
  const anyDelivery = cart.totals.shares.some((s) => cart.methods[s.sellerSlug] !== 'pickup');
  const anyPickup = cart.totals.shares.some((s) => cart.methods[s.sellerSlug] === 'pickup');
  const hasPrint = cart.lines.some((l) => l.print);
  const cashTaken = cart.fee?.cashOpen === true;
  const canCash = cashTaken && cashAllowed(cart.totals, cart.fee) && !hasPrint && !anyPickup;
  const noCashWhy = hasPrint ? PRINT_ONLINE_ONLY : anyPickup ? PICKUP_ONLINE_ONLY : `Cash is available up to ${formatINR(COD_LIMIT_PAISE)} per seller.`;
  // The cash choice stops counting if the cart outgrows it, rather than failing at the last step.
  const payingCash = !quote && canCash && (school ? form.schoolPayment === 'cod' : form.parentPayment === 'cod');
  // What will actually be sent, and so what must show as chosen: never a blank choice that pays some other way.
  const parentPay = form.parentPayment === 'cod' && !canCash ? 'upi' : form.parentPayment;
  const schoolPay = form.schoolPayment === 'cod' && (!canCash || quote) ? 'escrow-online' : form.schoolPayment;
  const homeDelivery = anyDelivery && (shopper !== null || (parent !== null && form.deliverTo === 'home'));

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [step]);

  const check = (at: number): FieldErrors => {
    const e: FieldErrors = {};
    if (at === 0) {
      if (form.contactName.trim().length < 2) e['contactName'] = 'Enter the name of the person who will receive it.';
      if (!PHONE_RE.test(form.contactPhone.trim())) e['contactPhone'] = 'Enter a ten-digit Indian mobile number.';
      if (homeDelivery) {
        if (form.address.trim().length < 10) e['address'] = 'Enter the full delivery address.';
        if (!PIN_RE.test(form.pincode)) e['pincode'] = 'Enter a six-digit PIN code.';
      }
    }
    if (at === 1 && school) {
      if (!PO_RE.test(form.poNumber.trim())) e['poNumber'] = 'Enter your purchase order number (3 to 40 letters, digits, / or -).';
      if (!GSTIN_RE.test(form.gstin.trim().toUpperCase())) e['gstin'] = 'That is not a valid GSTIN: 15 characters, like 29AABTG4821K1Z3.';
    }
    return e;
  };

  const nextStep = () => {
    const e = check(step);
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    setStep((s) => Math.min(s + 1, 2));
  };

  const place = async () => {
    setProblem(null);
    if (!navigator.onLine) {
      setProblem('offline');
      return;
    }
    setSubmitting(true);
    const lines = cart.lines.map((l) => ({ slug: l.slug, variantId: l.variantId, qty: l.qty, sellerSlug: l.sellerSlug, ...(l.print ? { print: l.print, fileName: l.fileName, fileId: l.fileId } : {}) }));
    const methods = cart.methods;
    const expectedFeeBp = cart.fee?.rateBp;
    const body = school
      ? { campusId: form.campusId, contactName: form.contactName, contactPhone: form.contactPhone, poNumber: form.poNumber, gstin: form.gstin.toUpperCase(), notes: form.notes, payment: schoolPay, asQuote: quote, methods, lines, idempotencyKey: key }
      : shopper
        ? { contactName: form.contactName, contactPhone: form.contactPhone, address: form.address, pincode: form.pincode, state: form.state, payment: parentPay, methods, lines, idempotencyKey: key }
        : { childId: form.childId, deliverTo: form.deliverTo, contactName: form.contactName, contactPhone: form.contactPhone, address: form.address, pincode: form.pincode, payment: parentPay, methods, lines, idempotencyKey: key };
    let status = 0;
    let data: Record<string, unknown> = {};
    try {
      const r = await fetch('/api/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, expectedFeeBp }) });
      status = r.status;
      data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    } catch {
      setSubmitting(false);
      setProblem('offline');
      return;
    }
    if ((status === 201 || status === 200) && typeof data['id'] === 'string') {
      cart.clear();
      window.location.href = `/orders/${encodeURIComponent(data['id'])}?placed=1`;
      return;
    }
    setSubmitting(false);
    if (status === 401) window.location.href = '/sign-in?next=/checkout';
    else if (status === 422 && data['fields']) {
      const f = data['fields'] as FieldErrors;
      setErrors(f);
      setStep(f['contactName'] || f['contactPhone'] || f['campusId'] || f['address'] || f['pincode'] || f['state'] || f['childId'] ? 0 : f['poNumber'] || f['gstin'] || f['payment'] ? 1 : 2);
      setProblem(f['fee'] ?? f['lines'] ?? 'Some details need another look.');
    } else if (status === 409) setProblem('One item has sold out since you added it. Lower the quantity or remove it, and try again.');
    else if (status === 409 && typeof data['message'] === 'string') setProblem(data['message']);
    else if (status === 403) setProblem(typeof data['message'] === 'string' ? data['message'] : 'Your account cannot place this order.');
    else setProblem('We could not place the order. Nothing was charged. Try again in a moment.');
  };

  if (!cart.ready) {
    return (
      <div className="grid gap-10 lg:grid-cols-[1fr_400px]" aria-busy="true">
        <ProductCardSkeleton />
        <ProductCardSkeleton />
      </div>
    );
  }

  if (cart.lines.length === 0) {
    return (
      <section role="status" className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
        <p className="display text-[28px] leading-tight sm:text-[34px]">Your cart is empty</p>
        <p className="mt-3 text-[15px] text-muted-foreground">Add something first, and checkout will be here.</p>
        <Button asChild size="lg" className="mt-7">
          <a href="/search">
            Browse the market <ArrowRight aria-hidden="true" />
          </a>
        </Button>
      </section>
    );
  }

  const campus = school?.campuses.find((c) => c.id === form.campusId);
  const child = parent?.children.find((c) => c.id === form.childId);
  const parentCampus = parent?.campuses.find((c) => c.id === child?.campusId) ?? parent?.campuses[0];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-8">
      <div>
        {shopper ? null : (
          <p className={cn('mb-2 inline-flex items-center gap-2 rounded-full px-3 py-1 text-[12.5px] font-semibold', school ? 'bg-ink text-white' : 'bg-secondary text-secondary-foreground')}>
            {school ? <Building2 className="size-3.5" aria-hidden="true" /> : <School className="size-3.5" aria-hidden="true" />}
            {school ? `Buying for ${school.school.name}` : `${parent!.school.name} store`}
          </p>
        )}
        <h1 className="text-[24px] font-extrabold leading-tight tracking-[-0.02em] sm:text-[28px]">{quote ? 'Request a quote' : 'Checkout'}</h1>
        <div className="mt-5">
          <Stepper steps={steps} at={step} onJump={setStep} />
        </div>

        <Appear show={problem !== null} id="problem">
          <div role="alert" className={cn('mt-6 flex gap-3 rounded-2xl border px-4 py-3 text-[14px]', problem === 'offline' ? 'border-cta/40 bg-highlight text-highlight-foreground' : 'border-destructive/30 bg-destructive/5 text-destructive')}>
            {problem === 'offline' ? <WifiOff className="mt-0.5 size-4 flex-none" aria-hidden="true" /> : null}
            {problem === 'offline' ? 'You are offline. Your cart and everything you typed are safe; place the order once you are back online.' : problem}
          </div>
        </Appear>

        <StepSwap step={String(step)} className="mt-6">
          {step === 0 && !quote ? (
            <div className="mb-6">
              <Fulfilment totals={cart.totals} />
            </div>
          ) : null}

          {step === 0 && shopper ? (
            <div className="space-y-6">
              <Appear show={homeDelivery} id="shopper-home">
                <div className="grid gap-4 pb-1 sm:grid-cols-[1fr_200px_140px]">
                  <Field id="address" label="Delivery address" error={errors['address']}>
                    <input id="address" className={input} value={form.address} onChange={(e) => set('address', e.target.value)} aria-invalid={Boolean(errors['address'])} autoComplete="street-address" placeholder="Flat, building, street, area, city" />
                  </Field>
                  <Field id="deliveryState" label="State" error={errors['state']}>
                    <Select {...(form.state ? { value: form.state } : {})} onValueChange={(v) => set('state', v)}>
                      <SelectTrigger id="deliveryState" className={cn(input, 'w-full')} aria-invalid={Boolean(errors['state'])}>
                        {/* The chosen state's name, given here: the items are not mounted until the list opens. */}
                        <SelectValue placeholder="Choose">{GST_STATES.find(([code]) => code === form.state)?.[1]}</SelectValue>
                      </SelectTrigger>
                      <SelectContent className="max-h-80">
                        {GST_STATES.map(([code, name]) => (
                          <SelectItem key={code} value={code}>
                            {name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field id="pincode" label="PIN code" error={errors['pincode']}>
                    <input id="pincode" className={input} value={form.pincode} onChange={(e) => set('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))} aria-invalid={Boolean(errors['pincode'])} inputMode="numeric" autoComplete="postal-code" />
                  </Field>
                </div>
              </Appear>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="contactName" label="Your name" error={errors['contactName']}>
                  <input id="contactName" className={input} value={form.contactName} onChange={(e) => set('contactName', e.target.value)} aria-invalid={Boolean(errors['contactName'])} autoComplete="name" />
                </Field>
                <Field id="contactPhone" label="Mobile" error={errors['contactPhone']} hint={anyPickup ? 'We text your collection code here.' : undefined}>
                  <input id="contactPhone" className={input} value={form.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} aria-invalid={Boolean(errors['contactPhone'])} inputMode="tel" autoComplete="tel" />
                </Field>
              </div>
            </div>
          ) : null}

          {step === 0 && school ? (
            <div className="space-y-6">
              <fieldset>
                <legend className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em]">Deliver to campus</legend>
                <div role="radiogroup" className="grid gap-3 sm:grid-cols-2">
                  {school.campuses.map((c) => (
                    <Choice key={c.id} on={form.campusId === c.id} onClick={() => set('campusId', c.id)} icon={Building2} title={c.name.split(', ').pop() ?? c.name} sub={`${c.address}, ${c.city} ${c.pin}`} />
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="contactName" label="Received by" error={errors['contactName']}>
                  <input id="contactName" className={input} value={form.contactName} onChange={(e) => set('contactName', e.target.value)} aria-invalid={Boolean(errors['contactName'])} autoComplete="name" />
                </Field>
                <Field id="contactPhone" label="Their mobile" error={errors['contactPhone']} hint="The courier calls this number at the gate.">
                  <input id="contactPhone" className={input} value={form.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} aria-invalid={Boolean(errors['contactPhone'])} inputMode="tel" autoComplete="tel" placeholder="98450 12345" />
                </Field>
              </div>
              <Field id="notes" label="Delivery notes (optional)">
                <textarea id="notes" className={cn(input, 'h-24 py-3')} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Gate 2, store room behind the science block. Deliveries 9am to 3pm." maxLength={500} />
              </Field>
            </div>
          ) : null}

          {step === 0 && parent ? (
            <div className="space-y-6">
              <fieldset>
                <legend className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em]">Who is this for?</legend>
                <div role="radiogroup" className="grid gap-3 sm:grid-cols-2">
                  {parent.children.map((c) => (
                    <Choice key={c.id} on={form.childId === c.id} onClick={() => set('childId', c.id)} icon={School} title={c.name} sub={c.className} />
                  ))}
                </div>
              </fieldset>
              {anyDelivery ? (
                <fieldset>
                  <legend className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em]">Where should the delivery go?</legend>
                  <div role="radiogroup" className="grid gap-3 sm:grid-cols-2">
                    <Choice on={form.deliverTo === 'school'} onClick={() => set('deliverTo', 'school')} icon={School} title="To school, free" sub={`Handed to ${child?.name.split(' ')[0] ?? 'your child'} in class at ${parentCampus?.name.split(', ').pop() ?? 'school'}`} />
                    <Choice on={form.deliverTo === 'home'} onClick={() => set('deliverTo', 'home')} icon={Home} title="To home" sub="Delivered to your door" />
                  </div>
                </fieldset>
              ) : null}
              <Appear show={homeDelivery} id="home">
                <div className="grid gap-4 pb-1 sm:grid-cols-[1fr_160px]">
                  <Field id="address" label="Address" error={errors['address']}>
                    <input id="address" className={input} value={form.address} onChange={(e) => set('address', e.target.value)} aria-invalid={Boolean(errors['address'])} autoComplete="street-address" placeholder="Flat, building, street, area, city" />
                  </Field>
                  <Field id="pincode" label="PIN code" error={errors['pincode']}>
                    <input id="pincode" className={input} value={form.pincode} onChange={(e) => set('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))} aria-invalid={Boolean(errors['pincode'])} inputMode="numeric" autoComplete="postal-code" />
                  </Field>
                </div>
              </Appear>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="contactName" label="Your name" error={errors['contactName']}>
                  <input id="contactName" className={input} value={form.contactName} onChange={(e) => set('contactName', e.target.value)} aria-invalid={Boolean(errors['contactName'])} autoComplete="name" />
                </Field>
                <Field id="contactPhone" label="Mobile" error={errors['contactPhone']}>
                  <input id="contactPhone" className={input} value={form.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} aria-invalid={Boolean(errors['contactPhone'])} inputMode="tel" autoComplete="tel" />
                </Field>
              </div>
            </div>
          ) : null}

          {step === 1 && school ? (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="poNumber" label="Purchase order number" error={errors['poNumber']} hint="Printed on every seller’s invoice.">
                  <input id="poNumber" className={input} value={form.poNumber} onChange={(e) => set('poNumber', e.target.value)} aria-invalid={Boolean(errors['poNumber'])} placeholder="GPS/PO/26-27/0142" />
                </Field>
                <Field id="gstin" label="School GSTIN" error={errors['gstin']} hint={`${school.school.legalName} · claim the input credit`}>
                  <input id="gstin" className={cn(input, 'uppercase tracking-wider')} value={form.gstin} onChange={(e) => set('gstin', e.target.value.toUpperCase().slice(0, 15))} aria-invalid={Boolean(errors['gstin'])} />
                </Field>
              </div>
              <fieldset>
                <legend className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em]">How the school pays</legend>
                <div role="radiogroup" className="grid gap-3">
                  {quote || !cashTaken || !anyDelivery ? null : (
                    <Choice on={payingCash} onClick={() => set('schoolPayment', 'cod')} disabled={!canCash} icon={Banknote} title="Cash on delivery" sub={canCash ? 'Pay the seller in cash when it reaches you. Take a receipt for your books.' : noCashWhy} />
                  )}
                  {LIVE_ORDERS ? null : <Choice on={schoolPay === 'escrow-neft'} onClick={() => set('schoolPayment', 'escrow-neft')} icon={Landmark} title="NEFT / RTGS against the invoice" sub="We send a proforma with the escrow account’s details. Accounts pays within 7 days; sellers dispatch once it lands." />}
                  <Choice on={schoolPay === 'escrow-online'} onClick={() => set('schoolPayment', 'escrow-online')} icon={CreditCard} title="Net banking now" sub={LIVE_ORDERS ? "Net banking, UPI or card. Held until each seller ships or you collect." : "From the school’s current account. Sellers dispatch today."} />
                </div>
              </fieldset>
            </div>
          ) : null}

          {step === 1 && !school ? (
            <fieldset>
              <legend className="mb-3 text-[15px] font-bold">How do you want to pay?</legend>
              <div role="radiogroup" className="grid gap-3">
                {!cashTaken || !anyDelivery ? null : <Choice on={payingCash} onClick={() => set('parentPayment', 'cod')} disabled={!canCash} icon={Banknote} title="Cash on delivery" sub={canCash ? 'Pay in cash or UPI to the seller when it reaches you. No advance.' : hasPrint || anyPickup ? noCashWhy : `${noCashWhy} Pay online for this order.`} />}
                <Choice on={parentPay === 'upi'} onClick={() => set('parentPayment', 'upi')} icon={Smartphone} title="UPI" sub="Google Pay, PhonePe, Paytm or any UPI app" />
                <Choice on={parentPay === 'card'} onClick={() => set('parentPayment', 'card')} icon={CreditCard} title="Debit or credit card" sub="Visa, Mastercard, RuPay" />
                <Choice on={parentPay === 'netbanking'} onClick={() => set('parentPayment', 'netbanking')} icon={Landmark} title="Net banking" sub="All major Indian banks" />
              </div>
            </fieldset>
          ) : null}

          {step === 2 ? (
            <div className="space-y-4">
              <div className="rounded-2xl border bg-card p-5">
                <h3 className="text-[13px] font-semibold uppercase tracking-[0.12em]">{school ? 'Delivery' : parent ? 'For' : 'Contact'}</h3>
                <p className="mt-2 text-[15px]">
                  {shopper ? (
                    <>
                      {form.contactName}, {form.contactPhone}
                      {homeDelivery ? (
                        <span className="block text-muted-foreground">
                          {form.address}, {form.pincode}
                        </span>
                      ) : null}
                    </>
                  ) : school ? (
                    <>
                      {campus?.name}
                      <span className="block text-muted-foreground">
                        {campus?.address}, {campus?.city} {campus?.pin} · {form.contactName}, {form.contactPhone}
                      </span>
                    </>
                  ) : (
                    <>
                      {child?.name}, {child?.className}
                      <span className="block text-muted-foreground">
                        {!anyDelivery ? 'Collecting from the shop' : form.deliverTo === 'school' ? `Delivered to school: ${parentCampus?.name}` : `${form.address}, ${form.pincode}`} · {form.contactPhone}
                      </span>
                    </>
                  )}
                </p>
              </div>
              {school ? (
                <div className="rounded-2xl border bg-card p-5">
                  <h3 className="text-[13px] font-semibold uppercase tracking-[0.12em]">Billing</h3>
                  <p className="mt-2 flex items-start gap-2 text-[15px]">
                    <FileText className="mt-0.5 size-4 flex-none text-muted-foreground" aria-hidden="true" />
                    <span>
                      PO {form.poNumber} · GSTIN {form.gstin}
                      <span className="block text-muted-foreground">{school.school.legalName}. A GST invoice from each of the {cart.totals.shares.length} sellers.</span>
                    </span>
                  </p>
                </div>
              ) : null}
              <div className="rounded-2xl border bg-card p-5">
                <h3 className="text-[13px] font-semibold uppercase tracking-[0.12em]">{cart.totals.shares.length > 1 ? `${cart.totals.shares.length} sellers` : 'One seller'}{payingCash ? ', paid in cash' : ''}</h3>
                <ul className="mt-3 divide-y">
                  {cart.totals.shares.map((s) => (
                    <li key={s.sellerSlug} className="flex items-baseline justify-between gap-3 py-2.5 text-[14px]">
                      <span>
                        {s.sellerName}
                        <span className="block text-[12.5px] text-muted-foreground">
                          {s.lines.reduce((n, l) => n + l.qty, 0)} items · {cart.methods[s.sellerSlug] === 'pickup' ? 'You collect it' : 'Delivered'}
                        </span>
                      </span>
                      <span className="font-medium tabular-nums">{formatINR(s.totalPaise)}</span>
                    </li>
                  ))}
                </ul>
              </div>
              {quote ? (
                <p className="rounded-2xl bg-highlight px-4 py-3 text-[14px] text-highlight-foreground">
                  Some quantities are over what sellers sell at list price, so this goes to them as a quote request. They reply within two working days; nothing is charged until you accept.
                </p>
              ) : null}
            </div>
          ) : null}
        </StepSwap>

        <div className="mt-10 flex items-center justify-between gap-3 border-t pt-6">
          {step > 0 ? (
            <Button variant="ghost" onClick={() => setStep((s) => s - 1)} disabled={submitting}>
              <ArrowLeft aria-hidden="true" /> Back
            </Button>
          ) : (
            <Button asChild variant="ghost">
              <a href="/search">
                <ArrowLeft aria-hidden="true" /> Keep shopping
              </a>
            </Button>
          )}
          {step < 2 ? (
            <Button size="lg" variant="ink" onClick={nextStep}>
              Continue <ArrowRight aria-hidden="true" />
            </Button>
          ) : (
            <Button size="lg" onClick={place} disabled={submitting} className="min-w-[13rem]">
              <AnimatePresence mode="wait" initial={false}>
                <motion.span key={submitting ? 'busy' : 'idle'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="inline-flex items-center gap-2">
                  {submitting ? <Spinner className="size-5" /> : <Lock className="size-4" aria-hidden="true" />}
                  {submitting ? 'Placing…' : quote ? 'Send quote request' : school || payingCash ? `Place order · ${formatINR(cart.totals.totalPaise)}` : `Pay ${formatINR(cart.totals.totalPaise)}`}
                </motion.span>
              </AnimatePresence>
            </Button>
          )}
        </div>
        {!online ? <p className="mt-3 text-right text-[13px] text-highlight-foreground">You are offline.</p> : null}
      </div>
      <aside className="lg:sticky lg:top-[132px] lg:self-start" aria-label="Order summary">
        <Summary totals={cart.totals} fee={cart.fee} quote={quote} parent={!school} cash={payingCash} />
      </aside>
    </div>
  );
}

export type { SchoolBuyer, ParentBuyer, ShopperBuyer };
