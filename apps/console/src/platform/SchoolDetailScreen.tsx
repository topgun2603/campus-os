import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Button, Card, Field, Skeleton, Textarea } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { Icon } from '../shell/icons.js';
import type { IconName } from '../shell/icons.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { usd } from '../settings/addon.js';
import type { ClaudeAddon, PlatformAddonSource } from '../settings/addon.source.js';
import { SchoolsError } from './schools.source.js';
import type { SchoolProfile, SchoolsSource } from './schools.source.js';
import type { PlansSource, TenantRow } from './plans.source.js';
import { day, planPrice } from './PlatformTenantsScreen.js';
import { CampusesPanel } from '../settings/CampusesPanel.js';
import type { CampusesSource } from '../settings/CampusesPanel.js';
import type { Plan } from './plans.source.js';
import type { ProductsSource } from './products.source.js';
import { SchoolProductsPanel } from './ProductsPanel.js';
import { schoolsAddress } from '../auth/portal.js';
import { PeopleScreen } from '../roles/PeopleScreen.js';
import type { PeopleSource } from '../roles/people.source.js';
import { PermissionDesigner } from '../roles/PermissionDesigner.js';
import type { SchoolRolesSource } from './school-roles.source.js';
import { useModules } from '../shell/modules-context.js';

/**
 * One school, for the platform (owner, 2026-11-01: "a school detail page",
 * S4-PLT-11 and S4-PLT-12). Who it is and since when, its trial, how big it
 * is, its principals, its plan and its modules, its Claude add-on, and the
 * one act that is only the platform's: suspending it, or reopening it.
 */
export interface SchoolDetailScreenProps {
  schoolId: string;
  schools: SchoolsSource;
  plans: PlansSource;
  addon?: PlatformAddonSource;
  /** The school's campuses, for adding one while setting it up. */
  campuses?: CampusesSource;
  /** Selling products to the school (S4-PLT-07). Absent, no products panel. */
  products?: ProductsSource;
  /** The school's people, for the People tab (S4-PLT-66). Absent, no tab. */
  people?: PeopleSource;
  /** The school's roles, for the Roles tab (S4-PLT-66). Absent, no tab. */
  roles?: SchoolRolesSource;
  onBack?: () => void;
  onManagePlans?: () => void;
  onManageClaude?: () => void;
}

interface Loaded {
  profile: SchoolProfile;
  row: TenantRow | null;
  plan: Plan | null;
  addon: ClaudeAddon | null;
}

export function SchoolDetailScreen({
  schoolId,
  schools,
  plans,
  addon,
  campuses,
  products,
  people,
  roles,
  onBack,
  onManagePlans,
  onManageClaude,
}: SchoolDetailScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);
  const [tab, setTab] = useState<'overview' | 'people' | 'roles'>('overview');
  // Reading is platform_tenants R; giving roles or changing them is W.
  const level = useModules()?.modules.find((m) => m.key === 'platform_tenants')?.level;
  const mayWrite = level === undefined || level === 'W' || level === 'A';
  const tabs = (['overview', ...(people ? ['people'] : []), ...(roles ? ['roles'] : [])]) as ('overview' | 'people' | 'roles')[];

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setLoaded(null);
    Promise.all([
      schools.profile(schoolId),
      plans.tenants().catch(() => null),
      plans.plans().catch(() => null),
      addon ? addon.get(schoolId).catch(() => null) : Promise.resolve(null),
    ])
      .then(([profile, overview, list, claude]) => {
        if (mine !== token.current) return;
        const row = overview?.items.find((r) => r.id === schoolId) ?? null;
        setLoaded({
          profile,
          row,
          plan: list?.items.find((p) => p.id === row?.plan?.id) ?? null,
          addon: claude,
        });
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof SchoolsError ? error.status : 0);
      });
  }, [schools, plans, addon, schoolId]);

  useEffect(() => load(), [load]);

  // A product change moves the modules and the money the plan card shows:
  // re-read the school's row, quietly, without blanking the page.
  const refreshRow = useCallback(() => {
    plans
      .tenants()
      .then((overview) => {
        const row = overview.items.find((r) => r.id === schoolId) ?? null;
        setLoaded((l) => (l ? { ...l, row } : l));
      })
      .catch(() => undefined);
  }, [plans, schoolId]);

  const status = detailStatus({ t, loaded, failure, roles: user.roles, onRetry: load });

  return (
    <div className="flex min-w-0 flex-col gap-4" data-screen="school-detail">
      {onBack ? (
        <button
          type="button"
          className="flex w-fit cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-meta font-semibold text-[#0A66FF]"
          data-part="back"
          onClick={onBack}
        >
          <span aria-hidden="true">‹</span> {t.platformSchool.back}
        </button>
      ) : null}
      {message ? (
        <p className="m-0 rounded-2xl bg-[#EEF2FF] px-4 py-3 text-body text-[#3730A3]" role="status" data-part="school-message">
          {message}
        </p>
      ) : null}
      {tabs.length > 1 ? (
        <div role="tablist" aria-label={t.platformSchool.tabsLabel} className="flex flex-wrap gap-2">
          {tabs.map((x) => (
            <Button
              key={x}
              role="tab"
              aria-selected={tab === x}
              variant={tab === x ? 'default' : 'secondary'}
              size="sm"
              data-tab={x}
              onClick={() => setTab(x)}
            >
              {t.platformSchool.tabs[x]}
            </Button>
          ))}
        </div>
      ) : null}
      {tab === 'people' && people ? <PeopleScreen
          source={people}
          mayWrite={mayWrite}
          // They sign in at the school's own door, not this one, with this school's code.
          signIn={{ address: typeof window === 'undefined' ? '' : schoolsAddress(window.location), code: loaded?.profile.slug ?? '' }}
        /> : null}
      {tab === 'roles' && roles ? <PermissionDesigner load={roles.load} save={roles.save} exportCsv={roles.exportCsv} /> : null}
      {tab === 'overview' ? (
      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="school-detail">
            <Card pad="default">
              <Skeleton style={{ width: '40%', height: 28 }} />
            </Card>
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-5">
              {[0, 1, 2, 3, 4].map((i) => (
                <Card key={i} pad="default">
                  <Skeleton style={{ width: '60%', height: 24 }} />
                </Card>
              ))}
            </div>
          </div>
        }
      >
        {loaded ? (
          <Detail
            loaded={loaded}
            schools={schools}
            t={t}
            onManagePlans={onManagePlans}
            onManageClaude={onManageClaude}
            productsPanel={
              products ? <SchoolProductsPanel schoolId={schoolId} source={products} onChanged={refreshRow} /> : null
            }
            onChanged={(profile, said) => {
              setLoaded((l) => (l ? { ...l, profile } : l));
              setMessage(said);
            }}
            onStale={(said) => {
              setMessage(said);
              load();
            }}
          />
        ) : null}
      </Screen>
      ) : null}
      {tab === 'overview' && loaded && campuses ? <CampusesPanel source={campuses} /> : null}
    </div>
  );
}

