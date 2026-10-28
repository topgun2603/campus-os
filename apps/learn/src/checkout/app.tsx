'use client';

/**
 * Checkout (S4-PUB-03): who the course is for, the billing state, the price,
 * then Razorpay's sheet. An adult buys for themselves or for a child they
 * added (ADR-0020 as amended); there is no other way in.
 *
 * After the sheet says it succeeded the page does not believe it: it asks the
 * API for the purchase until the aggregator's confirmation has arrived, and
 * says so plainly when the bank is slow. A closed sheet charged nothing and
 * leaves the form as it was.
 */
import { motion } from 'framer-motion';
import { ArrowRight, CheckCircle2, Clock3, Loader2, LockKeyhole, Plus, ReceiptText, ShieldCheck, UserRound, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { postJson } from '../auth/client.ts';
import { GST_STATES } from '../auth/gst-states.ts';
import { getJson } from '../learning/client.ts';
import type { Child, Library } from '../learning/model.ts';
import { cn } from '../lib/cn.ts';
import type { MarketCourse } from '../market.ts';
import { rupees } from '../market.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Card } from '../ui/card.tsx';
import { Alert } from '../ui/form.tsx';
import { Reveal, useOnline } from '../ui/motion.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import type { Checkout, CheckoutError, PurchaseStatus } from './bff.ts';
import { checkoutStrings, type CheckoutStrings } from './strings.ts';

const STATE_KEY = 'learn.billingState';
const POLL_MS = 2000;
const POLL_FOR_MS = 60_000;

type Phase =
  | { kind: 'choose' }
  | { kind: 'opening' }
  | { kind: 'paying'; checkout: Checkout }
  | { kind: 'confirming'; purchaseId: string }
  | { kind: 'paid'; purchase: PurchaseStatus }
  | { kind: 'waiting'; purchaseId: string };

type Load = { kind: 'loading' } | { kind: 'ok'; library: Library } | { kind: 'error'; offline: boolean };

interface RazorpayOptions {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill?: { name?: string };
  theme?: { color?: string };
  handler: (response: unknown) => void;
  modal?: { ondismiss?: () => void };
}
interface RazorpayInstance {
  open(): void;
  on(event: 'payment.failed', handler: (response: unknown) => void): void;
}
declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

let razorpayScript: Promise<boolean> | null = null;
function loadRazorpay(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  razorpayScript ??= new Promise<boolean>((resolve) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.async = true;
    s.onload = () => resolve(Boolean(window.Razorpay));
    s.onerror = () => {
      razorpayScript = null;
      resolve(false);
    };
    document.head.appendChild(s);
  });
  return razorpayScript;
}

const readState = (): string => {
  try {
    const v = localStorage.getItem(STATE_KEY);
    return v && v in GST_STATES ? v : '';
  } catch {
    return '';
  }
};
const writeState = (v: string): void => {
  try {
    localStorage.setItem(STATE_KEY, v);
  } catch {
    // A private window: the choice is simply not remembered.
  }
};

