import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle } from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { periodOf, SPANS, thisMonth } from './benchmark.js';
import type { Span } from './benchmark.js';
import { anyRecorded, GROUP, inr, linesOf, SECTIONS, share, statementFor } from './finance.js';
import { GroupFinanceError } from './finance.source.js';
import type { FinanceSource, FinanceTotals, GroupFinance, Receivables } from './finance.source.js';

/**
 * /group/finance: the group console's consolidated finance (S4-GRP-02). In
 * the handoff's words, "billed vs collected per branch, group P&L": income,
 * expenses and net by month for the group or one campus, the campuses side by
 * side, and what is owed by age.
 *
 * Every figure is the API's, read from what the school recorded. This screen
 * never fills a gap: a line the school keeps no record of says "Not recorded",
 * and is never drawn as a zero. Donations are shown apart, as restricted funds.
 *
 * Read-only, on the group_finance cell. No role is named.
 */
const MODULE = 'group_finance';
const ease = [0.22, 1, 0.36, 1] as const;

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** The level held on group_finance; undefined with no modules context, null without the cell. */
export function useGroupFinanceLevel(): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === MODULE)?.level ?? null;
}

/** Any level reads. Without a modules context everything shows, as the other screens do. */
export function mayRead(level: string | null | undefined): boolean {
  return level !== null;
}

