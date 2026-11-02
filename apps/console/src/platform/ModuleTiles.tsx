import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Button, Card, CardTitle, DateTimeInput, Field, Screen, Skeleton, Textarea } from '../ui/index.js';
import type { ScreenStatus } from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { Icon } from '../shell/icons.js';
import { useTenant } from '../shell/tenant-context.js';
import { cn } from '../lib/cn.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { day, rupees } from './PlatformTenantsScreen.js';
import { PRODUCT_TONES } from './product-tones.js';
import type { ProductKey } from './products.source.js';
import { ModulesError } from './modules.source.js';
import type { PlatformModulesSource, PlugInModuleKey, SchoolModules, SchoolModuleState, SwitchModule } from './modules.source.js';

/**
 * A school's fourteen modules as tiles (S4-PLT-09, on S4-API-42; ADR-0029).
 *
 * Grouped by product, tinted like the product. A core module reads as
 * included; an optional one of a product the school holds is switched on or
 * off from a date with a reason, and the form shows the per-student price
 * before and after. A switch another module depends on comes back 409 with
 * the modules named, and the form says which, by name, before anything is
 * refused silently. Nothing is deleted by a switch.
 */
export const PRODUCT_ORDER: readonly ProductKey[] = ['school_erp', 'lms', 'transport', 'marketplace', 'careers'];

export const MODULE_ICONS: Record<PlugInModuleKey, Parameters<typeof Icon>[0]['name']> = {
  administrative: 'students',
  academics: 'academic',
  examinations: 'exams',
  accounts: 'fees',
  library: 'library',
  inventory: 'facilities',
  hostel: 'facilities',
  events: 'events',
  sports: 'calendar',
  communication: 'message',
  learning: 'learning',
  transport: 'transport',
  store: 'brands',
  careers: 'alumni',
};

type TileState = SchoolModuleState['state'] | 'coming';

const STATE_STYLE: Record<TileState, string> = {
  included: 'bg-[#DBEAFE] text-[#1E40AF]',
  on: 'bg-[#DCFCE7] text-[#166534]',
  off: 'bg-[#FEE2E2] text-[#991B1B]',
  not_held: 'bg-[#F1F5F9] text-[#475569]',
  coming: 'bg-[#FEF3C7] text-[#92400E]',
};

/** One tile, shared by the operator's view and the school's own. */
export function ModuleTile({
  moduleKey,
  product,
  state,
  t,
  children,
  detail,
}: {
  moduleKey: PlugInModuleKey;
  product: ProductKey;
  state: TileState;
  t: Strings;
  children?: React.ReactNode;
  detail?: React.ReactNode;
}) {
  const tone = PRODUCT_TONES[product];
  return (
    <article
      className={cn(
        'flex h-full flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-[0_14px_30px_-26px_rgba(15,23,42,0.6)]',
        (state === 'not_held' || state === 'off') && 'bg-[#FAFBFD]',
      )}
      data-tile={moduleKey}
      data-state={state}
    >
      <span className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={cn(
            'flex size-10 flex-none items-center justify-center rounded-xl bg-gradient-to-br text-white [&_svg]:size-5',
            tone.band,
            (state === 'not_held' || state === 'off') && 'opacity-45 grayscale-[35%]',
          )}
        >
          <Icon name={MODULE_ICONS[moduleKey]} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate text-body font-bold text-foreground">{t.moduleTiles.names[moduleKey]}</span>
          <span className={cn('w-fit rounded-full px-2.5 py-0.5 text-[11px] font-bold', STATE_STYLE[state])} data-part="tile-state">
            {t.moduleTiles.states[state]}
          </span>
        </span>
      </span>
      {detail ? <div className="flex flex-col gap-1 text-meta text-muted-foreground">{detail}</div> : null}
      {children ? <div className="mt-auto flex flex-wrap gap-2 pt-1">{children}</div> : null}
    </article>
  );
}

/** The tiles in product groups, each group headed in its product's colour. */
export function ProductGroups<T extends { key: PlugInModuleKey; product: ProductKey }>({
  items,
  t,
  render,
}: {
  items: readonly T[];
  t: Strings;
  render: (item: T) => React.ReactNode;
}) {
  const groups = PRODUCT_ORDER.map((product) => ({ product, group: items.filter((m) => m.product === product) })).filter(
    (g) => g.group.length > 0,
  );
  const section = ({ product, group }: { product: ProductKey; group: readonly T[] }, wide: boolean) => (
    <section key={product} className="flex flex-col gap-3" data-group={product}>
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className={cn('h-5 w-1.5 rounded-full bg-gradient-to-b', PRODUCT_TONES[product].band)} />
        <span className="text-body font-bold text-foreground">{t.productSales.names[product]}</span>
        <span className="text-meta text-muted-foreground">{t.moduleTiles.modulesCount(group.length)}</span>
      </span>
      <div className={cn('grid grid-cols-1 gap-3', wide && 'sm:grid-cols-2 xl:grid-cols-4')}>{group.map((m) => render(m))}</div>
    </section>
  );
  // A product of many modules takes the width; the one-module products sit side by side.
  return (
    <div className="flex flex-col gap-5">
      {groups.filter((g) => g.group.length > 2).map((g) => section(g, true))}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {groups.filter((g) => g.group.length <= 2).map((g) => section(g, false))}
      </div>
    </div>
  );
}

