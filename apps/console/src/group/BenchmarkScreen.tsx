import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Card, CardDescription, CardTitle } from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { anyData, deltaText, METRICS, percentText, periodOf, SPANS, thisMonth } from './benchmark.js';
import type { Metric, Span } from './benchmark.js';
import { BenchmarkError } from './benchmark.source.js';
import type { BenchmarkFigure, BenchmarkSource, GroupBenchmark } from './benchmark.source.js';

/**
 * /group/benchmark: the group console's first screen (S4-GRP-01). "Metric
 * switch, per-branch comparison", in the handoff's words: campuses side by
 * side on attendance, fee collection and the marks average, over whole months.
 *
 * Everything that matters for privacy and tenancy is the API's (S4-API-12):
 * which campuses the grant reaches, and which figures stand on at least the
 * minimum of pupils. This screen draws what came back and never fills a gap -
 * a withheld figure says why it is withheld, and is never drawn as a bar, a
 * zero or a difference from the group.
 *
 * Read-only, on the group_benchmarking cell. No role is named.
 */
const MODULE = 'group_benchmarking';
const ease = [0.22, 1, 0.36, 1] as const;

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** The level held on group_benchmarking; undefined with no modules context, null without the cell. */
export function useBenchmarkLevel(): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === MODULE)?.level ?? null;
}

/** Any level reads. Without a modules context everything shows, as the other screens do. */
export function mayRead(level: string | null | undefined): boolean {
  return level !== null;
}

/** Which of the five states the screen is in. Offline is the banner over a loaded screen, or the error's wording. */
export function benchmarkStatus({
  t,
  data,
  status,
  offline,
  roles,
  allowed,
  onRetry,
  onWiden,
}: {
  t: Strings;
  data: GroupBenchmark | null;
  status: number | null;
  offline: boolean;
  roles: readonly string[];
  allowed: boolean;
  onRetry: () => void;
  /** Ask for the longest period instead; absent when that is already the period. */
  onWiden?: (() => void) | undefined;
}): ScreenStatus {
  if (!allowed || status === 403) {
    return { kind: 'noPermission', module: t.groupBenchmark.module, roles: [...roles], onRefused: () => undefined };
  }
  if (status !== null) {
    return {
      kind: 'error',
      what: offline || status === 0 ? t.groupBenchmark.offline : status === 400 ? t.groupBenchmark.badPeriod : t.groupBenchmark.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!data) return { kind: 'loading' };
  if (data.branches.length === 0) {
    return { kind: 'empty', what: t.groupBenchmark.noCampuses, action: t.groupBenchmark.reload, onAction: onRetry };
  }
  if (!anyData(data)) {
    return onWiden
      ? { kind: 'empty', what: t.groupBenchmark.nothingInPeriod, action: t.groupBenchmark.widen, onAction: onWiden }
      : { kind: 'empty', what: t.groupBenchmark.nothingInPeriod, action: t.groupBenchmark.reload, onAction: onRetry };
  }
  return { kind: 'ready' };
}

/** A figure as the screen says it: the percentage, or why there is none. */
export function figureText(t: Strings, figure: BenchmarkFigure, minimum: number): string {
  return percentText(figure) ?? (figure.withheld === 'too_few_pupils' ? t.groupBenchmark.tooFew(minimum) : t.groupBenchmark.noData);
}

export function BenchmarkScreen({ source, now }: { source: BenchmarkSource; now?: Date }) {
  const t = useStrings();
  const { user } = useTenant();
  const allowed = mayRead(useBenchmarkLevel());

  const [metric, setMetric] = useState<Metric>('attendance');
  const [span, setSpan] = useState<Span>(3);
  const [data, setData] = useState<GroupBenchmark | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const token = useRef(0);
  const month = thisMonth(now);

  const load = useCallback(() => {
    if (!allowed) return;
    const mine = ++token.current;
    setStatus(null);
    setData(null);
    source
      .read(periodOf(span, month))
      .then((next) => {
        if (mine !== token.current) return;
        setData(next);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setStatus(error instanceof BenchmarkError ? error.status : 0);
        setOffline(isOffline());
      });
  }, [source, span, month, allowed]);
  useEffect(load, [load]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const back = () => {
      setOffline(false);
      if (status !== null) load();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', back);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', back);
    };
  }, [status, load]);

  const screen = benchmarkStatus({ t, data, status, offline, roles: user.roles, allowed, onRetry: load,
    onWiden: span === 12 ? undefined : () => setSpan(12),
  });

  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-screen="group-benchmark">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.groupBenchmark.title}</h1>
          <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.groupBenchmark.lead}</p>
        </div>
        {allowed ? (
          <div className="flex flex-col gap-2">
            <Segmented
              label={t.groupBenchmark.metricLabel}
              part="metrics"
              options={METRICS.map((m) => ({ key: m, label: t.groupBenchmark.metrics[m] }))}
              value={metric}
              onChange={(m) => setMetric(m as Metric)}
            />
            <Segmented
              label={t.groupBenchmark.periodLabel}
              part="spans"
              options={SPANS.map((s) => ({ key: String(s), label: t.groupBenchmark.span(s) }))}
              value={String(span)}
              onChange={(s) => setSpan(Number(s) as Span)}
            />
          </div>
        ) : null}
      </header>

      <Screen
        status={screen}
        {...(offline && data && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<BenchmarkSkeleton />}
      >
        {data ? <Comparison t={t} data={data} metric={metric} /> : null}
      </Screen>
    </div>
  );
}

