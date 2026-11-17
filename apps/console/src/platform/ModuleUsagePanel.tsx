import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Badge, Card, FilterPills, Screen, SearchBox, Skeleton, StatCard } from '../ui/index.js';
import type { ScreenStatus } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { Icon } from '../shell/icons.js';
import { useTenant } from '../shell/tenant-context.js';
import { cn } from '../lib/cn.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { day } from './PlatformTenantsScreen.js';
import { MODULE_ICONS } from './ModuleTiles.js';
import { SupportError } from './support.source.js';
import type { ModuleUsageOverview, SchoolModuleUsage } from './support.source.js';
import { intlTag } from '../i18n/strings.js';

/**
 * Module usage per school (S4-PLT-40), under adoption health: for each
 * plug-in module a school holds, how many actions and people over 30 days,
 * counted by the API from the school's own audit trail. A module held and
 * untouched for the whole window is flagged - an upsell or a churn sign - and
 * one used on most days is flagged daily. Nothing here estimates anything.
 */
type Filter = 'all' | 'unused' | 'daily';

const FLAG_LOOK = {
  unused: 'border-[#FECDD3] bg-[#FFF1F2]',
  daily: 'border-[#BBF7D0] bg-[#F0FDF4]',
  none: 'border-border bg-card',
} as const;

export function ModuleUsagePanel({ load }: { load: () => Promise<ModuleUsageOverview> }) {
  const t = useStrings();
  const { user } = useTenant();
  const [data, setData] = useState<ModuleUsageOverview | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const token = useRef(0);

  const fetchIt = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setData(null);
    load()
      .then((d) => {
        if (mine === token.current) setData(d);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof SupportError ? error.status : 0);
      });
  }, [load]);

  useEffect(() => fetchIt(), [fetchIt]);

  const status = usageStatus({ t, data, failure, roles: user.roles, onRetry: fetchIt });
  const schools = useMemo(
    () =>
      (data?.items ?? []).filter(
        (s) =>
          (filter === 'all' || s.modules.some((m) => m.flag === filter)) &&
          (!search.trim() || s.schoolName.toLowerCase().includes(search.trim().toLowerCase())),
      ),
    [data, filter, search],
  );

  return (
    <section className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-part="module-usage" aria-labelledby="module-usage-title">
      <header className="flex flex-col gap-1">
        <h2 id="module-usage-title" className="m-0 text-[20px] font-bold text-foreground">
          {t.moduleUsage.title}
        </h2>
        <p className="cos-type-body m-0 text-muted-foreground">{t.moduleUsage.lead}</p>
      </header>
      <Screen status={status} skeleton={<UsageSkeleton />}>
        {data ? (
          <motion.div
            className="flex min-w-0 flex-col gap-[var(--cos-space-base)]"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" data-part="usage-stats">
              <StatCard label={t.moduleUsage.statUnused} value={String(data.unused)} tint="rose" icon={<Icon name="risk" />} note={t.moduleUsage.statUnusedNote} />
              <StatCard label={t.moduleUsage.statDaily} value={String(data.daily)} tint="green" icon={<Icon name="pulse" />} note={t.moduleUsage.statDailyNote} />
              <StatCard label={t.moduleUsage.statSchools} value={String(data.items.length)} tint="blue" icon={<Icon name="school" />} />
            </div>
            <Card pad="default" className="flex flex-col gap-4">
              <span className="flex flex-wrap items-center justify-between gap-3">
                <FilterPills
                  label={t.moduleUsage.filterLabel}
                  value={filter}
                  onChange={setFilter}
                  attr="data-usage-filter"
                  options={[
                    { key: 'all' as const, label: t.moduleUsage.filterAll, count: data.items.length },
                    { key: 'unused' as const, label: t.moduleUsage.filterUnused, count: data.items.filter((s) => s.modules.some((m) => m.flag === 'unused')).length },
                    { key: 'daily' as const, label: t.moduleUsage.filterDaily, count: data.items.filter((s) => s.modules.some((m) => m.flag === 'daily')).length },
                  ]}
                />
                <SearchBox value={search} onChange={setSearch} label={t.moduleUsage.search} />
              </span>
              {schools.length === 0 ? (
                <p className="m-0 rounded-2xl border border-dashed border-border px-4 py-6 text-center text-meta text-muted-foreground" data-part="no-match">
                  {t.moduleUsage.noMatch}
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                  {schools.map((s) => (
                    <SchoolUsage key={s.schoolId} school={s} t={t} windowDays={data.windowDays} />
                  ))}
                </ul>
              )}
              <span className="text-[11px] leading-snug text-muted-foreground" data-part="usage-basis">
                {data.basis}
              </span>
            </Card>
          </motion.div>
        ) : null}
      </Screen>
    </section>
  );
}