// --------------------------------------------------------- the operator's view

type Pending = { module: SchoolModuleState; enabled: boolean };

export function SchoolModulesPanel({
  schoolId,
  schoolName,
  source,
  onClose,
}: {
  schoolId: string;
  schoolName: string;
  source: PlatformModulesSource;
  onClose: () => void;
}) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const [loaded, setLoaded] = useState<SchoolModules | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setLoaded(null);
    source
      .ofSchool(schoolId)
      .then((data) => {
        if (mine === token.current) setLoaded(data);
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof ModulesError ? error.status : 0);
      });
  }, [source, schoolId]);

  useEffect(() => load(), [load]);

  const status = modulesStatus({ t, loaded, failure, roles: user.roles, onRetry: load });
  const names = (keys: readonly string[]) =>
    keys.map((k) => t.moduleTiles.names[k as PlugInModuleKey] ?? k).join(', ');

  return (
    <Card pad="default" className="flex flex-col gap-4" data-part="school-modules" data-school={schoolId}>
      <span className="flex flex-wrap items-start justify-between gap-3">
        <span className="flex flex-col gap-0.5">
          <CardTitle>{t.moduleTiles.title(schoolName)}</CardTitle>
          <span className="text-meta text-muted-foreground">{t.moduleTiles.lead}</span>
        </span>
        <Button size="sm" variant="secondary" data-part="close-modules" onClick={onClose}>
          {t.moduleTiles.close}
        </Button>
      </span>
      {message ? (
        <p className="m-0 rounded-2xl bg-[#DCFCE7] px-4 py-2.5 text-body font-semibold text-[#166534]" role="status" data-part="modules-message">
          {message}
        </p>
      ) : null}
      <Screen status={status} skeleton={<TilesSkeleton />}>
        {loaded ? (
          <motion.div
            className="flex flex-col gap-4"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-part="module-price">
              <PriceStat label={t.moduleTiles.perStudent} value={rupees(loaded.perStudentMonthPaise)} tone="from-[#6366F1] to-[#4338CA]" icon="billing" />
              <PriceStat label={t.moduleTiles.monthly} value={rupees(loaded.monthlyPaise)} tone="from-[#22C55E] to-[#15803D]" icon="ledger" />
              <PriceStat
                label={t.moduleTiles.studentsLabel}
                value={loaded.students.toLocaleString(locale === 'hi' ? 'hi-IN' : 'en-IN')}
                tone="from-[#38BDF8] to-[#0A66FF]"
                icon="students"
              />
            </div>
            {!loaded.byProducts ? (
              <p className="m-0 rounded-2xl bg-[#FEF3C7] px-4 py-2.5 text-meta font-semibold text-[#92400E]" data-part="on-plan-note">
                {t.moduleTiles.onPlanNote}
              </p>
            ) : null}
            <ProductGroups
              items={loaded.items}
              t={t}
              render={(m) => (
                <ModuleTile
                  key={m.key}
                  moduleKey={m.key}
                  product={m.product}
                  state={m.state}
                  t={t}
                  detail={
                    <>
                      <span data-part="tile-price">
                        {m.core
                          ? t.moduleTiles.inBase
                          : m.perStudentMonthPaise === null
                            ? t.moduleTiles.notPriced
                            : t.moduleTiles.priceAdd(rupees(m.perStudentMonthPaise))}
                      </span>
                      {m.needs.map((n) => (
                        <span key={n.module} data-part="tile-needs">
                          {n.when ? t.moduleTiles.needsWhenFees(names([n.module])) : t.moduleTiles.needs(names([n.module]))}
                        </span>
                      ))}
                      {m.neededBy.length > 0 ? <span data-part="tile-needed-by">{t.moduleTiles.neededBy(names(m.neededBy))}</span> : null}
                      {m.scheduled.map((s) => (
                        <span key={s.effectiveFrom} className="font-semibold text-[#B45309]" data-part="tile-scheduled">
                          {s.enabled ? t.moduleTiles.scheduledOn(day(s.effectiveFrom, locale)) : t.moduleTiles.scheduledOff(day(s.effectiveFrom, locale))}
                        </span>
                      ))}
                    </>
                  }
                >
                  {!m.core && (m.state === 'on' || m.state === 'off') ? (
                    <Button
                      size="xs"
                      variant={m.state === 'on' ? 'secondary' : 'default'}
                      data-part={m.state === 'on' ? 'switch-off' : 'switch-on'}
                      onClick={() => setPending({ module: m, enabled: m.state === 'off' })}
                    >
                      {m.state === 'on' ? t.moduleTiles.switchOff : t.moduleTiles.switchOn}
                    </Button>
                  ) : null}
                </ModuleTile>
              )}
            />
            <AnimatePresence initial={false}>
              {pending ? (
                <motion.div
                  key={`${pending.module.key}-${String(pending.enabled)}`}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <SwitchForm
                    pending={pending}
                    school={loaded}
                    source={source}
                    t={t}
                    names={names}
                    onCancel={() => setPending(null)}
                    onDone={(said) => {
                      setPending(null);
                      setMessage(said);
                      load();
                    }}
                  />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </motion.div>
        ) : null}
      </Screen>
    </Card>
  );
}

function PriceStat({ label, value, tone, icon }: { label: string; value: string; tone: string; icon: Parameters<typeof Icon>[0]['name'] }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3">
      <span aria-hidden="true" className={cn('flex size-10 flex-none items-center justify-center rounded-xl bg-gradient-to-br text-white [&_svg]:size-5', tone)}>
        <Icon name={icon} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-meta text-muted-foreground">{label}</span>
        <span className="text-[20px] font-extrabold leading-tight tabular-nums text-foreground">{value}</span>
      </span>
    </div>
  );
}

function TilesSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true" data-skeleton="school-modules">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} style={{ height: 64 }} />
        ))}
      </div>
      <Skeleton style={{ width: '20%', height: 18 }} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <Skeleton key={i} style={{ height: 120 }} />
        ))}
      </div>
    </div>
  );
}

interface SwitchDraft {
  effectiveFrom: string;
  reason: string;
}

/** The draft as the API's body, or the first thing wrong with it. */
export function switchFromDraft(
  key: PlugInModuleKey,
  enabled: boolean,
  draft: SwitchDraft,
  now: number = Date.now(),
): { body: SwitchModule } | { problem: 'start' | 'reason' } {
  let effectiveFrom: string | undefined;
  if (draft.effectiveFrom) {
    const from = new Date(draft.effectiveFrom);
    if (Number.isNaN(from.getTime()) || from.getTime() < now - 60_000) return { problem: 'start' };
    effectiveFrom = from.toISOString();
  }
  const reason = draft.reason.trim();
  if (reason.length < 3) return { problem: 'reason' };
  return { body: { moduleKey: key, enabled, reason, ...(effectiveFrom ? { effectiveFrom } : {}) } };
}

/** What one student will cost a month once this switch lands. */
export const priceAfter = (school: SchoolModules, module: SchoolModuleState, enabled: boolean): number =>
  school.perStudentMonthPaise + (enabled ? 1 : -1) * (module.perStudentMonthPaise ?? 0);

