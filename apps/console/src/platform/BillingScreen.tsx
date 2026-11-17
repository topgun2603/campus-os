import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Search } from 'lucide-react';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Card, DatePicker, Input, Skeleton } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { Icon } from '../shell/icons.js';
import type { IconName } from '../shell/icons.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { day, rupees } from './PlatformTenantsScreen.js';
import { FormDialog, FormFrame } from './FormDialog.js';
import { MonthInput } from '../ui/index.js';
import { intlTag } from '../i18n/strings.js';

/**
 * The platform's billing (owner, 2026-11-01, S4-PLT-21): invoices for a
 * period - this month, three months, this year, or Custom from/to - with what
 * was billed, collected, outstanding and overdue, and GST; invoices made for a
 * month in one go; a payment recorded by hand with its reference until
 * Razorpay is connected; a wrong invoice voided with a reason; the GST report
 * as a CSV.
 */
export type Billing = components['schemas']['Billing'];
export type Invoice = components['schemas']['Invoice'];
export type BillingRun = components['schemas']['BillingRun'];

export interface BillingSource {
  list(from: string, to: string): Promise<Billing>;
  run(month: string): Promise<BillingRun>;
  markPaid(id: string, reference: string): Promise<Invoice>;
  void(id: string, reason: string): Promise<Invoice>;
  /** The GST report: a CSV the browser saves. */
  gst(from: string, to: string): Promise<Blob>;
}

class BillingError extends Error {
  constructor(readonly status: number) {
    super(`The billing API returned ${status}`);
  }
}

async function call<T>(run: () => Promise<{ data?: T; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new BillingError(0);
  }
  if (!result.response.ok || !result.data) throw new BillingError(result.response.status);
  return result.data;
}

export function apiBillingSource(client: ApiClient, fetcher: (path: string) => Promise<Response>): BillingSource {
  return {
    list: (from, to) => call(() => client.GET('/v1/platform/billing', { params: { query: { from, to } } })),
    run: (month) => call(() => client.POST('/v1/platform/billing/run', { body: { month } })),
    markPaid: (id, reference) => call(() => client.POST('/v1/platform/billing/{id}/paid', { params: { path: { id } }, body: { reference } })),
    void: (id, reason) => call(() => client.POST('/v1/platform/billing/{id}/void', { params: { path: { id } }, body: { reason } })),
    async gst(from, to) {
      const response = await fetcher(`/v1/platform/billing/gst.csv?from=${from}&to=${to}`);
      if (!response.ok) throw new BillingError(response.status);
      return response.blob();
    },
  };
}

type Period = 'month' | 'quarter' | 'year' | 'custom';

/** The span a period means, India time, as YYYY-MM-DD. */
export function periodSpan(period: Exclude<Period, 'custom'>, now = new Date()): { from: string; to: string } {
  const today = new Date(now.getTime() + 330 * 60_000);
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const to = iso(today);
  if (period === 'month') return { from: iso(new Date(Date.UTC(y, m, 1))), to };
  if (period === 'quarter') return { from: iso(new Date(Date.UTC(y, m - 2, 1))), to };
  return { from: iso(new Date(Date.UTC(y, 0, 1))), to };
}

type Filter = 'all' | 'unpaid' | 'overdue' | 'paid' | 'void';

