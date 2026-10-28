import type { BenchmarkFigure, BenchmarkPeriod, BranchBenchmark, GroupBenchmark } from './benchmark.source.js';

/** The three metrics the handoff's screen switches between, as the API names their fields. */
export const METRICS = ['attendance', 'feeCollection', 'marksAverage'] as const;
export type Metric = (typeof METRICS)[number];

/** The periods offered: whole months ending this month. */
export const SPANS = [1, 3, 6, 12] as const;
export type Span = (typeof SPANS)[number];

/** YYYY-MM moved by n months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** This month at the school (Asia/Kolkata), as YYYY-MM. */
export function thisMonth(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' })
    .format(now)
    .slice(0, 7);
}

/** The `span` whole months ending with `to`. */
export function periodOf(span: Span, to: string): BenchmarkPeriod {
  return { from: addMonths(to, -(span - 1)), to };
}

/** A shown figure as "87.5%"; null when withheld. */
export function percentText(figure: BenchmarkFigure): string | null {
  return figure.percent === null ? null : `${figure.percent}%`;
}

/**
 * How far a campus sits from the group figure, to one place, signed: "+3.2",
 * "-0.4", "0". Null when either figure is withheld - a withheld campus is never
 * compared, even by its sign.
 */
export function deltaText(figure: BenchmarkFigure, group: BenchmarkFigure): string | null {
  if (figure.percent === null || group.percent === null) return null;
  const d = Math.round((figure.percent - group.percent) * 10) / 10;
  return d > 0 ? `+${d}` : String(d);
}

/** Whether anything at all was recorded for any campus in the period. */
export function anyData(benchmark: GroupBenchmark): boolean {
  return benchmark.branches.some((b: BranchBenchmark) => METRICS.some((m) => b[m].withheld !== 'no_data'));
}