export function CheckoutApp({ course, buyerName }: { course: MarketCourse; buyerName: string }) {
  const s = checkoutStrings();
  const online = useOnline();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [learner, setLearner] = useState<string>('me');
  const [state, setState] = useState<string>('');
  const [phase, setPhase] = useState<Phase>({ kind: 'choose' });
  const [error, setError] = useState<CheckoutError | 'offline' | 'csrf' | 'dismissed' | 'failed' | 'sheet' | null>(null);
  const cancelled = useRef(false);

  const fetchLibrary = useCallback(async () => {
    setLoad({ kind: 'loading' });
    const r = await getJson<Library>('/api/learning/library');
    if (r.ok) {
      setLoad({ kind: 'ok', library: r.data });
      return;
    }
    if (r.error === 'expired') {
      window.location.assign(`/sign-in?reason=expired&next=${encodeURIComponent(location.pathname)}`);
      return;
    }
    setLoad({ kind: 'error', offline: r.error === 'offline' });
  }, []);

  useEffect(() => {
    setState(readState());
    void fetchLibrary();
    return () => {
      cancelled.current = true;
    };
  }, [fetchLibrary]);

  // Which learners already hold this course: a paid purchase of it, for them.
  const owned = useMemo(() => {
    const set = new Set<string>();
    if (load.kind !== 'ok') return set;
    for (const p of load.library.purchases) {
      if (p.courseId === course.id && p.access) set.add(p.learnerId ?? 'me');
    }
    return set;
  }, [load, course.id]);

  const children: Child[] = load.kind === 'ok' ? load.library.children : [];
  const forName = learner === 'me' ? buyerName || s.yourself : children.find((c) => c.id === learner)?.fullName ?? '';

  const poll = useCallback(async (purchaseId: string) => {
    setPhase({ kind: 'confirming', purchaseId });
    const until = Date.now() + POLL_FOR_MS;
    while (!cancelled.current && Date.now() < until) {
      const r = await getJson<{ purchase: PurchaseStatus }>(`/api/checkout/${purchaseId}`);
      if (r.ok) {
        const p = r.data.purchase;
        if (p.status === 'paid' && p.access) {
          setPhase({ kind: 'paid', purchase: p });
          return;
        }
        if (p.status === 'failed') {
          setPhase({ kind: 'choose' });
          setError('failed');
          return;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    if (!cancelled.current) setPhase({ kind: 'waiting', purchaseId });
  }, []);

  const pay = async () => {
    setError(null);
    if (!state) return;
    writeState(state);
    setPhase({ kind: 'opening' });
    const [r, ready] = await Promise.all([
      postJson<{ checkout: Checkout }>('/api/checkout', {
        courseId: course.id,
        learnerId: learner === 'me' ? null : learner,
        buyerStateCode: state,
      }),
      loadRazorpay(),
    ]);
    if (!r.ok) {
      setPhase({ kind: 'choose' });
      if (r.error === 'expired') {
        window.location.assign(`/sign-in?reason=expired&next=${encodeURIComponent(location.pathname)}`);
        return;
      }
      setError(r.error as CheckoutError | 'offline' | 'csrf');
      if (r.error === ('owned' as string)) void fetchLibrary();
      return;
    }
    const checkout = r.data.checkout;
    if (!ready || !window.Razorpay) {
      // The order exists but the sheet could not load: nothing was charged.
      setPhase({ kind: 'choose' });
      setError('sheet');
      return;
    }
    setPhase({ kind: 'paying', checkout });
    const sheet = new window.Razorpay({
      key: checkout.keyId,
      order_id: checkout.orderId,
      amount: checkout.amountPaise,
      currency: checkout.currency,
      name: checkout.sellerName || course.seller.name,
      description: course.title,
      prefill: { name: buyerName },
      theme: { color: '#0F7A47' },
      handler: () => void poll(checkout.purchaseId),
      modal: {
        ondismiss: () => {
          setPhase((p) => (p.kind === 'paying' ? { kind: 'choose' } : p));
          setError((e) => e ?? 'dismissed');
        },
      },
    });
    sheet.on('payment.failed', () => {
      setError('failed');
    });
    sheet.open();
  };

  if (phase.kind === 'paid') return <PaidView s={s} course={course} forName={forName} purchase={phase.purchase} />;
  if (phase.kind === 'confirming') return <ConfirmingView s={s} />;
  if (phase.kind === 'waiting')
    return <WaitingView s={s} onCheck={() => void poll(phase.purchaseId)} />;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-10" data-view="checkout">
      <div className="grid min-w-0 gap-6">
        {!online ? (
          <Alert tone="offline" title={s.offlineTitle}>
            {s.offlineBody}
          </Alert>
        ) : null}
        {error ? <ErrorAlert s={s} error={error} onRetry={() => void pay()} /> : null}

        <Reveal>
          <Card className="p-6 sm:p-8" aria-labelledby="for-h">
            <StepHead n={1} id="for-h" title={s.forTitle} body={s.forBody} />
            {load.kind === 'loading' ? (
              <div className="mt-6 grid gap-3" data-state="loading">
                <Skeleton className="h-[72px] rounded-[18px]" />
                <Skeleton className="h-[72px] rounded-[18px]" />
              </div>
            ) : load.kind === 'error' ? (
              <div className="mt-6" data-state={load.offline ? 'offline' : 'error'}>
                <Alert tone={load.offline ? 'offline' : 'error'} title={load.offline ? s.offlineTitle : s.loadErrorTitle} action={<Button variant="outline" size="sm" onClick={() => void fetchLibrary()}>{s.retry}</Button>}>
                  {load.offline ? s.offlineBody : s.loadErrorBody}
                </Alert>
              </div>
            ) : (
              <div role="radiogroup" aria-labelledby="for-h" className="mt-6 grid gap-3">
                <LearnerOption
                  s={s}
                  id="me"
                  name={buyerName || s.yourself}
                  hint={s.forMe}
                  Icon={UserRound}
                  checked={learner === 'me'}
                  owned={owned.has('me')}
                  onPick={() => setLearner('me')}
                />
                {children.map((c) => (
                  <LearnerOption
                    key={c.id}
                    s={s}
                    id={c.id}
                    name={c.fullName}
                    hint={c.gradeLabel ?? s.forChild}
                    checked={learner === c.id}
                    owned={owned.has(c.id)}
                    onPick={() => setLearner(c.id)}
                  />
                ))}
                <a
                  href="/family/add"
                  className="flex items-center gap-3 rounded-[18px] border border-dashed px-4 py-4 text-sm font-semibold text-primary transition-colors hover:border-primary/40 hover:bg-accent"
                >
                  <span className="flex size-10 flex-none items-center justify-center rounded-full bg-secondary">
                    <Plus className="size-5" aria-hidden="true" />
                  </span>
                  {s.addChild}
                </a>
              </div>
            )}
          </Card>
        </Reveal>

        <Reveal delay={0.05}>
          <Card className="p-6 sm:p-8" aria-labelledby="bill-h">
            <StepHead n={2} id="bill-h" title={s.billTitle} body={s.billBody} />
            <div className="mt-6 grid gap-2">
              <label htmlFor="bill-state" className="text-sm font-semibold">
                {s.billState}
              </label>
              <Select value={state} onValueChange={setState}>
                <SelectTrigger id="bill-state" className="h-11 w-full max-w-sm" aria-invalid={error === 'fields' && !state ? true : undefined}>
                  <SelectValue placeholder={s.billStatePlaceholder} />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(GST_STATES)
                    .sort((a, b) => a[1].localeCompare(b[1]))
                    .map(([code, name]) => (
                      <SelectItem key={code} value={code}>
                        {name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <p className="text-[13px] text-muted-foreground">{s.billStateHint}</p>
            </div>
          </Card>
        </Reveal>
      </div>

      <aside className="min-w-0 lg:sticky lg:top-24">
        <Reveal delay={0.08}>
          <Summary
            s={s}
            course={course}
            forName={forName}
            canPay={load.kind === 'ok' && Boolean(state) && !owned.has(learner) && online}
            alreadyOwned={owned.has(learner)}
            busy={phase.kind === 'opening' || phase.kind === 'paying'}
            needState={!state}
            onPay={() => void pay()}
          />
        </Reveal>
      </aside>
    </div>
  );
}

function StepHead({ n, id, title, body }: { n: number; id: string; title: string; body: string }) {
  return (
    <div className="flex items-start gap-4">
      <span className="flex size-9 flex-none items-center justify-center rounded-full bg-primary text-sm font-extrabold text-primary-foreground" aria-hidden="true">
        {n}
      </span>
      <div className="min-w-0">
        <h2 id={id} className="text-lg font-extrabold tracking-tight">
          {title}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}

function LearnerOption({
  s,
  id,
  name,
  hint,
  Icon,
  checked,
  owned,
  onPick,
}: {
  s: CheckoutStrings;
  id: string;
  name: string;
  hint: string;
  Icon?: LucideIcon;
  checked: boolean;
  owned: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      data-learner={id}
      onClick={onPick}
      className={cn(
        'flex w-full items-center gap-4 rounded-[18px] border bg-card px-4 py-4 text-left transition-[border-color,box-shadow,background-color] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25',
        checked ? 'border-primary bg-secondary/60 shadow-soft' : 'hover:border-primary/40 hover:bg-accent/60',
      )}
    >
      <span
        className={cn(
          'flex size-10 flex-none items-center justify-center rounded-full text-base font-extrabold',
          checked ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground',
        )}
        aria-hidden="true"
      >
        {Icon ? <Icon className="size-5" /> : name.trim().charAt(0).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold">{name}</span>
        <span className="block truncate text-sm text-muted-foreground">{hint}</span>
      </span>
      {owned ? (
        <Badge variant="secondary">
          <CheckCircle2 aria-hidden="true" /> {s.ownedBadge}
        </Badge>
      ) : (
        <span
          className={cn('flex size-5 flex-none items-center justify-center rounded-full border-2', checked ? 'border-primary' : 'border-input')}
          aria-hidden="true"
        >
          {checked ? <span className="size-2.5 rounded-full bg-primary" /> : null}
        </span>
      )}
    </button>
  );
}

function Summary({
  s,
  course,
  forName,
  canPay,
  alreadyOwned,
  busy,
  needState,
  onPay,
}: {
  s: CheckoutStrings;
  course: MarketCourse;
  forName: string;
  canPay: boolean;
  alreadyOwned: boolean;
  busy: boolean;
  needState: boolean;
  onPay: () => void;
}) {
  const gst = course.gstRateBp / 100;
  return (
    <Card className="overflow-hidden shadow-card" aria-labelledby="sum-h" data-view="summary">
      <div className="cover-0 relative px-6 pb-5 pt-6 text-white">
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-white/70">{s.summary}</p>
        <h2 id="sum-h" className="mt-2 text-lg font-extrabold leading-snug">
          {course.title}
        </h2>
        <p className="mt-1 text-sm text-white/80">
          {s.by} {course.seller.name}
        </p>
      </div>
      <div className="grid gap-4 p-6">
        <dl className="space-y-2.5 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{s.coursePrice}</dt>
            <dd className="font-medium tabular-nums">{rupees(course.pricePaise)}</dd>
          </div>
          {course.taxPaise > 0 ? (
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">{s.gst(gst)}</dt>
              <dd className="font-medium tabular-nums">{rupees(course.taxPaise)}</dd>
            </div>
          ) : (
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">{s.noGst}</dt>
              <dd className="font-medium tabular-nums">{rupees(0)}</dd>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-4 border-t pt-3">
            <dt className="font-bold">{s.total}</dt>
            <dd className="text-2xl font-extrabold tabular-nums">{rupees(course.totalPaise)}</dd>
          </div>
        </dl>
        {forName ? (
          <p className="flex items-center gap-2 rounded-[14px] bg-muted px-3 py-2.5 text-sm">
            <UserRound className="size-4 flex-none text-primary" aria-hidden="true" />
            <span className="min-w-0 truncate">{s.forLine(forName)}</span>
          </p>
        ) : null}
        {alreadyOwned ? (
          <Button asChild variant="outline" size="lg" className="h-12 w-full">
            <a href="/my-learning">
              {s.goToLearning} <ArrowRight aria-hidden="true" />
            </a>
          </Button>
        ) : (
          <Button type="button" variant="cta" size="lg" className="h-12 w-full" disabled={!canPay || busy} onClick={onPay} data-action="pay">
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <LockKeyhole aria-hidden="true" />}
            {busy ? s.opening : s.pay(rupees(course.totalPaise))}
          </Button>
        )}
        {needState && !alreadyOwned ? <p className="-mt-1 text-center text-xs text-muted-foreground">{s.pickStateFirst}</p> : null}
        <ul className="grid gap-2 border-t pt-4 text-[13px] text-muted-foreground">
          <li className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> {s.trustRazorpay}
          </li>
          <li className="flex items-start gap-2">
            <ReceiptText className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> {s.trustInvoice}
          </li>
          <li className="flex items-start gap-2">
            <Clock3 className="mt-0.5 size-4 flex-none text-primary" aria-hidden="true" /> {s.trustRefund}
          </li>
        </ul>
      </div>
    </Card>
  );
}

function ErrorAlert({ s, error, onRetry }: { s: CheckoutStrings; error: string; onRetry: () => void }) {
  const text = s.errors[error] ?? s.errors['server'] ?? '';
  const retryable = ['failed', 'gateway', 'unreachable', 'server', 'busy', 'sheet', 'csrf'].includes(error);
  const tone = error === 'dismissed' ? 'info' : error === 'offline' ? 'offline' : 'error';
  return (
    <Alert
      tone={tone}
      title={s.errorTitles[error] ?? undefined}
      action={
        retryable ? (
          <Button variant="outline" size="sm" onClick={onRetry}>
            {s.tryAgain}
          </Button>
        ) : error === 'owned' ? (
          <Button asChild variant="outline" size="sm">
            <a href="/my-learning">{s.goToLearning}</a>
          </Button>
        ) : null
      }
    >
      {text}
    </Alert>
  );
}

function CenterCard({ children, state }: { children: ReactNode; state: string }) {
  return (
    <div className="mx-auto max-w-xl" data-state={state}>
      <Card className="p-8 text-center shadow-card sm:p-10">{children}</Card>
    </div>
  );
}

function ConfirmingView({ s }: { s: CheckoutStrings }) {
  return (
    <CenterCard state="confirming">
      <Loader2 className="mx-auto size-12 animate-spin text-primary" aria-hidden="true" />
      <h1 className="mt-6 text-2xl font-extrabold tracking-tight" role="status">
        {s.confirmingTitle}
      </h1>
      <p className="mt-2 text-muted-foreground">{s.confirmingBody}</p>
    </CenterCard>
  );
}

function WaitingView({ s, onCheck }: { s: CheckoutStrings; onCheck: () => void }) {
  return (
    <CenterCard state="waiting">
      <span className="mx-auto flex size-16 items-center justify-center rounded-[22px] bg-highlight text-highlight-foreground">
        <Clock3 className="size-8" aria-hidden="true" />
      </span>
      <h1 className="mt-6 text-2xl font-extrabold tracking-tight">{s.waitingTitle}</h1>
      <p className="mt-2 text-pretty text-muted-foreground">{s.waitingBody}</p>
      <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
        <Button onClick={onCheck}>{s.checkAgain}</Button>
        <Button asChild variant="outline">
          <a href="/my-learning">{s.goToLearning}</a>
        </Button>
      </div>
    </CenterCard>
  );
}

function PaidView({ s, course, forName, purchase }: { s: CheckoutStrings; course: MarketCourse; forName: string; purchase: PurchaseStatus }) {
  return (
    <CenterCard state="paid">
      <motion.span
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 18 }}
        className="mx-auto flex size-20 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-card"
      >
        <CheckCircle2 className="size-10" aria-hidden="true" />
      </motion.span>
      <h1 className="mt-6 text-2xl font-extrabold tracking-tight sm:text-3xl" role="status">
        {s.paidTitle}
      </h1>
      <p className="mt-2 text-pretty text-muted-foreground">{s.paidBody(course.title, forName)}</p>
      {purchase.invoiceNumber ? (
        <p className="mt-4 inline-flex items-center gap-2 rounded-button bg-muted px-3 py-1.5 text-sm">
          <ReceiptText className="size-4 text-primary" aria-hidden="true" /> {s.invoice(purchase.invoiceNumber)}
        </p>
      ) : null}
      <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
        <Button asChild variant="cta" size="lg">
          <a href={`/learn/${purchase.id}`}>
            {s.startLearning} <ArrowRight aria-hidden="true" />
          </a>
        </Button>
        <Button asChild variant="outline" size="lg">
          <a href="/my-learning">{s.goToLearning}</a>
        </Button>
      </div>
    </CenterCard>
  );
}

export function CheckoutSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10" data-state="loading">
      <div className="grid gap-6">
        <Skeleton className="h-72 rounded-card" />
        <Skeleton className="h-44 rounded-card" />
      </div>
      <Skeleton className="h-[460px] rounded-card" />
    </div>
  );
}

