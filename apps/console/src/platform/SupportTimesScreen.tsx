import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, DatePicker, Input, Skeleton } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { GoLink } from '../lib/go.js';
import { cn } from '../lib/cn.js';

/**
 * Support response times (owner, 2026-11-02, S4-PLT-33): first reply and
 * resolution against a target per priority, what is breaching now, each
 * operator's share, and how the schools rated the help.
 */
export type SupportTimes = components['schemas']['SupportTimes'];
type Targets = components['schemas']['SupportTargets'];

export class SupportTimesError extends Error {
  constructor(
    readonly status: number,
    readonly said?: string,
  ) {
    super(said ?? `support times ${status}`);
  }
}

export interface SupportTimesSource {
  times(from: string, to: string): Promise<SupportTimes>;
  setTargets(body: Targets): Promise<SupportTimes>;
}

async function call<T>(run: () => Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new SupportTimesError(0);
  }
  if (!result.response.ok || !result.data) {
    const m = (result.error as { message?: unknown } | undefined)?.message;
    throw new SupportTimesError(result.response.status, typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : undefined);
  }
  return result.data;
}

export function apiSupportTimesSource(client: ApiClient): SupportTimesSource {
  return {
    times: (from, to) => call(() => client.GET('/v1/platform/support/times', { params: { query: { from, to } } })),
    setTargets: (body) => call(() => client.PUT('/v1/platform/support/targets', { body })),
  };
}

/** 45 minutes, 3 h 20 m, 2 d 4 h. */
export function span(minutes: number | null): string {
  if (minutes === null) return '-';
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} m` : ''}`;
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  return `${d} d${h ? ` ${h} h` : ''}`;
}

/** "2h", "90m", "3d" or plain minutes into minutes; null when it is none of those. */
export function minutesFrom(raw: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(m|min|h|d)?\s*$/i.exec(raw);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] ?? 'm').toLowerCase();
  return Math.round(unit === 'd' ? n * 1440 : unit === 'h' ? n * 60 : n);
}

type Period = 'week' | 'month' | 'quarter' | 'custom';
const istToday = (now = new Date()) => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const back = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
export function rangeFor(period: Exclude<Period, 'custom'>, now = new Date()) {
  const today = istToday(now);
  return { from: back(today, period === 'week' ? 6 : period === 'month' ? 29 : 89), to: today };
}

const pct = (v: number | null) => (v === null ? '-' : `${Math.round(v * 100)}%`);
const card = 'flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]';

