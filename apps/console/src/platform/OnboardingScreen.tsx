import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ApiClient, components } from '@campus-os/api-client';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Card, DatePicker, Input, Skeleton } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { GoLink } from '../lib/go.js';
import { cn } from '../lib/cn.js';
import { intlTag } from '../i18n/strings.js';

/**
 * Onboarding (owner, 2026-11-02, S4-PLT-26): each new school's setup
 * checklist, from its own data, and who is stuck at which step. Stuck first,
 * because that is the list somebody should be phoning today.
 */
export type OnboardingBoard = components['schemas']['OnboardingBoard'];
export type OnboardingSchool = components['schemas']['OnboardingSchool'];

export interface OnboardingSource {
  board(): Promise<OnboardingBoard>;
}

export function apiOnboardingSource(client: ApiClient): OnboardingSource {
  return {
    async board() {
      let result;
      try {
        result = await client.GET('/v1/platform/onboarding');
      } catch {
        throw Object.assign(new Error('offline'), { status: 0 });
      }
      if (!result.response.ok || !result.data) throw Object.assign(new Error('refused'), { status: result.response.status });
      return result.data;
    },
  };
}

type Filter = 'all' | 'stuck' | 'setting_up' | 'live';

/** The schools a filter, a search and an opened range keep. Days are inclusive, in India. */
export function filterSchools(
  items: OnboardingSchool[],
  { filter, search, from, to }: { filter: Filter; search: string; from: string; to: string },
): OnboardingSchool[] {
  const q = search.trim().toLowerCase();
  const day = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  return items.filter(
    (s) =>
      (filter === 'all' || (filter === 'stuck' ? s.stuck : filter === 'live' ? s.live : !s.live && !s.stuck)) &&
      (!q || s.name.toLowerCase().includes(q)) &&
      (!from || day(s.openedAt) >= from) &&
      (!to || day(s.openedAt) <= to),
  );
}

