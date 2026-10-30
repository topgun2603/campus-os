import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  DatePicker,
  Input,
  Label,
  Textarea,
} from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { COMPETENCIES, EVIDENCE_KEYS, dayLabel, percent, runningMean, scoreOf } from './appraisal.js';
import { AppraisalError } from './appraisal.source.js';
import type {
  AppraisalOptions,
  AppraisalSource,
  Competency,
  CycleDetail,
  CycleSummary,
  EvidenceItem,
} from './appraisal.source.js';

/**
 * /appraisal: teacher appraisal (S4-WEB-07), the console's half of S4-API-08.
 *
 * Appraisals are sensitive HR data. Who may read one is the API's decision, by
 * permission rows and by the cycle (the teacher, the named appraiser, an
 * appraisal A grant at the campus); the screen only draws what each cycle's
 * own flags (`canScore`, `canSelfReview`, `canFinalise`, `canAcknowledge`) say
 * the signed-in person may do, never a role name. A cycle that is not theirs
 * comes back 404 and is drawn as no-permission.
 *
 * Evidence is computed by the API from attendance, homework and mark sheets
 * and drawn read-only with its source beside it: there is no input for it. No
 * model scores anything, and the screen says so.
 */
const MODULE = 'appraisal';
const ease = [0.22, 1, 0.36, 1] as const;

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** What to say about a refused or failed write. The API's sentence wins; it names the mistake. */
export function writeFailure(t: Strings, error: unknown): string {
  if (error instanceof AppraisalError) {
    if (error.status === 0) return t.appraisal.offlineWrite;
    if (error.said) return error.said;
  }
  return t.appraisal.actionFailed;
}

/** Which of the five states a section is in. Offline is the banner above, not a state. */
export function sectionStatus({
  t,
  loaded,
  empty,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  loaded: boolean;
  empty: boolean;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    // 403: no grant. 404: a cycle that is not this person's to see. Both read as no-permission.
    if (failure === 403 || failure === 404) {
      return { kind: 'noPermission', module: t.appraisal.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.appraisal.offline : t.appraisal.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!loaded) return { kind: 'loading' };
  if (empty) {
    return { kind: 'empty', what: t.appraisal.empty, action: t.appraisal.refresh, onAction: onRetry, note: t.appraisal.emptyLead };
  }
  return { kind: 'ready' };
}

/** The level held on a module; undefined with no modules context, null without the module. */
export function useLevel(module: string): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === module)?.level ?? null;
}

const mayAdminAt = (level: string | null | undefined) => level === undefined || level === 'A';

/** Tracks the browser's connection, and calls back when it returns. */
function useOnline(onBack: () => void): boolean {
  const [offline, setOffline] = useState(isOffline);
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const up = () => {
      setOffline(false);
      back.current();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', up);
    };
  }, []);
  return offline;
}

/** One section's data: loading, loaded, failed, and a quiet re-read after a change. */
function useSection<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const token = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const read = useCallback((quiet: boolean) => {
    const mine = ++token.current;
    if (!quiet) {
      setFailure(null);
      setData(null);
    }
    return loader
      .current()
      .then((next) => {
        if (mine !== token.current) return;
        setData(next);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        if (mine !== token.current || quiet) return;
        setFailure(error instanceof AppraisalError ? error.status : 0);
      });
  }, []);
  useEffect(() => {
    void read(false);
    return () => {
      token.current += 1;
    };
  }, [read]);
  return { data, setData, failure, loadedAt, reload: () => void read(false), refresh: () => void read(true) };
}

function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

const select = 'h-10 w-full rounded-inner border border-border-strong bg-card px-3 text-body text-foreground';

function ErrorLine({ id, message }: { id: string; message: string | null }) {
  return message ? (
    <p role="alert" className="m-0 text-body text-destructive" data-part={id}>
      {message}
    </p>
  ) : null;
}