function SwitchForm({
  pending,
  school,
  source,
  t,
  names,
  onCancel,
  onDone,
}: {
  pending: Pending;
  school: SchoolModules;
  source: PlatformModulesSource;
  t: Strings;
  names: (keys: readonly string[]) => string;
  onCancel: () => void;
  onDone: (said: string) => void;
}) {
  const [draft, setDraft] = useState<SwitchDraft>({ effectiveFrom: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [needsAck, setNeedsAck] = useState<readonly string[]>([]);
  const name = t.moduleTiles.names[pending.module.key];

  const submit = async (acknowledge: readonly string[]) => {
    const made = switchFromDraft(pending.module.key, pending.enabled, draft);
    if ('problem' in made) {
      setRefused(t.moduleTiles.problems[made.problem]);
      return;
    }
    if (isOffline()) {
      setRefused(t.moduleTiles.offlineAction);
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      await source.switchModule(school.schoolId, acknowledge.length ? { ...made.body, acknowledgeClosedModules: [...acknowledge] } : made.body);
      onDone(pending.enabled ? t.moduleTiles.switchedOn(name) : t.moduleTiles.switchedOff(name));
    } catch (error) {
      if (!(error instanceof ModulesError)) setRefused(t.moduleTiles.failed);
      else if (error.status === 409 && error.code === 'closes_modules_with_data') setNeedsAck(error.modules);
      else if (error.status === 409 && error.code === 'needed_by_other_modules') setRefused(t.moduleTiles.neededByRefusal(names(error.modules), name));
      else if (error.status === 409 && error.code === 'needs_other_modules') setRefused(t.moduleTiles.needsRefusal(name, names(error.modules)));
      else if (error.status === 0) setRefused(t.moduleTiles.offlineAction);
      else if (error.status === 403) setRefused(t.moduleTiles.mayNotWrite);
      else setRefused(error.said || t.moduleTiles.failed);
    } finally {
      setBusy(false);
    }
  };

  const tone = PRODUCT_TONES[pending.module.product];
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-border bg-[#F8FAFF] p-4" data-form="switch-module" data-module={pending.module.key}>
      <span className="flex items-center gap-3">
        <span aria-hidden="true" className={cn('flex size-10 flex-none items-center justify-center rounded-xl bg-gradient-to-br text-white [&_svg]:size-5', tone.band)}>
          <Icon name={MODULE_ICONS[pending.module.key]} />
        </span>
        <span className="flex flex-col">
          <span className="text-body font-bold text-foreground">
            {pending.enabled ? t.moduleTiles.switchTitleOn(name, school.name) : t.moduleTiles.switchTitleOff(name, school.name)}
          </span>
          <span className="text-meta text-muted-foreground">{pending.enabled ? t.moduleTiles.switchLeadOn : t.moduleTiles.switchLeadOff}</span>
        </span>
      </span>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-card px-4 py-3" data-part="price-effect">
        <span className="flex flex-col">
          <span className="text-meta text-muted-foreground">{t.moduleTiles.priceNow}</span>
          <span className="text-[18px] font-extrabold tabular-nums text-foreground" data-part="price-now">{rupees(school.perStudentMonthPaise)}</span>
        </span>
        <span aria-hidden="true" className="text-[20px] text-muted-foreground">→</span>
        <span className="flex flex-col">
          <span className="text-meta text-muted-foreground">{t.moduleTiles.priceAfterLabel}</span>
          <span className={cn('text-[18px] font-extrabold tabular-nums', pending.enabled ? 'text-[#B45309]' : 'text-[#15803D]')} data-part="price-after">
            {rupees(priceAfter(school, pending.module, pending.enabled))}
          </span>
        </span>
        <span className="text-meta text-muted-foreground">{t.moduleTiles.perStudentMonth}</span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t.moduleTiles.fromLabel} hint={t.moduleTiles.fromHint}>
          <DateTimeInput value={draft.effectiveFrom} data-field="from" onChange={(v) => setDraft((d) => ({ ...d, effectiveFrom: v }))} />
        </Field>
        <Field label={t.moduleTiles.reasonLabel}>
          <Textarea rows={2} maxLength={500} value={draft.reason} data-field="reason" onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))} />
        </Field>
      </div>
      {needsAck.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-4" role="alert" data-part="closes-modules">
          <span className="text-body font-semibold text-[#92400E]">{t.productSales.closesTitle}</span>
          <span className="flex flex-wrap gap-1.5">
            {needsAck.map((m) => (
              <span key={m} className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-meta font-semibold text-[#92400E]" data-module={m}>
                {t.planModules.items[m]?.name ?? m}
              </span>
            ))}
          </span>
          <span className="text-meta text-[#92400E]">{t.moduleTiles.closesNote}</span>
        </div>
      ) : null}
      {refused ? (
        <p className="m-0 rounded-xl bg-[#FEF2F2] px-3 py-2 text-meta font-semibold text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" size="sm" disabled={busy} data-part="cancel" onClick={onCancel}>
          {t.moduleTiles.cancel}
        </Button>
        {needsAck.length > 0 ? (
          <Button size="sm" disabled={busy} data-part="confirm-close" onClick={() => void submit(needsAck)}>
            {busy ? t.moduleTiles.working : t.productSales.confirmClose}
          </Button>
        ) : (
          <Button size="sm" disabled={busy} data-part="submit-switch" onClick={() => void submit([])}>
            {busy ? t.moduleTiles.working : pending.enabled ? t.moduleTiles.switchOn : t.moduleTiles.switchOff}
          </Button>
        )}
      </span>
    </div>
  );
}

export function modulesStatus({
  t,
  loaded,
  failure,
  roles,
  onRetry,
  module,
}: {
  t: Strings;
  loaded: { items: readonly unknown[] } | null;
  failure: number | null;
  roles: readonly string[];
  onRetry: () => void;
  /** What the no-permission state names; the operator's cell by default. */
  module?: string;
}): ScreenStatus {
  if (failure === 403) {
    return { kind: 'noPermission', module: module ?? t.moduleTiles.module, roles: [...roles], onRefused: () => undefined };
  }
  if (failure !== null) {
    return {
      kind: 'error',
      what: failure === 0 || isOffline() ? t.moduleTiles.offline : t.moduleTiles.loadFailed,
      wrote: 'nothing',
      traceId: `modules-${failure}`,
      onRetry,
    };
  }
  if (loaded === null) return { kind: 'loading' };
  if (loaded.items.length === 0) return { kind: 'empty', what: t.moduleTiles.emptyWhat, action: t.moduleTiles.emptyAction };
  return { kind: 'ready' };
}
