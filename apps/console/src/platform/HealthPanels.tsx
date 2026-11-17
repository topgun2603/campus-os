import { useEffect, useRef, useState } from 'react';
import type { components } from '@campus-os/api-client';
import { DatePicker, Skeleton } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { GoLink } from '../lib/go.js';
import { cn } from '../lib/cn.js';
import { intlTag } from '../i18n/strings.js';

/**
 * The parts of System health beyond the check cards (S4-PLT-24): what is down
 * now, the API's last fifteen minutes, the database, each background job, the
 * work stuck at schools, and the history with a custom range.
 *
 * Colour here is status only - ok, warning, down, unknown - always beside its
 * word, never alone. The one magnitude (requests a minute) is a single blue.
 */
export type SystemStatus = components['schemas']['SystemStatus'];
export type HealthHistory = components['schemas']['HealthHistory'];

type State = 'ok' | 'warn' | 'down' | 'unknown';
export const STATE_FILL: Record<State, string> = {
  ok: '#16A34A',
  warn: '#D97706',
  down: '#E11D48',
  unknown: '#94A3B8',
};
const REQUEST_FILL = '#3B82F6';

const card = 'flex flex-col gap-4 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]';

function Heading({ title, lead }: { title: string; lead?: string }) {
  return (
    <span className="flex flex-col gap-0.5">
      <h2 className="m-0 text-[18px] font-bold text-foreground">{title}</h2>
      {lead ? <p className="m-0 text-meta text-muted-foreground">{lead}</p> : null}
    </span>
  );
}

const tagFor = (locale: string) => (intlTag(locale));
const clock = (iso: string, locale: string) => new Date(iso).toLocaleTimeString(tagFor(locale), { hour: '2-digit', minute: '2-digit' });
const moment = (iso: string, locale: string) =>
  new Date(iso).toLocaleString(tagFor(locale), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function duration(ms: number): string {
  if (ms < 90_000) return `${Math.round(ms / 1000)} s`;
  if (ms < 5_400_000) return `${Math.round(ms / 60_000)} min`;
  if (ms < 172_800_000) return `${Math.round(ms / 3_600_000)} h`;
  return `${Math.round(ms / 86_400_000)} d`;
}

// ------------------------------------------------------------------ alerts

export function AlertsBanner({ alerts, locale }: { alerts: SystemStatus['alerts']; locale: string }) {
  const s = useStrings().platformSystem;
  if (!alerts.length) return null;
  return (
    <section className="flex flex-col gap-2 rounded-[20px] border border-[#FECDD3] bg-[#FFF1F2] p-5" role="alert" data-part="alerts">
      <strong className="text-[16px] text-[#9F1239]">{s.alertsTitle(alerts.length)}</strong>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {alerts.map((a) => (
          <li key={a.key} className="text-body text-[#881337]" data-alert={a.key}>
            <span className="font-semibold">{a.name}</span> · {s.downSince(moment(a.since, locale))} · {a.detail}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------ vitals

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'bad' }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5 rounded-2xl bg-muted/60 px-4 py-3">
      <span className="text-meta text-muted-foreground">{label}</span>
      <span className={cn('text-[22px] font-extrabold tabular-nums leading-tight', tone === 'bad' ? 'text-[#BE123C]' : 'text-foreground')}>{value}</span>
    </span>
  );
}

export function VitalsPanel({ vitals, locale }: { vitals: SystemStatus['vitals']; locale: string }) {
  const s = useStrings().platformSystem;
  const peak = Math.max(1, ...vitals.perMinute.map((m) => m.requests));
  const ms = (v: number | null) => (v === null ? '-' : `${v} ms`);
  const rate = vitals.requests ? `${(vitals.errorRate * 100).toFixed(1)}%` : '-';
  return (
    <section className={card} data-part="vitals">
      <Heading title={s.vitalsTitle} lead={s.vitalsLead(vitals.windowMinutes)} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={s.requests} value={vitals.requests.toLocaleString(tagFor(locale))} />
        <Stat label={s.failed5xx} value={`${vitals.errors} · ${rate}`} {...(vitals.errorRate > 0.05 ? { tone: 'bad' as const } : {})} />
        <Stat label={s.p50} value={ms(vitals.p50Ms)} />
        <Stat label={s.p95} value={ms(vitals.p95Ms)} />
      </div>
      {vitals.requests === 0 ? (
        <p className="m-0 text-meta text-muted-foreground">{s.noTraffic}</p>
      ) : (
        <figure className="m-0 flex flex-col gap-2">
          <div className="flex h-24 items-end gap-[2px]" data-part="per-minute" role="img" aria-label={`${s.requests}: ${vitals.perMinute.map((m) => m.requests).join(', ')}`}>
            {vitals.perMinute.map((m) => {
              const ok = m.requests - m.errors;
              return (
                <span
                  key={m.at}
                  className="group relative flex h-full flex-1 flex-col justify-end gap-[2px] rounded-md hover:bg-muted/70"
                  title={s.perMinuteTip(clock(m.at, locale), m.requests, m.errors, ms(m.p95Ms))}
                  data-minute={m.at}
                >
                  {ok > 0 ? <span className="block w-full rounded-t-[4px]" style={{ height: `${(ok / peak) * 100}%`, background: REQUEST_FILL, minHeight: 2 }} /> : null}
                  {m.errors > 0 ? (
                    <span className={cn('block w-full', ok > 0 ? '' : 'rounded-t-[4px]')} style={{ height: `${(m.errors / peak) * 100}%`, background: STATE_FILL.down, minHeight: 3 }} />
                  ) : null}
                </span>
              );
            })}
          </div>
          <figcaption className="flex flex-wrap items-center justify-between gap-2 text-meta text-muted-foreground">
            <span>{clock(vitals.perMinute[0]!.at, locale)}</span>
            <span className="flex items-center gap-3">
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: REQUEST_FILL }} />
                {s.requests}
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: STATE_FILL.down }} />
                {s.failed5xx}
              </span>
            </span>
            <span>{clock(vitals.perMinute[vitals.perMinute.length - 1]!.at, locale)}</span>
          </figcaption>
        </figure>
      )}
    </section>
  );
}