function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <Card pad="default" className="flex flex-col gap-3">
      <Skeleton width="30%" height={18} />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={48} />
      ))}
    </Card>
  );
}

// ================================================================ screen

export function AppraisalScreen({ source }: { source: AppraisalSource }) {
  const t = useStrings();
  const { user } = useTenant();
  const level = useLevel(MODULE);
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-screen="appraisal">
      <header className="min-w-0">
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.appraisal.title}</h1>
        <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.appraisal.lead}</p>
        <p className="m-0 mt-1 max-w-[70ch] text-meta text-muted-foreground" data-part="hr-notice">
          {t.appraisal.hrNotice}
        </p>
      </header>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={selected ?? 'list'}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease }}
        >
          {selected ? (
            <DetailView key={selected} source={source} cycleId={selected} roles={user.roles} onBack={() => setSelected(null)} />
          ) : (
            <ListView source={source} admin={mayAdminAt(level)} roles={user.roles} onOpen={setSelected} />
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

// ================================================================== list

function ListView({
  source,
  admin,
  roles,
  onOpen,
}: {
  source: AppraisalSource;
  admin: boolean;
  roles: readonly string[];
  onOpen: (id: string) => void;
}) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const section = useSection<CycleSummary[]>(() => source.list());
  const offline = useOnline(() => {
    if (section.failure !== null) section.reload();
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  const items = section.data;
  const can = admin && !offline;
  const status = sectionStatus({
    t,
    loaded: items !== null,
    // An A holder with nothing yet still needs the form to open the first cycle.
    empty: items !== null && items.length === 0 && !admin,
    failure: section.failure,
    offline,
    roles,
    onRetry: section.reload,
  });

  return (
    <Screen
      status={status}
      {...(offline && items && section.loadedAt ? { offline: { since: section.loadedAt } } : {})}
      skeleton={
        <div className="flex flex-col gap-[var(--ais-space-base)]" data-part="skeleton">
          <CardSkeleton rows={3} />
        </div>
      }
    >
      <div className="flex flex-col gap-[var(--ais-space-base)]">
        {offline ? (
          <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
            {t.appraisal.offlineWrite}
          </p>
        ) : null}
        <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="notice">
          {notice}
        </p>
        <Card pad="default" className="flex flex-col gap-3" data-panel="cycles">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>{t.appraisal.list.heading}</CardTitle>
            {can && !opening ? (
              <Button size="sm" variant="secondary" data-action="open-cycle" onClick={() => setOpening(true)}>
                {t.appraisal.opening.heading}
              </Button>
            ) : null}
          </div>
          <AnimatePresence initial={false}>
            {can && opening ? (
              <motion.div
                key="open"
                className="overflow-hidden"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2, ease }}
              >
                <OpenForm
                  source={source}
                  onDone={(name) => {
                    setNotice(t.appraisal.opening.opened(name));
                    setOpening(false);
                    section.refresh();
                  }}
                  onCancel={() => setOpening(false)}
                />
              </motion.div>
            ) : null}
          </AnimatePresence>
          {items && items.length === 0 ? (
            <p className="m-0 text-body text-muted-foreground" data-part="no-cycles">
              {t.appraisal.empty}
            </p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.appraisal.list.heading}>
              {(items ?? []).map((c, index) => (
                <motion.li
                  key={c.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.02, ease }}
                  data-cycle={c.id}
                >
                  <CycleRow cycle={c} locale={locale} onOpen={() => onOpen(c.id)} />
                </motion.li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </Screen>
  );
}

function CycleRow({ cycle, locale, onOpen }: { cycle: CycleSummary; locale: string; onOpen: () => void }) {
  const t = useStrings();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-inner border border-border p-3">
      <div className="min-w-0 flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body font-semibold" data-part="teacher">
            {cycle.teacherName}
          </span>
          {cycle.isMine ? <Badge tone="selected">{t.appraisal.list.mine}</Badge> : null}
          <Badge tone={cycle.status === 'finalised' ? 'paid' : 'pending'} data-part="status">
            {t.appraisal.list.status[cycle.status]}
          </Badge>
        </div>
        <span className="text-meta text-muted-foreground">
          {cycle.title} · {t.appraisal.list.period(dayLabel(cycle.periodStart, locale), dayLabel(cycle.periodEnd, locale))}
        </span>
        <span className="text-meta text-muted-foreground">
          {t.appraisal.list.appraiser(cycle.appraiserName)} · {t.appraisal.list.scored(cycle.scored)}
          {cycle.overallScore !== null ? ` · ${t.appraisal.list.overall(cycle.overallScore)}` : ''}
          {cycle.selfReviewed ? ` · ${t.appraisal.list.selfReviewed}` : ''}
          {cycle.acknowledged ? ` · ${t.appraisal.list.acknowledged}` : ''}
        </span>
      </div>
      <Button size="sm" variant="secondary" data-action="open" onClick={onOpen}>
        {t.appraisal.list.open}
      </Button>
    </div>
  );
}

function OpenForm({
  source,
  onDone,
  onCancel,
}: {
  source: AppraisalSource;
  onDone: (teacherName: string) => void;
  onCancel: () => void;
}) {
  const t = useStrings();
  const options = useSection<AppraisalOptions>(() => source.options());
  const [staffId, setStaffId] = useState('');
  const [appraiserUserId, setAppraiserUserId] = useState('');
  const [title, setTitle] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();

  const teacher = options.data?.teachers.find((x) => x.id === staffId);
  const ready = staffId && appraiserUserId && title.trim() && from && to && to >= from;

  const submit = () => {
    if (busy || !ready) return;
    setBusy(true);
    setError(null);
    source
      .open({ staffId, appraiserUserId, title: title.trim(), periodStart: from, periodEnd: to })
      .then((cycle) => onDone(cycle.teacherName))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-inner border border-border bg-[var(--ais-state-loading-bg)] p-3"
      data-form="open"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="open-teacher">{t.appraisal.opening.teacher}</Label>
          <select id="open-teacher" className={select} value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">{t.appraisal.opening.pickTeacher}</option>
            {(options.data?.teachers ?? []).map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} · {x.employeeNo}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="open-appraiser">{t.appraisal.opening.appraiser}</Label>
          <select id="open-appraiser" className={select} value={appraiserUserId} onChange={(e) => setAppraiserUserId(e.target.value)}>
            <option value="">{t.appraisal.opening.pickAppraiser}</option>
            {(options.data?.appraisers ?? []).map((x) => (
              <option key={`${x.userId}:${x.branchId ?? ''}`} value={x.userId}>
                {x.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      {teacher && !teacher.hasLogin ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="no-login">
          {t.appraisal.opening.noLogin}
        </p>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="open-title">{t.appraisal.opening.titleLabel}</Label>
        <Input id="open-title" value={title} maxLength={120} autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="open-from">{t.appraisal.opening.from}</Label>
          <DatePicker id="open-from" label={t.appraisal.opening.from} value={from} onChange={setFrom} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="open-to">{t.appraisal.opening.to}</Label>
          <DatePicker id="open-to" label={t.appraisal.opening.to} value={to} onChange={setTo} />
        </div>
      </div>
      <ErrorLine id="open-error" message={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !ready} data-action="open-save">
          {busy ? t.appraisal.saving : t.appraisal.opening.submit}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel} data-action="open-cancel">
          {t.appraisal.cancel}
        </Button>
      </div>
    </form>
  );
}

// ================================================================ detail

function DetailView({
  source,
  cycleId,
  roles,
  onBack,
}: {
  source: AppraisalSource;
  cycleId: string;
  roles: readonly string[];
  onBack: () => void;
}) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const section = useSection<CycleDetail>(() => source.detail(cycleId));
  const offline = useOnline(() => {
    if (section.failure !== null) section.reload();
  });
  const [notice, setNotice] = useState<string | null>(null);
  const cycle = section.data;
  const can = !offline;

  const status = sectionStatus({
    t,
    loaded: cycle !== null,
    empty: false,
    failure: section.failure,
    offline,
    roles,
    onRetry: section.reload,
  });
  const changed = (next: CycleDetail, message: string) => {
    section.setData(next);
    setNotice(message);
  };
  const readOnly = cycle !== null && !(cycle.canSelfReview || cycle.canScore || cycle.canFinalise || cycle.canAcknowledge);

  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]">
      <div>
        <Button size="sm" variant="ghost" data-action="back" onClick={onBack}>
          ← {t.appraisal.detail.back}
        </Button>
      </div>
      <Screen
        status={status}
        {...(offline && cycle && section.loadedAt ? { offline: { since: section.loadedAt } } : {})}
        skeleton={
          <div className="flex flex-col gap-[var(--ais-space-base)]" data-part="skeleton" aria-label={t.appraisal.detail.loading}>
            <CardSkeleton rows={4} />
            <CardSkeleton rows={5} />
          </div>
        }
      >
        {cycle ? (
          <div className="flex flex-col gap-[var(--ais-space-base)]" data-detail={cycle.id}>
            <Card pad="default" className="flex flex-col gap-1" data-panel="header">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>{cycle.teacherName}</CardTitle>
                <Badge tone={cycle.status === 'finalised' ? 'paid' : 'pending'} data-part="status">
                  {t.appraisal.list.status[cycle.status]}
                </Badge>
              </div>
              <CardDescription>
                {cycle.title} · {t.appraisal.list.period(dayLabel(cycle.periodStart, locale), dayLabel(cycle.periodEnd, locale))} ·{' '}
                {t.appraisal.list.appraiser(cycle.appraiserName)}
              </CardDescription>
              {cycle.overallScore !== null ? (
                <p className="m-0 mt-1 text-page-title font-extrabold" data-part="overall">
                  {t.appraisal.detail.overall}: {cycle.overallScore.toFixed(1)}
                </p>
              ) : null}
            </Card>

            {readOnly ? (
              <p
                className="m-0 rounded-inner border border-border bg-[var(--ais-state-loading-bg)] px-3 py-2 text-body text-muted-foreground"
                data-part="read-only"
              >
                {cycle.status === 'finalised' ? t.appraisal.detail.locked : t.appraisal.readOnly}
              </p>
            ) : offline ? (
              <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
                {t.appraisal.offlineWrite}
              </p>
            ) : null}
            {cycle.status === 'finalised' && !readOnly ? (
              <p className="m-0 text-body text-muted-foreground" data-part="locked">
                {t.appraisal.detail.locked}
              </p>
            ) : null}
            <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="notice">
              {notice}
            </p>

            <EvidencePanel cycle={cycle} locale={locale} />
            <CompetenciesPanel cycle={cycle} source={source} can={can} onChanged={changed} />
            <SelfReviewPanel cycle={cycle} source={source} can={can} onChanged={changed} />
            <FinalisePanel cycle={cycle} source={source} can={can} onChanged={changed} />
            <AcknowledgePanel cycle={cycle} source={source} can={can} locale={locale} onChanged={changed} />
            <p className="m-0 text-meta text-muted-foreground" data-part="no-ai">
              {t.appraisal.noAi}
            </p>
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

type Changed = (next: CycleDetail, message: string) => void;

// ------------------------------------------------------------ evidence

function EvidencePanel({ cycle, locale }: { cycle: CycleDetail; locale: string }) {
  const t = useStrings();
  const evidence = cycle.evidence;
  const byKey = new Map(evidence.items.map((i) => [i.key, i] as const));
  const when = new Date(evidence.computedAt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="evidence" data-frozen={evidence.frozen ? 'true' : 'false'}>
      <div className="flex flex-col gap-1">
        <CardTitle>{t.appraisal.detail.evidenceHeading}</CardTitle>
        <CardDescription>{t.appraisal.detail.evidenceLead}</CardDescription>
        <span className="text-meta text-muted-foreground" data-part="evidence-mode">
          {evidence.frozen ? t.appraisal.detail.frozen : t.appraisal.detail.live} · {t.appraisal.detail.computedAt(when)}
        </span>
      </div>
      {!evidence.linked ? (
        <p className="m-0 text-body text-muted-foreground" data-part="evidence-unlinked">
          {t.appraisal.detail.evidenceUnlinked}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {EVIDENCE_KEYS.map((key, index) => {
            const item = byKey.get(key);
            return item ? <EvidenceRow key={key} item={item} index={index} /> : null;
          })}
        </ul>
      )}
    </Card>
  );
}

function EvidenceRow({ item, index }: { item: EvidenceItem; index: number }) {
  const t = useStrings();
  const pct = percent(item);
  return (
    <motion.li
      className="flex flex-col gap-1"
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, delay: index * 0.03, ease }}
      data-evidence={item.key}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-body font-semibold">{t.appraisal.evidence[item.key]}</span>
        <span className="text-body" data-part="figure">
          {item.of > 0 ? `${t.appraisal.detail.ratio(item.count, item.of)}${pct !== null && item.key !== 'homework_set' ? ` · ${pct}%` : ''}` : t.appraisal.detail.nothingToMeasure}
        </span>
      </div>
      {pct !== null && item.key !== 'homework_set' ? (
        <div className="h-2 w-full overflow-hidden rounded-pill bg-muted" aria-hidden="true">
          <motion.div
            className="h-full rounded-pill bg-primary"
            initial={{ width: 0 }}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.4, ease }}
            data-part="bar"
          />
        </div>
      ) : null}
      {item.key === 'marks_on_time' && (item.unattributed ?? 0) > 0 ? (
        <span className="text-meta text-muted-foreground" data-part="unattributed" role="note">
          {t.appraisal.detail.unattributed(item.unattributed ?? 0)}
        </span>
      ) : null}
      <span className="text-meta text-muted-foreground" data-part="source">
        {t.appraisal.detail.source}: {item.source}
      </span>
    </motion.li>
  );
}

// -------------------------------------------------------- competencies

function CompetenciesPanel({
  cycle,
  source,
  can,
  onChanged,
}: {
  cycle: CycleDetail;
  source: AppraisalSource;
  can: boolean;
  onChanged: Changed;
}) {
  const t = useStrings();
  const mean = runningMean(cycle.scores);
  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="competencies">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{t.appraisal.detail.competenciesHeading}</CardTitle>
        {mean !== null && cycle.status === 'open' ? (
          <span className="text-meta text-muted-foreground" data-part="mean">
            {t.appraisal.detail.meanSoFar(mean)}
          </span>
        ) : null}
      </div>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {COMPETENCIES.map((key, index) => (
          <motion.li
            key={key}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, delay: index * 0.03, ease }}
            data-competency={key}
          >
            <CompetencyRow cycle={cycle} competency={key} source={source} can={can} onChanged={onChanged} />
          </motion.li>
        ))}
      </ul>
    </Card>
  );
}

function CompetencyRow({
  cycle,
  competency,
  source,
  can,
  onChanged,
}: {
  cycle: CycleDetail;
  competency: Competency;
  source: AppraisalSource;
  can: boolean;
  onChanged: Changed;
}) {
  const t = useStrings();
  const given = scoreOf(cycle.scores, competency);
  const words = t.appraisal.competency[competency];
  const [score, setScore] = useState<number>(given?.score ?? 0);
  const [comment, setComment] = useState(given?.comment ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();
  const editable = cycle.canScore && can;

  const save = () => {
    if (busy || !score) return;
    setBusy(true);
    setError(null);
    source
      .score(cycle.id, competency, score, comment)
      .then((next) => onChanged(next, t.appraisal.detail.saved(words.name)))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <div className="flex flex-col gap-2 rounded-inner border border-border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-col">
          <span className="text-body font-semibold">{words.name}</span>
          <span className="text-meta text-muted-foreground">{words.hint}</span>
        </div>
        <span className="text-body" data-part="score">
          {given ? t.appraisal.detail.scoreOf(given.score) : t.appraisal.detail.notScored}
        </span>
      </div>
      {editable ? (
        <form
          className="flex flex-col gap-2"
          data-form="score"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`${words.name}: ${t.appraisal.detail.score}`}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Button
                key={n}
                type="button"
                size="sm"
                variant={score === n ? 'default' : 'secondary'}
                role="radio"
                aria-checked={score === n}
                data-score={n}
                onClick={() => setScore(n)}
              >
                {n}
              </Button>
            ))}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`comment-${competency}`}>{t.appraisal.detail.comment}</Label>
            <Textarea
              id={`comment-${competency}`}
              value={comment}
              maxLength={2000}
              rows={2}
              onChange={(e) => setComment(e.target.value)}
            />
          </div>
          <ErrorLine id="score-error" message={error} />
          <div>
            <Button type="submit" size="sm" disabled={busy || !score} data-action="score-save">
              {busy ? t.appraisal.saving : t.appraisal.detail.saveScore}
            </Button>
          </div>
        </form>
      ) : given ? (
        <>
          {given.comment ? (
            <p className="m-0 whitespace-pre-wrap text-body" data-part="comment">
              {given.comment}
            </p>
          ) : null}
          <span className="text-meta text-muted-foreground">{t.appraisal.detail.scoredBy(given.scoredBy)}</span>
        </>
      ) : null}
    </div>
  );
}

