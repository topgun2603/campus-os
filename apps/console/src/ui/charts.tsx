import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { cn } from '../lib/cn.js';
import { useStrings } from '../i18n/context.js';
import type { Tint } from './tint.js';
import { tintSolid, tintStroke } from './tint.js';
import { Card, CardTitle } from './card.js';

/**
 * Four chart primitives for the reference look (S4-WEB-20): a grouped bar, a
 * donut with its total in the middle, an admissions funnel and a collection
 * ring - and the card they sit in.
 *
 * Drawn here rather than taken from a charting library. The repo had none, and
 * the four shapes the reference uses are a few hundred lines between them,
 * where Recharts is ~100 kB gzipped plus d3 pieces and its own idea of colour.
 * Owning them buys two things a library would fight: every mark is a token
 * (`--ais-tint-*-solid`), so a theme or a dark switch repaints them with
 * nothing in JavaScript; and every movement is a Framer transform - scale and
 * rotate, never height or path length - which is exactly what MotionConfig's
 * reducedMotion="user" in main.tsx stills. That is the one place
 * prefers-reduced-motion is honoured, and these do not need a second.
 *
 * None of them invents a value. An empty or all-zero series draws the same
 * frame with one line saying there is nothing to chart, at the same height, so
 * the card does not jump when data arrives.
 */

const EASE = [0.22, 1, 0.36, 1] as const;
const GROW = { duration: 0.5, ease: EASE } as const;

export interface Segment {
  readonly label: string;
  readonly value: number;
  readonly tint: Tint;
}

const fmt = (n: number) => n.toLocaleString();
const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '0%');