function SchoolUsage({ school, t, windowDays }: { school: SchoolModuleUsage; t: Strings; windowDays: number }) {
  const locale = useLanguage()?.locale ?? 'en';
  const held = school.modules.filter((m) => m.held);
  const notHeld = school.modules.length - held.length;
  const unused = held.filter((m) => m.flag === 'unused').length;
  return (
    <li className="flex flex-col gap-3 rounded-2xl border border-border bg-[#F8FAFF] p-4" data-usage-school={school.schoolId}>
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-body font-bold text-foreground">{school.schoolName}</span>
          <span className="text-meta text-muted-foreground" data-part="sign-ins">
            {t.moduleUsage.signIns(school.signedIn, school.accounts)}
            {notHeld > 0 ? ` · ${t.moduleUsage.notHeld(notHeld)}` : ''}
          </span>
        </span>
        {unused > 0 ? <Badge tone="highRisk">{t.moduleUsage.unusedCount(unused)}</Badge> : <Badge tone="paid">{t.moduleUsage.allInUse}</Badge>}
      </span>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {held.map((m) => (
          <div
            key={m.key}
            className={cn('flex flex-col gap-2 rounded-xl border p-3', FLAG_LOOK[m.flag ?? 'none'])}
            data-usage-module={m.key}
            data-flag={m.flag ?? 'none'}
          >
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={cn(
                  'flex size-7 flex-none items-center justify-center rounded-lg text-white [&_svg]:size-4',
                  m.flag === 'unused' ? 'bg-[#F43F5E]' : m.flag === 'daily' ? 'bg-[#16A34A]' : 'bg-[#2563EB]',
                )}
              >
                <Icon name={MODULE_ICONS[m.key]} />
              </span>
              <span className="min-w-0 flex-1 truncate text-meta font-bold text-foreground">{t.moduleTiles.names[m.key]}</span>
              {m.flag ? (
                <span
                  className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', m.flag === 'unused' ? 'bg-[#FFE4E6] text-[#9F1239]' : 'bg-[#DCFCE7] text-[#166534]')}
                  data-part="flag"
                >
                  {m.flag === 'unused' ? t.moduleUsage.flagUnused : t.moduleUsage.flagDaily}
                </span>
              ) : null}
            </span>
            <span className="flex items-baseline gap-3 text-meta">
              <span className="text-[18px] font-extrabold leading-none tabular-nums text-foreground" data-part="actions">
                {m.actions.toLocaleString(intlTag(locale))}
              </span>
              <span className="text-muted-foreground">{t.moduleUsage.actions}</span>
              <span className="ml-auto tabular-nums text-foreground" data-part="weekly">
                {t.moduleUsage.weekly(m.weeklyUsers)}
              </span>
            </span>
            <span className="flex flex-col gap-1">
              <span className="h-1.5 overflow-hidden rounded-full bg-[#E2E8F0]" aria-hidden="true">
                <motion.span
                  className={cn('block h-full rounded-full', m.flag === 'daily' ? 'bg-[#16A34A]' : 'bg-[#2563EB]')}
                  initial={{ width: 0 }}
                  animate={{ width: `${(m.activeDays / windowDays) * 100}%` }}
                  transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                />
              </span>
              <span className="text-[11px] text-muted-foreground" data-part="days">
                {m.lastUsedAt ? t.moduleUsage.days(m.activeDays, windowDays, day(m.lastUsedAt, locale)) : t.moduleUsage.never(windowDays)}
              </span>
            </span>
          </div>
        ))}
      </div>
    </li>
  );
}

function UsageSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="module-usage">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} style={{ height: 88 }} />
        ))}
      </div>
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton style={{ width: '40%', height: 28 }} />
        {[0, 1].map((i) => (
          <div key={i} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((j) => (
              <Skeleton key={j} style={{ height: 92 }} />
            ))}
          </div>
        ))}
      </Card>
    </div>
  );
}

export function usageStatus({
  t,
  data,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  data: ModuleUsageOverview | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) return { kind: 'noPermission', module: t.moduleUsage.module, roles: [...roles], onRefused: () => undefined };
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.moduleUsage.offline : t.moduleUsage.failed,
      wrote: 'nothing',
      traceId: `module-usage-${failure}`,
      onRetry,
    };
  }
  if (data === null) return { kind: 'loading' };
  if (data.items.length === 0) return { kind: 'empty', what: t.moduleUsage.emptyWhat, action: t.moduleUsage.emptyAction };
  return { kind: 'ready' };
}
