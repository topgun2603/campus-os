import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { BadgeIndianRupee, Coins, ReceiptText, RotateCcw, Trophy, Users } from 'lucide-react';
import { DataTable, Screen, Skeleton, type Column, type ScreenStatus } from '../components/index.js';
import {
  BarChart,
  Card,
  ChartCard,
  DonutChart,

  ListCard,
  RingGauge,
  StatCard,
  StatRow,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { MarketplaceError } from './marketplace.source.js';
import type { AnalyticsPeriod, MarketAnalytics, MarketplaceSource } from './marketplace.source.js';

/**
 * The platform's marketplace numbers (S4-WEB-16), from S4-API-18.
 *
 * What learners paid, what the platform kept, what was refunded, who signed
 * up, which courses sell and which get finished, and which creators sell -
 * for a range and bucketed by day, week or month. The API withholds a count of
 * people from 1 to 4; the screen says "Hidden" there rather than drawing a
 * zero, and says why once. Money is never hidden.
 */
export interface MarketplaceScreenProps {
  source: MarketplaceSource;
  /** Today, India time, as YYYY-MM-DD. Given so a test is not at the mercy of the clock. */
  today?: string;
}

type Range = 'd7' | 'd30' | 'd90' | 'year';
const RANGES: readonly Range[] = ['d7', 'd30', 'd90', 'year'];
const DAYS: Record<Range, number> = { d7: 7, d30: 30, d90: 90, year: 365 };
/** A range of a year by day would draw 365 bars; each range starts on a period that reads. */
const DEFAULT_PERIOD: Record<Range, AnalyticsPeriod> = { d7: 'day', d30: 'day', d90: 'week', year: 'month' };
const PERIODS: readonly AnalyticsPeriod[] = ['day', 'week', 'month'];

const indiaToday = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export function daysBefore(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/** Paise as rupees: ₹1,23,456 - whole rupees above a thousand, paise below. */
export function rupees(paise: number): string {
  const r = paise / 100;
  return `₹${r.toLocaleString('en-IN', { maximumFractionDigits: Math.abs(r) >= 1000 ? 0 : 2, minimumFractionDigits: Math.abs(r) >= 1000 ? 0 : 2 })}`;
}

const pctOf = (bp: number) => `${(bp / 100).toFixed(bp % 100 === 0 ? 0 : 1)}%`;

/** A bucket's label on the axis: 30 Oct, or Oct 2026 by month. */
function axisLabel(bucket: string, period: AnalyticsPeriod): string {
  const d = new Date(`${bucket}T00:00:00Z`);
  // A day is its date alone: thirty "30 Oct" labels do not fit under thirty bars.
  if (period === 'day') return String(d.getUTCDate());
  return period === 'month'
    ? d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function MarketplaceScreen({ source, today }: MarketplaceScreenProps) {
  const t = useStrings();
  const m = t.marketplace;
  const { user } = useTenant();
  const [range, setRange] = useState<Range>('d30');
  const [period, setPeriod] = useState<AnalyticsPeriod>('day');
  const [data, setData] = useState<MarketAnalytics | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const token = useRef(0);
  const to = today ?? indiaToday();
  const from = daysBefore(to, DAYS[range] - 1);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setData(null);
    source
      .read(from, to, period)
      .then((d) => mine === token.current && setData(d))
      .catch((error: unknown) => mine === token.current && setFailure(error instanceof MarketplaceError ? error.status : 0));
  }, [source, from, to, period]);

  useEffect(() => load(), [load]);

  const status = marketplaceStatus({ t, data, failure, roles: user.roles, onRetry: load });

  return (
    <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-screen="marketplace">
      <header className="flex flex-col gap-1">
        <h1 className="ais-type-page-title m-0">{m.title}</h1>
        <p className="ais-type-body m-0 max-w-[80ch] text-muted-foreground">{m.lead}</p>
      </header>

      {failure === 403 ? null : (
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <Pills
            label={m.rangeLabel}
            part="range"
            value={range}
            options={RANGES.map((r) => ({ value: r, label: m.ranges[r] }))}
            onChange={(r) => {
              setRange(r);
              setPeriod(DEFAULT_PERIOD[r]);
            }}
          />
          <Pills label={m.periodLabel} part="period" value={period} options={PERIODS.map((p) => ({ value: p, label: m.periods[p] }))} onChange={setPeriod} />
        </div>
      )}

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-[var(--ais-space-base)]" aria-hidden="true" data-skeleton="marketplace">
            <div className="grid grid-cols-1 gap-[var(--ais-space-base)] sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Card key={i} pad="default" className="flex items-center gap-3">
                  <Skeleton width={48} height={48} />
                  <span className="flex flex-1 flex-col gap-2">
                    <Skeleton width="60%" height={14} />
                    <Skeleton width="45%" height={26} />
                  </span>
                </Card>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-[var(--ais-space-base)] xl:grid-cols-3">
              <Card pad="default" className="xl:col-span-2">
                <Skeleton width="100%" height={260} />
              </Card>
              <Card pad="default">
                <Skeleton width="100%" height={260} />
              </Card>
            </div>
          </div>
        }
      >
        {data ? <Dashboard data={data} t={t} /> : null}
      </Screen>
    </div>
  );
}

