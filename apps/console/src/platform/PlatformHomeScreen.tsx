import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Card, Skeleton } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { Icon } from '../shell/icons.js';
import type { IconName } from '../shell/icons.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { day, rupees } from './PlatformTenantsScreen.js';
import type { PlansSource, TenantOverview } from './plans.source.js';
import type { SchoolState, SchoolsSource } from './schools.source.js';
import type { ClaudeUsage, ClaudeUsageSource } from './usage.source.js';

/**
 * The platform home (owner, 2026-11-01: "a platform home", S4-PLT-13).
 *
 * What the platform earns a month, how many schools are active, on a trial or
 * suspended, what Claude did in thirty days, the support queue, and a short
 * list of what needs the operator - each from a read that already exists, so
 * one that fails leaves its tile empty rather than the page.
 */
export interface SupportCounts {
  open: number;
  inProgress: number;
  waitingOnSchool: number;
  closed: number;
}

export interface PlatformHomeScreenProps {
  plans: PlansSource;
  schools: SchoolsSource;
  usage?: ClaudeUsageSource;
  support?: { queue(): Promise<{ counts: SupportCounts }> };
  security?: { alerts(): Promise<SecurityAlert[]> };
  /** Goes to a console path: '/platform/tenants', '/platform/schools/<id>'. */
  onGo?: (path: string) => void;
  /** Fixed in tests; the clock otherwise. */
  now?: number;
}

/** Suspicious sign-ins with their evidence (S4-PLT-46), from GET /v1/platform/security/alerts. */
export interface SecurityAlert {
  kind: 'account_failures' | 'school_failures' | 'new_country' | 'many_devices';
  schoolId: string;
  school: string;
  person: string | null;
  events: number;
  country: string | null;
  lastAt: string;
}

interface Loaded {
  security?: SecurityAlert[] | null;
  overview: TenantOverview | null;
  states: SchoolState[];
  usage: ClaudeUsage | null;
  support: SupportCounts | null;
}

export interface HomeAlert {
  key: string;
  tone: 'bad' | 'warn' | 'info';
  text: string;
  /** Where acting on it happens. */
  go?: string;
}

const DAY_MS = 86_400_000;

/** What needs the operator, worst first, from the numbers on the page. */
export function homeAlerts(loaded: Loaded, t: Strings, now: number): HomeAlert[] {
  const a = t.platformHome.alert;
  const out: HomeAlert[] = [];
  for (const x of loaded.security ?? []) {
    const person = x.person ?? '';
    const text =
      x.kind === 'account_failures'
        ? a.accountFailures(person, x.school, x.events)
        : x.kind === 'school_failures'
          ? a.schoolFailures(x.school, x.events)
          : x.kind === 'new_country'
            ? a.newCountry(person, x.school, x.country ?? '')
            : a.manyDevices(person, x.school, x.events);
    out.push({ key: `sec-${x.kind}-${x.schoolId}-${person}-${x.country ?? ''}`, tone: 'bad', text, go: '/platform/audit' });
  }
  const onPlan = new Set((loaded.overview?.items ?? []).filter((r) => r.plan).map((r) => r.id));
  for (const s of loaded.states) {
    if (s.status === 'suspended') out.push({ key: `sus-${s.id}`, tone: 'bad', text: a.suspended(s.name), go: `/platform/schools/${s.id}` });
  }
  for (const s of loaded.usage?.schools ?? []) {
    if (s.capReached) out.push({ key: `cap-${s.id}`, tone: 'bad', text: a.capReached(s.name), go: '/platform/claude-addon' });
  }
  const ending: HomeAlert[] = [];
  for (const s of loaded.states) {
    if (!s.trialEndsAt || s.status !== 'active') continue;
    const left = Math.ceil((Date.parse(s.trialEndsAt) - now) / DAY_MS);
    // Over and still on no plan is worse than ending soon, so it goes first.
    if (left <= 0 && !onPlan.has(s.id)) out.push({ key: `over-${s.id}`, tone: 'bad', text: a.trialOver(s.name), go: `/platform/schools/${s.id}` });
    else if (left > 0 && left <= 7) ending.push({ key: `trial-${s.id}`, tone: 'warn', text: a.trialEnding(s.name, left), go: `/platform/schools/${s.id}` });
  }
  out.push(...ending);
  const noPlan = loaded.overview?.mrr.schoolsWithoutPlan ?? 0;
  if (noPlan > 0) out.push({ key: 'no-plan', tone: 'warn', text: a.noPlan(noPlan), go: '/platform/tenants' });
  const open = loaded.support?.open ?? 0;
  if (open > 0) out.push({ key: 'tickets', tone: 'info', text: a.openTickets(open), go: '/platform/support' });
  return out;
}

