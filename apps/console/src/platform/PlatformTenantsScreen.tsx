import { ModulePicker } from './ModulePicker.js';
import { OpenSchoolForm, OpenedCard } from './OpenSchoolForm.js';
import type { CreatedSchool, SchoolsSource } from './schools.source.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus } from 'lucide-react';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle, DataTable, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, SearchBox, usePaged, DatePicker, Field, Input, Label, Select, Skeleton, Textarea, type Column } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { Icon } from '../shell/icons.js';
import { cn } from '../lib/cn.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { PlansError } from './plans.source.js';
import type { AssignPlan, CreatePlan, Plan, PlanList, PlansSource, TenantOverview, TenantRow, UpdatePlan } from './plans.source.js';
import { ImpersonationError } from './impersonation.source.js';
import type { ActingAsSession, ImpersonationSource, StartActingAs } from './impersonation.source.js';
import { DateTimeInput } from '../ui/index.js';
import { ProductSalesPanel } from './ProductSales.js';
import type { ProductsSource } from './products.source.js';
import type { PlatformModulesSource } from './modules.source.js';

/**
 * Schools, plans and MRR (S4-PLT-01, on S4-API-07).
 *
 * Which plan each school is on and which modules that leaves it, the plans
 * themselves (create, edit, retire), and the MRR the plans add up to. The MRR
 * is plan list prices and the screen says it is not billing.
 *
 * A change that would close a module a school holds data in comes back 409
 * with the modules named: the screen shows them and asks again with the
 * operator's confirmation, never silently. Any other 409 means the school is
 * already on that plan, or the moment is taken: nothing was recorded.
 */
export interface PlatformTenantsScreenProps {
  /**
   * Which page this is (owner, 2026-11-01): the schools with the MRR, or the
   * plans. Each has its own place on the rail. Defaults to the schools.
   */
  section?: 'schools' | 'plans';
  source: PlansSource;
  /**
   * Acting as one user of a school (S4-PLT-03). Absent, the screen offers no
   * start or stop control - a test of plans alone, or a build without it.
   */
  acting?: ImpersonationSource;
  /** Hands the console the token as that user; the routes switch into the school. */
  onActing?: (session: ActingAsSession) => void;
  /** Opening a school (S4-PLT-10). Absent, no Add a school button. */
  schools?: SchoolsSource;
  /** Opens one school's page (S4-PLT-11). */
  onViewSchool?: (id: string) => void;
  /** Selling products to schools (S4-PLT-07). Absent, the schools page shows plans alone. */
  products?: ProductsSource;
  /** A school's modules as tiles (S4-PLT-09). */
  modules?: PlatformModulesSource;
}

interface Loaded {
  overview: TenantOverview;
  plans: Plan[];
  modules: string[];
  /** What a package is made of (ADR-0033): the products and their optional modules. */
  catalogue: PlanCatalogue;
}

/** The products a plan is made of, as the plan list carries them. */
export interface PlanCatalogue {
  products: NonNullable<PlanList['products']>;
  shared: readonly string[];
}

const NO_CATALOGUE: PlanCatalogue = { products: [], shared: [] };