function Dashboard({ data, t }: { data: MarketAnalytics; t: Strings }) {
  const m = t.marketplace;
  const { totals } = data;
  const categories = data.series.map((p) => axisLabel(p.bucket, data.period));
  const withheldAny =
    [data.signups.adults, data.signups.children, data.signups.creators].some((n) => n === null) ||
    data.signups.series.some((p) => p.adults === null || p.children === null || p.creators === null);

  return (
    <motion.div
      className="flex min-w-0 flex-col gap-[var(--ais-space-base)]"
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
    >
      <StatRow>
        <StatCard label={m.kpi.gmv} value={rupees(totals.grossPaise)} icon={<BadgeIndianRupee />} tint="blue" note={m.kpiNote.gmv(rupees(totals.netPaise))} />
        <StatCard label={m.kpi.commission} value={rupees(totals.commissionPaise)} icon={<Coins />} tint="green" note={m.kpiNote.commission(rupees(totals.commissionTaxPaise))} />
        <StatCard label={m.kpi.refunds} value={rupees(totals.refundsPaise)} icon={<RotateCcw />} tint="rose" note={m.kpiNote.refunds(totals.refundCount)} />
        <StatCard label={m.kpi.orders} value={String(totals.orders)} icon={<ReceiptText />} tint="amber" note={m.kpiNote.orders(totals.school.orders, totals.creator.orders)} />
      </StatRow>

      <div className="grid min-w-0 grid-cols-1 gap-[var(--ais-space-base)] xl:grid-cols-3">
        <ChartCard title={m.salesTitle} className="xl:col-span-2" data-part="sales">
          <BarChart
            categories={categories}
            series={[
              { label: m.seriesGmv, tint: 'blue', values: data.series.map((p) => Math.round(p.grossPaise / 100)) },
              { label: m.seriesCommission, tint: 'green', values: data.series.map((p) => Math.round(p.commissionPaise / 100)) },
              { label: m.seriesRefunds, tint: 'rose', values: data.series.map((p) => Math.round(p.refundsPaise / 100)) },
            ]}
            height={220}
          />
        </ChartCard>
        <ChartCard title={m.sellersTitle} data-part="sellers">
          <div className="flex flex-col items-center gap-4">
            <DonutChart
              centreLabel={m.sellersCentre}
              segments={[
                { label: m.sellers.school, value: totals.school.orders, tint: 'teal' },
                { label: m.sellers.creator, value: totals.creator.orders, tint: 'purple' },
              ]}
            />
            {/* The donut keys the orders; this is what each side was paid. */}
            <div className="grid w-full grid-cols-2 gap-2" data-part="seller-money">
              {(['school', 'creator'] as const).map((k) => (
                <span key={k} className="flex flex-col rounded-inner bg-muted/50 px-3 py-2">
                  <span className="text-meta text-muted-foreground">{m.sellers[k]}</span>
                  <span className="text-body font-semibold tabular-nums text-foreground">{rupees(totals[k].grossPaise)}</span>
                </span>
              ))}
            </div>
          </div>
        </ChartCard>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-[var(--ais-space-base)] xl:grid-cols-3">
        <ChartCard title={m.signupsTitle} className="xl:col-span-2" data-part="signups">
          <div className="flex flex-wrap gap-2" data-part="signup-totals">
            {(['adults', 'children', 'creators'] as const).map((k, i) => (
              <span
                key={k}
                className={cn(
                  'inline-flex items-center gap-2 rounded-pill border px-3 py-1.5 text-meta',
                  ['border-[var(--ais-tint-blue-bg)]', 'border-[var(--ais-tint-amber-bg)]', 'border-[var(--ais-tint-purple-bg)]'][i],
                )}
                data-signup={k}
              >
                <span className="text-muted-foreground">{m.signups[k]}</span>
                <span className="font-semibold tabular-nums text-foreground">{data.signups[k] ?? m.withheld}</span>
              </span>
            ))}
          </div>
          <BarChart
            categories={data.signups.series.map((p) => axisLabel(p.bucket, data.period))}
            series={[
              { label: m.signups.adults, tint: 'blue', values: data.signups.series.map((p) => p.adults ?? 0) },
              { label: m.signups.children, tint: 'amber', values: data.signups.series.map((p) => p.children ?? 0) },
              { label: m.signups.creators, tint: 'purple', values: data.signups.series.map((p) => p.creators ?? 0) },
            ]}
            height={180}
          />
          {withheldAny ? (
            <p className="m-0 text-meta text-muted-foreground" data-part="withheld">
              {m.withheldNote(data.suppressBelow)}
            </p>
          ) : null}
        </ChartCard>
        <ChartCard title={m.completionTitle} data-part="completion">
          {data.completion.rateBp == null ? (
            <p className="m-0 rounded-chip border border-dashed border-border p-4 text-center text-meta text-muted-foreground">{m.completionWithheld}</p>
          ) : (
            <RingGauge part={data.completion.rateBp ?? null} whole={10_000} label={m.completionLabel} tint="green">
              <p className="m-0 max-w-[16ch] text-meta text-muted-foreground">{m.completionNote(String(data.completion.learners ?? m.withheld))}</p>
            </RingGauge>
          )}
        </ChartCard>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-[var(--ais-space-base)] lg:grid-cols-2 xl:grid-cols-3">
        <ListCard title={m.topSalesTitle} icon={<Trophy />}>
          <Ranked
            empty={m.noCourses}
            part="top-sales"
            rows={data.topBySales.map((c) => ({
              key: c.entryId,
              title: c.title,
              sub: `${c.sellerName} · ${m.orders(c.orders)}`,
              figure: rupees(c.grossPaise),
            }))}
          />
        </ListCard>
        <ListCard title={m.topCompletionTitle} icon={<Users />}>
          <Ranked
            empty={m.noCompletion}
            part="top-completion"
            rows={data.topByCompletion.map((c) => ({
              key: c.entryId,
              title: c.title,
              sub: c.sellerName,
              figure: m.completed(pctOf(c.completionBp ?? 0)),
            }))}
          />
        </ListCard>
        <ListCard title={m.refundsTitle} icon={<RotateCcw />}>
          <ul className="m-0 flex list-none flex-col gap-2 p-0" data-part="refunds">
            {[
              { label: m.refundPolicy, value: `${data.refunds.policy.count} · ${rupees(data.refunds.policy.paise)}`, tint: 'bg-[var(--ais-tint-green-bg)]' },
              { label: m.refundDispute, value: `${data.refunds.dispute.count} · ${rupees(data.refunds.dispute.paise)}`, tint: 'bg-[var(--ais-tint-amber-bg)]' },
              { label: m.refundOpen, value: String(data.refunds.open), tint: 'bg-[var(--ais-tint-blue-bg)]' },
              { label: m.refundDeclined, value: String(data.refunds.declined), tint: 'bg-[var(--ais-tint-rose-bg)]' },
            ].map((r) => (
              <li key={r.label} className={cn('flex items-center justify-between gap-3 rounded-inner px-3 py-2.5 text-meta', r.tint)}>
                <span className="text-foreground">{r.label}</span>
                <span className="shrink-0 font-semibold tabular-nums text-foreground">{r.value}</span>
              </li>
            ))}
          </ul>
        </ListCard>
      </div>

      <Creators data={data} t={t} />
    </motion.div>
  );
}