export function OnboardingScreen({ source }: { source: OnboardingSource }) {
  const t = useStrings();
  const o = t.onboarding;
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const [data, setData] = useState<OnboardingBoard | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setData(null);
    source.board().then(
      (d) => {
        if (mine === token.current) setData(d);
      },
      (error: unknown) => {
        if (mine === token.current) setFailure((error as { status?: number }).status ?? 0);
      },
    );
  }, [source]);
  useEffect(() => load(), [load]);

  const shown = useMemo(() => (data ? filterSchools(data.items, { filter, search, from, to }) : []), [data, filter, search, from, to]);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: o.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? o.offline : o.failed, wrote: 'nothing', traceId: `onboarding-${failure}`, onRetry: load }
        : data === null
          ? { kind: 'loading' }
          : data.items.length === 0
            ? { kind: 'empty', what: o.emptyTitle, action: o.emptyBody, onAction: load }
            : { kind: 'ready' };

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="onboarding">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{o.title}</h1>
        <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{o.lead}</p>
      </header>
      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="onboarding">
            <Skeleton style={{ width: '100%', height: 120, borderRadius: 20 }} />
            {[0, 1, 2].map((i) => (
              <Card key={i} pad="default">
                <Skeleton style={{ width: '40%', height: 20 }} />
                <Skeleton style={{ width: '100%', height: 36, marginTop: 14 }} />
              </Card>
            ))}
          </div>
        }
      >
        {data ? (
          <motion.div className="flex flex-col gap-4" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-part="onboarding-band">
              {(
                [
                  ['stuck', o.stuckCount, data.summary.stuck, 'from-[#F43F5E] to-[#BE123C]', o.stuckHint(data.stuckAfterDays)],
                  ['setting_up', o.settingUp, data.summary.settingUp, 'from-[#3B82F6] to-[#1D4ED8]', o.settingUpHint],
                  ['live', o.live, data.summary.live, 'from-[#22C55E] to-[#15803D]', o.liveHint],
                  ['median', o.median, data.summary.medianDaysToLive === null ? '-' : o.days(data.summary.medianDaysToLive), 'from-[#A855F7] to-[#7E22CE]', o.medianHint],
                ] as const
              ).map(([key, label, value, tile, hint]) => (
                <button
                  key={key}
                  type="button"
                  disabled={key === 'median'}
                  aria-pressed={filter === key}
                  onClick={() => setFilter(filter === key ? 'all' : (key as Filter))}
                  className={cn(
                    'flex flex-col gap-1 rounded-[20px] bg-gradient-to-br p-5 text-left text-white shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)] transition-transform enabled:hover:-translate-y-0.5',
                    tile,
                    filter === key ? 'ring-4 ring-offset-2 ring-[#93C5FD]' : '',
                  )}
                  data-count={key}
                >
                  <span className="text-meta font-semibold text-white/85">{label}</span>
                  <span className="text-[30px] font-extrabold leading-none tabular-nums">{value}</span>
                  <span className="text-meta text-white/75">{hint}</span>
                </button>
              ))}
            </section>

            <section className="flex flex-wrap items-center gap-2 rounded-[20px] border border-border bg-card p-3" data-part="filters">
              <Input className="min-w-56 flex-1" placeholder={o.search} value={search} data-field="search" onChange={(e) => setSearch(e.currentTarget.value)} />
              <span className="flex rounded-full border border-border bg-card p-1" role="group" data-part="filter">
                {(['all', 'stuck', 'setting_up', 'live'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={filter === f}
                    data-filter={f}
                    className={cn('rounded-full px-4 py-1.5 text-meta font-semibold', filter === f ? 'bg-[#0A66FF] text-white' : 'text-muted-foreground hover:text-foreground')}
                    onClick={() => setFilter(f)}
                  >
                    {o.filters[f]}
                  </button>
                ))}
              </span>
              <span className="flex items-center gap-2" data-part="opened-range">
              <DatePicker
                className="w-44"
                label={o.openedFrom}
                placeholder={o.openedFrom}
                locale={locale}
                value={from}
                onChange={(d) => {
                  setFrom(d);
                  if (to && d > to) setTo('');
                }}
              />
              <DatePicker className="w-44" label={o.openedTo} placeholder={o.openedTo} locale={locale} value={to} {...(from ? { min: from } : {})} onChange={setTo} />
              </span>
            </section>

            {shown.length === 0 ? (
              <p className="m-0 rounded-[20px] border border-dashed border-border p-8 text-center text-body text-muted-foreground" data-part="none-match">
                {o.noneMatch}
              </p>
            ) : (
              <div className="flex flex-col gap-3">
                {shown.map((s) => (
                  <SchoolRow key={s.id} school={s} locale={locale} />
                ))}
              </div>
            )}
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

function SchoolRow({ school, locale }: { school: OnboardingSchool; locale: string }) {
  const o = useStrings().onboarding;
  const next = school.steps.find((s) => s.key === school.nextStep);
  const opened = new Date(school.openedAt).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric' });
  const share = school.done / school.total;
  return (
    <article
      className={cn(
        'flex flex-col gap-4 rounded-[20px] border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]',
        school.stuck ? 'border-[#FECDD3]' : 'border-border',
      )}
      data-school={school.id}
      data-stuck={school.stuck || undefined}
    >
      <header className="flex flex-wrap items-center gap-3">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-center gap-2">
            <GoLink to={`/platform/schools/${school.id}`} className="text-[16px] font-bold text-foreground hover:text-[#0A66FF]">
              {school.name}
            </GoLink>
            {school.sandbox ? <span className="rounded-full bg-muted px-2 py-0.5 text-meta font-semibold text-muted-foreground">{o.demo}</span> : null}
          </span>
          <span className="text-meta text-muted-foreground">{o.opened(opened, school.daysSinceOpened)}</span>
        </span>
        <span className="flex w-56 flex-col gap-1" data-part="progress">
          <span className="flex justify-between text-meta font-semibold text-foreground">
            <span>{o.stepsDone(school.done, school.total)}</span>
            <span className="tabular-nums">{Math.round(share * 100)}%</span>
          </span>
          <span className="h-2.5 overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full" style={{ width: `${Math.max(3, share * 100)}%`, background: school.live ? '#16A34A' : school.stuck ? '#E11D48' : '#3B82F6' }} />
          </span>
        </span>
      </header>

      <ol className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-4 xl:grid-cols-7" data-part="steps">
        {school.steps.map((step, i) => {
          const isNext = step.key === school.nextStep;
          return (
            <li
              key={step.key}
              className={cn(
                'flex flex-col gap-1 rounded-2xl border px-3 py-2',
                step.done ? 'border-[#BBF7D0] bg-[#F0FDF4]' : isNext ? (school.stuck ? 'border-[#FDA4AF] bg-[#FFF1F2]' : 'border-[#93C5FD] bg-[#EFF6FF]') : 'border-border bg-muted/30',
              )}
              title={step.detail}
              data-step={step.key}
              data-done={step.done || undefined}
            >
              <span className="flex items-center gap-1.5 text-meta font-semibold text-foreground">
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-5 flex-none items-center justify-center rounded-full text-[11px] font-bold',
                    step.done ? 'bg-[#16A34A] text-white' : isNext ? (school.stuck ? 'bg-[#E11D48] text-white' : 'bg-[#3B82F6] text-white') : 'bg-muted text-muted-foreground',
                  )}
                >
                  {step.done ? '✓' : i + 1}
                </span>
                {o.steps[step.key]}
              </span>
              {step.progress !== null && step.progress !== undefined ? (
                <span className="h-1.5 overflow-hidden rounded-full bg-white">
                  <span className="block h-full rounded-full bg-[#16A34A]" style={{ width: `${Math.max(2, step.progress * 100)}%` }} />
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>

      <p
        className={cn('m-0 text-body', school.live ? 'text-[#15803D]' : school.stuck ? 'font-semibold text-[#BE123C]' : 'text-muted-foreground')}
        data-part="waiting"
      >
        {school.live
          ? o.isLive
          : next
            ? `${school.stuck ? o.stuckAt(o.steps[next.key], school.daysWaiting) : o.nextUp(o.steps[next.key], school.daysWaiting)} ${next.detail}`
            : null}
      </p>
    </article>
  );
}