function Segmented({
  label,
  part,
  options,
  value,
  onChange,
}: {
  label: string;
  part: string;
  options: { key: string; label: string }[];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} data-part={part} className="flex flex-wrap gap-1 rounded-pill bg-muted p-1">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={on}
            data-option={o.key}
            onClick={() => onChange(o.key)}
            className={`relative rounded-pill px-3 py-1 text-meta font-semibold ${on ? 'text-foreground' : 'text-muted-foreground'}`}
          >
            {on ? (
              <motion.span
                layoutId={`${part}-selected`}
                className="absolute inset-0 rounded-pill bg-card shadow-sm"
                transition={{ duration: 0.2, ease }}
              />
            ) : null}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function Comparison({ t, data, metric }: { t: Strings; data: GroupBenchmark; metric: Metric }) {
  const group = data.group[metric];
  const min = data.minimumPupils;
  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]">
      <Card pad="default" className="flex min-w-0 flex-col gap-3" data-part="bars">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <CardTitle>{t.groupBenchmark.byCampus(t.groupBenchmark.metrics[metric])}</CardTitle>
          <CardDescription data-part="group-figure">
            {group.percent === null
              ? t.groupBenchmark.groupWithheld
              : t.groupBenchmark.groupFigure(`${group.percent}%`, group.branchesCounted)}
          </CardDescription>
        </div>
        <p className="m-0 text-meta text-muted-foreground" data-part="period">
          {t.groupBenchmark.period(data.periodStart, data.periodEnd)}
        </p>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {data.branches.map((b, index) => {
            const figure = b[metric];
            const delta = deltaText(figure, group);
            const above = delta !== null && !delta.startsWith('-') && delta !== '0';
            return (
              <li
                key={b.branchId}
                className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3"
                data-branch={b.branchId}
                data-withheld={figure.withheld ?? ''}
              >
                <span className="truncate text-body font-semibold">{b.name}</span>
                <div className="h-6 min-w-0 overflow-hidden rounded-md bg-muted">
                  {figure.percent !== null ? (
                    <motion.div
                      key={`${metric}-${b.branchId}`}
                      className={`h-full rounded-md ${above ? 'bg-primary' : 'bg-[var(--ais-pill-high-risk-ink)]'}`}
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(0, Math.min(100, figure.percent))}%` }}
                      transition={{ duration: 0.45, ease, delay: Math.min(index, 8) * 0.04 }}
                      data-part="bar"
                    />
                  ) : null}
                </div>
                <span className="flex items-center gap-2 text-body tabular-nums" data-part="value">
                  {figure.percent !== null ? (
                    <>
                      <span className="font-bold">{percentText(figure)}</span>
                      {delta !== null ? (
                        <span className="text-meta text-muted-foreground" data-part="delta" aria-label={t.groupBenchmark.vsGroup(delta)}>
                          {delta}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <Badge tone="skipped" data-part="withheld">
                      {figureText(t, figure, min)}
                    </Badge>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card pad="default" className="min-w-0 overflow-x-auto" data-part="table">
        <table className="w-full border-collapse text-body">
          <thead>
            <tr className="text-left text-meta text-muted-foreground">
              <th className="py-2 pr-3 font-semibold">{t.groupBenchmark.columns.campus}</th>
              <th className="py-2 pr-3 font-semibold">{t.groupBenchmark.columns.pupils}</th>
              {METRICS.map((m) => (
                <th key={m} className="py-2 pr-3 font-semibold">
                  {t.groupBenchmark.metrics[m]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.branches.map((b) => (
              <tr key={b.branchId} className="border-t border-border" data-row={b.branchId}>
                <td className="py-2 pr-3 font-semibold">{b.name}</td>
                <td className="py-2 pr-3 tabular-nums">{b.pupilsEnrolled.toLocaleString('en-IN')}</td>
                {METRICS.map((m) => (
                  <td key={m} className="py-2 pr-3 tabular-nums" data-cell={m}>
                    {b[m].percent !== null ? percentText(b[m]) : <span className="text-muted-foreground">{figureText(t, b[m], min)}</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <p className="m-0 max-w-[80ch] text-meta text-muted-foreground" data-part="suppression">
        {t.groupBenchmark.suppression(min)}
      </p>
    </div>
  );
}

function BenchmarkSkeleton() {
  const t = useStrings();
  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" role="status" aria-label={t.groupBenchmark.loading}>
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton width="35%" height={20} />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} height={24} />
        ))}
      </Card>
      <Card pad="default" className="flex flex-col gap-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} height={16} />
        ))}
      </Card>
    </div>
  );
}