function Ranked({ rows, empty, part }: { rows: { key: string; title: string; sub: string; figure: string }[]; empty: string; part: string }) {
  if (rows.length === 0) return <p className="m-0 text-meta text-muted-foreground">{empty}</p>;
  return (
    <ol className="m-0 flex list-none flex-col gap-2 p-0" data-part={part}>
      {rows.map((r, i) => (
        <li key={r.key} className="flex items-center gap-3 rounded-inner bg-muted/50 px-3 py-2.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--ais-pill-selected-bg)] text-meta font-semibold text-[var(--ais-pill-selected-ink)]">
            {i + 1}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-body font-semibold text-foreground">{r.title}</span>
            <span className="truncate text-meta text-muted-foreground">{r.sub}</span>
          </span>
          <span className="shrink-0 text-meta font-semibold tabular-nums text-foreground">{r.figure}</span>
        </li>
      ))}
    </ol>
  );
}

type CreatorRow = MarketAnalytics['creators'][number];

function Creators({ data, t }: { data: MarketAnalytics; t: Strings }) {
  const m = t.marketplace;
  const columns = useMemo<Column<CreatorRow>[]>(
    () => [
      { id: 'name', header: m.colCreator, cell: ({ row }) => <span className="text-body font-semibold text-foreground">{row.original.name}</span> },
      { id: 'orders', header: m.colOrders, cell: ({ row }) => <span className="tabular-nums">{row.original.orders}</span> },
      { id: 'sales', header: m.colSales, cell: ({ row }) => <span className="font-semibold tabular-nums">{rupees(row.original.grossPaise)}</span> },
      { id: 'commission', header: m.colCommission, cell: ({ row }) => <span className="tabular-nums">{rupees(row.original.commissionPaise)}</span> },
    ],
    [m],
  );
  return (
    <section className="flex min-w-0 flex-col gap-3" data-part="creators">
      <h2 className="ais-type-section-label m-0">{m.creatorsTitle}</h2>
      {data.creators.length === 0 ? (
        <Card pad="default">
          <p className="m-0 text-meta text-muted-foreground">{m.noCreators}</p>
        </Card>
      ) : (
        <DataTable label={m.creatorsTitle} columns={columns} data={data.creators} />
      )}
    </section>
  );
}

