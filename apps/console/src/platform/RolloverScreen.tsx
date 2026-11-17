import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Card, Input, Skeleton } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { GoLink } from '../lib/go.js';
import { cn } from '../lib/cn.js';
import { intlTag } from '../i18n/strings.js';

/**
 * Academic year rollover (owner, 2026-11-02, S4-PLT-28): per school, whether
 * next year's classes exist, how many children have moved into them, and what
 * holds the rest. Furthest behind first.
 */
export type RolloverBoard = components['schemas']['RolloverBoard'];
export type RolloverSchool = components['schemas']['RolloverSchool'];
type State = RolloverSchool['state'];

export interface RolloverSource {
  board(year: string | null): Promise<RolloverBoard>;
}

export function apiRolloverSource(client: ApiClient): RolloverSource {
  return {
    async board(year) {
      let result;
      try {
        result = await client.GET('/v1/platform/rollover', { params: { query: year ? { year } : {} } });
      } catch {
        throw Object.assign(new Error('offline'), { status: 0 });
      }
      if (!result.response.ok || !result.data) throw Object.assign(new Error('refused'), { status: result.response.status });
      return result.data;
    },
  };
}

/** The year before and after one, as '2025-26' around '2026-27'. */
export function shiftYear(year: string, by: number): string {
  const start = Number(year.slice(0, 4)) + by;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

const STATE_LOOK: Record<State, { pill: string; tile: string }> = {
  not_started: { pill: 'bg-[#FFE4E6] text-[#BE123C]', tile: 'from-[#F43F5E] to-[#BE123C]' },
  classes_ready: { pill: 'bg-[#FEF3C7] text-[#92400E]', tile: 'from-[#F59E0B] to-[#C2410C]' },
  in_progress: { pill: 'bg-[#DBEAFE] text-[#1D4ED8]', tile: 'from-[#3B82F6] to-[#1D4ED8]' },
  done: { pill: 'bg-[#DCFCE7] text-[#15803D]', tile: 'from-[#22C55E] to-[#15803D]' },
  no_students: { pill: 'bg-muted text-muted-foreground', tile: 'from-[#94A3B8] to-[#475569]' },
};
const MOVED = '#16A34A';
const WAITING = '#3B82F6';
const UNPLACED = '#94A3B8';

export function RolloverScreen({ source }: { source: RolloverSource }) {
  const t = useStrings();
  const r = t.rollover;
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const [year, setYear] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [data, setData] = useState<RolloverBoard | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [filter, setFilter] = useState<State | 'all'>('all');
  const [search, setSearch] = useState('');
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setData(null);
    source.board(year).then(
      (d) => {
        if (mine !== token.current) return;
        setData(d);
        setAnchor((a) => a ?? d.year);
      },
      (error: unknown) => {
        if (mine === token.current) setFailure((error as { status?: number }).status ?? 0);
      },
    );
  }, [source, year]);
  useEffect(() => load(), [load]);

  const shown = useMemo(
    () => (data?.items ?? []).filter((s) => (filter === 'all' || s.state === filter) && (!search.trim() || s.name.toLowerCase().includes(search.trim().toLowerCase()))),
    [data, filter, search],
  );

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: r.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? r.offline : r.failed, wrote: 'nothing', traceId: `rollover-${failure}`, onRetry: load }
        : data === null
          ? { kind: 'loading' }
          : data.items.length === 0
            ? { kind: 'empty', what: r.empty, action: r.checkAgain, onAction: load }
            : { kind: 'ready' };

  const starts = data
    ? new Date(`${data.nextYearStarts}T00:00:00+05:30`).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'long', year: 'numeric' })
    : '';
  const share = data && data.childrenEnrolled ? data.childrenMoved / data.childrenEnrolled : 0;

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="rollover">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="flex flex-col gap-1">
          <h1 className="cos-type-page-title m-0">{r.title}</h1>
          <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{r.lead}</p>
        </span>
        {anchor ? (
          <span className="flex rounded-full border border-border bg-card p-1" role="group" data-part="years">
            {[-1, 0, 1].map((by) => {
              const y = shiftYear(anchor, by);
              const on = (year ?? anchor) === y;
              return (
                <button
                  key={y}
                  type="button"
                  aria-pressed={on}
                  data-year={y}
                  className={cn('rounded-full px-4 py-1.5 text-meta font-semibold', on ? 'bg-[#0A66FF] text-white' : 'text-muted-foreground hover:text-foreground')}
                  onClick={() => setYear(y)}
                >
                  {r.closing(y)}
                </button>
              );
            })}
          </span>
        ) : null}
      </header>
      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="rollover">
            <Skeleton style={{ width: '100%', height: 120, borderRadius: 20 }} />
            {[0, 1, 2].map((i) => (
              <Card key={i} pad="default">
                <Skeleton style={{ width: '40%', height: 20 }} />
              </Card>
            ))}
          </div>
        }
      >
        {data ? (
          <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <section className="relative flex flex-wrap items-center justify-between gap-6 overflow-hidden rounded-[20px] bg-gradient-to-br from-[#0B1E4A] via-[#0D2A6B] to-[#1D4ED8] p-6 text-white" data-part="rollover-band">
              <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-white/10" />
              <span className="relative flex flex-col gap-1">
                <span className="text-meta font-semibold uppercase tracking-wide text-white/70">{r.moving(data.year, data.nextYear)}</span>
                <span className="text-[28px] font-extrabold leading-tight">{r.startsOn(starts)}</span>
                <span className="text-body text-white/80" data-part="countdown">{r.countdown(data.daysToNextYear)}</span>
              </span>
              <span className="relative flex min-w-64 flex-col gap-2">
                <span className="text-body text-white/85">{r.childrenMoved(data.childrenMoved, data.childrenEnrolled)}</span>
                <span className="h-3 overflow-hidden rounded-full bg-white/20">
                  <span className="block h-full rounded-full bg-[#4ADE80]" style={{ width: `${Math.max(1, share * 100)}%` }} />
                </span>
              </span>
            </section>

            <section className="grid grid-cols-2 gap-3 md:grid-cols-5" data-part="state-counts">
              {(['not_started', 'classes_ready', 'in_progress', 'done', 'no_students'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={filter === s}
                  onClick={() => setFilter(filter === s ? 'all' : s)}
                  className={cn(
                    'flex flex-col gap-1 rounded-[20px] bg-gradient-to-br p-4 text-left text-white transition-transform hover:-translate-y-0.5',
                    STATE_LOOK[s].tile,
                    filter === s ? 'ring-4 ring-offset-2 ring-[#93C5FD]' : '',
                  )}
                  data-state-count={s}
                >
                  <span className="text-meta font-semibold text-white/85">{r.states[s]}</span>
                  <span className="text-[26px] font-extrabold leading-none tabular-nums">{data.counts[s]}</span>
                </button>
              ))}
            </section>

            <section className="flex flex-wrap items-center gap-3 rounded-[20px] border border-border bg-card p-3">
              <Input className="min-w-56 flex-1" placeholder={r.search} value={search} data-field="search" onChange={(e) => setSearch(e.currentTarget.value)} />
              <span className="flex flex-wrap items-center gap-3 text-meta text-muted-foreground" data-part="legend">
                {(
                  [
                    [MOVED, r.legend.moved(data.nextYear)],
                    [WAITING, r.legend.waiting(data.year)],
                    [UNPLACED, r.legend.unplaced],
                  ] as const
                ).map(([fill, label]) => (
                  <span key={label} className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: fill }} />
                    {label}
                  </span>
                ))}
              </span>
            </section>

            {shown.length === 0 ? (
              <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-body text-muted-foreground" data-part="none-match">
                {r.noneMatch}
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {shown.map((s) => (
                  <article key={s.id} className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]" data-school={s.id}>
                    <header className="flex flex-wrap items-center gap-3">
                      <GoLink to={`/platform/schools/${s.id}`} className="min-w-0 flex-1 truncate text-[16px] font-bold text-foreground hover:text-[#0A66FF]">
                        {s.name}
                      </GoLink>
                      <span className={cn('rounded-full px-2.5 py-0.5 text-meta font-bold', STATE_LOOK[s.state].pill)} data-part="state">
                        {r.states[s.state]}
                      </span>
                    </header>
                    <div className="grid grid-cols-2 gap-3 text-meta md:grid-cols-5">
                      {(
                        [
                          ['classes', r.classesNext(data.nextYear), `${s.classesNext} · ${r.sections(s.sectionsNext)}`],
                          ['moved', r.moved, `${s.moved} / ${s.enrolled}`],
                          ['waiting', r.waiting, String(s.waiting)],
                          ['unplaced', r.unplaced, String(s.unplaced)],
                          ['owing', r.owing(data.year), String(s.owing)],
                        ] as const
                      ).map(([part, label, value]) => (
                        <span key={part} className="flex flex-col rounded-2xl bg-muted/60 px-3 py-2" data-part={part}>
                          <span className="text-muted-foreground">{label}</span>
                          <span className="text-[18px] font-bold tabular-nums text-foreground">{value}</span>
                        </span>
                      ))}
                    </div>
                    {s.enrolled > 0 ? (
                      <span
                        className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-muted"
                        role="img"
                        aria-label={r.barLabel(s.moved, s.waiting, s.unplaced)}
                        title={r.barLabel(s.moved, s.waiting, s.unplaced)}
                        data-part="bar"
                      >
                        {(
                          [
                            [s.moved, MOVED],
                            [s.waiting, WAITING],
                            [s.unplaced, UNPLACED],
                          ] as const
                        ).map(([n, fill], i) =>
                          n > 0 ? <span key={i} className="block h-full" style={{ width: `${(n / s.enrolled) * 100}%`, background: fill }} /> : null,
                        )}
                      </span>
                    ) : null}
                    {s.blockers.length ? (
                      <ul className="m-0 flex list-none flex-wrap gap-2 p-0" data-part="blockers">
                        {s.blockers.map((b) => (
                          <li key={b} className="rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-3 py-1 text-meta font-semibold text-[#92400E]">
                            {b}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
            <p className="m-0 text-meta text-muted-foreground">{r.toolNote}</p>
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}
