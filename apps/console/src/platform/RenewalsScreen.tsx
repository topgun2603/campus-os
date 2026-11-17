import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Card, DatePicker, Input, Skeleton, Textarea } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { GoLink } from '../lib/go.js';
import { cn } from '../lib/cn.js';
import { FormDialog, FormFrame } from './FormDialog.js';
import { intlTag } from '../i18n/strings.js';

/**
 * Renewals (owner, 2026-11-02, S4-PLT-27): who is due in the window, what they
 * are worth a year, how likely they are to stay, what has been done about it,
 * and a reminder on that one school's console.
 */
export type RenewalPipeline = components['schemas']['RenewalPipeline'];
export type Renewal = components['schemas']['Renewal'];
type Outcome = components['schemas']['LogTouch']['outcome'];

export class RenewalsError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `renewals ${status}`);
  }
}

export interface RenewalsSource {
  pipeline(from: string, to: string): Promise<RenewalPipeline>;
  log(schoolId: string, outcome: Outcome, note: string): Promise<Renewal>;
  remind(schoolId: string, message: string): Promise<Renewal>;
}

const said = (error: unknown): string | undefined => {
  const m = (error as { message?: unknown } | undefined)?.message;
  return typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : undefined;
};

async function call<T>(run: () => Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new RenewalsError(0);
  }
  if (!result.response.ok || !result.data) throw new RenewalsError(result.response.status, said(result.error));
  return result.data;
}

export function apiRenewalsSource(client: ApiClient): RenewalsSource {
  return {
    pipeline: (from, to) => call(() => client.GET('/v1/platform/renewals', { params: { query: { from, to } } })),
    log: (schoolId, outcome, note) =>
      call(() => client.POST('/v1/platform/renewals/{schoolId}/touches', { params: { path: { schoolId } }, body: { outcome, ...(note.trim() ? { note: note.trim() } : {}) } })),
    remind: (schoolId, message) =>
      call(() => client.POST('/v1/platform/renewals/{schoolId}/remind', { params: { path: { schoolId } }, body: message.trim() ? { message: message.trim() } : {} })),
  };
}

type Period = 'd30' | 'd90' | 'year' | 'custom';
const istToday = (now = new Date()) => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** A preset window: thirty days back (to catch what lapsed) to N ahead. */
export function windowFor(period: Exclude<Period, 'custom'>, now = new Date()): { from: string; to: string } {
  const today = istToday(now);
  return { from: shift(today, -30), to: shift(today, period === 'd30' ? 30 : period === 'd90' ? 90 : 365) };
}

export const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;

const RISK_PILL = {
  high: 'bg-[#FFE4E6] text-[#BE123C]',
  medium: 'bg-[#FEF3C7] text-[#92400E]',
  low: 'bg-[#DCFCE7] text-[#15803D]',
} as const;

