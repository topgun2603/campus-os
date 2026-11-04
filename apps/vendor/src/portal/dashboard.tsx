'use client';

/**
 * The seller's dashboard (S4-PUB-27): what waits on them now, what they sold
 * and earned in the period, where the money is in escrow, and which schools
 * buy most. Until KYC is approved, the way to finish it comes first.
 *
 * Five states: the skeleton (in this layout, so nothing shifts), the page,
 * a new seller with nothing sold (each card says what will appear), offline,
 * an error with a retry, and an account that is not a seller's.
 */
import { motion } from 'framer-motion';
import {
  ArrowRight,
  BadgeIndianRupee,
  Clock3,
  Inbox,
  PackageCheck,
  School,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Truck,
  Vault,
} from 'lucide-react';
import { Link } from '../ui/link.ts';
import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Reveal, StaggerGrid, StaggerItem, useOnline } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { StateView, stateOf } from '../ui/states.tsx';
import type { EscrowState, VendorKyc, VendorOrder, VendorPayouts } from '../vendor/model.ts';
import { soldAt,
  change,
  dashboardStats,
  greeting,
  kycProgress,
  needsAction,
  orderRef,
  previousRange,
  rupees,
  rupeesShort,
  rupeesWhole,
  salesSeries,
  topSchools,
  units,
  type DayRange,
} from '../vendor/model.ts';
import { errorKind, useOverview } from './data.ts';
import { ESCROW_COLOUR, ESCROW_LABEL, KYC_LABEL, OrderPill, PageHead, Panel, StatCard, StatSkeleton } from './parts.tsx';
import { ShopNudge } from './shop-nudge.tsx';
import { PeriodSwitch, rangeFor, type Period } from './range.tsx';

export function DashboardApp({ name }: { name: string }) {
  const online = useOnline();
  const q = useOverview();
  const [period, setPeriod] = useState<Period>('30d');
  const [custom, setCustom] = useState<DayRange | null>(null);

  if (q.isPending) return <DashboardSkeleton />;
  if (q.isError) {
    const kind = stateOf(errorKind(q.error, online));
    return (
      <div className="rounded-card border bg-card shadow-soft">
        <StateView kind={kind} onRetry={kind === 'forbidden' ? undefined : () => void q.refetch()} action={kind === 'forbidden' ? <SignInOther /> : undefined} />
      </div>
    );
  }
  return (
    <DashboardView
      name={name}
      kyc={q.data.kyc}
      orders={q.data.orders}
      payouts={q.data.payouts}
      problems={q.data.problems}
      period={period}
      custom={custom}
      onPeriod={(p, c) => {
        setPeriod(p);
        setCustom(c);
      }}
      onRetry={() => void q.refetch()}
    />
  );
}

function SignInOther() {
  return (
    <Button asChild>
      <a href="/sign-in?reason=expired">Sign in with another account</a>
    </Button>
  );
}