/** Which of the five states the screen is in. Offline is the banner over a loaded screen, or the error's wording. */
export function groupFinanceStatus({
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
  data: GroupFinance | null;
  status: number | null;
  offline: boolean;
  roles: readonly string[];
  allowed: boolean;
  onRetry: () => void;
  onWiden?: (() => void) | undefined;
}): ScreenStatus {
  const f = t.groupFinance;
  if (!allowed || status === 403) {
    return { kind: 'noPermission', module: f.module, roles: [...roles], onRefused: () => undefined };
  }
  if (status !== null) {
    return {
      kind: 'error',
      what: offline || status === 0 ? f.offline : status === 400 ? f.badPeriod : f.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!data) return { kind: 'loading' };
  if (data.branches.length === 0) return { kind: 'empty', what: f.noCampuses, action: f.reload, onAction: onRetry };
  if (!anyRecorded(data)) {
    return onWiden
      ? { kind: 'empty', what: f.nothingInPeriod, action: f.widen, onAction: onWiden }
      : { kind: 'empty', what: f.nothingInPeriod, action: f.reload, onAction: onRetry };
  }
  return { kind: 'ready' };
}

/** An amount as the screen says it: rupees, or "Not recorded". */
export function amountText(t: Strings, paise: number | null): string {
  return paise === null ? t.groupFinance.notRecorded : inr(paise);
}

function saveCsv(csv: string, name: string): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof document === 'undefined') return;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function GroupFinanceScreen({ source, now }: { source: FinanceSource; now?: Date }) {
  const t = useStrings();
  const f = t.groupFinance;
  const { user } = useTenant();
  const allowed = mayRead(useGroupFinanceLevel());

  const [span, setSpan] = useState<Span>(3);
  const [scope, setScope] = useState<string>(GROUP);
  const [data, setData] = useState<GroupFinance | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [exporting, setExporting] = useState<'idle' | 'busy' | 'failed'>('idle');
  const token = useRef(0);
  const month = thisMonth(now);
  const period = periodOf(span, month);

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
        setStatus(error instanceof GroupFinanceError ? error.status : 0);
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

  const exportCsv = () => {
    setExporting('busy');
    source
      .csv(period)
      .then((csv) => {
        saveCsv(csv, `group-finance-${period.from}-${period.to}.csv`);
        setExporting('idle');
      })
      .catch(() => setExporting('failed'));
  };

  const screen = groupFinanceStatus({
    t,
    data,
    status,
    offline,
    roles: user.roles,
    allowed,
    onRetry: load,
    onWiden: span === 12 ? undefined : () => setSpan(12),
  });
  const shownScope = data && data.branches.some((b) => b.branchId === scope) ? scope : GROUP;

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="group-finance">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{f.title}</h1>
          <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{f.lead}</p>
        </div>
        {allowed ? (
          <div className="flex flex-col items-end gap-2">
            <Segmented
              label={f.periodLabel}
              part="spans"
              options={SPANS.map((s) => ({ key: String(s), label: f.span(s) }))}
              value={String(span)}
              onChange={(s) => setSpan(Number(s) as Span)}
            />
            {data && data.branches.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-meta text-muted-foreground">
                  {f.scopeLabel}
                  <select
                    data-part="scope"
                    className="rounded-md border border-border-strong bg-card px-2 py-1 text-body text-foreground"
                    value={shownScope}
                    onChange={(e) => setScope(e.target.value)}
                  >
                    <option value={GROUP}>{f.consolidated}</option>
                    {data.branches.map((b) => (
                      <option key={b.branchId} value={b.branchId}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <Button variant="secondary" size="sm" data-part="export" disabled={exporting === 'busy'} onClick={exportCsv}>
                  {exporting === 'busy' ? f.exporting : f.exportCsv}
                </Button>
              </div>
            ) : null}
            {exporting === 'failed' ? (
              <p className="m-0 text-meta text-[var(--cos-pill-high-risk-ink)]" role="alert" data-part="export-failed">
                {f.exportFailed}
              </p>
            ) : null}
          </div>
        ) : null}
      </header>

      <Screen
        status={screen}
        {...(offline && data && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<FinanceSkeleton />}
      >
        {data ? <Statement t={t} data={data} scope={shownScope} /> : null}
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
                layoutId={`finance-${part}-selected`}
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

/** A figure, or the "Not recorded" badge - never a zero standing in for an absence. */
function Amount({ t, paise, strong = false }: { t: Strings; paise: number | null; strong?: boolean }) {
  if (paise === null) {
    return (
      <Badge tone="skipped" data-part="not-recorded">
        {t.groupFinance.notRecorded}
      </Badge>
    );
  }
  return (
    <span className={`tabular-nums ${strong ? 'font-bold' : ''} ${paise < 0 ? 'text-[var(--cos-pill-high-risk-ink)]' : ''}`} data-paise={paise}>
      {inr(paise)}
    </span>
  );
}

function Statement({ t, data, scope }: { t: Strings; data: GroupFinance; scope: string }) {
  const f = t.groupFinance;
  const statement = statementFor(data, scope);
  const columns: { key: string; label: string; totals: FinanceTotals }[] = [
    ...statement.months.map((m) => ({ key: m.month, label: m.month, totals: m })),
    { key: 'total', label: f.periodTotal, totals: statement.total },
  ];
  const kpis = [
    { key: 'income', label: f.kpis.income, paise: statement.total.incomePaise },
    { key: 'expenses', label: f.kpis.expenses, paise: statement.total.expensesPaise },
    { key: 'net', label: f.kpis.net, paise: statement.total.netPaise },
    { key: 'owed', label: f.kpis.owed, paise: statement.receivables?.totalPaise ?? null },
  ];

  return (
    <motion.div
      key={scope}
      className="flex flex-col gap-[var(--cos-space-base)]"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease }}
      data-scope={scope}
    >
      <p className="m-0 text-meta text-muted-foreground" data-part="period">
        {f.period(data.periodStart, data.periodEnd)} · {scope === GROUP ? f.consolidatedOver(data.branches.length) : f.oneCampus}
      </p>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-part="kpis">
        {kpis.map((k) => (
          <Card key={k.key} pad="default" className="flex min-w-0 flex-col gap-1" data-kpi={k.key}>
            <span className="text-meta text-muted-foreground">{k.label}</span>
            <span className="text-section-title font-extrabold">
              <Amount t={t} paise={k.paise} />
            </span>
          </Card>
        ))}
      </div>

      <Card pad="default" className="min-w-0 overflow-x-auto" data-part="pnl">
        <CardTitle>{scope === GROUP ? f.groupPnl : f.campusPnl}</CardTitle>
        <CardDescription>{f.pnlNote}</CardDescription>
        <table className="mt-3 w-full border-collapse text-body">
          <thead>
            <tr className="text-left text-meta text-muted-foreground">
              <th className="py-2 pr-3 font-semibold">{f.columns.line}</th>
              {columns.map((c) => (
                <th key={c.key} className="py-2 pr-3 text-right font-semibold">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SECTIONS.map((section) => (
              <SectionRows key={section} t={t} section={section} columns={columns} />
            ))}
          </tbody>
        </table>
      </Card>

      {scope === GROUP ? <Campuses t={t} data={data} /> : null}

      <Ageing t={t} receivables={statement.receivables} />

      <div className="flex max-w-[80ch] flex-col gap-1 text-meta text-muted-foreground" data-part="notes">
        <p className="m-0" data-part="eliminations">
          {data.eliminations.recorded ? f.eliminationsApplied : f.noEliminations}
        </p>
        <p className="m-0">{f.notRecordedNote}</p>
        <p className="m-0">{f.restrictedNote}</p>
      </div>
    </motion.div>
  );
}

function SectionRows({
  t,
  section,
  columns,
}: {
  t: Strings;
  section: (typeof SECTIONS)[number];
  columns: { key: string; label: string; totals: FinanceTotals }[];
}) {
  const f = t.groupFinance;
  const first = (columns[0] as { totals: FinanceTotals }).totals;
  const lines = linesOf(first, section);
  const subtotal = section === 'income' ? 'incomePaise' : section === 'expense' ? 'expensesPaise' : null;
  return (
    <>
      <tr className="border-t border-border" data-section={section}>
        <th colSpan={columns.length + 1} className="pt-3 pb-1 text-left text-meta font-bold uppercase text-muted-foreground">
          {f.sections[section]}
        </th>
      </tr>
      {lines.map((line) => (
        <tr key={line.key} data-line={line.key}>
          <td className="py-1.5 pr-3">{f.lines[line.key]}</td>
          {columns.map((c) => (
            <td key={c.key} className="py-1.5 pr-3 text-right" data-cell={c.key}>
              <Amount t={t} paise={c.totals.lines.find((l) => l.key === line.key)?.paise ?? null} />
            </td>
          ))}
        </tr>
      ))}
      {subtotal ? (
        <tr className="border-t border-border" data-line={section === 'income' ? 'total-income' : 'total-expenses'}>
          <td className="py-1.5 pr-3 font-semibold">{section === 'income' ? f.totalIncome : f.totalExpenses}</td>
          {columns.map((c) => (
            <td key={c.key} className="py-1.5 pr-3 text-right font-semibold" data-cell={c.key}>
              <Amount t={t} paise={c.totals[subtotal]} />
            </td>
          ))}
        </tr>
      ) : null}
      {section === 'expense' ? (
        <tr className="border-t-2 border-border-strong" data-line="net">
          <td className="py-2 pr-3 font-bold">{f.net}</td>
          {columns.map((c) => (
            <td key={c.key} className="py-2 pr-3 text-right" data-cell={c.key}>
              <Amount t={t} paise={c.totals.netPaise} strong />
            </td>
          ))}
        </tr>
      ) : null}
    </>
  );
}

function Campuses({ t, data }: { t: Strings; data: GroupFinance }) {
  const f = t.groupFinance;
  return (
    <Card pad="default" className="min-w-0 overflow-x-auto" data-part="campuses">
      <CardTitle>{f.byCampus}</CardTitle>
      <table className="mt-3 w-full border-collapse text-body">
        <thead>
          <tr className="text-left text-meta text-muted-foreground">
            <th className="py-2 pr-3 font-semibold">{f.columns.campus}</th>
            <th className="py-2 pr-3 text-right font-semibold">{f.kpis.income}</th>
            <th className="py-2 pr-3 text-right font-semibold">{f.kpis.expenses}</th>
            <th className="py-2 pr-3 text-right font-semibold">{f.kpis.net}</th>
            <th className="py-2 pr-3 text-right font-semibold">{f.kpis.owed}</th>
          </tr>
        </thead>
        <tbody>
          {data.branches.map((b, index) => (
            <motion.tr
              key={b.branchId}
              className="border-t border-border"
              data-branch={b.branchId}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.25, ease, delay: Math.min(index, 8) * 0.03 }}
            >
              <td className="py-2 pr-3 font-semibold">{b.name}</td>
              <td className="py-2 pr-3 text-right">
                <Amount t={t} paise={b.total.incomePaise} />
              </td>
              <td className="py-2 pr-3 text-right">
                <Amount t={t} paise={b.total.expensesPaise} />
              </td>
              <td className="py-2 pr-3 text-right">
                <Amount t={t} paise={b.total.netPaise} strong />
              </td>
              <td className="py-2 pr-3 text-right">
                <Amount t={t} paise={b.receivables?.totalPaise ?? null} />
              </td>
            </motion.tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

const BUCKETS = ['notDuePaise', 'days1To30Paise', 'days31To60Paise', 'days61To90Paise', 'over90Paise'] as const;

function Ageing({ t, receivables }: { t: Strings; receivables: Receivables | null }) {
  const f = t.groupFinance;
  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-part="ageing">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <CardTitle>{f.ageingTitle}</CardTitle>
        {receivables ? <CardDescription>{f.asOf(receivables.asOf)}</CardDescription> : null}
      </div>
      {receivables === null ? (
        <p className="m-0 text-body text-muted-foreground" data-part="ageing-not-recorded">
          {f.noBills}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {BUCKETS.map((bucket, index) => (
            <li key={bucket} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3" data-bucket={bucket}>
              <span className="text-body">{f.buckets[bucket]}</span>
              <div className="h-4 min-w-0 overflow-hidden rounded-md bg-muted">
                <motion.div
                  className={`h-full rounded-md ${bucket === 'notDuePaise' ? 'bg-primary' : 'bg-[var(--cos-pill-high-risk-ink)]'}`}
                  initial={{ width: 0 }}
                  animate={{ width: `${share(receivables[bucket], receivables.totalPaise)}%` }}
                  transition={{ duration: 0.45, ease, delay: index * 0.04 }}
                />
              </div>
              <Amount t={t} paise={receivables[bucket]} />
            </li>
          ))}
          <li className="flex justify-between border-t border-border pt-2 font-semibold" data-bucket="total">
            <span>{f.owedTotal}</span>
            <Amount t={t} paise={receivables.totalPaise} strong />
          </li>
        </ul>
      )}
    </Card>
  );
}

function FinanceSkeleton() {
  const t = useStrings();
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" role="status" aria-label={t.groupFinance.loading}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} pad="default" className="flex flex-col gap-2">
            <Skeleton width="50%" height={14} />
            <Skeleton width="70%" height={24} />
          </Card>
        ))}
      </div>
      <Card pad="default" className="flex flex-col gap-2">
        <Skeleton width="30%" height={20} />
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <Skeleton key={i} height={18} />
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