export function PlatformTenantsScreen({
  section = 'schools',
  source,
  acting,
  onActing,
  schools,
  onViewSchool,
  products,
  modules,
}: PlatformTenantsScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<TenantRow | null>(null);
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  const [actingFor, setActingFor] = useState<TenantRow | null>(null);
  const [adding, setAdding] = useState(false);
  // Kept above the reload, so the one-time password survives the list redrawing.
  const [opened, setOpened] = useState<CreatedSchool | null>(null);
  // Schools this console started a session in, so the row can offer to stop it.
  const [started, setStarted] = useState<ReadonlySet<string>>(new Set());
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setLoaded(null);
    Promise.all([source.tenants(), source.plans()])
      .then(([overview, list]) => {
        if (mine === token.current) {
          setLoaded({
            overview,
            plans: list.items,
            modules: list.modules,
            catalogue: { products: list.products ?? [], shared: list.sharedModules ?? [] },
          });
        }
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof PlansError ? error.status : 0);
      });
  }, [source]);

  useEffect(() => load(), [load]);

  const done = (said: string) => {
    setMessage(said);
    setAssigning(null);
    setEditing(null);
    load();
  };

  const status = tenantsStatus({ t, loaded, failure, roles: user.roles, onRetry: load });

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="platform-tenants" data-section={section}>
      {/*
        Adding a school is the first thing this screen is for, so it is the
        large button at the top right rather than a small one in the table's
        toolbar, and the form opens over the list in a dialog (S4-PLT-57).
      */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <span className="flex min-w-0 flex-col gap-1">
          <h1 className="cos-type-page-title m-0">
            {section === 'plans' ? t.platformTenants.plansPageTitle : t.platformTenants.title}
          </h1>
          <p className="cos-type-body m-0 text-muted-foreground">
            {section === 'plans' ? t.platformTenants.plansLead : t.platformTenants.lead}
          </p>
        </span>
        {section === 'schools' && schools && loaded ? (
          <Button size="lg" className="min-h-12 gap-2 px-6 text-[15px] font-bold shadow-raised" data-part="add-school" onClick={() => setAdding(true)}>
            <Plus className="size-5" aria-hidden="true" />
            {t.platformSchool.add}
          </Button>
        ) : null}
      </header>

      {schools && loaded ? (
        <Dialog open={adding} onOpenChange={setAdding}>
          <DialogContent className="max-w-3xl" data-dialog="open-school">
            <DialogHeader>
              <DialogTitle>{t.platformSchool.formTitle}</DialogTitle>
              <DialogDescription>{t.platformSchool.formLead}</DialogDescription>
            </DialogHeader>
            <OpenSchoolForm
              source={schools}
              plans={loaded.plans}
              t={t}
              framed={false}
              onCancel={() => setAdding(false)}
              onOpened={(made) => {
                setAdding(false);
                setOpened(made);
                load();
              }}
            />
          </DialogContent>
        </Dialog>
      ) : null}

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="tenants-message">
          {message}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <div className="flex flex-col gap-2" aria-hidden="true" data-skeleton="platform-tenants">
            <Card pad="default" className="flex flex-col gap-2">
              <Skeleton style={{ width: '35%', height: 18 }} />
              <Skeleton style={{ width: '25%', height: 28 }} />
            </Card>
            <Card pad="default" className="flex flex-col gap-2">
              <Skeleton style={{ width: '30%', height: 18 }} />
              <Skeleton style={{ width: '100%', height: 140 }} />
            </Card>
            <Card pad="default" className="flex flex-col gap-2">
              <Skeleton style={{ width: '20%', height: 18 }} />
              <Skeleton style={{ width: '100%', height: 100 }} />
            </Card>
          </div>
        }
      >
        {loaded ? (
          <motion.div
            className="flex min-w-0 flex-col gap-[var(--cos-space-base)]"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            {section === 'schools' ? (
            <>
            <Overview overview={loaded.overview} plans={loaded.plans} t={t} />
            <AnimatePresence initial={false}>
              {opened ? (
                <motion.div
                  key="opened"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <OpenedCard
                    opened={opened}
                    t={t}
                    onView={onViewSchool ? () => onViewSchool(opened.id) : undefined}
                    onDone={() => setOpened(null)}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
            <Tenants
              rows={loaded.overview.items}
              plans={loaded.plans}
              t={t}
              onChange={(row) => setAssigning(row)}
              onView={onViewSchool}
              {...(acting
                ? {
                    onAct: (row: TenantRow) => setActingFor(row),
                    onStop: (row: TenantRow) => {
                      if (isOffline()) {
                        setMessage(t.actingAs.refused.offline);
                        return;
                      }
                      acting
                        .end(row.id)
                        .then((r) => {
                          setStarted((s) => new Set([...s].filter((id) => id !== row.id)));
                          setMessage(t.actingAs.stopped(r.ended));
                        })
                        .catch((error: unknown) => setMessage(actingRefusal(t, error)));
                    },
                    started,
                  }
                : {})}
            />
            <AnimatePresence initial={false}>
              {actingFor && acting ? (
                <motion.div
                  key={`act-${actingFor.id}`}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <ActAsForm
                    school={actingFor}
                    source={acting}
                    t={t}
                    onCancel={() => setActingFor(null)}
                    onStarted={(session) => {
                      setStarted((s) => new Set([...s, session.schoolId]));
                      setActingFor(null);
                      onActing?.(session);
                    }}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
            <AnimatePresence initial={false}>
              {assigning ? (
                <motion.div
                  key={`assign-${assigning.id}`}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <AssignForm
                    school={assigning}
                    plans={loaded.plans}
                    source={source}
                    t={t}
                    onDone={done}
                    onCancel={() => setAssigning(null)}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
            {products ? <ProductSalesPanel source={products} {...(modules ? { modules } : {})} /> : null}
            </>
            ) : (
            <>
            <Plans plans={loaded.plans} t={t} onEdit={(plan) => setEditing(plan)} onNew={() => setEditing('new')} />
            <AnimatePresence initial={false}>
              {editing ? (
                <motion.div
                  key={editing === 'new' ? 'new-plan' : editing.id}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <PlanForm
                    plan={editing === 'new' ? null : editing}
                    modules={loaded.modules}
                    catalogue={loaded.catalogue}
                    source={source}
                    t={t}
                    onDone={done}
                    onCancel={() => setEditing(null)}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
            </>
            )}
          </motion.div>
        ) : null}
      </Screen>
    </div>
  );
}

/** Paise as rupees, Indian grouping: 1500000 is "₹15,000". */
export const rupees = (paise: number): string =>
  `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const when = (iso: string): string => iso.slice(0, 10);

/** A stat tile beside the revenue band. */
function Kpi({
  label,
  value,
  hint,
  icon,
  tone,
  part,
}: {
  label: string;
  value: number;
  hint?: string;
  icon: 'admissions' | 'plans' | 'risk';
  tone: string;
  part: string;
}) {
  return (
    <div
      className="flex flex-1 items-center gap-4 rounded-[20px] border border-border bg-card px-5 py-4 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)]"
      data-part={part}
    >
      <span
        aria-hidden="true"
        className={cn('flex size-12 flex-none items-center justify-center rounded-2xl bg-gradient-to-br text-white [&_svg]:size-6', tone)}
      >
        <Icon name={icon} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body font-semibold text-foreground">{label}</span>
        {hint ? <span className="text-meta text-muted-foreground">{hint}</span> : null}
      </span>
      <span className="text-[32px] font-extrabold leading-none tabular-nums text-foreground">{value}</span>
    </div>
  );
}

/**
 * The top of the schools page: what the plans bring in a month, how that
 * splits by plan, and how many schools there are, on a plan and not.
 */
function Overview({ overview, plans, t }: { overview: TenantOverview; plans: Plan[]; t: Strings }) {
  const { mrr } = overview;
  const ordered = [...plans].sort((a, b) => listPrice(a) - listPrice(b));
  const toneOf = (planId: string) =>
    PLAN_TONES[Math.max(0, ordered.findIndex((p) => p.id === planId)) % PLAN_TONES.length] ?? PLAN_TONES[0]!;
  // A year, not a month: plans are sold per student per year (owner, 2026-11-01: ARR, not MRR).
  const largest = Math.max(1, ...mrr.byPlan.map((b) => b.annualPaise));
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3" data-part="overview">
      <section
        className="relative flex flex-col gap-5 overflow-hidden rounded-[20px] bg-gradient-to-br from-[#0B1E4A] via-[#0D2A6B] to-[#1D4ED8] p-6 text-white shadow-[0_24px_50px_-30px_rgba(13,42,107,0.9)] lg:col-span-2"
        data-part="mrr"
      >
        <span aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-white/10" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-20 right-24 size-40 rounded-full bg-[#38BDF8]/20" />
        <span className="relative text-body font-semibold text-white/80">{t.platformTenants.mrrTitle}</span>
        <span className="relative flex flex-wrap items-end gap-x-8 gap-y-3">
          <span className="flex flex-col gap-1">
            <span className="text-meta uppercase tracking-wider text-white/60">{t.platformTenants.mrrNow}</span>
            <span className="flex items-baseline gap-1.5">
              <span className="text-[40px] font-extrabold leading-none tabular-nums" data-part="mrr-now">
                {rupees(mrr.currentAnnualPaise)}
              </span>
              <span className="text-body text-white/70">{t.platformTenants.perMonthShort}</span>
            </span>
          </span>
          <span className="flex flex-col gap-1">
            <span className="text-meta text-white/60">{t.platformTenants.mrrAfter}</span>
            <span className="text-[20px] font-bold tabular-nums" data-part="mrr-after">
              {rupees(mrr.afterScheduledAnnualPaise)}
            </span>
          </span>
        </span>
        <span className="relative flex flex-col gap-2.5">
          <span className="text-meta font-semibold uppercase tracking-wider text-white/60">{t.platformTenants.byPlan}</span>
          {ordered.filter((p) => p.state === 'active').length === 0 ? (
            <span className="text-meta text-white/70">{t.platformTenants.noRevenueYet}</span>
          ) : (
            // Every active plan, cheapest first - one nobody is on yet reads as
            // nobody on it, rather than vanishing from the list.
            ordered
              .filter((p) => p.state === 'active')
              .map((p) => {
                const b = mrr.byPlan.find((x) => x.planId === p.id);
                const schools = b?.schools ?? 0;
                const annual = b?.annualPaise ?? 0;
                return (
                  <span key={p.id} className={cn('flex items-center gap-3 text-meta', schools === 0 && 'opacity-60')} data-plan-row={p.key}>
                    <span className="w-20 truncate font-semibold">{p.name}</span>
                    <span className="w-20 flex-none text-white/70" data-part="plan-schools">
                      {t.platformTenants.schoolsCount(schools)}
                    </span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/15">
                      <span
                        className={cn('block h-full rounded-full bg-gradient-to-r', toneOf(p.id))}
                        style={{ width: `${annual === 0 ? 0 : Math.max(4, (annual / largest) * 100)}%` }}
                      />
                    </span>
                    <span className="w-24 text-right tabular-nums text-white/85">{rupees(annual)}</span>
                  </span>
                );
              })
          )}
        </span>
        <span className="relative text-meta text-white/60" data-part="mrr-counts">
          {t.platformTenants.mrrOnPlan(mrr.schoolsOnPlan)}
          {/* Counted at their products, not a plan (S4-PLT-50); older APIs send no figure. */}
          {mrr.schoolsOnProducts ? `, ${t.platformProducts.onProducts(mrr.schoolsOnProducts)}` : ''},{' '}
          {t.platformTenants.mrrNoPlan(mrr.schoolsWithoutPlan)}
        </span>
        <span className="relative text-[11px] leading-snug text-white/50" data-part="mrr-basis">
          {mrr.basis}
        </span>
      </section>
      <div className="flex flex-col gap-4">
      <Kpi
        part="kpi-schools"
        label={t.platformTenants.kpiSchools}
        value={overview.items.length}
        icon="admissions"
        tone="from-[#38BDF8] to-[#0A66FF]"
      />
      <Kpi
        part="kpi-on-plan"
        label={t.platformTenants.kpiOnPlan}
        value={mrr.schoolsOnPlan}
        icon="plans"
        tone="from-[#22C55E] to-[#15803D]"
      />
      <Kpi
        part="kpi-no-plan"
        label={t.platformTenants.kpiNoPlan}
        value={mrr.schoolsWithoutPlan}
        hint={t.platformTenants.kpiNoPlanHint}
        icon="risk"
        tone="from-[#F59E0B] to-[#C2410C]"
      />
      </div>
    </div>
  );
}

/** A date as a person reads it: "1 Nov 2026". */
export const day = (iso: string, locale = 'en'): string =>
  new Date(iso).toLocaleDateString(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

/** Whether an instant falls on or between two days ("" is open-ended). */
export const inRange = (iso: string, from: string, to: string): boolean => {
  const d = iso.slice(0, 10);
  return (from === '' || d >= from) && (to === '' || d <= to);
};

/** From and to, as two date pickers in a list's toolbar. */
function DateRange({
  from,
  to,
  onFrom,
  onTo,
  fromLabel,
  toLabel,
  t,
  locale,
}: {
  from: string;
  to: string;
  onFrom: (day: string) => void;
  onTo: (day: string) => void;
  fromLabel: string;
  toLabel: string;
  t: Strings;
  locale: string;
}) {
  return (
    <span className="flex shrink-0 items-center gap-2" data-part="date-range">
      <DatePicker
        className="w-44"
        label={fromLabel}
        placeholder={fromLabel}
        clearLabel={t.calendarsUi.clearDate}
        locale={locale}
        value={from}
        onChange={onFrom}
      />
      <DatePicker
        className="w-44"
        label={toLabel}
        placeholder={toLabel}
        clearLabel={t.calendarsUi.clearDate}
        locale={locale}
        value={to}
        {...(from ? { min: from } : {})}
        onChange={onTo}
      />
    </span>
  );
}

/** A school as a card: who it is, its plan, its modules, and what to do. */
function SchoolCard({
  row,
  tone,
  planTone,
  t,
  locale,
  onChange,
  onAct,
  onStop,
  started,
  onView,
}: {
  row: TenantRow;
  tone: string;
  planTone: string | null;
  t: Strings;
  locale: string;
  onChange: (row: TenantRow) => void;
  onAct?: ((row: TenantRow) => void) | undefined;
  onStop?: ((row: TenantRow) => void) | undefined;
  started?: ReadonlySet<string> | undefined;
  onView?: ((id: string) => void) | undefined;
}) {
  const open = row.modules.length;
  const total = open + row.closedModules.length;
  const initials = row.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <article className="flex h-full flex-col gap-4 rounded-[20px] border border-border bg-card p-5 shadow-[0_18px_40px_-30px_rgba(15,23,42,0.55)] transition-shadow hover:shadow-[0_24px_48px_-28px_rgba(15,23,42,0.6)]">
      <header className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={cn('flex size-12 flex-none items-center justify-center rounded-2xl bg-gradient-to-br text-[17px] font-extrabold text-white', tone)}
        >
          {initials}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[17px] font-bold text-foreground">{row.name}</span>
          <span className="truncate text-meta text-muted-foreground">{row.slug}</span>
        </span>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {row.plan ? (
          <span
            className={cn('rounded-full bg-gradient-to-r px-3 py-1 text-meta font-bold text-white', planTone ?? PLAN_TONES[0])}
          >
            {row.plan.name}
          </span>
        ) : (
          <span className="rounded-full bg-[#FEF3C7] px-3 py-1 text-meta font-semibold text-[#92400E]" data-part="no-plan">
            {t.platformTenants.noPlan}
          </span>
        )}
        {row.scheduled ? (
          <Badge tone="pending">
            {t.platformTenants.scheduledAt(row.scheduled.plan.name, when(row.scheduled.effectiveFrom))}
          </Badge>
        ) : null}
        {/* How many campuses: a school is often more than one (owner, 2026-11-02). */}
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#CCFBF1] px-3 py-1 text-meta font-semibold text-[#0F766E]" data-part="campuses">
          <span aria-hidden="true" className="[&_svg]:size-3.5">
            <Icon name="campus" />
          </span>
          {t.platformTenants.campusesCount(row.campuses)}
          {row.closedCampuses > 0 ? <span className="font-normal opacity-75">, {t.platformTenants.closedCampuses(row.closedCampuses)}</span> : null}
        </span>
      </div>

      <dl className="m-0 grid grid-cols-2 gap-3 rounded-2xl bg-[#F6F8FC] p-3 text-meta">
        <span className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t.platformTenants.colJoined}</dt>
          <dd className="m-0 font-semibold tabular-nums text-foreground" data-part="joined">
            {day(row.createdAt, locale)}
          </dd>
        </span>
        <span className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t.platformTenants.colPlan}</dt>
          <dd className="m-0 font-semibold tabular-nums text-foreground">
            {row.planSince ? t.platformTenants.since(day(row.planSince, locale)) : t.platformTenants.planFilterNone}
          </dd>
        </span>
      </dl>

      <div className="flex flex-col gap-1.5">
        <span className="flex items-center justify-between text-meta">
          <span className="font-semibold text-muted-foreground">{t.platformTenants.modulesMeter}</span>
          <span className="tabular-nums text-foreground" data-part="module-counts">
            {t.platformTenants.modulesOpen(open, row.closedModules.length)}
          </span>
        </span>
        <span className="h-2 overflow-hidden rounded-full bg-[#E2E8F0]" aria-hidden="true">
          <span
            className="block h-full rounded-full bg-gradient-to-r from-[#22C55E] to-[#15803D]"
            style={{ width: `${total === 0 ? 0 : (open / total) * 100}%` }}
          />
        </span>
        <ClosedModules keys={row.closedModules} t={t} />
      </div>

      <span className="mt-auto flex flex-wrap gap-2 border-t border-dashed border-border pt-4">
        {onView ? (
          <Button size="sm" variant="secondary" data-part="view-school" onClick={() => onView(row.id)}>
            {t.platformSchool.view}
          </Button>
        ) : null}
        <Button size="sm" data-part="change-plan" onClick={() => onChange(row)}>
          {t.platformTenants.changePlan}
        </Button>
        {onAct ? (
          <Button variant="secondary" size="sm" data-part="act-as" onClick={() => onAct(row)}>
            {t.actingAs.act}
          </Button>
        ) : null}
        {onStop && started?.has(row.id) ? (
          <Button variant="secondary" size="sm" data-part="stop-acting" onClick={() => onStop(row)}>
            {t.actingAs.stop}
          </Button>
        ) : null}
      </span>
    </article>
  );
}

/** Cards or a table: the same rows either way. */
function ViewSwitch({
  view,
  onView,
  t,
  part,
}: {
  view: 'grid' | 'table';
  onView: (view: 'grid' | 'table') => void;
  t: Strings;
  part: string;
}) {
  return (
    <span className="flex rounded-full border border-border bg-card p-0.5" role="group" data-part={part}>
      {(['grid', 'table'] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          data-view={v}
          className={cn(
            'rounded-full px-3 py-1 text-meta font-semibold',
            view === v ? 'bg-[#0A66FF] text-white' : 'text-muted-foreground hover:text-foreground',
          )}
          onClick={() => onView(v)}
        >
          {v === 'grid' ? t.platformTenants.viewCards : t.platformTenants.viewTable}
        </button>
      ))}
    </span>
  );
}

function Tenants({
  rows,
  plans,
  t,
  onChange,
  onAct,
  onStop,
  started,
  onAdd,
  onView,
}: {
  rows: TenantRow[];
  plans: Plan[];
  t: Strings;
  onChange: (row: TenantRow) => void;
  onAct?: (row: TenantRow) => void;
  onStop?: (row: TenantRow) => void;
  started?: ReadonlySet<string>;
  onAdd?: (() => void) | undefined;
  onView?: ((id: string) => void) | undefined;
}) {
  const locale = useLanguage()?.locale ?? 'en';
  const [view, setView] = useState<'grid' | 'table'>('grid');
  const [query, setQuery] = useState('');
  // 'all', 'none' (no plan on file), or a plan's id.
  const [planFilter, setPlanFilter] = useState('all');
  // Joined between two days, either end open.
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const q = query.trim().toLowerCase();
  const matching = rows.filter(
    (row) =>
      (q === '' || row.name.toLowerCase().includes(q) || (row.plan?.name.toLowerCase().includes(q) ?? false)) &&
      (planFilter === 'all' || (planFilter === 'none' ? row.plan === null : row.plan?.id === planFilter)) &&
      inRange(row.createdAt, from, to),
  );
  const { shown, pager, reset } = usePaged(matching);
  const ordered = [...plans].sort((a, b) => listPrice(a) - listPrice(b));
  const planTone = (row: TenantRow): string | null => {
    const at = row.plan ? ordered.findIndex((p) => p.id === row.plan?.id) : -1;
    return at < 0 ? null : (PLAN_TONES[at % PLAN_TONES.length] ?? null);
  };
  // A colour per school from its name, so a school keeps its colour across pages.
  const schoolTone = (row: TenantRow): string => {
    let hash = 0;
    for (const ch of row.id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return PLAN_TONES[hash % PLAN_TONES.length] ?? PLAN_TONES[0]!;
  };

  const columns = useMemo<Column<TenantRow>[]>(
    () => [
      {
        id: 'school',
        header: t.platformTenants.colSchool,
        cell: ({ row }) => <span className="font-semibold text-foreground">{row.original.name}</span>,
      },
      {
        id: 'joined',
        header: t.platformTenants.colJoined,
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums" data-part="joined">
            {day(row.original.createdAt, locale)}
          </span>
        ),
      },
      {
        id: 'campuses',
        header: t.platformTenants.colCampuses,
        cell: ({ row }) => (
          <span className="tabular-nums" data-part="campuses">
            {t.platformTenants.campusesCount(row.original.campuses)}
          </span>
        ),
      },
      {
        id: 'plan',
        header: t.platformTenants.colPlan,
        cell: ({ row }) =>
          row.original.plan ? (
            <span className="flex flex-col">
              <span>{row.original.plan.name}</span>
              {row.original.planSince ? (
                <span className="text-meta text-muted-foreground">
                  {t.platformTenants.since(day(row.original.planSince, locale))}
                </span>
              ) : null}
            </span>
          ) : (
            <span className="text-muted-foreground" data-part="no-plan">
              {t.platformTenants.noPlan}
            </span>
          ),
      },
      {
        id: 'modules',
        header: t.platformTenants.colModules,
        cell: ({ row }) => (
          <span className="flex flex-col gap-1">
            <span className="tabular-nums" data-part="module-counts">
              {t.platformTenants.modulesOpen(row.original.modules.length, row.original.closedModules.length)}
            </span>
            <ClosedModules keys={row.original.closedModules} t={t} />
          </span>
        ),
      },
      {
        id: 'scheduled',
        header: t.platformTenants.colScheduled,
        cell: ({ row }) =>
          row.original.scheduled ? (
            <Badge tone="pending">
              {t.platformTenants.scheduledAt(row.original.scheduled.plan.name, when(row.original.scheduled.effectiveFrom))}
            </Badge>
          ) : null,
      },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) => (
          <span className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" size="sm" data-part="change-plan" onClick={() => onChange(row.original)}>
              {t.platformTenants.changePlan}
            </Button>
            {onAct ? (
              <Button variant="secondary" size="sm" data-part="act-as" onClick={() => onAct(row.original)}>
                {t.actingAs.act}
              </Button>
            ) : null}
            {onStop && started?.has(row.original.id) ? (
              <Button variant="secondary" size="sm" data-part="stop-acting" onClick={() => onStop(row.original)}>
                {t.actingAs.stop}
              </Button>
            ) : null}
          </span>
        ),
      },
    ],
    [t, locale, onChange, onAct, onStop, started],
  );

  const filtered = q !== '' || planFilter !== 'all' || from !== '' || to !== '';
  return (
    <section className="flex flex-col gap-4" data-part="tenants">
      <div
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-2.5 shadow-[0_8px_24px_-20px_rgba(15,23,42,0.5)]"
        data-part="tenants-toolbar"
      >
        <SearchBox
          value={query}
          label={t.platformTenants.searchSchools}
          onChange={(v) => {
            setQuery(v);
            reset();
          }}
        />
        <Select
          className="w-48"
          label={t.platformTenants.planFilterLabel}
          value={planFilter}
          onChange={(v) => {
            setPlanFilter(v);
            reset();
          }}
          options={[
            { value: 'all', label: t.platformTenants.planFilterAll },
            { value: 'none', label: t.platformTenants.planFilterNone },
            ...plans.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
        <DateRange
          from={from}
          to={to}
          onFrom={(d) => {
            setFrom(d);
            reset();
          }}
          onTo={(d) => {
            setTo(d);
            reset();
          }}
          fromLabel={t.platformTenants.joinedFrom}
          toLabel={t.platformTenants.joinedTo}
          t={t}
          locale={locale}
        />
        {filtered ? (
          <Button
            variant="ghost"
            size="sm"
            data-part="clear-filters"
            onClick={() => {
              setQuery('');
              setPlanFilter('all');
              setFrom('');
              setTo('');
              reset();
            }}
          >
            {t.platformTenants.clearFilters}
          </Button>
        ) : null}
        <span className="ml-auto flex items-center gap-2">
          <ViewSwitch view={view} onView={setView} t={t} part="schools-view" />
          {onAdd ? (
            <Button size="sm" data-part="add-school" onClick={onAdd}>
              {t.platformSchool.add}
            </Button>
          ) : null}
        </span>
      </div>
      {matching.length === 0 ? (
        <p className="m-0 rounded-card border border-dashed border-border p-6 text-center text-muted-foreground" data-part="no-match">
          {t.platformTenants.noMatch}
        </p>
      ) : (
        <DataTable
          label={t.platformTenants.tenantsTitle}
          columns={columns}
          data={shown}
          pager={pager}
          view={view}
          cardMin="320px"
          card={(row) => (
            <SchoolCard
              row={row}
              tone={schoolTone(row)}
              planTone={planTone(row)}
              t={t}
              locale={locale}
              onChange={onChange}
              onAct={onAct}
              onStop={onStop}
              started={started}
              onView={onView}
            />
          )}
          rowData={(row) => ({ 'data-tenant': row.id })}
        />
      )}
    </section>
  );
}

export interface ActAsDraft {
  login: string;
  reason: string;
  /** Thirty by default; sixty is the API's hard box. */
  minutes: number;
}

export const ACT_AS_MINUTES = [15, 30, 45, 60] as const;

/** The draft as the API's body, or the first thing wrong with it. */
export function actAsFromDraft(
  draft: ActAsDraft,
): { body: StartActingAs } | { problem: keyof Strings['actingAs']['problems'] } {
  const login = draft.login.trim();
  if (login.length < 3) return { problem: 'login' };
  const reason = draft.reason.trim();
  if (reason.length < 8) return { problem: 'reason' };
  return { body: { login, reason, minutes: Math.min(Math.max(draft.minutes, 5), 60) } };
}

/** What a refused start or stop says, by the API's status and code. */
export function actingRefusal(t: Strings, error: unknown): string {
  const r = t.actingAs.refused;
  if (!(error instanceof ImpersonationError)) return r.failed;
  if (error.status === 0) return r.offline;
  if (error.code === 'school_refuses') return r.schoolRefuses;
  if (error.code === 'platform_user') return r.platformUser;
  if (error.status === 403) return r.mayNot;
  if (error.status === 404) return r.notFound;
  if (error.status === 409) return r.conflict;
  if (error.status === 422) return r.noRole;
  if (error.status === 400) return t.actingAs.problems.reason;
  return r.failed;
}

function ActAsForm({
  school,
  source,
  t,
  onCancel,
  onStarted,
}: {
  school: TenantRow;
  source: ImpersonationSource;
  t: Strings;
  onCancel: () => void;
  onStarted: (session: ActingAsSession) => void;
}) {
  const [draft, setDraft] = useState<ActAsDraft>({ login: '', reason: '', minutes: 30 });
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const submit = async () => {
    const made = actAsFromDraft(draft);
    if ('problem' in made) {
      setRefused(t.actingAs.problems[made.problem]);
      return;
    }
    if (isOffline()) {
      setRefused(t.actingAs.refused.offline);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      onStarted(await source.start(school.id, made.body));
    } catch (error) {
      setRefused(actingRefusal(t, error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card pad="default" className="flex flex-col gap-3" data-form="act-as" data-school={school.id}>
      <CardTitle>{t.actingAs.formTitle(school.name)}</CardTitle>
      <p className="m-0 text-meta text-muted-foreground">{t.actingAs.lead}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t.actingAs.loginLabel} hint={t.actingAs.loginHint}>
          <Input
            value={draft.login}
            maxLength={254}
            autoComplete="off"
            data-field="login"
            onChange={(e) => setDraft((d) => ({ ...d, login: e.target.value }))}
          />
        </Field>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="act-as-minutes">{t.actingAs.minutesLabel}</Label>
          <Select
            label={t.actingAs.minutesLabel}
            value={String(draft.minutes)}
            onChange={(v) => setDraft((d) => ({ ...d, minutes: Number(v) }))}
            options={ACT_AS_MINUTES.map((n) => ({ value: String(n), label: t.actingAs.minutes(n) }))}
          />
        </div>
      </div>
      <Field label={t.actingAs.reasonLabel}>
        <Textarea
          rows={2}
          maxLength={500}
          value={draft.reason}
          data-field="reason"
          onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))}
        />
      </Field>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" size="sm" disabled={busy} data-part="cancel" onClick={onCancel}>
          {t.actingAs.cancel}
        </Button>
        <Button size="sm" disabled={busy} data-part="start-acting" onClick={() => void submit()}>
          {busy ? t.actingAs.working : t.actingAs.start(school.name)}
        </Button>
      </span>
    </Card>
  );
}

export interface AssignDraft {
  planId: string;
  /** A `datetime-local` value, or empty for now. */
  effectiveFrom: string;
  reason: string;
}

/** The draft as the API's body, or the first thing wrong with it. */
export function assignFromDraft(
  draft: AssignDraft,
  now: number = Date.now(),
): { body: AssignPlan } | { problem: keyof Strings['platformTenants']['problems'] } {
  if (!draft.planId) return { problem: 'plan' };
  let effectiveFrom: string | undefined;
  if (draft.effectiveFrom) {
    const from = new Date(draft.effectiveFrom);
    if (Number.isNaN(from.getTime()) || from.getTime() < now - 60_000) return { problem: 'start' };
    effectiveFrom = from.toISOString();
  }
  const reason = draft.reason.trim();
  if (reason.length < 3) return { problem: 'reason' };
  return { body: { planId: draft.planId, reason, ...(effectiveFrom ? { effectiveFrom } : {}) } };
}

function AssignForm({
  school,
  plans,
  source,
  t,
  onDone,
  onCancel,
}: {
  school: TenantRow;
  plans: Plan[];
  source: PlansSource;
  t: Strings;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<AssignDraft>({ planId: '', effectiveFrom: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [needsAck, setNeedsAck] = useState<readonly string[]>([]);
  const set = (key: keyof AssignDraft) => (e: { target: { value: string } }) => {
    setDraft((d) => ({ ...d, [key]: e.target.value }));
    setNeedsAck([]);
  };
  const choices = plans.filter((p) => p.state === 'active');

  const submit = async (acknowledge: readonly string[]) => {
    const made = assignFromDraft(draft);
    if ('problem' in made) {
      setRefused(t.platformTenants.problems[made.problem]);
      return;
    }
    if (isOffline()) {
      setRefused(t.platformTenants.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      await source.assign(school.id, acknowledge.length ? { ...made.body, acknowledgeClosedModules: [...acknowledge] } : made.body);
      onDone(t.platformTenants.assigned);
    } catch (error) {
      if (error instanceof PlansError && error.status === 409 && error.code === 'closes_modules_with_data') {
        setNeedsAck(error.modules);
        setRefused(t.platformTenants.closesData(error.modules.join(', ')));
      } else if (error instanceof PlansError && error.status === 409) setRefused(t.platformTenants.already);
      else if (error instanceof PlansError && error.status === 0) setRefused(t.platformTenants.offlineAction);
      else if (error instanceof PlansError && error.status === 403) setRefused(t.platformTenants.mayNotWrite);
      else if (error instanceof PlansError && (error.status === 422 || error.status === 400)) {
        setRefused(error.said || t.platformTenants.actFailed);
      } else setRefused(t.platformTenants.actFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card pad="default" className="flex flex-col gap-3" data-form="assign" data-school={school.id}>
      <CardTitle>{t.platformTenants.assignTitle(school.name)}</CardTitle>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="assign-plan">{t.platformTenants.planLabel}</Label>
          <Select
            label={t.platformTenants.planLabel}
            value={draft.planId}
            onChange={(v) => set('planId')({ target: { value: v } })}
            placeholder={t.platformTenants.planPick}
            options={choices.map((p) => ({ value: p.id, label: `${p.name}, ${planPrice(p, t)}` }))}
          />
        </div>
        <Field label={t.platformTenants.fromLabel} hint={t.platformTenants.fromHint}>
          <DateTimeInput value={draft.effectiveFrom} data-field="from" onChange={(v) => set('effectiveFrom')({ target: { value: v } })} />
        </Field>
      </div>
      <Field label={t.platformTenants.reasonLabel}>
        <Textarea rows={2} maxLength={500} value={draft.reason} data-field="reason" onChange={set('reason')} />
      </Field>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" size="sm" disabled={busy} data-part="cancel" onClick={onCancel}>
          {t.platformTenants.cancel}
        </Button>
        {needsAck.length > 0 ? (
          <Button size="sm" disabled={busy} data-part="confirm-close" onClick={() => void submit(needsAck)}>
            {busy ? t.platformTenants.working : t.platformTenants.confirmClose}
          </Button>
        ) : (
          <Button size="sm" disabled={busy} data-part="assign" onClick={() => void submit([])}>
            {busy ? t.platformTenants.working : t.platformTenants.assign}
          </Button>
        )}
      </span>
    </Card>
  );
}

/** A plan's price on its own basis, for putting plans in order. */
const listPrice = (p: Plan): number => (p.priceBasis === 'per_student_year' ? p.perStudentYearPaise : p.monthlyPaise);

/** Each plan's colour on its card, in the order the plans are listed. */
const PLAN_TONES = [
  'from-[#2563EB] via-[#1D4ED8] to-[#1E3A8A]',
  'from-[#9333EA] via-[#7E22CE] to-[#4C1D95]',
  'from-[#F59E0B] via-[#EA580C] to-[#9A3412]',
  'from-[#10B981] via-[#059669] to-[#065F46]',
  'from-[#F43F5E] via-[#E11D48] to-[#881337]',
  'from-[#06B6D4] via-[#0891B2] to-[#155E75]',
];

/**
 * One plan as a pricing card: a coloured band with the name and the price,
 * then what it holds - schools on it, modules, the cap - the modules it
 * opens, ticked, and when it was made and last changed.
 */
function PlanCard({ plan, tone, t, locale }: { plan: Plan; tone: string; t: Strings; locale: string }) {
  const perStudent = plan.priceBasis === 'per_student_year';
  const shown = plan.modules.slice(0, 6);
  const stat = (value: string | number, label: string) => (
    <span className="flex flex-1 flex-col items-center gap-0.5 px-2">
      <span className="text-[20px] font-extrabold leading-none tabular-nums text-foreground">{value}</span>
      <span className="text-meta text-muted-foreground">{label}</span>
    </span>
  );
  return (
    <article
      className={cn(
        'flex h-full flex-col overflow-hidden rounded-[20px] border border-border bg-card',
        'shadow-[0_18px_40px_-28px_rgba(15,23,42,0.55)] transition-shadow hover:shadow-[0_24px_48px_-26px_rgba(15,23,42,0.6)]',
        plan.state === 'retired' && 'opacity-70',
      )}
    >
      <header className={cn('relative flex flex-col gap-4 bg-gradient-to-br px-6 pb-6 pt-5 text-white', tone)}>
        {/* A soft ring of light in the corner, as on the sign-in page. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-12 size-40 rounded-full bg-white/10"
        />
        <span className="flex items-center gap-3 pr-20">
          <span
            aria-hidden="true"
            className="flex size-10 flex-none items-center justify-center rounded-xl bg-white/20 [&_svg]:size-5"
          >
            <Icon name="plans" />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="flex items-center gap-2 text-[18px] font-bold leading-tight">
              {plan.name}
              {plan.state === 'retired' ? <Badge tone="skipped">{t.platformTenants.retired}</Badge> : null}
            </span>
            <span className="text-meta text-white/75">{plan.key}</span>
          </span>
        </span>
        <span className="flex items-end gap-2" data-part="plan-price">
          <span className="text-[38px] font-extrabold leading-none tabular-nums">
            {rupees(perStudent ? plan.perStudentYearPaise : plan.monthlyPaise)}
          </span>
          <span className="pb-1 text-body text-white/80">
            {perStudent ? t.platformTenants.perStudentYearUnit : t.platformTenants.perMonthUnit}
          </span>
        </span>
      </header>

      <div className="flex flex-1 flex-col gap-5 px-6 py-5">
        <div className="flex divide-x divide-border rounded-2xl bg-[#F6F8FC] py-3">
          {stat(plan.schools, t.platformTenants.colSchools)}
          {stat(plan.modules.length, t.platformTenants.colModules)}
          {stat(plan.studentCap ?? '∞', t.platformTenants.capShort)}
        </div>

        <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-2.5 p-0" aria-label={t.platformTenants.colModules}>
          {shown.map((k) => (
            <li key={k} className="flex min-w-0 items-center gap-2 text-body text-foreground">
              <span
                aria-hidden="true"
                className="flex size-5 flex-none items-center justify-center rounded-full bg-[#DCFCE7] text-[#15803D]"
              >
                <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m5 12 5 5 9-10" />
                </svg>
              </span>
              <span className="truncate">{t.planModules.items[k]?.name ?? k}</span>
            </li>
          ))}
        </ul>
        {plan.modules.length > shown.length ? (
          <span className="-mt-2 text-meta font-semibold text-[#0A66FF]">
            {t.platformTenants.moreModules(plan.modules.length - shown.length)}
          </span>
        ) : null}
        {plan.studentCap === null ? (
          <span className="sr-only">{t.platformTenants.uncapped}</span>
        ) : null}

        <dl className="m-0 mt-auto flex gap-6 border-t border-dashed border-border pt-4 text-meta">
          <span className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t.platformTenants.colCreated}</dt>
            <dd className="m-0 font-semibold tabular-nums text-foreground" data-part="plan-created">
              {day(plan.createdAt, locale)}
            </dd>
          </span>
          <span className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t.platformTenants.colUpdated}</dt>
            <dd className="m-0 font-semibold tabular-nums text-foreground" data-part="plan-updated">
              {day(plan.updatedAt, locale)}
            </dd>
          </span>
        </dl>
      </div>
    </article>
  );
}

function Plans({
  plans,
  t,
  onEdit,
  onNew,
}: {
  plans: Plan[];
  t: Strings;
  onEdit: (plan: Plan) => void;
  onNew: () => void;
}) {
  const locale = useLanguage()?.locale ?? 'en';
  const [view, setView] = useState<'grid' | 'table'>('grid');
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const q = query.trim().toLowerCase();
  // Cheapest first, as a price list reads.
  const ordered = [...plans].sort((a, b) => listPrice(a) - listPrice(b));
  const matching = ordered.filter(
    (p) => (q === '' || p.name.toLowerCase().includes(q) || p.key.includes(q)) && inRange(p.createdAt, from, to),
  );
  const { shown, pager, reset } = usePaged(matching);
  const tone = (plan: Plan) => PLAN_TONES[Math.max(0, ordered.indexOf(plan)) % PLAN_TONES.length] ?? PLAN_TONES[0]!;

  const edit = (plan: Plan) => (
    <Button variant="secondary" size="sm" data-part="edit-plan" onClick={() => onEdit(plan)}>
      {t.platformTenants.editPlan}
    </Button>
  );
  const editOnCard = (plan: Plan) => (
    <button
      type="button"
      data-part="edit-plan"
      className="mr-2 mt-2 rounded-full bg-white/20 px-4 py-1.5 text-meta font-semibold text-white backdrop-blur hover:bg-white/30"
      onClick={() => onEdit(plan)}
    >
      {t.platformTenants.editPlan}
    </button>
  );

  const columns = useMemo<Column<Plan>[]>(
    () => [
      {
        id: 'name',
        header: t.platformTenants.colName,
        cell: ({ row }) => (
          <span className="font-semibold text-foreground">
            {row.original.name}{' '}
            {row.original.state === 'retired' ? <Badge tone="skipped">{t.platformTenants.retired}</Badge> : null}
          </span>
        ),
      },
      { id: 'key', header: t.platformTenants.colKey, cell: ({ row }) => row.original.key },
      {
        id: 'price',
        header: t.platformTenants.colPrice,
        cell: ({ row }) => <span className="tabular-nums">{planPrice(row.original, t)}</span>,
      },
      {
        id: 'cap',
        header: t.platformTenants.colCap,
        cell: ({ row }) => <span className="tabular-nums">{row.original.studentCap ?? t.platformTenants.uncapped}</span>,
      },
      {
        id: 'modules',
        header: t.platformTenants.colModules,
        cell: ({ row }) => <span className="tabular-nums">{row.original.modules.length}</span>,
      },
      {
        id: 'schools',
        header: t.platformTenants.colSchools,
        cell: ({ row }) => <span className="tabular-nums">{row.original.schools}</span>,
      },
      {
        id: 'created',
        header: t.platformTenants.colCreated,
        cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{day(row.original.createdAt, locale)}</span>,
      },
      {
        id: 'updated',
        header: t.platformTenants.colUpdated,
        cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{day(row.original.updatedAt, locale)}</span>,
      },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) => <span className="flex justify-end">{edit(row.original)}</span>,
      },
    ],
    [t, locale, onEdit],
  );

  const filtered = q !== '' || from !== '' || to !== '';
  return (
    <section className="flex flex-col gap-4" data-part="plans">
      <div
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-2.5 shadow-[0_8px_24px_-20px_rgba(15,23,42,0.5)]"
        data-part="plans-toolbar"
      >
        <SearchBox
          value={query}
          label={t.platformTenants.searchPlans}
          onChange={(v) => {
            setQuery(v);
            reset();
          }}
        />
        <DateRange
          from={from}
          to={to}
          onFrom={(d) => {
            setFrom(d);
            reset();
          }}
          onTo={(d) => {
            setTo(d);
            reset();
          }}
          fromLabel={t.platformTenants.createdFrom}
          toLabel={t.platformTenants.createdTo}
          t={t}
          locale={locale}
        />
        {filtered ? (
          <Button
            variant="ghost"
            size="sm"
            data-part="clear-filters"
            onClick={() => {
              setQuery('');
              setFrom('');
              setTo('');
              reset();
            }}
          >
            {t.platformTenants.clearFilters}
          </Button>
        ) : null}
        <span className="ml-auto flex items-center gap-2">
          <ViewSwitch view={view} onView={setView} t={t} part="plans-view" />
          <Button size="sm" data-part="new-plan" onClick={onNew}>
            {t.platformTenants.newPlan}
          </Button>
        </span>
      </div>
      {matching.length === 0 ? (
        <p className="m-0 rounded-card border border-dashed border-border p-6 text-center text-muted-foreground" data-part="no-match">
          {t.platformTenants.noMatch}
        </p>
      ) : (
        <DataTable
          label={t.platformTenants.plansTitle}
          columns={columns}
          data={shown}
          pager={pager}
          view={view}
          cardMin="340px"
          card={(plan) => <PlanCard plan={plan} tone={tone(plan)} t={t} locale={locale} />}
          cardAction={editOnCard}
          rowData={(plan) => ({ 'data-plan': plan.id })}
        />
      )}
    </section>
  );
}

/** A plan's price as a person reads it: per student per year, or per month. */
export function planPrice(
  plan: { priceBasis?: string; perStudentYearPaise?: number; monthlyPaise: number },
  t: Strings,
): string {
  return plan.priceBasis === 'per_student_year'
    ? t.platformTenants.perStudentYear(rupees(plan.perStudentYearPaise ?? 0))
    : t.platformTenants.perMonth(rupees(plan.monthlyPaise));
}

export interface PlanDraft {
  key: string;
  name: string;
  /** How the plan is priced (owner, 2026-11-01: per student per year). */
  basis: 'per_school_month' | 'per_student_year';
  /** Rupees, as typed: per month, or per student per year. */
  price: string;
  cap: string;
  modules: string[];
  retired: boolean;
}

const KEY_SHAPE = /^[a-z][a-z0-9_]{1,31}$/;

/**
 * The package the picked modules belong to (ADR-0033), by the rule the API's
 * migration converted plans with: a product when any of its own modules is
 * picked (not counting the ones every product brings), the first product -
 * the School ERP, which owns those - when only they are, and each optional
 * module any of whose keys is picked. Until the form picks products itself
 * (S4-PLT-60).
 */
export function packageFromModules(
  modules: readonly string[],
  catalogue: PlanCatalogue,
): { products: string[]; optionalModules: string[] } {
  let products = catalogue.products
    .filter((p) => p.modules.some((m) => !catalogue.shared.includes(m) && modules.includes(m)))
    .map((p) => p.key);
  const owner = catalogue.products.find((p) => p.modules.some((m) => catalogue.shared.includes(m)));
  if (products.length === 0 && owner && modules.some((m) => catalogue.shared.includes(m))) products = [owner.key];
  const optionalModules = catalogue.products
    .filter((p) => products.includes(p.key))
    .flatMap((p) => p.optionalModules)
    .filter((m) => m.permissionKeys.some((k) => modules.includes(k)))
    .map((m) => m.key);
  return { products, optionalModules };
}

const sameModules = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((m) => b.includes(m));

/**
 * The draft as the API's body, or the first thing wrong with it. Editing, the
 * package is sent only when the picked modules changed, so a price edit on a
 * plan schools are on is not refused as a package change.
 */
export function planFromDraft(
  draft: PlanDraft,
  editing: boolean,
  catalogue: PlanCatalogue = NO_CATALOGUE,
  original: readonly string[] = [],
): { body: CreatePlan | UpdatePlan } | { problem: keyof Strings['platformTenants']['problems'] } {
  if (!editing && !KEY_SHAPE.test(draft.key)) return { problem: 'key' };
  const name = draft.name.trim();
  if (!name) return { problem: 'name' };
  const rupeesTyped = Number(draft.price);
  if (draft.price.trim() === '' || !Number.isFinite(rupeesTyped) || rupeesTyped < 0) return { problem: 'price' };
  const paise = Math.round(rupeesTyped * 100);
  const price =
    draft.basis === 'per_student_year'
      ? { priceBasis: 'per_student_year' as const, perStudentYearPaise: paise, monthlyPaise: 0 }
      : { priceBasis: 'per_school_month' as const, perStudentYearPaise: 0, monthlyPaise: paise };
  let studentCap: number | null = null;
  if (draft.cap.trim() !== '') {
    studentCap = Number(draft.cap);
    if (!Number.isInteger(studentCap) || studentCap < 1) return { problem: 'cap' };
  }
  const pkg = packageFromModules(draft.modules, catalogue);
  if (editing) {
    const state = draft.retired ? ('retired' as const) : ('active' as const);
    return { body: { name, ...price, studentCap, state, ...(sameModules(draft.modules, original) ? {} : pkg) } };
  }
  return { body: { key: draft.key, name, ...price, studentCap, ...pkg } };
}

function PlanForm({
  plan,
  modules,
  catalogue,
  source,
  t,
  onDone,
  onCancel,
}: {
  plan: Plan | null;
  modules: string[];
  catalogue: PlanCatalogue;
  source: PlansSource;
  t: Strings;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<PlanDraft>({
    key: plan?.key ?? '',
    name: plan?.name ?? '',
    basis: plan?.priceBasis === 'per_student_year' ? 'per_student_year' : plan ? 'per_school_month' : 'per_student_year',
    price: plan
      ? String((plan.priceBasis === 'per_student_year' ? plan.perStudentYearPaise : plan.monthlyPaise) / 100)
      : '',
    cap: plan?.studentCap ? String(plan.studentCap) : '',
    modules: plan ? [...plan.modules] : [],
    retired: plan?.state === 'retired',
  });
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const set = (key: 'key' | 'name' | 'price' | 'cap') => (e: { target: { value: string } }) => {
    setDraft((d) => ({ ...d, [key]: e.target.value }));
  };
  const toggle = (module: string) => {
    setDraft((d) => ({
      ...d,
      modules: d.modules.includes(module) ? d.modules.filter((m) => m !== module) : [...d.modules, module],
    }));
  };

  const submit = async () => {
    const made = planFromDraft(draft, plan !== null, catalogue, plan?.modules ?? []);
    if ('problem' in made) {
      setRefused(t.platformTenants.problems[made.problem]);
      return;
    }
    if (isOffline()) {
      setRefused(t.platformTenants.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      if (plan) {
        await source.updatePlan(plan.id, made.body as UpdatePlan);
      } else await source.createPlan(made.body as CreatePlan);
      onDone(t.platformTenants.saved);
    } catch (error) {
      // A package edit on a plan schools are on is refused (409, plan_in_use) with its reason.
      if (error instanceof PlansError && error.status === 0) setRefused(t.platformTenants.offlineAction);
      else if (error instanceof PlansError && error.status === 403) setRefused(t.platformTenants.mayNotWrite);
      else if (error instanceof PlansError && [400, 409, 422].includes(error.status)) {
        setRefused(error.said || t.platformTenants.actFailed);
      } else setRefused(t.platformTenants.actFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card pad="default" className="flex flex-col gap-3" data-form="plan">
      <CardTitle>{t.platformTenants.planFormTitle(plan !== null)}</CardTitle>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t.platformTenants.keyLabel} hint={t.platformTenants.keyHint}>
          <Input value={draft.key} disabled={plan !== null} maxLength={32} data-field="key" onChange={set('key')} />
        </Field>
        <Field label={t.platformTenants.nameLabel}>
          <Input value={draft.name} maxLength={80} data-field="name" onChange={set('name')} />
        </Field>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="plan-basis">{t.platformTenants.basisLabel}</Label>
          <Select
            label={t.platformTenants.basisLabel}
            value={draft.basis}
            onChange={(v) => setDraft((d) => ({ ...d, basis: v as PlanDraft['basis'] }))}
            options={[
              { value: 'per_student_year', label: t.platformTenants.basisPerStudent },
              { value: 'per_school_month', label: t.platformTenants.basisPerSchool },
            ]}
          />
        </div>
        <Field
          label={draft.basis === 'per_student_year' ? t.platformTenants.pricePerStudentLabel : t.platformTenants.priceLabel}
        >
          <Input inputMode="decimal" value={draft.price} data-field="price" onChange={set('price')} />
        </Field>
        <Field label={t.platformTenants.capLabel} hint={t.platformTenants.capHint}>
          <Input inputMode="numeric" value={draft.cap} data-field="cap" onChange={set('cap')} />
        </Field>
      </div>
      <ModulePicker
        available={modules}
        selected={draft.modules}
        onChange={(next) => setDraft((d) => ({ ...d, modules: next }))}
        t={t}
      />
      {plan ? (
        <label className="flex items-center gap-1.5 text-body">
          <input
            type="checkbox"
            checked={draft.retired}
            data-field="retired"
            onChange={() => setDraft((d) => ({ ...d, retired: !d.retired }))}
          />
          {t.platformTenants.retireLabel}
        </label>
      ) : null}
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" size="sm" disabled={busy} data-part="cancel" onClick={onCancel}>
          {t.platformTenants.cancel}
        </Button>
        <Button size="sm" disabled={busy} data-part="save-plan" onClick={() => void submit()}>
          {busy ? t.platformTenants.working : t.platformTenants.save}
        </Button>
      </span>
    </Card>
  );
}

/** All five states, from what the load produced. */
export function tenantsStatus({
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
    return { kind: 'noPermission', module: t.platformTenants.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.platformTenants.offline : t.platformTenants.failed,
      wrote: 'nothing',
      traceId: `platform-tenants-${failure}`,
      onRetry,
    };
  }
  if (loaded === null) return { kind: 'loading' };
  if (loaded.overview.items.length === 0 && loaded.plans.length === 0) {
    return { kind: 'empty', what: t.platformTenants.emptyWhat, action: t.platformTenants.emptyAction };
  }
  return { kind: 'ready' };
}

/** A module's name as the plan form shows it; the key, made readable, for one no string names yet. */
export function moduleName(t: Strings, key: string): string {
  const named = t.planModules.items[key]?.name;
  if (named) return named;
  const words = key.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The modules a school's plan leaves closed, by name, as chips: the first few
 * and a count of the rest, with every name in the tooltip. The keys were
 * printed as a comma list before, which is the API's vocabulary and not a
 * reader's (owner, 2026-11-12).
 */
const CLOSED_SHOWN = 4;

function ClosedModules({ keys, t }: { keys: readonly string[]; t: Strings }) {
  if (keys.length === 0) return null;
  const names = keys.map((key) => moduleName(t, key)).sort((a, b) => a.localeCompare(b));
  const rest = names.length - CLOSED_SHOWN;
  return (
    <span className="flex flex-wrap gap-1.5" data-part="closed-modules" title={names.join(', ')}>
      {names.slice(0, CLOSED_SHOWN).map((name) => (
        <span key={name} className="rounded-full border border-border bg-muted px-2 py-0.5 text-[12px] font-medium text-muted-foreground">
          {name}
        </span>
      ))}
      {rest > 0 ? (
        <span className="rounded-full px-1 py-0.5 text-[12px] font-semibold text-muted-foreground" data-part="closed-more">
          {t.platformTenants.closedMore(rest)}
        </span>
      ) : null}
    </span>
  );
}