function Pills<T extends string>({
  label,
  value,
  options,
  onChange,
  part,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  part: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-meta font-semibold text-muted-foreground">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5" data-part={part}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            data-value={o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex h-8 cursor-pointer items-center rounded-pill border px-3 text-meta font-semibold',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              value === o.value
                ? 'border-transparent bg-[var(--ais-pill-selected-bg)] text-[var(--ais-pill-selected-ink)]'
                : 'border-border bg-card text-[var(--ais-color-text-secondary)] hover:text-foreground',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** All five states, from what the load produced. Nothing at all in the range is the empty state. */
export function marketplaceStatus({
  t,
  data,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  data: MarketAnalytics | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  const m = t.marketplace;
  if (failure === 403) return { kind: 'noPermission', module: m.module, roles: [...roles], onRefused: () => undefined };
  if (failure !== null) {
    return { kind: 'error', what: failure === 0 || isOffline() ? m.offline : m.failed, wrote: 'nothing', traceId: `marketplace-${failure}`, onRetry };
  }
  if (data === null) return { kind: 'loading' };
  const quiet =
    data.totals.orders === 0 &&
    data.totals.refundCount === 0 &&
    (data.signups.adults ?? 1) === 0 &&
    (data.signups.children ?? 1) === 0 &&
    (data.signups.creators ?? 1) === 0;
  if (quiet) return { kind: 'empty', what: m.emptyWhat, action: m.emptyAction };
  return { kind: 'ready' };
}