/** A card with a title, an optional link on the right, and room for one chart. */
export function ChartCard({
  title,
  action,
  children,
  className,
  ...rest
}: {
  title: string;
  /** One link: where the full numbers live. */
  action?: ReactNode;
  children: ReactNode;
  className?: string | undefined;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'title'>) {
  return (
    <Card className={cn('flex min-w-0 flex-col gap-[var(--ais-space-base)]', className)} {...rest}>
      <header className="flex items-center justify-between gap-3">
        <CardTitle>{title}</CardTitle>
        {action ? <span className="shrink-0 text-meta font-semibold text-primary">{action}</span> : null}
      </header>
      {children}
    </Card>
  );
}

/** The key under or beside a chart. A swatch, the label, and optionally its number. */
export function Legend({
  items,
  total,
  className,
}: {
  items: readonly Segment[];
  /** When given, each row also says its share of it. */
  total?: number | undefined;
  className?: string;
}) {
  return (
    <ul className={cn('m-0 flex list-none flex-col gap-2 p-0', className)}>
      {items.map((s) => (
        <li key={s.label} className="flex items-start gap-2 text-meta">
          <span aria-hidden="true" className={cn('mt-1 size-2.5 shrink-0 rounded-[3px]', tintSolid({ tint: s.tint }))} />
          <span className="flex min-w-0 flex-col">
            <span className="font-semibold text-foreground">{s.label}</span>
            {total !== undefined ? (
              <span className="text-muted-foreground tabular-nums">
                {pct(s.value, total)} ({fmt(s.value)})
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Nothing({ height }: { height: number }) {
  const t = useStrings();
  return (
    <div
      className="flex items-center justify-center rounded-inner border border-dashed border-border text-meta text-muted-foreground"
      style={{ height }}
      data-part="chart-empty"
    >
      {t.look.nothingToChart}
    </div>
  );
}

// ------------------------------------------------------------------ donut

/**
 * A donut, its total in the middle and its legend beside it.
 *
 * Stroked circles with a dash per segment rather than arc paths: one element
 * per segment, no trigonometry, and the gap between segments is a fixed
 * length rather than an angle that shrinks with the segment.
 */
export function DonutChart({
  segments,
  centreLabel,
  size = 168,
}: {
  segments: readonly Segment[];
  /** Under the total: "Students". */
  centreLabel: string;
  size?: number;
}) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  if (total === 0) return <Nothing height={size} />;

  const stroke = size * 0.17;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const gap = segments.filter((s) => s.value > 0).length > 1 ? 2 : 0;
  let at = 0;

  return (
    <div className="flex flex-wrap items-center gap-[var(--ais-space-loose)]" data-part="donut">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <motion.svg
          viewBox={`0 0 ${size} ${size}`}
          width={size}
          height={size}
          role="img"
          aria-label={`${centreLabel}: ${segments.map((s) => `${s.label} ${fmt(s.value)}`).join(', ')}`}
          initial={{ rotate: -100, scale: 0.86, opacity: 0 }}
          animate={{ rotate: -90, scale: 1, opacity: 1 }}
          transition={GROW}
        >
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" className="fill-none stroke-muted" strokeWidth={stroke} />
          {segments.map((s) => {
            if (s.value <= 0) return null;
            const len = (s.value / total) * c;
            const dash = Math.max(0, len - gap);
            const offset = -at;
            at += len;
            return (
              <circle
                key={s.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                className={tintStroke({ tint: s.tint })}
                strokeWidth={stroke}
                strokeDasharray={`${dash} ${c - dash}`}
                strokeDashoffset={offset}
              />
            );
          })}
        </motion.svg>
        <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-metric font-semibold tabular-nums">{fmt(total)}</span>
          <span className="text-meta text-muted-foreground">{centreLabel}</span>
        </span>
      </div>
      <Legend items={segments} total={total} className="min-w-[140px] flex-1" />
    </div>
  );
}

// -------------------------------------------------------------------- ring

/**
 * One share of a whole, as a ring: the reference's "78% collected".
 *
 * `part`/`whole` rather than a percentage, so the caller cannot hand it a
 * number it worked out somewhere else and the denominator is always to hand.
 * A null whole is a metric nothing measures yet.
 */
export function RingGauge({
  part,
  whole,
  label,
  tint = 'green',
  size = 132,
  children,
}: {
  part: number | null;
  whole: number | null;
  label: string;
  tint?: Tint;
  size?: number;
  /** Beside the ring: the breakdown, usually a Legend. */
  children?: ReactNode;
}) {
  const t = useStrings();
  const known = part !== null && whole !== null && whole > 0;
  const share = known ? Math.min(1, Math.max(0, part / whole)) : 0;
  const stroke = size * 0.11;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;

  return (
    <div className="flex flex-wrap items-center gap-[var(--ais-space-loose)]" data-part="ring">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <motion.svg
          viewBox={`0 0 ${size} ${size}`}
          width={size}
          height={size}
          role="img"
          aria-label={known ? `${label}: ${t.look.percentOf(fmt(part), fmt(whole))}` : `${label}: ${t.look.unavailable}`}
          initial={{ rotate: -120, opacity: 0 }}
          animate={{ rotate: -90, opacity: 1 }}
          transition={GROW}
        >
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" className="fill-none stroke-muted" strokeWidth={stroke} />
          {known ? (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              className={tintStroke({ tint })}
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${share * c} ${c}`}
            />
          ) : null}
        </motion.svg>
        <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span
            className={cn(
              'font-semibold tabular-nums',
              known ? 'text-metric' : 'text-meta text-[var(--ais-color-text-faint)]',
            )}
          >
            {known ? `${Math.round(share * 100)}%` : t.look.unavailable}
          </span>
          <span className="text-meta text-muted-foreground">{label}</span>
        </span>
      </div>
      {children}
    </div>
  );
}

// --------------------------------------------------------------------- bar

export interface BarSeries {
  readonly label: string;
  readonly tint: Tint;
  /** One per category, in the same order. */
  readonly values: readonly number[];
}

/** A step a little above the largest value, so the tallest bar never touches the top. */
function niceMax(max: number): number {
  if (max <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * pow >= max) return step * pow;
  }
  return 10 * pow;
}

/**
 * Grouped bars: one group per category, one bar per series.
 *
 * HTML rather than SVG, so it reflows with its card and the labels are real
 * text at the product's type sizes. Each bar grows by scaleY from its foot -
 * a transform, so a reduced-motion reader simply sees it drawn.
 */
export function BarChart({
  categories,
  series,
  height = 200,
}: {
  categories: readonly string[];
  series: readonly BarSeries[];
  height?: number;
}) {
  const max = Math.max(0, ...series.flatMap((s) => s.values));
  if (categories.length === 0 || series.length === 0 || max === 0) return <Nothing height={height + 48} />;

  const top = niceMax(max);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * top);

  return (
    <div className="flex flex-col gap-3" data-part="bar-chart">
      <Legend items={series.map((s) => ({ label: s.label, value: 0, tint: s.tint }))} className="flex-row flex-wrap gap-x-4" />
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: 'auto minmax(0, 1fr)' }}
        role="img"
        aria-label={categories
          .map((c, i) => `${c}: ${series.map((s) => `${s.label} ${fmt(s.values[i] ?? 0)}`).join(', ')}`)
          .join('; ')}
      >
        <div className="relative text-meta text-muted-foreground tabular-nums" style={{ height }} aria-hidden="true">
          {ticks.map((v) => (
            <span key={v} className="absolute right-0 leading-none" style={{ bottom: `${(v / top) * 100}%`, transform: 'translateY(50%)' }}>
              {fmt(Math.round(v * 10) / 10)}
            </span>
          ))}
        </div>
        <div className="relative" style={{ height }} aria-hidden="true">
          {ticks.map((v) => (
            <span
              key={v}
              className="absolute inset-x-0 border-t border-dashed border-border"
              style={{ bottom: `${(v / top) * 100}%` }}
            />
          ))}
          <div className="relative flex h-full items-end justify-around gap-2">
            {categories.map((category, ci) => (
              <div key={category} className="flex h-full min-w-0 flex-1 items-end justify-center gap-1">
                {series.map((s, si) => {
                  const v = s.values[ci] ?? 0;
                  return (
                    <div key={s.label} className="flex h-full max-w-6 flex-1 flex-col items-center justify-end">
                      <span className="mb-1 text-[length:var(--ais-type-section-label-size)] font-semibold text-muted-foreground tabular-nums">
                        {v > 0 ? fmt(v) : ''}
                      </span>
                      <motion.span
                        className={cn('block w-full rounded-t-[5px]', tintSolid({ tint: s.tint }))}
                        style={{ height: `${(v / top) * 100}%`, originY: 1 }}
                        initial={{ scaleY: 0 }}
                        animate={{ scaleY: 1 }}
                        transition={{ ...GROW, delay: ci * 0.05 + si * 0.03 }}
                      />
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <span aria-hidden="true" />
        <div className="flex justify-around gap-2 text-meta text-muted-foreground" aria-hidden="true">
          {categories.map((c) => (
            <span key={c} className="min-w-0 flex-1 truncate text-center">
              {c}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ funnel

/**
 * A funnel: each stage narrower than the one above, by its share of the first.
 *
 * Never narrower than a quarter, so the last stage stays a band with a colour
 * rather than a sliver - its number is beside it either way. The conversion
 * line under it is last over first, the one ratio a funnel exists to show.
 */
export function FunnelChart({
  stages,
  conversionLabel,
}: {
  stages: readonly Segment[];
  /** "Conversion rate". Absent, the line is not drawn. */
  conversionLabel?: string | undefined;
}) {
  const first = stages[0]?.value ?? 0;
  if (stages.length === 0 || first <= 0) return <Nothing height={stages.length * 40 || 160} />;
  const last = stages.at(-1)?.value ?? 0;

  return (
    <div className="flex flex-col gap-3" data-part="funnel">
      <div
        className="grid items-center gap-x-[var(--ais-space-loose)] gap-y-1.5"
        style={{ gridTemplateColumns: 'minmax(0, 1.1fr) minmax(0, 1fr)' }}
        role="img"
        aria-label={stages.map((s) => `${s.label} ${fmt(s.value)}`).join(', ')}
      >
        {stages.map((s, i) => {
          const share = Math.max(0.25, Math.min(1, s.value / first));
          return (
            <div key={s.label} className="contents">
              <div className="flex justify-center" aria-hidden="true">
                <motion.span
                  className={cn('block h-8 rounded-[6px]', tintSolid({ tint: s.tint }))}
                  style={{ width: `${share * 100}%`, originX: 0.5 }}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ ...GROW, delay: i * 0.06 }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-meta" aria-hidden="true">
                <span className="flex min-w-0 items-center gap-2">
                  <span className={cn('size-2.5 shrink-0 rounded-[3px]', tintSolid({ tint: s.tint }))} />
                  <span className="truncate font-semibold">{s.label}</span>
                </span>
                <span className="font-bold tabular-nums">{fmt(s.value)}</span>
              </div>
            </div>
          );
        })}
      </div>
      {conversionLabel ? (
        <p className="m-0 flex items-center justify-between border-t border-border pt-2 text-meta text-muted-foreground">
          <span>{conversionLabel}</span>
          <span className="font-bold text-[var(--ais-color-semantic-success)] tabular-nums">{pct(last, first)}</span>
        </p>
      ) : null}
    </div>
  );
}