const TILES: { key: keyof SchoolProfile['counts']; icon: IconName; tone: string }[] = [
  { key: 'students', icon: 'students', tone: 'from-[#38BDF8] to-[#0A66FF]' },
  { key: 'staff', icon: 'staff', tone: 'from-[#A855F7] to-[#6D28D9]' },
  { key: 'users', icon: 'admissions', tone: 'from-[#22C55E] to-[#15803D]' },
  { key: 'campuses', icon: 'facilities', tone: 'from-[#14B8A6] to-[#0F766E]' },
  { key: 'classes', icon: 'academic', tone: 'from-[#F59E0B] to-[#C2410C]' },
];

function Detail({
  loaded,
  schools,
  t,
  onManagePlans,
  onManageClaude,
  productsPanel,
  onChanged,
  onStale,
}: {
  loaded: Loaded;
  /** What the school is sold (S4-PLT-07): beside the plan, above the export and the danger zone. */
  productsPanel?: React.ReactNode;
  schools: SchoolsSource;
  t: Strings;
  onManagePlans?: (() => void) | undefined;
  onManageClaude?: (() => void) | undefined;
  onChanged: (profile: SchoolProfile, said: string) => void;
  onStale: (said: string) => void;
}) {
  const locale = useLanguage()?.locale ?? 'en';
  const s = t.platformSchool;
  const { profile, row, plan, addon } = loaded;
  const suspended = profile.status === 'suspended';
  const trialOver = profile.trialEndsAt !== null && Date.parse(profile.trialEndsAt) < Date.now();
  const initials = profile.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

  return (
    <motion.div
      className="flex min-w-0 flex-col gap-4"
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
    >
      <section
        className={cn(
          'relative flex flex-col gap-4 overflow-hidden rounded-[20px] p-6 text-white shadow-[0_24px_50px_-30px_rgba(13,42,107,0.9)]',
          suspended ? 'bg-gradient-to-br from-[#475569] via-[#334155] to-[#1E293B]' : 'bg-gradient-to-br from-[#0B1E4A] via-[#0D2A6B] to-[#1D4ED8]',
        )}
        data-part="school-band"
      >
        <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-white/10" />
        <span className="relative flex flex-wrap items-center gap-4">
          <span className="flex size-16 flex-none items-center justify-center rounded-2xl bg-white/15 text-[22px] font-extrabold">
            {initials}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <h1 className="m-0 text-[26px] font-extrabold leading-tight">{profile.name}</h1>
            <span className="text-body text-white/75">
              {profile.slug}
              {profile.city ? `, ${profile.city}` : ''}
              {profile.board ? `, ${s.boards[profile.board]}` : ''}
            </span>
          </span>
          <span className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-meta font-bold',
                suspended ? 'text-[#B91C1C]' : 'text-[#15803D]',
              )}
              data-part="status"
            >
              <span aria-hidden="true" className={cn('size-2 rounded-full', suspended ? 'bg-[#EF4444]' : 'bg-[#22C55E]')} />
              {s.status[profile.status]}
            </span>
            {profile.trialEndsAt ? (
              <span className="rounded-full bg-[#FEF3C7] px-3 py-1 text-meta font-semibold text-[#92400E]" data-part="trial">
                {trialOver ? s.trialOver : s.trialUntil(day(profile.trialEndsAt, locale))}
              </span>
            ) : null}
            {profile.isSandbox ? (
              <span className="rounded-full bg-white/20 px-3 py-1 text-meta font-semibold">{s.sandbox}</span>
            ) : null}
          </span>
        </span>
        <span className="relative flex flex-wrap gap-x-8 gap-y-2 text-meta text-white/75">
          <span>
            {s.created}: <b className="text-white">{day(profile.createdAt, locale)}</b>
          </span>
          <span>
            {s.lastActivity}:{' '}
            <b className="text-white">{profile.lastActivityAt ? day(profile.lastActivityAt, locale) : s.never}</b>
          </span>
        </span>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5" data-part="counts">
        {TILES.map((tile) => (
          <div
            key={tile.key}
            className="flex items-center gap-3 rounded-[20px] border border-border bg-card px-4 py-4 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]"
            data-count={tile.key}
          >
            <span
              aria-hidden="true"
              className={cn('flex size-11 flex-none items-center justify-center rounded-2xl bg-gradient-to-br text-white [&_svg]:size-5', tile.tone)}
            >
              <Icon name={tile.icon} />
            </span>
            <span className="flex flex-col">
              <span className="text-[24px] font-extrabold leading-none tabular-nums text-foreground">{profile.counts[tile.key]}</span>
              <span className="text-meta text-muted-foreground">{s.counts[tile.key]}</span>
            </span>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel title={s.planCard} part="plan-card">
          {row?.plan ? (
            <span className="flex flex-col gap-2">
              <span className="text-[20px] font-bold text-foreground">{row.plan.name}</span>
              {plan ? <span className="text-body text-muted-foreground">{planPrice(plan, t)}</span> : null}
              <span className="text-meta text-muted-foreground">
                {t.platformTenants.modulesOpen(row.modules.length, row.closedModules.length)}
              </span>
              {row.byProducts ? (
                <span className="rounded-2xl bg-[#EEF2FF] px-3 py-2 text-meta text-[#3730A3]" data-part="plan-replaced">
                  {t.platformProducts.planReplaced}
                </span>
              ) : null}
              {row.scheduled ? (
                <span className="w-fit rounded-full bg-[#FEF3C7] px-3 py-1 text-meta font-semibold text-[#92400E]">
                  {t.platformTenants.scheduledAt(row.scheduled.plan.name, row.scheduled.effectiveFrom.slice(0, 10))}
                </span>
              ) : null}
            </span>
          ) : (
            <p className="m-0 text-body text-muted-foreground">{s.noPlanYet}</p>
          )}
          {onManagePlans ? (
            <Button size="sm" variant="secondary" className="mt-auto w-fit" data-part="manage-plans" onClick={onManagePlans}>
              {s.managePlans}
            </Button>
          ) : null}
        </Panel>

        <Panel title={s.claudeCard} part="claude-card">
          {addon ? (
            <span className="flex flex-col gap-2">
              <span
                className={cn(
                  'inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1 text-meta font-bold',
                  addon.enabled ? 'bg-[#F5F3FF] text-[#6D28D9]' : 'bg-muted text-muted-foreground',
                )}
              >
                <span aria-hidden="true" className={cn('size-2 rounded-full', addon.enabled ? 'bg-[#7C3AED]' : 'bg-[#94A3B8]')} />
                {addon.enabled ? s.claudeOn : s.claudeOff}
              </span>
              <span className="text-body capitalize text-foreground">{addon.tier}</span>
              <span className="text-meta text-muted-foreground">{s.spendMonth(usd(addon.spentThisMonthUsd))}</span>
            </span>
          ) : (
            <p className="m-0 text-body text-muted-foreground">{s.claudeOff}</p>
          )}
          {onManageClaude ? (
            <Button size="sm" variant="secondary" className="mt-auto w-fit" onClick={onManageClaude}>
              {s.manageClaude}
            </Button>
          ) : null}
        </Panel>

        <Panel title={s.principals} part="principals">
          {profile.admins.length === 0 ? (
            <p className="m-0 text-body text-muted-foreground">{s.noPrincipal}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {profile.admins.map((a) => (
                <li key={`${a.name}-${a.phone ?? a.email}`} className="flex items-center gap-3">
                  <span className="flex size-10 flex-none items-center justify-center rounded-full bg-[#E0EAFF] text-meta font-bold text-[#1D4ED8]">
                    {a.name
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((w) => w[0]?.toUpperCase())
                      .join('')}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="font-semibold text-foreground">{a.name}</span>
                    <span className="truncate text-meta text-muted-foreground">
                      {[a.email, a.phone].filter(Boolean).join(', ')}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {productsPanel}
      {schools.exportData ? <ExportPanel profile={profile} schools={schools} t={t} /> : null}
      <AccessPanel profile={profile} schools={schools} t={t} onChanged={onChanged} onStale={onStale} />
    </motion.div>
  );
}

function Panel({ title, part, children }: { title: string; part: string; children: React.ReactNode }) {
  return (
    <section
      className="flex min-w-0 flex-col gap-3 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]"
      data-part={part}
    >
      <h2 className="m-0 text-[16px] font-bold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

/** Everything the school holds, as one file: audited in both trails first. */
function ExportPanel({ profile, schools, t }: { profile: SchoolProfile; schools: SchoolsSource; t: Strings }) {
  const s = t.platformSchool;
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const download = async () => {
    if (!schools.exportData) return;
    if (isOffline()) return setSaid(s.offline);
    setBusy(true);
    setSaid(null);
    try {
      const blob = await schools.exportData(profile.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${profile.slug}-export-${new Date().toISOString().slice(0, 10)}.ndjson`;
      a.click();
      URL.revokeObjectURL(url);
      setSaid(s.exported);
    } catch {
      setSaid(s.failed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className="flex flex-wrap items-center gap-4 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]"
      data-part="export"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <h2 className="m-0 text-[16px] font-bold text-foreground">{s.exportTitle}</h2>
        <p className="m-0 text-body text-muted-foreground">{s.exportLead}</p>
        {said ? (
          <span className="text-meta text-foreground" role="status" data-part="export-said">
            {said}
          </span>
        ) : null}
      </span>
      <Button variant="secondary" disabled={busy} data-part="download-export" onClick={() => void download()}>
        {busy ? s.exporting : s.exportButton}
      </Button>
    </section>
  );
}

/** Suspend or reopen, with the reason the school will read. */
function AccessPanel({
  profile,
  schools,
  t,
  onChanged,
  onStale,
}: {
  profile: SchoolProfile;
  schools: SchoolsSource;
  t: Strings;
  onChanged: (profile: SchoolProfile, said: string) => void;
  onStale: (said: string) => void;
}) {
  const s = t.platformSchool;
  const suspended = profile.status === 'suspended';
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const submit = async () => {
    if (reason.trim().length < 3) {
      setRefused(s.reasonShort);
      return;
    }
    if (isOffline()) {
      setRefused(s.offline);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      const next = await schools.setStatus(profile.id, {
        status: suspended ? 'active' : 'suspended',
        reason: reason.trim(),
      });
      setReason('');
      onChanged(next, suspended ? s.reopened(profile.name) : s.suspended(profile.name));
    } catch (error) {
      if (error instanceof SchoolsError && error.status === 409) onStale(s.already);
      else if (error instanceof SchoolsError && error.status === 0) setRefused(s.offline);
      else setRefused(s.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className={cn(
        'flex flex-col gap-3 rounded-[20px] border-2 p-5',
        suspended ? 'border-[#BBF7D0] bg-[#F0FDF4]' : 'border-[#FECDD3] bg-[#FFF1F2]',
      )}
      data-part="access"
    >
      <h2 className="m-0 text-[16px] font-bold text-foreground">{s.dangerTitle}</h2>
      <p className="m-0 text-body text-foreground">{suspended ? s.reopenLead : s.suspendLead}</p>
      <Field label={s.reason}>
        <Textarea rows={2} maxLength={500} value={reason} data-field="status-reason" onChange={(e) => setReason(e.target.value)} />
      </Field>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end">
        <Button
          variant={suspended ? 'default' : 'destructive'}
          disabled={busy}
          data-part={suspended ? 'reopen' : 'suspend'}
          onClick={() => void submit()}
        >
          {suspended ? s.reopen : s.suspend}
        </Button>
      </span>
    </section>
  );
}

export function detailStatus({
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
    return { kind: 'noPermission', module: t.platformSchool.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure === 404) return { kind: 'empty', what: t.platformSchool.notFound, action: t.platformSchool.back };
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.platformSchool.offline : t.platformSchool.failed,
      wrote: 'nothing',
      traceId: `school-detail-${failure}`,
      onRetry,
    };
  }
  if (loaded === null) return { kind: 'loading' };
  return { kind: 'ready' };
}