export function SupportTimesScreen({ source }: { source: SupportTimesSource }) {
  const s = useStrings().supportTimes;
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const [period, setPeriod] = useState<Period>('month');
  const [anchor, setAnchor] = useState(() => Date.now());
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<SupportTimes | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const token = useRef(0);
  const range = period === 'custom' ? (from && to ? { from, to } : null) : rangeFor(period, new Date(anchor));
  const key = range ? `${range.from}|${range.to}` : '';

  const load = useCallback(() => {
    if (!range) return;
    const mine = ++token.current;
    setFailure(null);
    setData(null);
    source.times(range.from, range.to).then(
      (d) => {
        if (mine === token.current) setData(d);
      },
      (e: unknown) => {
        if (mine === token.current) setFailure((e as SupportTimesError).status ?? 0);
      },
    );
    // `key` stands for the range.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, key]);
  useEffect(() => load(), [load]);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: s.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? s.offline : s.failed, wrote: 'nothing', traceId: `support-times-${failure}`, onRetry: load }
        : !range || data === null
          ? { kind: 'loading' }
          : { kind: 'ready' };

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="support-times">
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
            {(['week', 'month', 'quarter', 'custom'] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={period === p}
                data-period={p}
                className={cn('rounded-full px-4 py-1.5 text-meta font-semibold', period === p ? 'bg-[#0A66FF] text-white' : 'text-muted-foreground hover:text-foreground')}
                onClick={() => {
                  if (p === 'custom' && period !== 'custom' && range) {
                    setFrom(range.from);
                    setTo(range.to);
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
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="support-times">
            <Skeleton style={{ width: '100%', height: 110, borderRadius: 20 }} />
            <Skeleton style={{ width: '100%', height: 200, borderRadius: 20 }} />
          </div>
        }
      >
        {data ? (
          <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-part="tiles">
              {(
                [
                  ['tickets', s.tickets, `${data.tickets}`, s.answeredResolved(data.answered, data.resolved), 'from-[#3B82F6] to-[#1D4ED8]'],
                  ['first-reply', s.firstReply, span(data.medianFirstReplyMinutes), s.p90(span(data.p90FirstReplyMinutes)), 'from-[#0EA5E9] to-[#0369A1]'],
                  ['reply-target', s.replyOnTarget, pct(data.firstReplyOnTarget), s.ofAnswered, 'from-[#22C55E] to-[#15803D]'],
                  ['resolve', s.resolve, span(data.medianResolveMinutes), s.median, 'from-[#A855F7] to-[#7E22CE]'],
                  ['resolve-target', s.resolveOnTarget, pct(data.resolveOnTarget), s.ofResolved, 'from-[#14B8A6] to-[#0F766E]'],
                  ['rating', s.satisfaction, data.averageRating === null ? '-' : `${data.averageRating} / 5`, s.ratingsCount(data.ratings), 'from-[#F59E0B] to-[#C2410C]'],
                ] as const
              ).map(([part, label, value, hint, tile]) => (
                <div key={part} className={cn('flex flex-col gap-1 rounded-[20px] bg-gradient-to-br p-4 text-white', tile)} data-tile={part}>
                  <span className="text-meta font-semibold text-white/85">{label}</span>
                  <span className="text-[24px] font-extrabold tabular-nums leading-tight">{value}</span>
                  <span className="text-meta text-white/80">{hint}</span>
                </div>
              ))}
            </section>

            <section className={card} data-part="breaches">
              <h2 className="m-0 text-[18px] font-bold">{s.breachesTitle(data.breaches.length)}</h2>
              {data.breaches.length === 0 ? (
                <p className="m-0 text-body text-[#15803D]" data-part="no-breaches">
                  {s.noBreaches}
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {data.breaches.map((b) => (
                    <li key={b.ticketId} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-meta" data-breach={b.ticketId}>
                      <span className={cn('rounded-full px-2 py-0.5 font-bold', b.priority === 'urgent' ? 'bg-[#BE123C] text-white' : 'bg-white text-[#9F1239]')}>{s.priorities[b.priority as keyof typeof s.priorities]}</span>
                      <GoLink to="/platform/support" className="font-semibold text-foreground hover:text-[#0A66FF]">
                        {b.school} #{b.number}
                      </GoLink>
                      <span className="min-w-0 flex-1 truncate text-foreground">{b.subject}</span>
                      <span className="font-semibold text-[#9F1239]">{b.breach === 'no_reply' ? s.noReplyOver(span(b.minutesOver)) : s.unresolvedOver(span(b.minutesOver))}</span>
                      <span className="text-muted-foreground">{b.assignedTo ?? s.unassigned}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <section className={card} data-part="operators">
                <h2 className="m-0 text-[18px] font-bold">{s.byOperator}</h2>
                {data.operators.length === 0 ? (
                  <p className="m-0 text-body text-muted-foreground">{s.noTickets}</p>
                ) : (
                  <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {data.operators.map((o) => (
                      <li key={o.operator} className="grid grid-cols-[1.4fr_repeat(4,1fr)] items-center gap-2 rounded-2xl bg-muted/50 px-4 py-2 text-meta" data-operator={o.operator}>
                        <span className="truncate font-semibold text-foreground">{o.operator}</span>
                        <span className="tabular-nums">{s.ticketsN(o.tickets)}</span>
                        <span className="tabular-nums">{s.resolvedN(o.resolved)}</span>
                        <span className="tabular-nums">{span(o.medianFirstReplyMinutes)}</span>
                        <span className="tabular-nums">{o.averageRating === null ? '-' : `${o.averageRating} ★`}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className={card} data-part="ratings">
                <h2 className="m-0 text-[18px] font-bold">{s.ratingsTitle}</h2>
                {data.ratings === 0 ? (
                  <p className="m-0 text-body text-muted-foreground">{s.noRatings}</p>
                ) : (
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {[5, 4, 3, 2, 1].map((n) => {
                      const count = data.ratingCounts[n - 1] ?? 0;
                      return (
                        <li key={n} className="grid grid-cols-[48px_1fr_40px] items-center gap-2 text-meta" data-stars={n} title={s.starsTip(n, count)}>
                          <span className="font-semibold text-foreground">{n} ★</span>
                          <span className="h-3 overflow-hidden rounded-full bg-muted">
                            <span className="block h-full rounded-full bg-[#F59E0B]" style={{ width: `${(count / data.ratings) * 100}%` }} />
                          </span>
                          <span className="text-right tabular-nums text-muted-foreground">{count}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>

            <TargetsCard key={JSON.stringify(data.targets)} targets={data.targets} source={source} onSaved={setData} />
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

function TargetsCard({ targets, source, onSaved }: { targets: Targets; source: SupportTimesSource; onSaved: (d: SupportTimes) => void }) {
  const s = useStrings().supportTimes;
  const [draft, setDraft] = useState(() =>
    Object.fromEntries((['urgent', 'normal', 'low'] as const).map((p) => [p, { reply: compact(targets[p].firstReplyMinutes), resolve: compact(targets[p].resolveMinutes) }])) as Record<
      'urgent' | 'normal' | 'low',
      { reply: string; resolve: string }
    >,
  );
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async () => {
    const body = {} as Targets;
    for (const p of ['urgent', 'normal', 'low'] as const) {
      const reply = minutesFrom(draft[p].reply) ?? simple(draft[p].reply);
      const resolve = minutesFrom(draft[p].resolve) ?? simple(draft[p].resolve);
      if (reply === null || resolve === null) {
        setNote({ ok: false, text: s.badTime });
        return;
      }
      if (resolve < reply) {
        setNote({ ok: false, text: s.resolveAfterReply(s.priorities[p]) });
        return;
      }
      body[p] = { firstReplyMinutes: reply, resolveMinutes: resolve };
    }
    setBusy(true);
    setNote(null);
    try {
      onSaved(await source.setTargets(body));
    } catch (error) {
      const e = error as SupportTimesError;
      setNote({ ok: false, text: e.status === 0 ? s.offline : e.status === 403 ? s.mayNotChange : e.said ?? s.failedSave });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={card} data-part="targets">
      <span className="flex flex-col gap-0.5">
        <h2 className="m-0 text-[18px] font-bold">{s.targetsTitle}</h2>
        <p className="m-0 text-meta text-muted-foreground">{s.targetsLead}</p>
      </span>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {(['urgent', 'normal', 'low'] as const).map((p) => (
          <div key={p} className="flex flex-col gap-2 rounded-2xl bg-muted/50 p-3" data-target={p}>
            <span className="font-semibold text-foreground">{s.priorities[p]}</span>
            <label className="flex flex-col gap-1 text-meta text-muted-foreground">
              {s.replyWithin}
              <Input value={draft[p].reply} data-field={`${p}-reply`} onChange={(e) => { const v = e.currentTarget.value; setDraft((d) => ({ ...d, [p]: { ...d[p], reply: v } })); }} />
            </label>
            <label className="flex flex-col gap-1 text-meta text-muted-foreground">
              {s.resolveWithin}
              <Input value={draft[p].resolve} data-field={`${p}-resolve`} onChange={(e) => { const v = e.currentTarget.value; setDraft((d) => ({ ...d, [p]: { ...d[p], resolve: v } })); }} />
            </label>
          </div>
        ))}
      </div>
      <span className="flex items-center gap-3">
        <Button data-part="save-targets" disabled={busy} onClick={() => void save()}>
          {busy ? s.saving : s.save}
        </Button>
        <span className="text-meta text-muted-foreground">{s.timeHint}</span>
      </span>
      {note ? (
        <p className={cn('m-0 text-meta', note.ok ? 'text-[#15803D]' : 'text-destructive')} role="alert" data-part="targets-refused">
          {note.text}
        </p>
      ) : null}
    </section>
  );
}

/** A target as it is typed: 45m, 2h, 1d4h. */
const compact = (minutes: number) => span(minutes).replace(' min', 'm').replace(/ /g, '');

/** "1d4h", "3h20m": a target typed with more than one unit. */
function simple(raw: string): number | null {
  const m = /^\s*(?:(\d+)d)?\s*(?:(\d+)h)?\s*(?:(\d+)m(?:in)?)?\s*$/i.exec(raw);
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}
