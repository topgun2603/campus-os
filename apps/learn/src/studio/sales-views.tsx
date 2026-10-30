/**
 * The studio's Sales page (S4-PUB-07): totals for a period, sales per
 * course, the commission each course takes now and why, and payouts with
 * their settlement dates. Pure: it draws what it is given, so the tests
 * render each state with react-dom/server. The client half (sales-app.tsx)
 * fetches and chooses. No buyer identity is drawn because none is given.
 */
import {
  BadgePercent,
  CalendarCheck2,
  CircleAlert,
  Clock3,
  Landmark,
  ReceiptIndianRupee,
  RotateCcw,
  Tag,
  Undo2,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { rupees } from '../market.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Reveal } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import type { CourseCommission, DayRange, PayoutLine, Period, StudioSales } from './sales-bff.ts';
import { PERIODS } from './sales-bff.ts';
import { chipClass } from './sales-chip.ts';
import { RangePicker } from './sales-range.tsx';
import type { SalesStrings } from './sales-strings.ts';

/** "30%" or "12.5%": basis points as a person reads them. */
export const pct = (bp: number): string => `${Number((bp / 100).toFixed(2))}%`;

// ----------------------------------------------------------------- header

export function SalesHead({
  s,
  period,
  range = null,
  onPeriod,
  onRange,
  busy,
}: {
  s: SalesStrings;
  period: Period;
  range?: DayRange | null | undefined;
  onPeriod?: ((p: Period) => void) | undefined;
  onRange?: ((r: DayRange) => void) | undefined;
  busy?: boolean | undefined;
}) {
  const custom = period === 'custom' && range;
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-4 sm:mb-9">
      <div className="min-w-0">
        <h1 className="text-balance text-[28px] font-extrabold leading-tight tracking-tight sm:text-[34px]">{s.title}</h1>
        <p className="mt-2 max-w-2xl text-pretty text-muted-foreground sm:text-[17px]">{s.body}</p>
      </div>
      <div role="radiogroup" aria-label={s.periodLabel} className="flex flex-wrap gap-2">
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={p === period}
            data-period={p}
            disabled={busy}
            // A server-drawn skeleton has no handler to give.
            onClick={onPeriod ? () => onPeriod(p) : undefined}
            className={chipClass(p === period)}
          >
            {s.period[p]}
          </button>
        ))}
        <RangePicker
          active={period === 'custom'}
          range={range}
          busy={busy}
          onApply={onRange}
          label={custom ? s.rangeLabel(custom.from, custom.to) : s.period['custom'] ?? 'Custom'}
          title={s.rangeTitle}
          hint={s.rangeHint}
          pickedLabel={s.rangePicked}
          apply={s.rangeApply}
          clear={s.rangeClear}
        />
      </div>
    </header>
  );
}

// ----------------------------------------------------------------- totals

function Stat({ Icon, label, value, hint, tone }: { Icon: LucideIcon; label: string; value: string; hint: string; tone: 'green' | 'sun' | 'rose' | 'ink' }) {
  const look = {
    green: 'bg-secondary text-secondary-foreground',
    sun: 'bg-highlight text-highlight-foreground',
    rose: 'bg-destructive/10 text-destructive',
    ink: 'bg-primary text-primary-foreground',
  }[tone];
  return (
    <div className={cn('flex min-w-0 flex-col gap-4 rounded-card border p-5 sm:p-6', tone === 'ink' ? 'border-primary/20 bg-secondary/60' : 'bg-card shadow-soft')}>
      <span className={cn('flex size-11 items-center justify-center rounded-[14px]', look)}>
        <Icon className="size-[22px]" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-muted-foreground">{label}</p>
        <p className="mt-1 truncate text-[26px] font-extrabold tabular-nums tracking-tight">{value}</p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{hint}</p>
      </div>
    </div>
  );
}