export function RenewalsScreen({ source }: { source: RenewalsSource }) {
  const t = useStrings();
  const r = t.renewals;
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const [period, setPeriod] = useState<Period>('year');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [risk, setRisk] = useState<'all' | 'high' | 'medium' | 'low'>('all');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<RenewalPipeline | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const token = useRef(0);
  const span = period === 'custom' ? (from && to ? { from, to } : null) : windowFor(period);
  const key = span ? `${span.from}|${span.to}` : '';

  const load = useCallback(() => {
    if (!span) return;
    const mine = ++token.current;
    setFailure(null);
    setData(null);
    source.pipeline(span.from, span.to).then(
      (d) => {
        if (mine === token.current) setData(d);
      },
      (error: unknown) => {
        if (mine === token.current) setFailure((error as RenewalsError).status ?? 0);
      },
    );
    // `key` stands for the span.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, key]);
  useEffect(() => load(), [load]);

  const replace = (next: Renewal) => setData((d) => (d ? { ...d, items: d.items.map((i) => (i.schoolId === next.schoolId ? next : i)) } : d));
  const shown = useMemo(
    () => (data?.items ?? []).filter((i) => (risk === 'all' || i.risk === risk) && (!search.trim() || i.schoolName.toLowerCase().includes(search.trim().toLowerCase()))),
    [data, risk, search],
  );

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: r.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? r.offline : r.failed, wrote: 'nothing', traceId: `renewals-${failure}`, onRetry: load }
        : !span || data === null
          ? { kind: 'loading' }
          : data.items.length === 0
            ? { kind: 'empty', what: r.empty, action: r.wider, onAction: () => setPeriod('year') }
            : { kind: 'ready' };

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="renewals">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="cos-type-page-title m-0">{r.title}</h1>
          <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{r.lead}</p>
        </span>
        <span className="flex flex-wrap items-center justify-end gap-2">
          {period === 'custom' ? (
            <span className="flex items-center gap-2" data-part="custom-range">
              <DatePicker className="w-44" label={r.from} placeholder={r.from} locale={locale} value={from} onChange={(d) => { setFrom(d); if (to && d > to) setTo(''); }} />
              <DatePicker className="w-44" label={r.to} placeholder={r.to} locale={locale} value={to} {...(from ? { min: from } : {})} onChange={setTo} />
            </span>
          ) : null}
          <span className="flex rounded-full border border-border bg-card p-1" role="group" data-part="period">
            {(['d30', 'd90', 'year', 'custom'] as const).map((p) => (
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
                {r.periods[p]}
              </button>
            ))}
          </span>
        </span>
      </header>
      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="renewals">
            <Skeleton style={{ width: '100%', height: 110, borderRadius: 20 }} />
            {[0, 1, 2].map((i) => (
              <Card key={i} pad="default">
                <Skeleton style={{ width: '45%', height: 20 }} />
              </Card>
            ))}
          </div>
        }
      >
        {data ? (
          <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-part="buckets">
              {data.buckets.map((b) => (
                <div key={b.key} className={cn('flex flex-col gap-1 rounded-[20px] border p-4', b.key === 'lapsed' && b.schools ? 'border-[#FECDD3] bg-[#FFF1F2]' : 'border-border bg-card')} data-bucket={b.key}>
                  <span className="text-meta font-semibold text-muted-foreground">{r.buckets[b.key as keyof typeof r.buckets]}</span>
                  <span className="text-[24px] font-extrabold tabular-nums text-foreground">{b.schools}</span>
                  <span className="text-meta tabular-nums text-muted-foreground">{rupees(b.annualPaise)} {r.perYear}</span>
                </div>
              ))}
              <div className="flex flex-col gap-1 rounded-[20px] bg-gradient-to-br from-[#F43F5E] to-[#BE123C] p-4 text-white" data-part="at-risk">
                <span className="text-meta font-semibold text-white/85">{r.atRisk}</span>
                <span className="text-[24px] font-extrabold tabular-nums">{rupees(data.atRiskPaise)}</span>
                <span className="text-meta text-white/80">{r.ofTotal(rupees(data.totalPaise))}</span>
              </div>
            </section>

            <section className="flex flex-wrap items-center gap-2 rounded-[20px] border border-border bg-card p-3">
              <Input className="min-w-56 flex-1" placeholder={r.search} value={search} data-field="search" onChange={(e) => setSearch(e.currentTarget.value)} />
              <span className="flex rounded-full border border-border bg-card p-1" role="group" data-part="risk-filter">
                {(['all', 'high', 'medium', 'low'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={risk === k}
                    data-risk-filter={k}
                    className={cn('rounded-full px-4 py-1.5 text-meta font-semibold', risk === k ? 'bg-[#0A66FF] text-white' : 'text-muted-foreground hover:text-foreground')}
                    onClick={() => setRisk(k)}
                  >
                    {r.riskFilter[k]}
                  </button>
                ))}
              </span>
            </section>

            {shown.length === 0 ? (
              <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-body text-muted-foreground" data-part="none-match">
                {r.noneMatch}
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {shown.map((item) => (
                  <RenewalRow key={item.schoolId} item={item} source={source} locale={locale} onChanged={replace} />
                ))}
              </div>
            )}
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

function RenewalRow({ item, source, locale, onChanged }: { item: Renewal; source: RenewalsSource; locale: string; onChanged: (r: Renewal) => void }) {
  const r = useStrings().renewals;
  const [open, setOpen] = useState<'log' | 'remind' | null>(null);
  const [outcome, setOutcome] = useState<Outcome>('contacted');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const tag = intlTag(locale);
  const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00+05:30` : iso).toLocaleDateString(tag, { day: 'numeric', month: 'short', year: 'numeric' });

  const run = async (call: () => Promise<Renewal>) => {
    setBusy(true);
    setRefused(null);
    try {
      onChanged(await call());
      setOpen(null);
      setNote('');
      setMessage('');
    } catch (error) {
      const e = error as RenewalsError;
      setRefused(e.status === 0 ? r.offline : e.status === 403 ? r.mayNotChange : e.said ?? r.failedSave);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-renewal={item.schoolId}>
      <div className="grid grid-cols-1 items-center gap-3 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
        <span className="flex min-w-0 flex-col">
          <GoLink to={`/platform/schools/${item.schoolId}`} className="truncate text-[16px] font-bold text-foreground hover:text-[#0A66FF]">
            {item.schoolName}
          </GoLink>
          <span className="text-meta text-muted-foreground">
            <span className={cn('mr-2 rounded-full px-2 py-0.5 font-semibold', item.kind === 'trial_end' ? 'bg-[#EDE9FE] text-[#6D28D9]' : 'bg-[#DBEAFE] text-[#1D4ED8]')} data-part="kind">
              {r.kinds[item.kind]}
            </span>
            {item.planName ?? r.noPlan}
          </span>
        </span>
        <span className="flex flex-col" data-part="due">
          <span className="font-semibold text-foreground">{day(item.dueOn)}</span>
          <span className={cn('text-meta', item.daysUntil < 0 ? 'font-semibold text-[#BE123C]' : item.daysUntil <= 30 ? 'text-[#92400E]' : 'text-muted-foreground')}>
            {r.daysUntil(item.daysUntil)}
          </span>
        </span>
        <span className="flex flex-col" data-part="value">
          <span className="font-semibold tabular-nums text-foreground">{rupees(item.annualPaise)}</span>
          <span className="text-meta text-muted-foreground">{r.perYear}</span>
        </span>
        <span className="flex flex-col gap-1" data-part="risk">
          <span className={cn('w-fit rounded-full px-2.5 py-0.5 text-meta font-bold', RISK_PILL[item.risk])}>{r.risk[item.risk]}</span>
          <span className="text-meta text-muted-foreground">{item.reasons.length ? item.reasons.join(' · ') : r.noConcern}</span>
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <span className="text-meta text-muted-foreground" data-part="last-touch">
          {item.lastTouch ? r.touched(r.outcomes[item.lastTouch.outcome as keyof typeof r.outcomes] ?? item.lastTouch.outcome, item.lastTouch.by, day(item.lastTouch.at), item.lastTouch.note) : r.untouched}
          {item.lastRemindedAt ? <span className="ml-2 font-semibold text-[#0A66FF]" data-part="reminded">· {r.remindedOn(day(item.lastRemindedAt))}</span> : null}
        </span>
        <span className="flex gap-2">
          <Button size="sm" variant="secondary" data-part="open-log" onClick={() => { setRefused(null); setOpen('log'); }}>
            {r.logOutreach}
          </Button>
          <Button size="sm" data-part="open-remind" onClick={() => { setRefused(null); setOpen('remind'); }}>
            {r.remind}
          </Button>
        </span>
      </div>

      {/* Logging and reminding open over the board, never under the row (S4-PLT-65). */}
      <FormDialog open={open === 'log'} onClose={() => setOpen(null)} name="renewal-log" width={520}>
        <FormFrame
          form="log"
          attrs={{ 'data-part': 'log-form', 'data-renewal': item.schoolId }}
          title={r.logOutreach}
          description={item.schoolName}
          refused={refused}
          actions={
            <>
              <Button variant="secondary" onClick={() => setOpen(null)}>
                {r.cancel}
              </Button>
              <Button
                className="font-bold"
                data-part="save-log"
                disabled={busy}
                onClick={() => {
                  if (outcome === 'note' && !note.trim()) {
                    setRefused(r.noteNeedsWords);
                    return;
                  }
                  void run(() => source.log(item.schoolId, outcome, note));
                }}
              >
                {busy ? r.saving : r.save}
              </Button>
            </>
          }
        >
          <span className="flex flex-wrap gap-1.5" role="group">
            {(['contacted', 'committed', 'at_risk', 'lost', 'note'] as const).map((o) => (
              <button
                key={o}
                type="button"
                aria-pressed={outcome === o}
                data-outcome={o}
                className={cn('rounded-full border px-3 py-1 text-meta font-semibold', outcome === o ? 'border-[#0A66FF] bg-[#0A66FF] text-white' : 'border-border bg-card text-foreground')}
                onClick={() => setOutcome(o)}
              >
                {r.outcomes[o]}
              </button>
            ))}
          </span>
          <Textarea rows={4} maxLength={1000} placeholder={r.notePlaceholder} value={note} data-field="note" onChange={(e) => setNote(e.currentTarget.value)} />
        </FormFrame>
      </FormDialog>

      <FormDialog open={open === 'remind'} onClose={() => setOpen(null)} name="renewal-remind" width={520}>
        <FormFrame
          form="remind"
          attrs={{ 'data-part': 'remind-form', 'data-renewal': item.schoolId }}
          title={r.remind}
          description={r.remindHow(item.schoolName)}
          refused={refused}
          actions={
            <>
              <Button variant="secondary" onClick={() => setOpen(null)}>
                {r.cancel}
              </Button>
              <Button className="font-bold" data-part="send-remind" disabled={busy} onClick={() => void run(() => source.remind(item.schoolId, message))}>
                {busy ? r.saving : r.sendRemind}
              </Button>
            </>
          }
        >
          <Textarea rows={4} maxLength={600} placeholder={r.messagePlaceholder} value={message} data-field="message" onChange={(e) => setMessage(e.currentTarget.value)} />
        </FormFrame>
      </FormDialog>
    </article>
  );
}
