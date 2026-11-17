import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, DatePicker, Input, Skeleton } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { intlTag } from '../i18n/strings.js';

/**
 * Message usage (owner, 2026-11-02, S4-PLT-30): texts and WhatsApp messages
 * per school against its plan's allowance, the overage valued, and each
 * plan's allowance set here.
 */
export type MessageUsage = components['schemas']['MessageUsage'];
export type PlanAllowance = components['schemas']['PlanAllowance'];
type SetAllowance = components['schemas']['SetAllowance'];

export class MessagesError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `messages ${status}`);
  }
}

export interface MessagesSource {
  usage(from: string, to: string): Promise<MessageUsage>;
  setAllowance(planId: string, body: SetAllowance): Promise<PlanAllowance>;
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
    throw new MessagesError(0);
  }
  if (!result.response.ok || !result.data) throw new MessagesError(result.response.status, said(result.error));
  return result.data;
}

export function apiMessagesSource(client: ApiClient): MessagesSource {
  return {
    usage: (from, to) => call(() => client.GET('/v1/platform/messages', { params: { query: { from, to } } })),
    setAllowance: (planId, body) => call(() => client.PUT('/v1/platform/plans/{planId}/message-allowance', { params: { path: { planId } }, body })),
  };
}

type Period = 'month' | 'last' | 'quarter' | 'custom';
const istToday = (now = new Date()) => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** This month so far, last month whole, or the last three months to today. */
export function rangeFor(period: Exclude<Period, 'custom'>, now = new Date()): { from: string; to: string } {
  const today = istToday(now);
  const [y, m] = today.split('-').map(Number) as [number, number];
  const first = (yy: number, mm: number) => new Date(Date.UTC(yy, mm - 1, 1)).toISOString().slice(0, 10);
  if (period === 'month') return { from: first(y, m), to: today };
  if (period === 'last') return { from: first(y, m - 1), to: new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10) };
  return { from: first(y, m - 2), to: today };
}

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function MessagesScreen({ source }: { source: MessagesSource }) {
  const t = useStrings();
  const s = t.messageUsage;
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const [period, setPeriod] = useState<Period>('month');
  const [anchor, setAnchor] = useState(() => Date.now());
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<MessageUsage | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const token = useRef(0);
  const span = period === 'custom' ? (from && to ? { from, to } : null) : rangeFor(period, new Date(anchor));
  const key = span ? `${span.from}|${span.to}` : '';

  const load = useCallback(() => {
    if (!span) return;
    const mine = ++token.current;
    setFailure(null);
    setData(null);
    source.usage(span.from, span.to).then(
      (d) => {
        if (mine === token.current) setData(d);
      },
      (e: unknown) => {
        if (mine === token.current) setFailure((e as MessagesError).status ?? 0);
      },
    );
    // `key` stands for the span.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, key]);
  useEffect(() => load(), [load]);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: s.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? s.offline : s.failed, wrote: 'nothing', traceId: `messages-${failure}`, onRetry: load }
        : !span || data === null
          ? { kind: 'loading' }
          : data.items.length === 0
            ? { kind: 'empty', what: s.empty, action: s.checkAgain, onAction: load }
            : { kind: 'ready' };
  const n = (v: number) => v.toLocaleString(intlTag(locale));

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="message-usage">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="cos-type-page-title m-0">{s.title}</h1>
          <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{s.lead}</p>
        </span>
        <span className="flex flex-wrap items-center justify-end gap-2">
          {period === 'custom' ? (
            <span className="flex items-center gap-2" data-part="custom-range">
              <DatePicker className="w-44" label={s.from} placeholder={s.from} locale={locale} value={from} onChange={(d) => { setFrom(d); if (to && d > to) setTo(''); }} />
              <DatePicker className="w-44" label={s.to} placeholder={s.to} locale={locale} value={to} {...(from ? { min: from } : {})} onChange={setTo} />
            </span>
          ) : null}
          <span className="flex rounded-full border border-border bg-card p-1" role="group" data-part="period">
            {(['month', 'last', 'quarter', 'custom'] as const).map((p) => (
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
                  setAnchor(Date.now());
                  setPeriod(p);
                }}
              >
                {s.periods[p]}
              </button>
            ))}
          </span>
        </span>
      </header>
      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="message-usage">
            <Skeleton style={{ width: '100%', height: 110, borderRadius: 20 }} />
            <Skeleton style={{ width: '100%', height: 220, borderRadius: 20 }} />
          </div>
        }
      >
        {data ? (
          <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-part="totals">
              {(
                [
                  ['sms', s.texts, n(data.smsSegments), 'from-[#3B82F6] to-[#1D4ED8]'],
                  ['whatsapp', s.whatsapp, n(data.whatsapp), 'from-[#22C55E] to-[#15803D]'],
                  ['push', s.push, n(data.push), 'from-[#A855F7] to-[#7E22CE]'],
                  ['failed', s.failedMessages, n(data.failed), 'from-[#94A3B8] to-[#475569]'],
                  ['over', s.schoolsOver, n(data.schoolsOver), 'from-[#F59E0B] to-[#C2410C]'],
                  ['overage', s.overage, rupees(data.overagePaise), 'from-[#F43F5E] to-[#BE123C]'],
                ] as const
              ).map(([part, label, value, tile]) => (
                <div key={part} className={cn('flex flex-col gap-1 rounded-[20px] bg-gradient-to-br p-4 text-white', tile)} data-total={part}>
                  <span className="text-meta font-semibold text-white/85">{label}</span>
                  <span className="text-[24px] font-extrabold tabular-nums leading-tight">{value}</span>
                </div>
              ))}
            </section>
            <p className="m-0 text-meta text-muted-foreground" data-part="basis">
              {s.basis(data.days)}
            </p>

            <section className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-part="schools">
              <h2 className="m-0 text-[18px] font-bold">{s.bySchool}</h2>
              <div className="flex flex-col gap-2">
                {data.items.map((i) => (
                  <article key={i.schoolId} className="grid grid-cols-1 items-center gap-3 rounded-2xl bg-muted/40 px-4 py-3 lg:grid-cols-[1.2fr_1.4fr_1.4fr_0.8fr_0.8fr]" data-school={i.schoolId}>
                    <span className="flex flex-col">
                      <span className="font-semibold text-foreground">{i.schoolName}</span>
                      <span className="text-meta text-muted-foreground">{i.planName ?? s.noPlan}</span>
                    </span>
                    <Meter label={s.texts} used={i.smsSegments} allowance={i.smsAllowance} over={i.smsOver} part="sms-meter" />
                    <Meter label={s.whatsapp} used={i.whatsapp} allowance={i.whatsappAllowance} over={i.whatsappOver} part="whatsapp-meter" />
                    <span className="flex flex-col text-meta">
                      <span className="text-muted-foreground">{s.failedMessages}</span>
                      <span className="font-semibold tabular-nums text-foreground">{n(i.smsFailed + i.whatsappFailed)}</span>
                    </span>
                    <span className="flex flex-col text-meta" data-part="overage">
                      <span className="text-muted-foreground">{s.overage}</span>
                      <span className={cn('font-bold tabular-nums', i.overagePaise > 0 ? 'text-[#BE123C]' : 'text-foreground')}>{rupees(i.overagePaise)}</span>
                    </span>
                  </article>
                ))}
              </div>
            </section>

            <section className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-part="allowances">
              <span className="flex flex-col gap-0.5">
                <h2 className="m-0 text-[18px] font-bold">{s.allowancesTitle}</h2>
                <p className="m-0 text-meta text-muted-foreground">{s.allowancesLead}</p>
              </span>
              {data.plans.map((p) => (
                <AllowanceRow key={p.planId} plan={p} source={source} onSaved={load} />
              ))}
            </section>
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

function Meter({ label, used, allowance, over, part }: { label: string; used: number; allowance: number | null; over: number; part: string }) {
  const s = useStrings().messageUsage;
  const share = allowance ? Math.min(1, used / allowance) : 0;
  return (
    <span className="flex flex-col gap-1 text-meta" data-part={part}>
      <span className="flex justify-between gap-2">
        <span className="text-muted-foreground">{label}</span>
        <span className={cn('font-semibold tabular-nums', over > 0 ? 'text-[#BE123C]' : 'text-foreground')}>
          {allowance === null ? s.usedUnlimited(used) : s.usedOf(used, allowance)}
          {over > 0 ? ` · ${s.overBy(over)}` : ''}
        </span>
      </span>
      <span className="h-2 overflow-hidden rounded-full bg-white">
        {allowance !== null ? (
          <span className="block h-full rounded-full" style={{ width: `${Math.max(used ? 3 : 0, share * 100)}%`, background: over > 0 ? '#E11D48' : share > 0.8 ? '#D97706' : '#3B82F6' }} />
        ) : null}
      </span>
    </span>
  );
}

function AllowanceRow({ plan, source, onSaved }: { plan: PlanAllowance; source: MessagesSource; onSaved: () => void }) {
  const s = useStrings().messageUsage;
  const text = (v: number | null) => (v === null ? '' : String(v));
  const [sms, setSms] = useState(text(plan.smsAllowanceMonth));
  const [wa, setWa] = useState(text(plan.whatsappAllowanceMonth));
  const [smsRate, setSmsRate] = useState(String(plan.smsOveragePaise / 100));
  const [waRate, setWaRate] = useState(String(plan.whatsappOveragePaise / 100));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async () => {
    const count = (v: string) => (v.trim() === '' ? null : /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN);
    const money = (v: string) => (/^\d+(\.\d{1,2})?$/.test(v.trim() || '0') ? Math.round(Number(v.trim() || '0') * 100) : NaN);
    const body = { smsAllowanceMonth: count(sms), whatsappAllowanceMonth: count(wa), smsOveragePaise: money(smsRate), whatsappOveragePaise: money(waRate) };
    if ([body.smsAllowanceMonth, body.whatsappAllowanceMonth, body.smsOveragePaise, body.whatsappOveragePaise].some((v) => Number.isNaN(v))) {
      setNote({ ok: false, text: s.badNumbers });
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      await source.setAllowance(plan.planId, body);
      setNote({ ok: true, text: s.saved(plan.name) });
      onSaved();
    } catch (error) {
      const e = error as MessagesError;
      setNote({ ok: false, text: e.status === 0 ? s.offline : e.status === 403 ? s.mayNotChange : e.said ?? s.failedSave });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-muted/40 p-3" data-plan={plan.planId}>
      <div className="grid grid-cols-2 items-end gap-2 lg:grid-cols-[140px_1fr_1fr_1fr_1fr_auto]">
        <span className="col-span-2 font-semibold text-foreground lg:col-span-1">{plan.name}</span>
        {(
          [
            [s.textsMonth, sms, setSms, 'sms', s.unlimited],
            [s.whatsappMonth, wa, setWa, 'whatsapp', s.unlimited],
            [s.textRate, smsRate, setSmsRate, 'sms-rate', '0'],
            [s.whatsappRate, waRate, setWaRate, 'whatsapp-rate', '0'],
          ] as const
        ).map(([label, value, set, field, placeholder]) => (
          <label key={field} className="flex flex-col gap-1 text-meta text-muted-foreground">
            {label}
            <Input inputMode="decimal" value={value} placeholder={placeholder} data-field={field} onChange={(e) => set(e.currentTarget.value)} />
          </label>
        ))}
        <Button size="sm" data-part="save-allowance" disabled={busy} onClick={() => void save()}>
          {busy ? s.saving : s.save}
        </Button>
      </div>
      {note ? (
        <p className={cn('m-0 text-meta', note.ok ? 'text-[#15803D]' : 'text-destructive')} role={note.ok ? 'status' : 'alert'} data-part={note.ok ? 'saved' : 'refused'}>
          {note.text}
        </p>
      ) : null}
    </div>
  );
}