export function BillingScreen({ source }: { source: BillingSource }) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const b = t.billing;
  const [period, setPeriod] = useState<Period>('year');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<Billing | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [runMonth, setRunMonth] = useState(() => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 7));
  const [running, setRunning] = useState(false);
  const token = useRef(0);

  const span = period === 'custom' ? (from && to ? { from, to } : null) : periodSpan(period);
  const spanKey = span ? `${span.from}|${span.to}` : null;

  const load = useCallback(() => {
    if (!spanKey) return;
    const [f, tt] = spanKey.split('|') as [string, string];
    const mine = ++token.current;
    setFailure(null);
    setData(null);
    source
      .list(f, tt)
      .then((d) => {
        if (mine === token.current) setData(d);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof BillingError ? error.status : 0);
      });
  }, [source, spanKey]);
  useEffect(() => load(), [load]);

  const runIt = async () => {
    if (isOffline()) return setMessage(b.offline);
    setRunning(true);
    try {
      const r = await source.run(runMonth);
      setMessage(b.ran(r.made, r.alreadyBilled, r.inTrial, r.noPlan, r.nothingDue));
      load();
    } catch {
      setMessage(b.failed);
    } finally {
      setRunning(false);
    }
  };

  const download = async () => {
    if (!span) return;
    try {
      const blob = await source.gst(span.from, span.to);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `campus-os-gst-${span.from}-to-${span.to}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setMessage(b.failed);
    }
  };

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: b.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? b.offline : b.failed, wrote: 'nothing', traceId: `billing-${failure}`, onRetry: load }
        : data === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="billing">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="cos-type-page-title m-0">{b.title}</h1>
          <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{b.lead}</p>
        </span>
        <span className="flex flex-wrap items-center justify-end gap-2">
          {period === 'custom' ? (
            <span className="flex items-center gap-2" data-part="custom-range">
              <DatePicker className="w-44" label={b.customFrom} placeholder={b.customFrom} locale={locale} value={from} onChange={(d) => { setFrom(d); if (to && d > to) setTo(''); }} />
              <DatePicker className="w-44" label={b.customTo} placeholder={b.customTo} locale={locale} value={to} {...(from ? { min: from } : {})} onChange={setTo} />
            </span>
          ) : null}
          <span className="flex rounded-full border border-border bg-card p-1" role="group" data-part="period">
            {(['month', 'quarter', 'year', 'custom'] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={period === p}
                data-period={p}
                className={cn('rounded-full px-4 py-1.5 text-meta font-semibold', period === p ? 'bg-[#0A66FF] text-white' : 'text-muted-foreground hover:text-foreground')}
                onClick={() => {
                  if (p === 'custom' && period !== 'custom' && span) {
                    setFrom(span.from);
                    setTo(span.to);
                  }
                  setPeriod(p);
                }}
              >
                {b.periods[p]}
              </button>
            ))}
          </span>
        </span>
      </header>

      {message ? (
        <p className="m-0 rounded-2xl bg-[#EEF2FF] px-4 py-3 text-body text-[#3730A3]" role="status" data-part="billing-message">
          {message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-card p-3 shadow-[0_8px_24px_-20px_rgba(15,23,42,0.5)]">
        <label className="flex flex-col gap-1 text-meta font-semibold text-muted-foreground">
          {b.runMonth}
          <MonthInput className="w-44" value={runMonth} data-field="run-month" onChange={(v) => setRunMonth(v)} />
        </label>
        <Button disabled={running || !runMonth} data-part="run" onClick={() => void runIt()}>
          {running ? b.running : b.run}
        </Button>
        <span className="ml-auto flex items-center gap-3">
          <span className="text-meta text-muted-foreground">{b.razorpayNote}</span>
          <Button variant="secondary" disabled={!span} data-part="download" onClick={() => void download()}>
            {b.download}
          </Button>
        </span>
      </div>

      <Screen
        status={status}
        skeleton={
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-5" aria-hidden="true" data-skeleton="billing">
            {[0, 1, 2, 3, 4].map((i) => (
              <Card key={i} pad="default">
                <Skeleton style={{ width: '60%', height: 26 }} />
              </Card>
            ))}
          </div>
        }
      >
        {data ? <Ledger data={data} t={t} source={source} onChanged={(said) => { setMessage(said); load(); }} /> : null}
      </Screen>
    </div>
  );
}

function Ledger({ data, t, source, onChanged }: { data: Billing; t: Strings; source: BillingSource; onChanged: (said: string) => void }) {
  const locale = useLanguage()?.locale ?? 'en';
  const b = t.billing;
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const { totals } = data;
  const q = query.trim().toLowerCase();
  const shown = data.invoices.filter(
    (i) =>
      (filter === 'all' ||
        (filter === 'unpaid' && i.status === 'issued') ||
        (filter === 'overdue' && i.overdue) ||
        (filter === 'paid' && i.status === 'paid') ||
        (filter === 'void' && i.status === 'void')) &&
      (q === '' || i.number.toLowerCase().includes(q) || i.schoolName.toLowerCase().includes(q)),
  );

  const tiles: { label: string; value: string; sub?: string; icon: IconName; tone: string; part: string }[] = [
    { part: 'billed', label: b.billed, value: rupees(totals.billedPaise), sub: b.invoicesCount(totals.invoices), icon: 'invoices', tone: 'from-[#38BDF8] to-[#0A66FF]' },
    { part: 'collected', label: b.collected, value: rupees(totals.collectedPaise), icon: 'ledger', tone: 'from-[#22C55E] to-[#15803D]' },
    { part: 'outstanding', label: b.outstanding, value: rupees(totals.outstandingPaise), icon: 'fees', tone: 'from-[#F59E0B] to-[#C2410C]' },
    { part: 'overdue', label: b.overdue, value: rupees(totals.overduePaise), sub: b.overdueSchools(totals.overdueSchools), icon: 'risk', tone: 'from-[#F43F5E] to-[#BE123C]' },
    { part: 'gst', label: b.gst, value: rupees(totals.gstPaise), icon: 'tax', tone: 'from-[#A855F7] to-[#6D28D9]' },
  ];

  return (
    <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-5">
        {tiles.map((tile) => (
          <div key={tile.part} className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-part={`tile-${tile.part}`}>
            <span className="flex items-center justify-between gap-2">
              <span className="text-body font-semibold text-muted-foreground">{tile.label}</span>
              <span aria-hidden="true" className={cn('flex size-9 items-center justify-center rounded-xl bg-gradient-to-br text-white [&_svg]:size-4', tile.tone)}>
                <Icon name={tile.icon} />
              </span>
            </span>
            <span className="text-[24px] font-extrabold leading-none tabular-nums text-foreground" data-part="value">
              {tile.value}
            </span>
            {tile.sub ? <span className="text-meta text-muted-foreground">{tile.sub}</span> : null}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-3">
        <label className="relative flex min-w-[220px] flex-1 items-center sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" aria-hidden="true" />
          <Input type="search" className="pl-9" value={query} placeholder={b.search} aria-label={b.search} data-part="search" onChange={(e) => setQuery(e.target.value)} />
        </label>
        <span className="flex flex-wrap gap-1.5" data-part="filters">
          {(['all', 'unpaid', 'overdue', 'paid', 'void'] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              data-filter={f}
              className={cn('rounded-full border px-3 py-1 text-meta font-semibold', filter === f ? 'border-[#0A66FF] bg-[#0A66FF] text-white' : 'border-border bg-card text-muted-foreground hover:text-foreground')}
              onClick={() => setFilter(f)}
            >
              {b.filters[f]}
            </button>
          ))}
        </span>
      </div>

      {data.invoices.length === 0 ? (
        <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-muted-foreground" data-part="none">
          {b.none}
        </p>
      ) : shown.length === 0 ? (
        <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-muted-foreground" data-part="no-match">
          {b.noMatch}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] border-separate border-spacing-y-2 text-body">
            <thead>
              <tr className="text-left text-label font-bold uppercase tracking-label text-muted-foreground">
                {(['number', 'school', 'month', 'plan', 'students', 'taxable', 'tax', 'total', 'status', 'due'] as const).map((c) => (
                  <th key={c} className={cn('px-3 py-1 font-bold', ['students', 'taxable', 'tax', 'total'].includes(c) && 'text-right')}>
                    {b.col[c]}
                  </th>
                ))}
                <th className="px-3 py-1" />
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => (
                <InvoiceRow key={i.id} invoice={i} t={t} locale={locale} source={source} onChanged={onChanged} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </motion.div>
  );
}

function InvoiceRow({
  invoice: i,
  t,
  locale,
  source,
  onChanged,
}: {
  invoice: Invoice;
  t: Strings;
  locale: string;
  source: BillingSource;
  onChanged: (said: string) => void;
}) {
  const b = t.billing;
  const [mode, setMode] = useState<'view' | 'paid' | 'void'>('view');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const shownStatus = i.overdue ? 'overdue' : i.status;
  const pill: Record<string, string> = {
    issued: 'bg-[#FEF3C7] text-[#92400E]',
    overdue: 'bg-[#FFE4E6] text-[#BE123C]',
    paid: 'bg-[#DCFCE7] text-[#15803D]',
    void: 'bg-muted text-muted-foreground',
  };
  const monthLabel = new Date(`${i.month}T12:00:00Z`).toLocaleDateString(intlTag(locale), { month: 'short', year: 'numeric' });

  const submit = async () => {
    if (text.trim().length < 3) return setRefused(mode === 'paid' ? b.problems.reference : b.problems.reason);
    if (isOffline()) return setRefused(b.offline);
    setBusy(true);
    setRefused(null);
    try {
      if (mode === 'paid') await source.markPaid(i.id, text.trim());
      else await source.void(i.id, text.trim());
      onChanged(mode === 'paid' ? b.paidSaid(i.number) : b.voidSaid(i.number));
      setMode('view');
    } catch (error) {
      if ((error as { status?: number }).status === 409) {
        onChanged(b.stale);
        setMode('view');
      }
      else setRefused(b.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <tr className={cn('bg-card shadow-[0_8px_20px_-18px_rgba(15,23,42,0.6)]', i.status === 'void' && 'opacity-60')} data-invoice={i.id}>
        <td className="rounded-l-2xl px-3 py-3 font-mono text-meta font-semibold text-foreground">{i.number}</td>
        <td className="px-3 py-3 font-semibold text-foreground">{i.schoolName}</td>
        <td className="px-3 py-3">{monthLabel}</td>
        <td className="px-3 py-3">
          <span className="flex flex-col">
            <span>{i.planName}</span>
            <span className="text-meta text-muted-foreground">
              {rupees(i.unitPaise)} {i.priceBasis === 'per_student_year' ? b.perStudent : b.perMonth}
            </span>
          </span>
        </td>
        <td className="px-3 py-3 text-right tabular-nums">{i.students.toLocaleString()}</td>
        <td className="px-3 py-3 text-right tabular-nums">{rupees(i.taxablePaise)}</td>
        <td className="px-3 py-3 text-right tabular-nums">{rupees(i.cgstPaise + i.sgstPaise + i.igstPaise)}</td>
        <td className="px-3 py-3 text-right font-bold tabular-nums text-foreground">{rupees(i.totalPaise)}</td>
        <td className="px-3 py-3">
          <span className={cn('rounded-full px-2.5 py-0.5 text-meta font-semibold', pill[shownStatus])} data-part="status">
            {b.status[shownStatus]}
          </span>
        </td>
        <td className="px-3 py-3 text-meta text-muted-foreground">
          {i.status === 'paid' && i.paidAt ? b.paidOn(day(i.paidAt, locale)) : b.dueOn(day(i.dueAt, locale))}
          {i.paidReference ? <span className="block">{i.paidReference}</span> : null}
          {i.voidReason ? <span className="block">{i.voidReason}</span> : null}
        </td>
        <td className="rounded-r-2xl px-3 py-3">
          {i.status === 'issued' && mode === 'view' ? (
            <span className="flex justify-end gap-1.5">
              <Button size="sm" data-part="mark-paid" onClick={() => { setText(''); setRefused(null); setMode('paid'); }}>
                {b.markPaid}
              </Button>
              <Button size="sm" variant="ghost" data-part="void" onClick={() => { setText(''); setRefused(null); setMode('void'); }}>
                {b.voidIt}
              </Button>
            </span>
          ) : null}
        </td>
      </tr>
      {/* Marking paid or voiding opens over the table, never under a row (S4-PLT-65). */}
      <FormDialog open={mode !== 'view'} onClose={() => { setMode('view'); setRefused(null); }} name="invoice-action" width={520}>
        <FormFrame
          form={mode === 'paid' ? 'mark-paid' : 'void'}
          attrs={{ 'data-invoice': i.id }}
          title={mode === 'paid' ? b.markPaid : b.voidIt}
          description={i.number}
          refused={refused}
          actions={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => { setMode('view'); setRefused(null); }}>
                {b.cancel}
              </Button>
              <Button variant={mode === 'void' ? 'destructive' : 'default'} className="font-bold" disabled={busy} data-part="confirm" onClick={() => void submit()}>
                {mode === 'paid' ? b.save : b.voidIt}
              </Button>
            </>
          }
        >
          <Input
            value={text}
            placeholder={mode === 'paid' ? b.referenceHint : b.reason}
            aria-label={mode === 'paid' ? b.reference : b.reason}
            data-field={mode === 'paid' ? 'reference' : 'void-reason'}
            onChange={(e) => setText(e.target.value)}
          />
        </FormFrame>
      </FormDialog>
    </>
  );
}