export function DatabasePanel({ database }: { database: SystemStatus['database'] }) {
  const s = useStrings().platformSystem;
  if (!database) return null;
  const share = database.connections / Math.max(1, database.maxConnections);
  return (
    <section className={card} data-part="database">
      <Heading title={s.databaseTitle} />
      <div className="grid grid-cols-2 gap-3">
        <Stat label={s.size} value={`${(database.sizeBytes / 1_048_576).toFixed(0)} MB`} />
        <Stat label={s.migration} value={database.migration ?? '-'} />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-meta text-muted-foreground" data-part="connections">
          {s.connections(database.connections, database.maxConnections)}
        </span>
        <span className="h-2.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <span
            className="block h-full rounded-full"
            style={{ width: `${Math.max(2, share * 100)}%`, background: share > 0.8 ? STATE_FILL.warn : STATE_FILL.ok }}
          />
        </span>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ jobs

const JOB_PILL: Record<'ok' | 'warn' | 'down', string> = {
  ok: 'bg-[#DCFCE7] text-[#15803D]',
  warn: 'bg-[#FEF3C7] text-[#92400E]',
  down: 'bg-[#FFE4E6] text-[#BE123C]',
};

export function JobsPanel({ jobs, now }: { jobs: SystemStatus['jobs']; now: number }) {
  const s = useStrings().platformSystem;
  return (
    <section className={card} data-part="jobs">
      <Heading title={s.jobsTitle} lead={s.jobsLead} />
      {jobs.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground">{s.noJobs}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {jobs.map((j) => (
            <li key={j.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl bg-muted/50 px-4 py-3" data-job={j.key}>
              <span className="min-w-40 flex-1 font-semibold text-foreground">{j.name}</span>
              <span className={cn('rounded-full px-2.5 py-0.5 text-meta font-bold', JOB_PILL[j.state])} data-part="job-state">
                {s.jobState[j.state]}
              </span>
              <span className="text-meta text-muted-foreground">{s.every(duration(j.everyMs))}</span>
              <span className="text-meta text-muted-foreground" data-part="last-run">
                {j.lastRunAt ? s.lastRun(duration(Math.max(0, now - Date.parse(j.lastRunAt)))) : s.neverRan}
              </span>
              <span className="text-meta tabular-nums text-muted-foreground">{s.runsFailures(j.runs, j.failures)}</span>
              {j.lastOk === false && j.lastError ? (
                <span className="basis-full text-meta text-[#BE123C]" data-part="job-error">
                  {j.lastError}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ stuck work

export function WorkPanel({ work }: { work: SystemStatus['work'] }) {
  const s = useStrings().platformSystem;
  return (
    <section className={card} data-part="work">
      <Heading title={s.workTitle} lead={s.workLead} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
        {work.map((q) => {
          const clear = q.stuck === 0 && q.failed === 0;
          return (
            <article
              key={q.key}
              className={cn('flex flex-col gap-2 rounded-2xl border p-4', clear ? 'border-border bg-muted/40' : 'border-[#FDE68A] bg-[#FFFBEB]')}
              data-queue={q.key}
            >
              <span className="font-semibold text-foreground">{q.name}</span>
              <span className="text-meta text-muted-foreground">{q.rule}</span>
              {clear ? (
                <span className="flex items-center gap-1.5 text-meta font-semibold text-[#15803D]">
                  <span aria-hidden="true" className="size-2 rounded-full" style={{ background: STATE_FILL.ok }} />
                  {s.nothingStuck}
                </span>
              ) : (
                <>
                  <span className="flex gap-4">
                    <span className="flex flex-col">
                      <span className="text-[22px] font-extrabold tabular-nums text-[#92400E]" data-part="stuck">{q.stuck}</span>
                      <span className="text-meta text-muted-foreground">{s.stuck}</span>
                    </span>
                    <span className="flex flex-col">
                      <span className="text-[22px] font-extrabold tabular-nums text-[#BE123C]" data-part="failed">{q.failed}</span>
                      <span className="text-meta text-muted-foreground">{s.failedToday}</span>
                    </span>
                  </span>
                  <span className="text-meta text-muted-foreground">{s.atSchools}</span>
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {q.schools.slice(0, 4).map((school) => (
                      <li key={school.id} className="flex justify-between gap-2 text-meta">
                        <GoLink to={`/platform/tenants/${school.id}`} className="truncate font-semibold text-[#0A66FF] hover:underline">
                          {school.name}
                        </GoLink>
                        <span className="tabular-nums text-muted-foreground">
                          {school.stuck} / {school.failed}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ history

type Period = 'day' | 'week' | 'month' | 'custom';
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function rangeFor(period: Exclude<Period, 'custom'>, now: Date = new Date()): { from: string; to: string } {
  const back = period === 'day' ? 1 : period === 'week' ? 7 : 30;
  return { from: new Date(now.getTime() - back * 86_400_000).toISOString(), to: now.toISOString() };
}

export function HistoryPanel({
  load,
  locale,
}: {
  load: (from: string, to: string) => Promise<HealthHistory>;
  locale: string;
}) {
  const s = useStrings().platformSystem;
  const t = useStrings().platformSystem.check;
  const [period, setPeriod] = useState<Period>('day');
  // "Now" is when the period was chosen, not each render: a range that moved
  // by a millisecond every render would reload for ever.
  const [anchor, setAnchor] = useState(() => Date.now());
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState<HealthHistory | null>(null);
  const [failed, setFailed] = useState(false);
  const token = useRef(0);
  const span = period === 'custom' ? (from && to ? { from, to } : null) : rangeFor(period, new Date(anchor));
  const key = span ? `${span.from}|${span.to}` : '';

  useEffect(() => {
    if (!span) return;
    const mine = ++token.current;
    setFailed(false);
    setData(null);
    load(span.from, span.to).then(
      (d) => {
        if (mine === token.current) setData(d);
      },
      () => {
        if (mine === token.current) setFailed(true);
      },
    );
    // `key` stands for the span; a fresh object each render must not reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, load]);

  const start = data ? Date.parse(data.from) : 0;
  const total = data ? Math.max(1, Date.parse(data.to) - start) : 1;
  const anything = data?.checks.some((c) => c.segments.length > 0) ?? false;
  const firstSeen = data
    ? Math.min(...data.checks.flatMap((c) => c.segments.map((seg) => Date.parse(seg.from))), Number.POSITIVE_INFINITY)
    : Number.POSITIVE_INFINITY;
  const lateStart = data && Number.isFinite(firstSeen) && firstSeen - start > 60_000 ? new Date(firstSeen).toISOString() : null;

  return (
    <section className={card} data-part="history">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <Heading title={s.historyTitle} lead={s.historyLead} />
        <span className="flex flex-wrap items-center justify-end gap-2">
          {period === 'custom' ? (
            <span className="flex items-center gap-2" data-part="custom-range">
              <DatePicker
                className="w-44"
                label={s.customFrom}
                placeholder={s.customFrom}
                locale={locale}
                value={from}
                onChange={(d) => {
                  setFrom(d);
                  if (to && d > to) setTo('');
                }}
              />
              <DatePicker className="w-44" label={s.customTo} placeholder={s.customTo} locale={locale} value={to} {...(from ? { min: from } : {})} onChange={setTo} />
            </span>
          ) : null}
          <span className="flex rounded-full border border-border bg-card p-1" role="group" data-part="period">
            {(['day', 'week', 'month', 'custom'] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={period === p}
                data-period={p}
                className={cn('rounded-full px-4 py-1.5 text-meta font-semibold', period === p ? 'bg-[#0A66FF] text-white' : 'text-muted-foreground hover:text-foreground')}
                onClick={() => {
                  if (p === 'custom' && period !== 'custom' && span) {
                    setFrom(iso(new Date(span.from)));
                    setTo(iso(new Date(span.to)));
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

      {failed ? (
        <p className="m-0 text-body text-destructive" role="alert" data-part="history-failed">
          {s.historyFailed}
        </p>
      ) : !span ? null : data === null ? (
        <div className="flex flex-col gap-3" aria-hidden="true" data-skeleton="history">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} style={{ width: '100%', height: 22 }} />
          ))}
        </div>
      ) : !anything ? (
        <p className="m-0 text-body text-muted-foreground" data-part="history-empty">
          {s.historyEmpty}
        </p>
      ) : (
        <>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {data.checks.map((c) => (
              <li key={c.key} className="grid grid-cols-1 items-center gap-2 md:grid-cols-[180px_1fr_150px]" data-history={c.key}>
                <span className="font-semibold text-foreground">{c.name}</span>
                <span className="relative flex h-6 w-full gap-[2px] overflow-hidden rounded-md bg-muted" data-part="strip">
                  {c.segments.map((seg) => {
                    const left = ((Date.parse(seg.from) - start) / total) * 100;
                    const width = ((Date.parse(seg.to) - Date.parse(seg.from)) / total) * 100;
                    return (
                      <span
                        key={seg.from}
                        className="absolute inset-y-0 border-r-2 border-card hover:opacity-80"
                        style={{ left: `${left}%`, width: `max(${width}%, 3px)`, background: STATE_FILL[seg.state] }}
                        title={s.segmentTip(t[seg.state], moment(seg.from, locale), moment(seg.to, locale), seg.detail)}
                        data-state={seg.state}
                      />
                    );
                  })}
                </span>
                <span className="flex gap-2 text-meta tabular-nums text-muted-foreground md:justify-end">
                  <span className="font-semibold text-foreground" data-part="uptime">
                    {c.uptimePct === null ? s.noData : s.uptime(c.uptimePct.toFixed(c.uptimePct === 100 ? 0 : 2))}
                  </span>
                  {c.outages > 0 ? <span className="text-[#BE123C]">{s.outages(c.outages)}</span> : null}
                </span>
              </li>
            ))}
          </ul>
          {lateStart ? (
            <p className="m-0 text-meta text-muted-foreground" data-part="recorded-since">
              {s.recordedSince(moment(lateStart, locale))}
            </p>
          ) : null}
          <footer className="flex flex-wrap items-center justify-between gap-3 text-meta text-muted-foreground">
            <span>{moment(data.from, locale)}</span>
            <span className="flex flex-wrap items-center gap-3" data-part="legend">
              {(['ok', 'warn', 'down', 'unknown'] as const).map((state) => (
                <span key={state} className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: STATE_FILL[state] }} />
                  {t[state]}
                </span>
              ))}
            </span>
            <span>{moment(data.to, locale)}</span>
          </footer>
        </>
      )}
    </section>
  );
}
