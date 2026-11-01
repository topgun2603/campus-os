import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle, Field, Input, Label, Select, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableWrapper, Textarea } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { PlansError } from './plans.source.js';
import type { AssignPlan, CreatePlan, Plan, PlansSource, TenantOverview, TenantRow, UpdatePlan } from './plans.source.js';
import { ImpersonationError } from './impersonation.source.js';
import type { ActingAsSession, ImpersonationSource, StartActingAs } from './impersonation.source.js';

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
  source: PlansSource;
  /**
   * Acting as one user of a school (S4-PLT-03). Absent, the screen offers no
   * start or stop control - a test of plans alone, or a build without it.
   */
  acting?: ImpersonationSource;
  /** Hands the console the token as that user; the routes switch into the school. */
  onActing?: (session: ActingAsSession) => void;
}

interface Loaded {
  overview: TenantOverview;
  plans: Plan[];
  modules: string[];
}

export function PlatformTenantsScreen({ source, acting, onActing }: PlatformTenantsScreenProps) {
  const t = useStrings();
  const { user } = useTenant();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<TenantRow | null>(null);
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  const [actingFor, setActingFor] = useState<TenantRow | null>(null);
  // Schools this console started a session in, so the row can offer to stop it.
  const [started, setStarted] = useState<ReadonlySet<string>>(new Set());
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setLoaded(null);
    Promise.all([source.tenants(), source.plans()])
      .then(([overview, list]) => {
        if (mine === token.current) setLoaded({ overview, plans: list.items, modules: list.modules });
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
    <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-screen="platform-tenants">
      <header className="flex flex-col gap-1">
        <h1 className="ais-type-page-title m-0">{t.platformTenants.title}</h1>
        <p className="ais-type-body m-0 text-muted-foreground">{t.platformTenants.lead}</p>
      </header>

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
            className="flex min-w-0 flex-col gap-[var(--ais-space-base)]"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <MrrCard mrr={loaded.overview.mrr} t={t} />
            <Tenants
              rows={loaded.overview.items}
              t={t}
              onChange={(row) => setAssigning(row)}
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
                    source={source}
                    t={t}
                    onDone={done}
                    onCancel={() => setEditing(null)}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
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

function MrrCard({ mrr, t }: { mrr: TenantOverview['mrr']; t: Strings }) {
  return (
    <Card pad="default" className="flex flex-col gap-1" data-part="mrr">
      <CardTitle>{t.platformTenants.mrrTitle}</CardTitle>
      <span className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <span className="flex flex-col">
          <span className="text-meta text-muted-foreground">{t.platformTenants.mrrNow}</span>
          <span className="ais-type-page-title tabular-nums" data-part="mrr-now">
            {rupees(mrr.currentPaise)}
          </span>
        </span>
        <span className="flex flex-col">
          <span className="text-meta text-muted-foreground">{t.platformTenants.mrrAfter}</span>
          <span className="text-body tabular-nums" data-part="mrr-after">
            {rupees(mrr.afterScheduledPaise)}
          </span>
        </span>
      </span>
      <span className="text-meta text-muted-foreground" data-part="mrr-counts">
        {t.platformTenants.mrrOnPlan(mrr.schoolsOnPlan)} · {t.platformTenants.mrrNoPlan(mrr.schoolsWithoutPlan)}
      </span>
      <span className="text-meta text-muted-foreground" data-part="mrr-basis">
        {mrr.basis}
      </span>
    </Card>
  );
}

function Tenants({
  rows,
  t,
  onChange,
  onAct,
  onStop,
  started,
}: {
  rows: TenantRow[];
  t: Strings;
  onChange: (row: TenantRow) => void;
  onAct?: (row: TenantRow) => void;
  onStop?: (row: TenantRow) => void;
  started?: ReadonlySet<string>;
}) {
  return (
    <section className="flex flex-col gap-2" data-part="tenants">
      <h2 className="ais-type-section-label m-0">{t.platformTenants.tenantsTitle}</h2>
      <TableWrapper>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.platformTenants.colSchool}</TableHead>
              <TableHead>{t.platformTenants.colPlan}</TableHead>
              <TableHead>{t.platformTenants.colModules}</TableHead>
              <TableHead>{t.platformTenants.colScheduled}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} data-tenant={row.id}>
                <TableCell>{row.name}</TableCell>
                <TableCell>
                  {row.plan ? (
                    <span className="flex flex-col">
                      <span>{row.plan.name}</span>
                      {row.planSince ? (
                        <span className="text-meta text-muted-foreground">{t.platformTenants.since(when(row.planSince))}</span>
                      ) : null}
                    </span>
                  ) : (
                    <span className="text-muted-foreground" data-part="no-plan">
                      {t.platformTenants.noPlan}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  <span className="flex flex-col gap-1">
                    <span className="tabular-nums" data-part="module-counts">
                      {t.platformTenants.modulesOpen(row.modules.length, row.closedModules.length)}
                    </span>
                    {row.closedModules.length > 0 ? (
                      <span className="text-meta text-muted-foreground" data-part="closed-modules">
                        {row.closedModules.join(', ')}
                      </span>
                    ) : null}
                  </span>
                </TableCell>
                <TableCell>
                  {row.scheduled ? (
                    <Badge tone="pending">
                      {t.platformTenants.scheduledAt(row.scheduled.plan.name, when(row.scheduled.effectiveFrom))}
                    </Badge>
                  ) : null}
                </TableCell>
                <TableCell>
                  <span className="flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" data-part="change-plan" onClick={() => onChange(row)}>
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
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableWrapper>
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
          <Input type="datetime-local" value={draft.effectiveFrom} data-field="from" onChange={set('effectiveFrom')} />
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
  return (
    <section className="flex flex-col gap-2" data-part="plans">
      <span className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="ais-type-section-label m-0">{t.platformTenants.plansTitle}</h2>
        <Button size="sm" data-part="new-plan" onClick={onNew}>
          {t.platformTenants.newPlan}
        </Button>
      </span>
      <TableWrapper>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.platformTenants.colName}</TableHead>
              <TableHead>{t.platformTenants.colKey}</TableHead>
              <TableHead>{t.platformTenants.colPrice}</TableHead>
              <TableHead>{t.platformTenants.colCap}</TableHead>
              <TableHead>{t.platformTenants.colModules}</TableHead>
              <TableHead>{t.platformTenants.colSchools}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {plans.map((plan) => (
              <TableRow key={plan.id} data-plan={plan.id}>
                <TableCell>
                  {plan.name} {plan.state === 'retired' ? <Badge tone="skipped">{t.platformTenants.retired}</Badge> : null}
                </TableCell>
                <TableCell>{plan.key}</TableCell>
                <TableCell className="tabular-nums">{planPrice(plan, t)}</TableCell>
                <TableCell className="tabular-nums">{plan.studentCap ?? t.platformTenants.uncapped}</TableCell>
                <TableCell className="tabular-nums">{plan.modules.length}</TableCell>
                <TableCell className="tabular-nums">{plan.schools}</TableCell>
                <TableCell>
                  <Button variant="secondary" size="sm" data-part="edit-plan" onClick={() => onEdit(plan)}>
                    {t.platformTenants.editPlan}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableWrapper>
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

/** The draft as the API's body, or the first thing wrong with it. */
export function planFromDraft(
  draft: PlanDraft,
  editing: boolean,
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
  if (editing) {
    return { body: { name, ...price, studentCap, modules: draft.modules, state: draft.retired ? 'retired' : 'active' } };
  }
  return { body: { key: draft.key, name, ...price, studentCap, modules: draft.modules } };
}

function PlanForm({
  plan,
  modules,
  source,
  t,
  onDone,
  onCancel,
}: {
  plan: Plan | null;
  modules: string[];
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
  const [needsAck, setNeedsAck] = useState<readonly string[]>([]);
  const set = (key: 'key' | 'name' | 'price' | 'cap') => (e: { target: { value: string } }) => {
    setDraft((d) => ({ ...d, [key]: e.target.value }));
    setNeedsAck([]);
  };
  const toggle = (module: string) => {
    setNeedsAck([]);
    setDraft((d) => ({
      ...d,
      modules: d.modules.includes(module) ? d.modules.filter((m) => m !== module) : [...d.modules, module],
    }));
  };

  const submit = async (acknowledge: readonly string[]) => {
    const made = planFromDraft(draft, plan !== null);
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
        await source.updatePlan(plan.id, {
          ...(made.body as UpdatePlan),
          ...(acknowledge.length ? { acknowledgeClosedModules: [...acknowledge] } : {}),
        });
      } else await source.createPlan(made.body as CreatePlan);
      onDone(t.platformTenants.saved);
    } catch (error) {
      if (error instanceof PlansError && error.status === 409 && error.code === 'closes_modules_with_data') {
        setNeedsAck(error.modules);
        setRefused(t.platformTenants.closesData(error.modules.join(', ')));
      } else if (error instanceof PlansError && error.status === 0) setRefused(t.platformTenants.offlineAction);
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
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" data-part="plan-modules">
        <legend className="ais-type-section-label p-0">{t.platformTenants.modulesLabel}</legend>
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          {modules.map((module) => (
            <label key={module} className="flex items-center gap-1.5 text-body">
              <input
                type="checkbox"
                checked={draft.modules.includes(module)}
                data-module={module}
                onChange={() => toggle(module)}
              />
              {module}
            </label>
          ))}
        </span>
      </fieldset>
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
        {needsAck.length > 0 ? (
          <Button size="sm" disabled={busy} data-part="confirm-close" onClick={() => void submit(needsAck)}>
            {busy ? t.platformTenants.working : t.platformTenants.confirmClose}
          </Button>
        ) : (
          <Button size="sm" disabled={busy} data-part="save-plan" onClick={() => void submit([])}>
            {busy ? t.platformTenants.working : t.platformTenants.save}
          </Button>
        )}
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