export function DashboardView({
  name,
  kyc,
  orders,
  payouts,
  problems,
  period,
  custom,
  onPeriod,
  onRetry,
  now = new Date(),
}: {
  name: string;
  kyc: VendorKyc;
  orders: VendorOrder[] | null;
  payouts: VendorPayouts | null;
  problems: { orders: string | null; payouts: string | null };
  period: Period;
  custom: DayRange | null;
  onPeriod: (p: Period, c: DayRange | null) => void;
  onRetry?: () => void;
  now?: Date;
}) {
  const range = rangeFor(period, custom, now);
  const list = orders ?? [];
  const stats = dashboardStats(list, range, payouts);
  const before = dashboardStats(list, previousRange(range), payouts);
  const series = useMemo(() => salesSeries(list, range), [list, range]);
  const weekly = series.length > 1 && series[1]!.day !== series[0]!.day && new Date(series[1]!.day).getTime() - new Date(series[0]!.day).getTime() > 86_400_000 * 2;
  const schools = topSchools(list, range);
  const queue = list.filter(needsAction).sort((a, b) => (soldAt(a) ?? '').localeCompare(soldAt(b) ?? '')).slice(0, 5);
  const first = name ? name.split(' ')[0] : '';

  return (
    <div data-view="dashboard">
      <ShopNudge />
      <PageHead
        eyebrow={<p className="text-[13px] font-medium text-muted-foreground">{now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>}
        title={`${greeting(now.getHours())}${first ? `, ${first}` : ''}`}
        body={
          stats.toAct > 0
            ? `${kyc.displayName} has ${stats.toAct} ${stats.toAct === 1 ? 'order' : 'orders'} waiting on you. Here is how the business is doing.`
            : `Here is how ${kyc.displayName} is doing.`
        }
        actions={<PeriodSwitch period={period} custom={custom} onChange={onPeriod} />}
      />

      {kyc.kycState !== 'approved' ? <OnboardingBanner kyc={kyc} /> : null}

      <StaggerGrid as="div" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <motion.div variants={item}>
          <StatCard
            label="Orders to act on"
            value={stats.toAct.toLocaleString('en-IN')}
            Icon={PackageCheck}
            tone="violet"
            note={stats.toAct ? `${stats.toAccept} to accept · ${stats.toShip} to dispatch` : 'You are all caught up'}
          />
        </motion.div>
        <motion.div variants={item}>
          <StatCard
            label="Sales in period"
            value={rupeesWhole(stats.salesPaise)}
            Icon={TrendingUp}
            tone="sky"
            delta={change(stats.salesPaise, before.salesPaise)}
            note={`${stats.orders.toLocaleString('en-IN')} ${stats.orders === 1 ? 'order' : 'orders'}, incl. GST`}
          />
        </motion.div>
        <motion.div variants={item}>
          <StatCard label="In escrow" value={rupeesWhole(stats.heldPaise + stats.releasedPaise)} Icon={Vault} tone="amber" note={`${rupeesShort(stats.releasedPaise)} released, on its way`} />
        </motion.div>
        <motion.div variants={item}>
          <StatCard
            label="Settled to your bank"
            value={rupeesWhole(stats.settledPaise)}
            Icon={BadgeIndianRupee}
            tone="mint"
            note={payouts?.account.bankAccountLast4 ? `Into ••${payouts.account.bankAccountLast4}` : 'Add a bank in KYC'}
          />
        </motion.div>
      </StaggerGrid>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Reveal>
          <Panel
            title="Sales"
            description={`Order value with GST, ${weekly ? 'per week' : 'per day'}`}
            actions={<span className="text-[13px] font-semibold text-ink tabular">{rupeesWhole(stats.salesPaise)}</span>}
            bodyClassName="pt-2"
          >
            {problems.orders ? (
              <StateView compact kind={stateOf(problems.orders)} onRetry={onRetry} />
            ) : stats.orders === 0 ? (
              <EmptyChart />
            ) : (
              <SalesChart series={series} />
            )}
          </Panel>
        </Reveal>
        <Reveal delay={0.05}>
          <EscrowPanel payouts={payouts} problem={problems.payouts} onRetry={onRetry} />
        </Reveal>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Reveal>
          <Panel
            title="Orders to act on"
            description="Oldest first: the families who have waited longest."
            actions={
              <Button asChild variant="ghost" size="sm">
                <Link href="/orders?status=paid,accepted">
                  All orders <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            }
            bodyClassName="p-2 pt-3 sm:p-3 sm:pt-3"
          >
            {problems.orders ? (
              <StateView compact kind={stateOf(problems.orders)} onRetry={onRetry} />
            ) : queue.length === 0 ? (
              <div className="grid place-items-center gap-2 px-4 py-10 text-center">
                <span className="grid size-12 place-items-center rounded-2xl bg-highlight text-highlight-foreground">
                  <Sparkles className="size-5" aria-hidden="true" />
                </span>
                <p className="mt-2 font-semibold text-ink">{list.length ? 'Nothing waiting on you' : 'Your first order will appear here'}</p>
                <p className="max-w-sm text-[14px] text-muted-foreground">
                  {list.length
                    ? 'Every paid order has been accepted and dispatched. New ones land here first.'
                    : kyc.kycState === 'approved'
                      ? 'Once a school offers your catalogue, paid orders land here for you to accept.'
                      : 'Finish KYC and list your catalogue - schools can only offer an approved seller.'}
                </p>
              </div>
            ) : (
              <ul className="grid grid-cols-1 gap-1" data-list="queue">
                {queue.map((o) => (
                  <QueueRow key={o.id} order={o} now={now} />
                ))}
              </ul>
            )}
          </Panel>
        </Reveal>
        <Reveal delay={0.05} className="grid content-start gap-4">
          <NextPayout payouts={payouts} />
          <Panel title="Top schools" description="By order value in the period.">
            {problems.orders ? (
              <StateView compact kind={stateOf(problems.orders)} onRetry={onRetry} />
            ) : schools.length === 0 ? (
              <div className="grid place-items-center gap-2 py-8 text-center">
                <span className="grid size-12 place-items-center rounded-2xl bg-accent text-primary">
                  <School className="size-5" aria-hidden="true" />
                </span>
                <p className="mt-2 font-semibold text-ink">No school has ordered yet</p>
                <p className="text-[14px] text-muted-foreground">The schools that buy most show here.</p>
              </div>
            ) : (
              <ol className="grid gap-4" data-list="schools">
                {schools.map((s, i) => {
                  const top = schools[0]!.salesPaise || 1;
                  return (
                    <li key={s.schoolId}>
                      <div className="flex items-center justify-between gap-3 text-[14px]">
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span className="grid size-6 flex-none place-items-center rounded-full bg-muted text-[11px] font-bold text-muted-foreground tabular">{i + 1}</span>
                          <span className="truncate font-medium text-ink">{s.name}</span>
                        </span>
                        <span className="flex-none font-semibold text-ink tabular">{rupeesShort(s.salesPaise)}</span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" title={`${s.orders} orders, ${rupees(s.salesPaise)}`}>
                        <motion.div
                          className="h-full rounded-full bg-gradient-to-r from-primary to-[color-mix(in_oklab,var(--primary)_60%,var(--cover3-from))]"
                          initial={{ width: 0 }}
                          whileInView={{ width: `${Math.max(6, (s.salesPaise / top) * 100)}%` }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1], delay: i * 0.06 }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>
        </Reveal>
      </div>
    </div>
  );
}

/** The money on its way: released legs, into the account on file. */
function NextPayout({ payouts }: { payouts: VendorPayouts | null }) {
  if (!payouts) return null;
  const released = payouts.totals.find((b) => b.escrowState === 'released');
  const last4 = payouts.account.bankAccountLast4;
  return (
    <div className="band relative overflow-hidden rounded-card p-5 text-white shadow-card" data-card="next-payout">
      <div className="dots pointer-events-none absolute inset-0 text-white/40 [mask-image:radial-gradient(60%_90%_at_100%_0%,black,transparent)]" />
      <div className="relative flex items-center justify-between">
        <p className="text-[13px] font-medium text-white/70">On its way to you</p>
        <span className="grid size-9 place-items-center rounded-[11px] bg-cta text-cta-foreground">
          <BadgeIndianRupee className="size-[18px]" aria-hidden="true" />
        </span>
      </div>
      <p className="relative mt-2 text-[28px] font-semibold tracking-[-0.03em] tabular">{rupees(released?.vendorLegPaise ?? 0)}</p>
      <p className="relative mt-1 text-[13px] text-white/70">
        {released?.orders
          ? `${released.orders} shipped ${released.orders === 1 ? 'order' : 'orders'} in the next settlement${last4 ? `, into ••${last4}` : ''}.`
          : 'Ship an order and your share is released into the next settlement.'}
      </p>
    </div>
  );
}

const item = { hidden: { opacity: 0, y: 14 }, shown: { opacity: 1, y: 0 } };

function ago(iso: string | null, now: Date): string {
  if (!iso) return '';
  const h = Math.floor((now.getTime() - new Date(iso).getTime()) / 3_600_000);
  if (h < 1) return 'just now';
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? 'day' : 'days'} ago`;
}

function QueueRow({ order, now }: { order: VendorOrder; now: Date }) {
  const first = order.lines[0];
  const more = order.lines.length - 1;
  return (
    <li>
      <Link
        href={`/orders?q=${encodeURIComponent(order.id.replace(/-/g, '').slice(-8))}`}
        className="group flex items-center gap-3.5 rounded-[16px] px-3 py-3 transition-colors hover:bg-muted/70 sm:gap-4"
      >
        <span className={cn('grid size-11 flex-none place-items-center rounded-[13px]', order.status === 'paid' ? 'bg-accent text-primary' : 'bg-[color-mix(in_oklab,var(--warning)_14%,white)] text-[color-mix(in_oklab,var(--warning)_78%,black)]')}>
          {order.status === 'paid' ? <Inbox className="size-5" aria-hidden="true" /> : <Truck className="size-5" aria-hidden="true" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-[14px] font-semibold text-ink">{order.schoolName ?? 'A local buyer'}</p>
            <span className="hidden text-[12px] text-muted-foreground sm:inline">{orderRef(order.id)}</span>
          </div>
          <p className="truncate text-[13px] text-muted-foreground">
            {first ? `${first.quantity} × ${first.description}` : `${units(order)} items`}
            {more > 0 ? ` + ${more} more` : ''} · {order.shipTo.name}, {order.shipTo.pincode}
          </p>
        </div>
        <div className="hidden flex-none text-right sm:block">
          <p className="text-[14px] font-semibold text-ink tabular">{rupees(order.totalPaise)}</p>
          <p className="flex items-center justify-end gap-1 text-[12px] text-muted-foreground">
            <Clock3 className="size-3" aria-hidden="true" />
            {ago(soldAt(order), now)}
          </p>
        </div>
        <div className="flex-none">
          <OrderPill status={order.status} />
        </div>
      </Link>
    </li>
  );
}

function SalesChart({ series }: { series: ReturnType<typeof salesSeries> }) {
  return (
    <div className="h-[260px] w-full" data-chart="sales">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={series} margin={{ top: 12, right: 4, bottom: 0, left: 0 }} barCategoryGap="22%">
          <defs>
            <linearGradient id="sales-bar" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6B3CF2" />
              <stop offset="100%" stopColor="#4B22CF" />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#ECE9F5" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: '#5E6577', fontSize: 12 }} minTickGap={28} dy={6} interval="preserveStartEnd" />
          <YAxis tickLine={false} axisLine={false} width={56} tick={{ fill: '#5E6577', fontSize: 12 }} tickFormatter={(v: number) => rupeesShort(v)} />
          <Tooltip
            cursor={{ fill: '#5B2EE5', fillOpacity: 0.06, radius: 6 } as object}
            content={({ active, payload }) => {
              const p = active ? (payload?.[0]?.payload as { label: string; salesPaise: number; orders: number } | undefined) : undefined;
              if (!p) return null;
              return (
                <div className="rounded-[12px] border bg-card px-3 py-2 text-[13px] shadow-card">
                  <p className="font-semibold text-ink">{p.label}</p>
                  <p className="mt-0.5 text-muted-foreground">
                    <span className="font-semibold text-ink tabular">{rupees(p.salesPaise)}</span> · {p.orders} {p.orders === 1 ? 'order' : 'orders'}
                  </p>
                </div>
              );
            }}
          />
          <Bar dataKey="salesPaise" fill="url(#sales-bar)" radius={[4, 4, 0, 0]} maxBarSize={28} minPointSize={0} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function EmptyChart() {
  return (
    <div className="relative h-[260px] overflow-hidden rounded-[16px] border border-dashed bg-muted/40" data-state="empty">
      <svg viewBox="0 0 600 200" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-2/3 w-full text-primary/15" aria-hidden="true">
        <path d="M0 170 C 80 160, 120 120, 200 130 S 320 160, 380 110 S 500 60, 600 70 L600 200 L0 200 Z" fill="currentColor" />
      </svg>
      <div className="relative grid h-full place-items-center px-6 text-center">
        <div>
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-card text-primary shadow-soft">
            <TrendingUp className="size-5" aria-hidden="true" />
          </span>
          <p className="mt-3 font-semibold text-ink">No sales in this period</p>
          <p className="mt-1 max-w-xs text-[14px] text-muted-foreground">Each day's sales rise here as paid orders come in.</p>
        </div>
      </div>
    </div>
  );
}

const ESCROW_ORDER: EscrowState[] = ['held', 'released', 'settled', 'reversed'];

function EscrowPanel({ payouts, problem, onRetry }: { payouts: VendorPayouts | null; problem: string | null; onRetry?: (() => void) | undefined }) {
  const buckets = ESCROW_ORDER.map((s) => ({ state: s, b: payouts?.totals.find((t) => t.escrowState === s) }));
  const total = buckets.reduce((n, x) => n + (x.b?.vendorLegPaise ?? 0), 0);
  return (
    <Panel
      title="Where your money is"
      description="Your share of every order, by escrow state."
      className="h-full"
      actions={
        <Button asChild variant="ghost" size="sm">
          <Link href="/payouts">
            Payouts <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      }
    >
      {problem ? (
        <StateView compact kind={stateOf(problem)} onRetry={onRetry} />
      ) : (
        <div data-chart="escrow">
          <p className="text-[30px] font-semibold tracking-[-0.03em] text-ink tabular">{rupeesWhole(total)}</p>
          <p className="text-[13px] text-muted-foreground">across every school</p>
          <div className="mt-5 flex h-3 gap-[2px] overflow-hidden rounded-full bg-muted" role="img" aria-label="Your share by escrow state">
            {total > 0
              ? buckets.map(({ state, b }) =>
                  b && b.vendorLegPaise > 0 ? (
                    <motion.span
                      key={state}
                      className="h-full first:rounded-l-full last:rounded-r-full"
                      style={{ backgroundColor: ESCROW_COLOUR[state] }}
                      initial={{ width: 0 }}
                      animate={{ width: `${(b.vendorLegPaise / total) * 100}%` }}
                      transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
                      title={`${ESCROW_LABEL[state]}: ${rupees(b.vendorLegPaise)}`}
                    />
                  ) : null,
                )
              : null}
          </div>
          <ul className="mt-5 grid gap-3">
            {buckets.map(({ state, b }) => (
              <li key={state} className="flex items-center gap-3 text-[14px]">
                <span className="size-2.5 flex-none rounded-full" style={{ backgroundColor: ESCROW_COLOUR[state] }} aria-hidden="true" />
                <span className="flex-1 text-muted-foreground">
                  {ESCROW_LABEL[state]}
                  <span className="ml-1.5 text-[12px]">{b ? `· ${b.orders} ${b.orders === 1 ? 'order' : 'orders'}` : ''}</span>
                </span>
                <span className="font-semibold text-ink tabular">{rupees(b?.vendorLegPaise ?? 0)}</span>
              </li>
            ))}
          </ul>
          {total === 0 ? <p className="mt-4 rounded-[12px] bg-muted/70 px-3 py-2.5 text-[13px] text-muted-foreground">Nothing in escrow yet. Each paid order adds your share here.</p> : null}
        </div>
      )}
    </Panel>
  );
}

function OnboardingBanner({ kyc }: { kyc: VendorKyc }) {
  const progress = kycProgress(kyc);
  const waiting = kyc.kycState === 'submitted' || kyc.kycState === 'under_review';
  const refused = kyc.kycState === 'rejected' || kyc.kycState === 'suspended';
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <Reveal className="mb-4">
      <div className="band relative overflow-hidden rounded-card p-5 text-white sm:p-7" data-banner="kyc">
        <div className="dots pointer-events-none absolute inset-0 text-white/40 [mask-image:radial-gradient(50%_80%_at_90%_10%,black,transparent)]" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="relative grid size-16 flex-none place-items-center">
            <svg viewBox="0 0 64 64" className="absolute inset-0 -rotate-90" aria-hidden="true">
              <circle cx="32" cy="32" r={r} fill="none" stroke="rgb(255 255 255 / 0.14)" strokeWidth="6" />
              <motion.circle
                cx="32"
                cy="32"
                r={r}
                fill="none"
                stroke="var(--cta)"
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={c}
                initial={{ strokeDashoffset: c }}
                animate={{ strokeDashoffset: c * (1 - progress / 100) }}
                transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
              />
            </svg>
            <span className="text-[15px] font-semibold tabular">{progress}%</span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.1em] text-cta">
              <ShieldCheck className="size-4" aria-hidden="true" />
              {KYC_LABEL[kyc.kycState]}
            </p>
            <p className="mt-1 text-[19px] font-semibold tracking-[-0.02em]">
              {refused
                ? 'Your KYC needs attention before you can sell.'
                : waiting
                  ? 'Your KYC is with our team. You will hear from us soon.'
                  : 'Finish KYC to start selling to schools.'}
            </p>
            <p className="mt-1 text-[14px] text-white/70">
              {refused && kyc.stateReason
                ? kyc.stateReason
                : waiting
                  ? 'Meanwhile, get your catalogue ready - it goes live the moment you are approved.'
                  : 'Your GSTIN, PAN and payout bank. About five minutes, and you can save as you go.'}
            </p>
          </div>
          <Button asChild variant="cta" size="lg" className="flex-none">
            <Link href="/kyc">
              {waiting ? 'See status' : refused ? 'See why' : 'Continue KYC'} <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>
    </Reveal>
  );
}

/** The dashboard's loading state: the same grid, every block in place. */
export function DashboardSkeleton() {
  return (
    <div data-view="dashboard" data-state="loading" aria-busy="true">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="grid gap-2.5">
          <Skeleton className="h-3.5" width={160} />
          <Skeleton className="h-8" width={280} />
          <Skeleton className="h-4" width={340} />
        </div>
        <Skeleton className="h-10 rounded-[12px]" width={300} />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <StatSkeleton key={i} />
        ))}
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="rounded-card border bg-card p-6 shadow-soft">
          <Skeleton className="h-4" width={90} />
          <Skeleton className="mt-6 h-[230px] rounded-[14px]" />
        </div>
        <div className="rounded-card border bg-card p-6 shadow-soft">
          <Skeleton className="h-4" width={160} />
          <Skeleton className="mt-5 h-8" width={140} />
          <Skeleton className="mt-6 h-3 rounded-full" />
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="mt-4 h-4" width={`${80 - i * 6}%`} />
          ))}
        </div>
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="rounded-card border bg-card p-6 shadow-soft">
          <Skeleton className="h-4" width={140} />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="mt-5 flex items-center gap-4">
              <Skeleton className="size-11 rounded-[13px]" />
              <div className="flex-1">
                <Skeleton className="h-4" width="50%" />
                <Skeleton className="mt-2 h-3" width="75%" />
              </div>
            </div>
          ))}
        </div>
        <div className="rounded-card border bg-card p-6 shadow-soft">
          <Skeleton className="h-4" width={110} />
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="mt-5">
              <Skeleton className="h-4" width="70%" />
              <Skeleton className="mt-2 h-2 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