// --------------------------------------------------------- self-review

function SelfReviewPanel({
  cycle,
  source,
  can,
  onChanged,
}: {
  cycle: CycleDetail;
  source: AppraisalSource;
  can: boolean;
  onChanged: Changed;
}) {
  const t = useStrings();
  const [text, setText] = useState(cycle.selfReview ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();

  const save = () => {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    source
      .selfReview(cycle.id, text.trim())
      .then((next) => onChanged(next, t.appraisal.detail.selfSaved))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="self-review">
      <div className="flex flex-col gap-1">
        <CardTitle>{t.appraisal.detail.selfHeading}</CardTitle>
        <CardDescription>{t.appraisal.detail.selfLead}</CardDescription>
      </div>
      {cycle.canSelfReview ? (
        <form
          className="flex flex-col gap-2"
          data-form="self-review"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Textarea
            aria-label={t.appraisal.detail.selfHeading}
            value={text}
            maxLength={4000}
            rows={5}
            placeholder={t.appraisal.detail.selfPlaceholder}
            disabled={!can}
            onChange={(e) => setText(e.target.value)}
          />
          <ErrorLine id="self-error" message={error} />
          <div>
            <Button type="submit" size="sm" disabled={busy || !can || !text.trim()} data-action="self-save">
              {busy ? t.appraisal.saving : t.appraisal.detail.selfSave}
            </Button>
          </div>
        </form>
      ) : cycle.selfReview ? (
        <p className="m-0 whitespace-pre-wrap text-body" data-part="self-text">
          {cycle.selfReview}
        </p>
      ) : (
        <p className="m-0 text-body text-muted-foreground" data-part="self-none">
          {t.appraisal.detail.selfNone}
        </p>
      )}
    </Card>
  );
}

// ------------------------------------------------------------ finalise

function FinalisePanel({
  cycle,
  source,
  can,
  onChanged,
}: {
  cycle: CycleDetail;
  source: AppraisalSource;
  can: boolean;
  onChanged: Changed;
}) {
  const t = useStrings();
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();

  const finalise = () => {
    if (busy || !summary.trim()) return;
    setBusy(true);
    setError(null);
    source
      .finalise(cycle.id, summary.trim())
      .then((next) => onChanged(next, t.appraisal.detail.finalised(next.teacherName)))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  if (cycle.status === 'finalised') {
    return cycle.summary ? (
      <Card pad="default" className="flex flex-col gap-2" data-panel="summary">
        <CardTitle>{t.appraisal.detail.summaryLabel}</CardTitle>
        <p className="m-0 whitespace-pre-wrap text-body" data-part="summary">
          {cycle.summary}
        </p>
        {cycle.finalisedBy ? <span className="text-meta text-muted-foreground">{cycle.finalisedBy}</span> : null}
      </Card>
    ) : null;
  }
  if (!cycle.canScore && !cycle.canFinalise) return null;

  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="finalise">
      <CardTitle>{t.appraisal.detail.summaryHeading}</CardTitle>
      {cycle.canFinalise ? (
        <form
          className="flex flex-col gap-2"
          data-form="finalise"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            finalise();
          }}
        >
          <Label htmlFor="finalise-summary">{t.appraisal.detail.summaryLabel}</Label>
          <Textarea id="finalise-summary" value={summary} maxLength={4000} rows={4} disabled={!can} onChange={(e) => setSummary(e.target.value)} />
          <ErrorLine id="finalise-error" message={error} />
          <div>
            <Button type="submit" size="sm" disabled={busy || !can || !summary.trim()} data-action="finalise">
              {busy ? t.appraisal.saving : t.appraisal.detail.finalise}
            </Button>
          </div>
        </form>
      ) : (
        <p className="m-0 text-body text-muted-foreground" data-part="finalise-needs">
          {t.appraisal.detail.finaliseNeeds}
        </p>
      )}
    </Card>
  );
}