export function PlatformHomeScreen({ plans, schools, usage, support, security, onGo, now = Date.now() }: PlatformHomeScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setLoaded(null);
    Promise.all([
      plans.tenants().catch(() => null),
      schools.states ? schools.states() : Promise.resolve([]),
      usage ? usage.usage({ days: 30 }).catch(() => null) : Promise.resolve(null),
      support ? support.queue().then((q) => q.counts).catch(() => null) : Promise.resolve(null),
      security ? security.alerts().catch(() => null) : Promise.resolve(null),
    ])
      .then(([overview, states, u, counts, alerts]) => {
        if (mine === token.current) setLoaded({ overview, states, usage: u, support: counts, security: alerts });
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure((error as { status?: number }).status ?? 0);
      });
  }, [plans, schools, usage, support, security]);

  useEffect(() => load(), [load]);

  const status = homeStatus({ t, loaded, failure, roles: user.roles, onRetry: load });

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="platform-home">
      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="platform-home">
            <Card pad="default">
              <Skeleton style={{ width: '50%', height: 40 }} />
            </Card>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Card key={i} pad="default">
                  <Skeleton style={{ width: '60%', height: 30 }} />
                </Card>
              ))}
            </div>
          </div>
        }
      >
        {loaded ? <Home loaded={loaded} t={t} name={user.name} onGo={onGo} now={now} /> : null}
      </Screen>
    </div>
  );
}