function Totals({ s, data }: { s: SalesStrings; data: StudioSales }) {
  const t = data.total;
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" data-part="totals">
      <Stat Icon={ReceiptIndianRupee} label={s.gross} value={rupees(t.salesPaise)} hint={s.grossHint(t.orderCount)} tone="green" />
      <Stat Icon={Undo2} label={s.refunds} value={rupees(t.refundsPaise)} hint={s.refundsHint(t.refundedCount)} tone="rose" />
      <Stat Icon={BadgePercent} label={s.commission} value={rupees(t.commissionPaise)} hint={s.commissionHint(rupees(t.commissionTaxPaise))} tone="sun" />
      <Stat Icon={Wallet} label={s.net} value={rupees(t.netPaise)} hint={s.netHint} tone="ink" />
    </div>
  );
}

// -------------------------------------------------------------- per course

function ByCourse({ s, data }: { s: SalesStrings; data: StudioSales }) {
  return (
    <section aria-labelledby="by-course-h" className="rounded-card border bg-card p-5 shadow-soft sm:p-7" data-part="by-course">
      <h2 id="by-course-h" className="text-xl font-extrabold tracking-tight">
        {s.byCourse}
      </h2>
      <div className="mt-4 hidden grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] gap-4 border-b pb-3 text-xs font-bold uppercase tracking-[0.08em] text-muted-foreground md:grid">
        <span>{s.colCourse}</span>
        <span className="text-right">{s.colSales}</span>
        <span className="text-right">{s.colRefunds}</span>
        <span className="text-right">{s.colCommission}</span>
        <span className="text-right">{s.colNet}</span>
      </div>
      <ul className="divide-y">
        {data.courses.map((c) => (
          <li key={c.courseId} data-course={c.courseId} className="grid gap-2 py-4 md:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] md:items-center md:gap-4">
            <div className="min-w-0">
              <p className="truncate font-bold">{c.title}</p>
              <p className="text-[13px] text-muted-foreground">{s.salesCount(c.orderCount)}</p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm md:contents">
              <Cell label={s.colSales} value={rupees(c.salesPaise)} />
              <Cell label={s.colRefunds} value={c.refundsPaise ? `− ${rupees(c.refundsPaise)}` : '—'} muted={!c.refundsPaise} />
              <Cell label={s.colCommission} value={`− ${rupees(c.commissionPaise + c.commissionTaxPaise)}`} />
              <Cell label={s.colNet} value={rupees(c.netPaise)} strong />
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Cell({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-2 md:block md:text-right">
      <dt className="text-muted-foreground md:sr-only">{label}</dt>
      <dd className={cn('tabular-nums', strong ? 'font-extrabold text-primary' : 'font-semibold', muted && 'text-muted-foreground')}>{value}</dd>
    </div>
  );
}

function NoSales({ s }: { s: SalesStrings }) {
  return (
    <div data-state="empty" className="flex flex-col items-center rounded-card border border-dashed bg-muted/50 px-6 py-12 text-center">
      <span className="mb-4 flex size-14 items-center justify-center rounded-[18px] bg-secondary text-secondary-foreground">
        <ReceiptIndianRupee className="size-7" aria-hidden="true" />
      </span>
      <p className="text-lg font-extrabold tracking-tight">{s.emptyTitle}</p>
      <p className="mt-1.5 max-w-sm text-pretty text-sm leading-relaxed text-muted-foreground">{s.emptyBody}</p>
    </div>
  );
}

// -------------------------------------------------------------- commission

function RateRow({ s, c }: { s: SalesStrings; c: CourseCommission }) {
  const promo = c.promoLabel && c.until;
  return (
    <li data-rate={c.entryId} data-scope={c.scope} className="flex items-start gap-3 py-3.5">
      <span className={cn('mt-0.5 flex size-9 flex-none items-center justify-center rounded-[12px]', promo ? 'bg-cta text-cta-foreground' : 'bg-muted text-foreground/70')}>
        {promo ? <Tag className="size-[18px]" aria-hidden="true" /> : <BadgePercent className="size-[18px]" aria-hidden="true" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 font-semibold leading-snug">{c.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
          <span>{s.rateScope[c.scope]}</span>
          {promo ? (
            <Badge className="border-transparent bg-cta px-2 py-0 text-[12px] font-bold text-cta-foreground" data-until={c.until}>
              {s.promoUntil(c.promoLabel as string, c.until as string)}
            </Badge>
          ) : c.until ? (
            <span data-until={c.until}>{s.until(c.until)}</span>
          ) : null}
        </p>
      </div>
      <div className="flex-none text-right">
        <p className="text-lg font-extrabold tabular-nums">{pct(c.rateBp)}</p>
        <p className="whitespace-nowrap text-[12px] text-muted-foreground">{s.rateGst(pct(c.gstRateBp))}</p>
      </div>
    </li>
  );
}

function Commission({ s, data }: { s: SalesStrings; data: StudioSales }) {
  const d = data.commission.defaultRateBp;
  return (
    <section aria-labelledby="rate-h" className="rounded-card border bg-card p-5 shadow-soft sm:p-7" data-part="commission">
      <h2 id="rate-h" className="text-xl font-extrabold tracking-tight">
        {s.rateTitle}
      </h2>
      <p className="mt-1.5 text-pretty text-sm leading-relaxed text-muted-foreground">{s.rateBody(d === null ? null : pct(d))}</p>
      {data.commission.courses.length ? (
        <ul className="mt-3 divide-y">
          {data.commission.courses.map((c) => (
            <RateRow key={c.entryId} s={s} c={c} />
          ))}
        </ul>
      ) : (
        <p className="mt-4 rounded-[16px] bg-muted px-4 py-3 text-sm text-muted-foreground">{s.rateEmpty}</p>
      )}
    </section>
  );
}

// ----------------------------------------------------------------- payouts

const LINE_LOOK: Record<PayoutLine['state'], { Icon: LucideIcon; tile: string; badge: string }> = {
  settled: { Icon: CalendarCheck2, tile: 'bg-primary text-primary-foreground', badge: 'border-transparent bg-primary text-primary-foreground' },
  pending: { Icon: Clock3, tile: 'bg-highlight text-highlight-foreground', badge: 'border-transparent bg-highlight text-highlight-foreground' },
  failed: { Icon: CircleAlert, tile: 'bg-destructive/10 text-destructive', badge: 'border-destructive/25 bg-destructive/10 text-destructive' },
  reversed: { Icon: RotateCcw, tile: 'bg-destructive/10 text-destructive', badge: 'border-destructive/25 bg-destructive/10 text-destructive' },
};

function Payouts({ s, data, table }: { s: SalesStrings; data: StudioSales; table?: ReactNode }) {
  const p = data.payouts;
  return (
    <section aria-labelledby="payouts-h" className="rounded-card border bg-card p-5 shadow-soft sm:p-7" data-part="payouts">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="payouts-h" className="text-xl font-extrabold tracking-tight">
            {s.payoutsTitle}
          </h2>
          <p className="mt-1.5 max-w-xl text-pretty text-sm leading-relaxed text-muted-foreground">{s.payoutsBody}</p>
        </div>
        <dl className="flex gap-6 text-right">
          <div>
            <dt className="text-[13px] text-muted-foreground">{s.settledTotal}</dt>
            <dd className="text-lg font-extrabold tabular-nums text-primary">{rupees(p.settledNetPaise)}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted-foreground">{s.pendingTotal}</dt>
            <dd className="text-lg font-extrabold tabular-nums">{rupees(p.pendingNetPaise)}</dd>
          </div>
        </dl>
      </div>
      {!p.hasPayoutAccount ? (
        <div role="note" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-cta/60 bg-cta/15 px-5 py-4">
          <p className="flex items-center gap-2 text-sm font-medium">
            <Landmark className="size-4 flex-none" aria-hidden="true" />
            {s.noAccount}
          </p>
          <Button asChild size="sm">
            <a href="/studio/kyc">{s.finishKyc}</a>
          </Button>
        </div>
      ) : null}
      {table ? (
        <div className="mt-5">{table}</div>
      ) : p.lines.length ? (
        <ul className="mt-5 grid gap-3">
          {p.lines.map((line) => {
            const look = LINE_LOOK[line.state];
            return (
              <li
                key={line.settlementRef ?? line.state}
                data-payout={line.state}
                className="flex flex-wrap items-center gap-4 rounded-[20px] border p-4 sm:flex-nowrap sm:p-5"
              >
                <span className={cn('flex size-11 flex-none items-center justify-center rounded-[14px]', look.tile)}>
                  <look.Icon className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-bold">
                    {line.settledOn ? s.settledOn(line.settledOn) : line.state === 'failed' ? s.failedLine : s.pendingLine}
                    <Badge className={cn('px-2 py-0 text-[12px] font-bold', look.badge)}>{s.payoutState[line.state]}</Badge>
                  </p>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">
                    {s.payoutSales(line.orderCount)}
                    {line.refundsPaise ? ` · ${s.refunds} − ${rupees(line.refundsPaise)}` : ''}
                    {line.settledPaise !== null ? ` · ${s.bankSaid(rupees(line.settledPaise))}` : ''}
                  </p>
                </div>
                <p className="w-full text-right text-lg font-extrabold tabular-nums sm:w-auto">{rupees(line.netPaise)}</p>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-5 rounded-[16px] bg-muted px-4 py-3 text-sm text-muted-foreground">{s.payoutsEmpty}</p>
      )}
    </section>
  );
}

// ------------------------------------------------------------------- page

export function SalesView({
  s,
  data,
  onPeriod,
  onRange,
  busy,
  coursesTable,
  payoutsTable,
}: {
  s: SalesStrings;
  data: StudioSales;
  onPeriod?: ((p: Period) => void) | undefined;
  onRange?: ((r: DayRange) => void) | undefined;
  busy?: boolean | undefined;
  /** The per-course table (S4-PUB-23), drawn in the browser; the plain list without one. */
  coursesTable?: ReactNode;
  /** The payout lines table (S4-PUB-23); the plain list without one. */
  payoutsTable?: ReactNode;
}) {
  const range = data.period === 'custom' && data.from && data.to ? { from: data.from, to: data.to } : null;
  const none = data.total.orderCount === 0;
  return (
    <div data-view="sales" aria-busy={busy || undefined}>
      <SalesHead s={s} period={data.period} range={range} onPeriod={onPeriod} onRange={onRange} busy={busy} />
      <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-6 transition-opacity', busy && 'opacity-60')}>
        <Reveal>
          <Totals s={s} data={data} />
        </Reveal>
        <Reveal delay={0.04}>{none ? <NoSales s={s} /> : (coursesTable ?? <ByCourse s={s} data={data} />)}</Reveal>
        {/* A payouts table needs the full width; the plain list sits beside the rates. */}
        <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-6', !payoutsTable && 'xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] xl:items-start')}>
          <Reveal delay={0.08}>
            <Commission s={s} data={data} />
          </Reveal>
          <Reveal delay={0.1}>
            <Payouts s={s} data={data} table={payoutsTable} />
          </Reveal>
        </div>
      </div>
    </div>
  );
}

/** Loading: the same blocks the page fills, so nothing shifts when data lands. */
export function SalesSkeleton({ s, period, range = null }: { s: SalesStrings; period: Period; range?: DayRange | null }) {
  return (
    <div aria-busy="true" aria-live="polite" data-state="loading">
      <span className="sr-only">{s.title}</span>
      <SalesHead s={s} period={period} range={range} busy />
      <div aria-hidden="true" className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[164px] w-full rounded-card" />
          ))}
        </div>
        <Skeleton className="h-[260px] w-full rounded-card" />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          <Skeleton className="h-[300px] w-full rounded-card" />
          <Skeleton className="h-[300px] w-full rounded-card" />
        </div>
      </div>
    </div>
  );
}