// -------------------------------------------------------- acknowledge

function AcknowledgePanel({
  cycle,
  source,
  can,
  locale,
  onChanged,
}: {
  cycle: CycleDetail;
  source: AppraisalSource;
  can: boolean;
  locale: string;
  onChanged: Changed;
}) {
  const t = useStrings();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useMounted();

  const acknowledge = () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    source
      .acknowledge(cycle.id, note)
      .then((next) => onChanged(next, t.appraisal.list.acknowledged))
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  if (cycle.status !== 'finalised') return null;
  if (cycle.acknowledgedAt) {
    return (
      <Card pad="default" className="flex flex-col gap-2" data-panel="acknowledgement">
        <CardTitle>{t.appraisal.detail.acknowledgeHeading}</CardTitle>
        <span className="text-body" data-part="acknowledged">
          {t.appraisal.detail.acknowledgedOn(
            new Date(cycle.acknowledgedAt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }),
          )}
        </span>
        {cycle.acknowledgement ? (
          <p className="m-0 whitespace-pre-wrap text-body" data-part="ack-note">
            {cycle.acknowledgement}
          </p>
        ) : null}
      </Card>
    );
  }
  if (!cycle.canAcknowledge) return null;
  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="acknowledgement">
      <div className="flex flex-col gap-1">
        <CardTitle>{t.appraisal.detail.acknowledgeHeading}</CardTitle>
        <CardDescription>{t.appraisal.detail.acknowledgeLead}</CardDescription>
      </div>
      <form
        className="flex flex-col gap-2"
        data-form="acknowledge"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          acknowledge();
        }}
      >
        <Label htmlFor="ack-note">{t.appraisal.detail.acknowledgeNote}</Label>
        <Textarea id="ack-note" value={note} maxLength={2000} rows={2} disabled={!can} onChange={(e) => setNote(e.target.value)} />
        <ErrorLine id="ack-error" message={error} />
        <div>
          <Button type="submit" size="sm" disabled={busy || !can} data-action="acknowledge">
            {busy ? t.appraisal.saving : t.appraisal.detail.acknowledge}
          </Button>
        </div>
      </form>
    </Card>
  );
}