function Home({
  loaded,
  t,
  name,
  onGo,
  now,
}: {
  loaded: Loaded;
  t: Strings;
  name: string;
  onGo?: ((path: string) => void) | undefined;
  now: number;
}) {
  const locale = useLanguage()?.locale ?? 'en';
  const h = t.platformHome;
  const states = loaded.states;
  const monthStart = new Date(now);
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const active = states.filter((s) => s.status === 'active').length;
  const trialling = states.filter((s) => s.status === 'active' && s.trialEndsAt && Date.parse(s.trialEndsAt) > now).length;
  const suspended = states.filter((s) => s.status === 'suspended').length;
  const fresh = states.filter((s) => Date.parse(s.createdAt) >= monthStart.getTime()).length;
  const u = loaded.usage;
  const decided = u ? u.totals.accepted + u.totals.rejected : 0;
  const alerts = homeAlerts(loaded, t, now);
  const newest = [...states].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  // Annual: plans are sold per student per year.
  const mrr = loaded.overview?.mrr.currentAnnualPaise ?? 0;

  const tiles: { label: string; value: string; sub: string; icon: IconName; tone: string; part: string; go?: string }[] = [
    {
      part: 'tile-schools',
      label: h.schools,
      value: String(states.length),
      sub: `${active} ${h.active.toLowerCase()}, ${trialling} ${h.trialling.toLowerCase()}, ${suspended} ${h.suspended.toLowerCase()}`,
      icon: 'admissions',
      tone: 'from-[#38BDF8] to-[#0A66FF]',
      go: '/platform/tenants',
    },
    {
      part: 'tile-new',
      label: h.recent,
      value: String(fresh),
      sub: h.newThisMonth(fresh),
      icon: 'sparkle',
      tone: 'from-[#22C55E] to-[#15803D]',
      go: '/platform/tenants',
    },
    {
      part: 'tile-claude',
      label: h.claude,
      value: u ? `$${u.totals.costUsd.toFixed(2)}` : '-',
      sub: u ? h.claudeSub(u.totals.proposals, decided > 0 ? Math.round((u.totals.accepted / decided) * 100) : 0) : '',
      icon: 'analytics',
      tone: 'from-[#8B5CF6] to-[#4F46E5]',
      go: '/platform/claude-usage',
    },
    {
      part: 'tile-support',
      label: h.support,
      value: loaded.support ? String(loaded.support.open) : '-',
      sub: loaded.support ? h.supportSub(loaded.support.waitingOnSchool, loaded.support.inProgress) : '',
      icon: 'support',
      tone: 'from-[#F59E0B] to-[#EA580C]',
      go: '/platform/support',
    },
  ];

  return (
    <motion.div
      className="flex min-w-0 flex-col gap-4"
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
    >
      <section
        className="relative flex flex-wrap items-end justify-between gap-6 overflow-hidden rounded-[20px] bg-gradient-to-br from-[#0B1E4A] via-[#0D2A6B] to-[#1D4ED8] p-6 text-white shadow-[0_24px_50px_-30px_rgba(13,42,107,0.9)]"
        data-part="home-band"
      >
        <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 size-64 rounded-full bg-white/10" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-24 right-40 size-48 rounded-full bg-[#38BDF8]/20" />
        <span className="relative flex max-w-2xl flex-col gap-2">
          <h1 className="m-0 text-[28px] font-extrabold leading-tight">{h.greeting(name.split(' ')[0] ?? name)}</h1>
          <p className="m-0 text-body text-white/75">{h.lead}</p>
        </span>
        <span className="relative flex flex-col items-end gap-1" data-part="home-mrr">
          <span className="text-meta uppercase tracking-wider text-white/60">{h.mrr}</span>
          <span className="flex items-baseline gap-1.5">
            <span className="text-[40px] font-extrabold leading-none tabular-nums">{rupees(mrr)}</span>
            <span className="text-body text-white/70">{h.perMonth}</span>
          </span>
        </span>
      </section>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((tile) => (
          <button
            key={tile.part}
            type="button"
            className="flex cursor-pointer flex-col gap-3 rounded-[20px] border border-border bg-card p-5 text-left shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)] transition-shadow hover:shadow-[0_24px_48px_-26px_rgba(15,23,42,0.6)] disabled:cursor-default"
            data-part={tile.part}
            disabled={!onGo || !tile.go}
            onClick={() => tile.go && onGo?.(tile.go)}
          >
            <span className="flex items-center justify-between gap-3">
              <span className="text-body font-semibold text-muted-foreground">{tile.label}</span>
              <span
                aria-hidden="true"
                className={cn('flex size-10 items-center justify-center rounded-xl bg-gradient-to-br text-white [&_svg]:size-5', tile.tone)}
              >
                <Icon name={tile.icon} />
              </span>
            </span>
            <span className="text-[30px] font-extrabold leading-none tabular-nums text-foreground" data-part="value">
              {tile.value}
            </span>
            <span className="text-meta text-muted-foreground">{tile.sub}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <section
          className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)] xl:col-span-2"
          data-part="alerts"
        >
          <h2 className="m-0 text-[17px] font-bold text-foreground">{h.alerts}</h2>
          {alerts.length === 0 ? (
            <p className="m-0 rounded-2xl bg-[#F0FDF4] p-4 text-body text-[#15803D]">{h.noAlerts}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {alerts.map((x) => (
                <li
                  key={x.key}
                  data-alert={x.key}
                  className={cn(
                    'flex items-center gap-3 rounded-2xl border p-3 text-body',
                    x.tone === 'bad' && 'border-[#FECDD3] bg-[#FFF1F2]',
                    x.tone === 'warn' && 'border-[#FDE68A] bg-[#FFFBEB]',
                    x.tone === 'info' && 'border-[#C7D2FE] bg-[#EEF2FF]',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-2.5 flex-none rounded-full',
                      x.tone === 'bad' && 'bg-[#E11D48]',
                      x.tone === 'warn' && 'bg-[#D97706]',
                      x.tone === 'info' && 'bg-[#4F46E5]',
                    )}
                  />
                  <span className="flex-1 text-foreground">{x.text}</span>
                  {x.go && onGo ? (
                    <button
                      type="button"
                      className="cursor-pointer rounded-full border-0 bg-white px-3 py-1 text-meta font-semibold text-[#0A66FF] shadow-sm"
                      onClick={() => onGo(x.go!)}
                    >
                      {h.open}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]"
          data-part="quick"
        >
          <h2 className="m-0 text-[17px] font-bold text-foreground">{h.quick}</h2>
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                [h.addSchool, '/platform/tenants', 'admissions', 'from-[#22C55E] to-[#15803D]'],
                [h.plans, '/platform/plans', 'plans', 'from-[#A855F7] to-[#6D28D9]'],
                [h.usage, '/platform/claude-usage', 'analytics', 'from-[#8B5CF6] to-[#4F46E5]'],
                [h.desk, '/platform/support', 'support', 'from-[#F59E0B] to-[#EA580C]'],
              ] as [string, string, IconName, string][]
            ).map(([label, path, icon, tone]) => (
              <button
                key={path + label}
                type="button"
                disabled={!onGo}
                className="flex cursor-pointer flex-col items-start gap-2 rounded-2xl border border-border bg-background p-3 text-left text-body font-semibold text-foreground hover:border-[#93C5FD]"
                onClick={() => onGo?.(path)}
              >
                <span
                  aria-hidden="true"
                  className={cn('flex size-9 items-center justify-center rounded-xl bg-gradient-to-br text-white [&_svg]:size-4', tone)}
                >
                  <Icon name={icon} />
                </span>
                {label}
              </button>
            ))}
          </div>
          <h2 className="m-0 mt-2 text-[15px] font-bold text-foreground">{h.recent}</h2>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {newest.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  disabled={!onGo}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border-0 bg-transparent px-2 py-1.5 text-left hover:bg-[#F1F5F9]"
                  onClick={() => onGo?.(`/platform/schools/${s.id}`)}
                >
                  <span className="truncate text-body font-semibold text-foreground">{s.name}</span>
                  <span className="flex-none text-meta text-muted-foreground">{h.joined(day(s.createdAt, locale))}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </motion.div>
  );
}

export function homeStatus({
  t,
  loaded,
  failure,
  roles,
  onRetry,
}: {
  t: Strings;
  loaded: Loaded | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: t.platformHome.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.platformHome.offline : t.platformHome.failed,
      wrote: 'nothing',
      traceId: `platform-home-${failure}`,
      onRetry,
    };
  }
  if (loaded === null) return { kind: 'loading' };
  return { kind: 'ready' };
}
