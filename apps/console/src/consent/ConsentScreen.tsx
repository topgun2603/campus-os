import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  Checkbox,
  DateInput,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  FilterPills,
  Input,
  Label,
  Pagination,
  SearchBox,
  Select,
} from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { BULK_LIMIT, classOf, decidedAtOf, newKey, tickable, todayOf } from './consent.js';
import { ConsentError, METHODS, PURPOSES, REGISTER_STATES } from './consent.source.js';
import type {
  ConsentBulkRecorded,
  ConsentMethod,
  ConsentPurpose,
  ConsentRegisterPage,
  ConsentRegisterRow,
  ConsentSource,
  PupilConsent,
  RegisterState,
} from './consent.source.js';

/**
 * /consent: the register of every pupil and where they stand on a purpose, a
 * pupil's append-only consent history, and recording a grant or a withdrawal
 * (S4-WEB-11), for one pupil or a ticked set of them at once (S4-WEB-86).
 *
 * Built for a school of a thousand pupils and more (owner, 2026-11-13): the
 * server searches, filters and pages, the counts per state and the gaps per
 * class are the whole school's, and a pupil opens in a dialog rather than a
 * panel beside a list that has scrolled away.
 *
 * ADR-0018: the school is the data fiduciary and collects consent; the platform
 * only records the evidence the school supplies here. Reading is `consent` R and
 * recording is W - a grant, never a role name. The screen offers the forms to W
 * and shows whatever the API still refuses (a future date, a later record
 * already on file, a pupil out of reach) in the API's own words.
 *
 * Nothing is edited or deleted. A change is a new record, and a withdrawal
 * takes effect the moment it is recorded - which is why it asks first.
 */
const MODULE = 'consent';
const ease = [0.22, 1, 0.36, 1] as const;
const PAGE_SIZES = [25, 50, 100] as const;
/** How long typing rests before the register is asked again. */
export const SEARCH_REST_MS = 300;
const DIALOG = 'flex max-h-[min(90vh,820px)] w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0';

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** The plain-language reason a write was not recorded. The API's sentence wins; it names the mistake. */
export function writeFailure(t: Strings, error: unknown): { heading: string; said: string } {
  if (error instanceof ConsentError) {
    if (error.status === 0) return { heading: t.consent.offlineWrite, said: '' };
    if (error.status === 422) return { heading: t.consent.refused, said: error.said };
    if (error.status === 409) return { heading: t.consent.conflict, said: error.said };
    if (error.status === 403) return { heading: t.consent.notAllowed, said: '' };
    if (error.said) return { heading: t.consent.actionFailed, said: error.said };
  }
  return { heading: t.consent.actionFailed, said: '' };
}

/** Which of the five states the screen is in. Offline is the banner above, not a state. */
export function consentStatus({
  t,
  register,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  register: ConsentRegisterPage | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.consent.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.consent.offline : t.consent.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!register) return { kind: 'loading' };
  return { kind: 'ready' };
}

/** The strongest level held on consent; undefined with no modules context, null without the module. */
export function useConsentLevel(): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === MODULE)?.level ?? null;
}

function day(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function ConsentScreen({ source }: { source: ConsentSource }) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const level = useConsentLevel();
  const mayWrite = level === undefined || level === 'W' || level === 'A';

  const [purpose, setPurpose] = useState<ConsentPurpose>('ai_answer_sheet_reading');
  const [state, setState] = useState<RegisterState>('missing');
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(50);

  const [register, setRegister] = useState<ConsentRegisterPage | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);

  const [open, setOpen] = useState<ConsentRegisterRow | null>(null);
  // Ticked pupils, kept across pages and searches until recorded or cleared.
  const [ticked, setTicked] = useState<Map<string, ConsentRegisterRow>>(() => new Map());
  const [bulking, setBulking] = useState(false);

  const query = useMemo(() => ({ purpose, state, q, sectionId, page, pageSize }), [purpose, state, q, sectionId, page, pageSize]);
  const asked = useRef(query);
  asked.current = query;
  const token = useRef(0);

  const read = useCallback(
    (quiet: boolean) => {
      const mine = ++token.current;
      setFailure(null);
      setRefreshing(true);
      return source
        .register(asked.current)
        .then((next) => {
          if (mine !== token.current) return;
          setRegister(next);
          setLoadedAt(new Date());
        })
        .catch((error: unknown) => {
          if (mine !== token.current || quiet) return;
          setFailure(error instanceof ConsentError ? error.status : 0);
          setOffline(isOffline());
        })
        .finally(() => {
          if (mine === token.current) setRefreshing(false);
        });
    },
    [source],
  );
  const load = useCallback(() => void read(false), [read]);
  useEffect(load, [load, query]);

  // Typing rests before the server is asked; every keystroke is not a query.
  useEffect(() => {
    if (typed === q) return undefined;
    const timer = setTimeout(() => {
      setQ(typed);
      setPage(1);
    }, SEARCH_REST_MS);
    return () => clearTimeout(timer);
  }, [typed, q]);

  const choosePurpose = (next: ConsentPurpose) => {
    if (next === purpose) return;
    setPurpose(next);
    setPage(1);
    // A tick means "record this purpose for them"; another purpose starts again.
    setTicked(new Map());
  };
  const chooseState = (next: RegisterState) => {
    setState(next);
    setPage(1);
  };
  const chooseSection = (next: string) => {
    setSectionId(next);
    setPage(1);
  };

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const back = () => {
      setOffline(false);
      if (failure !== null) load();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', back);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', back);
    };
  }, [failure, load]);

  const status = consentStatus({ t, register, failure, offline, roles: user.roles, onRetry: load });
  const write = mayWrite && !offline;

  const tick = (row: ConsentRegisterRow, on: boolean) =>
    setTicked((before) => {
      const next = new Map(before);
      if (on && next.size < BULK_LIMIT) next.set(row.studentId, row);
      else next.delete(row.studentId);
      return next;
    });
  const pageTickable = register ? register.items.filter(tickable) : [];
  const pageAllTicked = pageTickable.length > 0 && pageTickable.every((r) => ticked.has(r.studentId));
  const tickPage = (on: boolean) =>
    setTicked((before) => {
      const next = new Map(before);
      for (const row of pageTickable) {
        if (on && next.size < BULK_LIMIT) next.set(row.studentId, row);
        else if (!on) next.delete(row.studentId);
      }
      return next;
    });

  const counts = register?.counts;
  const missing = counts ? counts.none + counts.withdrawn : 0;
  const pills = REGISTER_STATES.map((key) => ({
    key,
    label: t.consent.stateFilters[key] ?? key,
    ...(counts ? { count: key === 'missing' ? missing : key === 'all' ? counts.granted + missing : counts[key] } : {}),
  }));
  const sections = (register?.sections ?? []).filter((s) => s.sectionId);

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="consent">
      <header className="min-w-0">
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.consent.title}</h1>
        <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.consent.lead}</p>
      </header>

      <Screen
        status={status}
        {...(offline && register && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<ConsentSkeleton />}
      >
        {register ? (
          <div className="flex flex-col gap-[var(--cos-space-base)]">
            {!mayWrite ? (
              <p
                className="m-0 rounded-inner border border-border bg-[var(--cos-state-loading-bg)] px-3 py-2 text-body text-muted-foreground"
                data-part="read-only"
              >
                {t.consent.readOnly}
              </p>
            ) : offline ? (
              <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
                {t.consent.offlineWrite}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.consent.purposeTabs}>
              {PURPOSES.map((p) => (
                <Button
                  key={p}
                  size="sm"
                  variant={p === purpose ? 'default' : 'secondary'}
                  aria-pressed={p === purpose}
                  data-purpose={p}
                  onClick={() => choosePurpose(p)}
                >
                  {t.consent.purposes[p]}
                </Button>
              ))}
            </div>

            <Card pad="default" className="flex min-w-0 flex-col gap-3" data-panel="register" aria-busy={refreshing}>
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <CardTitle>{t.consent.registerHeading(t.consent.purposes[purpose] ?? purpose)}</CardTitle>
                  <CardDescription data-part="register-count">{t.consent.registerCount(register.total)}</CardDescription>
                </div>
                <FilterPills value={state} options={pills} onChange={chooseState} label={t.consent.stateFilter} attr="data-state-filter" />
                <div className="flex flex-wrap items-end gap-3">
                  <SearchBox value={typed} onChange={setTyped} label={t.consent.search} />
                  {sections.length > 1 ? (
                    <div className="flex min-w-[240px] flex-col gap-1.5">
                      <Label htmlFor="consent-class">{t.consent.classFilter}</Label>
                      <Select
                        label={t.consent.classFilter}
                        id="consent-class"
                        value={sectionId}
                        onChange={chooseSection}
                        placeholder={t.consent.allClasses}
                        clearable
                        options={sections.map((s) => ({ value: s.sectionId ?? '', label: t.consent.classOption(s.label, s.missing) }))}
                      />
                    </div>
                  ) : null}
                </div>
              </div>

              <AnimatePresence initial={false}>
                {write && ticked.size > 0 ? (
                  <motion.div
                    key="bulk"
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.18, ease }}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-inner border border-primary/30 bg-primary/5 px-3 py-2"
                    data-part="bulk-bar"
                  >
                    <span className="text-body font-medium" data-part="ticked">
                      {t.consent.ticked(ticked.size)}
                      {ticked.size >= BULK_LIMIT ? <span className="ml-2 text-meta text-muted-foreground">{t.consent.tickLimit}</span> : null}
                    </span>
                    <span className="flex gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setTicked(new Map())} data-action="clear-ticks">
                        {t.consent.clearTicks}
                      </Button>
                      <Button size="sm" onClick={() => setBulking(true)} data-action="bulk-open">
                        {t.consent.bulkStart(ticked.size)}
                      </Button>
                    </span>
                  </motion.div>
                ) : null}
              </AnimatePresence>

              {register.items.length === 0 ? (
                <p className="m-0 text-body text-muted-foreground" data-part="no-rows">
                  {state === 'missing' && !q && !sectionId
                    ? t.consent.noGaps(t.consent.purposes[purpose] ?? purpose)
                    : t.consent.noMatches}
                </p>
              ) : (
                <div className={refreshing ? 'overflow-x-auto opacity-60 transition-opacity' : 'overflow-x-auto'}>
                  <table className="w-full border-collapse text-left text-body" data-part="register-table">
                    <thead>
                      <tr className="border-b border-border text-meta text-muted-foreground">
                        {write ? (
                          <th className="w-8 py-1.5 pr-2">
                            <Checkbox
                              checked={pageAllTicked}
                              disabled={pageTickable.length === 0}
                              onCheckedChange={(on) => tickPage(on === true)}
                              aria-label={t.consent.tickPage}
                              data-action="tick-page"
                            />
                          </th>
                        ) : null}
                        <th className="py-1.5 pr-3 font-semibold">{t.consent.colPupil}</th>
                        <th className="py-1.5 pr-3 font-semibold">{t.consent.colClass}</th>
                        <th className="py-1.5 pr-3 font-semibold">{t.consent.colGuardian}</th>
                        <th className="py-1.5 pr-3 font-semibold">{t.consent.colState}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {register.items.map((row, index) => (
                        <RegisterRow
                          key={row.studentId}
                          row={row}
                          index={index}
                          t={t}
                          locale={locale}
                          write={write}
                          ticked={ticked.has(row.studentId)}
                          full={ticked.size >= BULK_LIMIT}
                          onTick={(on) => tick(row, on)}
                          onOpen={() => setOpen(row)}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Pagination
                shown={register.items.length}
                pager={{
                  kind: 'pages',
                  page,
                  pageSize,
                  total: register.total,
                  onPage: setPage,
                  onPageSize: (size) => {
                    setPageSize(size);
                    setPage(1);
                  },
                  sizes: PAGE_SIZES,
                }}
              />
            </Card>
          </div>
        ) : null}
      </Screen>

      <Dialog open={open !== null} onOpenChange={(next) => (next ? undefined : setOpen(null))}>
        <DialogContent className={`${DIALOG} max-w-[720px]`} data-dialog="pupil">
          {open ? (
            <PupilDialog
              key={open.studentId}
              row={open}
              purpose={purpose}
              source={source}
              t={t}
              locale={locale}
              write={write}
              onChanged={() => void read(true)}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={bulking} onOpenChange={(next) => (next ? undefined : setBulking(false))}>
        <DialogContent className={`${DIALOG} max-w-[640px]`} data-dialog="bulk">
          {bulking ? (
            <BulkGrant
              rows={[...ticked.values()]}
              purpose={purpose}
              source={source}
              t={t}
              onRecorded={() => {
                setTicked(new Map());
                void read(true);
              }}
              onClose={() => setBulking(false)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StateBadge({ row, t, locale }: { row: ConsentRegisterRow; t: Strings; locale: string }) {
  const since = row.since ? day(row.since, locale) : '';
  if (row.state === 'granted') {
    return (
      <Badge tone="paid" data-state="granted">
        {t.consent.stateGranted(since)}
      </Badge>
    );
  }
  if (row.state === 'withdrawn') {
    return (
      <Badge tone="highRisk" data-state="withdrawn">
        {t.consent.stateWithdrawn(since)}
      </Badge>
    );
  }
  return (
    <Badge tone="pending" data-state="none">
      {t.consent.stateNone}
    </Badge>
  );
}

function RegisterRow({
  row,
  index,
  t,
  locale,
  write,
  ticked,
  full,
  onTick,
  onOpen,
}: {
  row: ConsentRegisterRow;
  index: number;
  t: Strings;
  locale: string;
  write: boolean;
  ticked: boolean;
  full: boolean;
  onTick: (on: boolean) => void;
  onOpen: () => void;
}) {
  return (
    <motion.tr
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.02, ease }}
      // The whole row opens the pupil (owner, 2026-11-13: a row click goes to the record).
      className={`cursor-pointer border-b border-border last:border-b-0 hover:bg-muted/60 ${ticked ? 'bg-primary/5' : ''}`}
      onClick={onOpen}
      data-row={row.studentId}
    >
      {write ? (
        <td className="py-2 pr-2" onClick={(e) => e.stopPropagation()}>
          {tickable(row) ? (
            <Checkbox
              checked={ticked}
              disabled={!ticked && full}
              onCheckedChange={(on) => onTick(on === true)}
              aria-label={t.consent.tickPupil(row.fullName)}
              data-action="tick"
            />
          ) : null}
        </td>
      ) : null}
      <td className="py-2 pr-3">
        <button
          type="button"
          className="text-left font-medium hover:underline focus-visible:underline focus-visible:outline-none"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          aria-label={t.consent.open(row.fullName)}
          data-action="open-pupil"
        >
          {row.fullName}
        </button>
        <span className="block text-meta text-muted-foreground">{row.admissionNo}</span>
      </td>
      <td className="py-2 pr-3 text-muted-foreground">{classOf(row)}</td>
      <td className="py-2 pr-3 text-muted-foreground" data-part="guardian">
        {row.guardianName ? `${row.guardianName} (${row.guardianRelationship ?? ''})` : t.consent.noGuardian}
      </td>
      <td className="py-2 pr-3">
        <StateBadge row={row} t={t} locale={locale} />
      </td>
    </motion.tr>
  );
}

type PupilState = { kind: 'loading' } | { kind: 'failed'; status: number } | { kind: 'ready'; data: PupilConsent };
type PupilMode = 'view' | 'grant' | 'withdraw';

/*
 * A pupil, in one dialog (owner, 2026-11-12: a form opens in a dialog). The
 * header names them; the body scrolls - their standing and history, or the
 * form being filled; the footer holds the buttons, so it fits one screen.
 */
function PupilDialog({
  row,
  purpose,
  source,
  t,
  locale,
  write,
  onChanged,
}: {
  row: ConsentRegisterRow;
  purpose: ConsentPurpose;
  source: ConsentSource;
  t: Strings;
  locale: string;
  write: boolean;
  onChanged: () => void;
}) {
  const [state, setState] = useState<PupilState>({ kind: 'loading' });
  const [mode, setMode] = useState<PupilMode>('view');
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(
    (quiet: boolean) => {
      if (!quiet) setState({ kind: 'loading' });
      return source
        .pupil(row.studentId)
        .then((data) => setState({ kind: 'ready', data }))
        .catch((error: unknown) => {
          if (quiet) return;
          setState({ kind: 'failed', status: error instanceof ConsentError ? error.status : 0 });
        });
    },
    [source, row.studentId],
  );
  useEffect(() => {
    void load(false);
  }, [load]);

  const recorded = (message: string) => {
    setNotice(message);
    setMode('view');
    void load(true);
    onChanged();
  };

  const header = (
    <DialogHeader className="border-b border-border px-6 pb-4 pt-5">
      <DialogTitle className="text-[20px] font-extrabold tracking-tight">{row.fullName}</DialogTitle>
      <DialogDescription>
        {row.admissionNo} · {classOf(row)}
      </DialogDescription>
    </DialogHeader>
  );

  if (state.kind !== 'ready') {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-pupil-dialog={row.studentId}>
        {header}
        <div className="p-6">
          {state.kind === 'loading' ? (
            <div className="flex flex-col gap-3" data-part="pupil-loading" role="status" aria-label={t.consent.pupilLoading}>
              <Skeleton width="50%" height={20} />
              <Skeleton height={44} />
              <Skeleton height={44} />
              <Skeleton height={88} />
            </div>
          ) : (
            <div className="flex flex-col items-start gap-2" data-part="pupil-failed" role="alert">
              <p className="m-0 text-body">{state.status === 403 ? t.consent.notAllowed : t.consent.pupilFailed}</p>
              <Button size="sm" variant="secondary" onClick={() => void load(false)} data-action="retry-pupil">
                {t.consent.refresh}
              </Button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const { data } = state;
  const guardian = row.guardianName ? { name: row.guardianName, relationship: row.guardianRelationship ?? '' } : null;
  if (write && mode === 'grant') {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-pupil={data.studentId}>
        {header}
        <GrantForm
          studentId={data.studentId}
          name={data.studentName}
          purpose={purpose}
          guardian={guardian}
          source={source}
          t={t}
          onRecorded={recorded}
          onBack={() => setMode('view')}
        />
      </div>
    );
  }
  if (write && mode === 'withdraw') {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-pupil={data.studentId}>
        {header}
        <WithdrawForm
          studentId={data.studentId}
          name={data.studentName}
          purpose={purpose}
          guardian={guardian}
          source={source}
          t={t}
          onRecorded={recorded}
          onBack={() => setMode('view')}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-pupil={data.studentId}>
      {header}
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6">
        <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="notice">
          {notice}
        </p>

        <section aria-label={t.consent.standing} className="flex flex-col gap-1.5" data-part="standing">
          <h3 className="m-0 text-body font-semibold">{t.consent.standing}</h3>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {data.purposes.map((p) => (
              <li key={p.purpose} className="flex items-center justify-between gap-2" data-standing={p.purpose}>
                <span>{t.consent.purposes[p.purpose] ?? p.purpose}</span>
                <Badge tone={p.state === 'granted' ? 'paid' : p.state === 'withdrawn' ? 'highRisk' : 'pending'} data-state={p.state}>
                  {t.consent.states[p.state] ?? p.state}
                </Badge>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label={t.consent.historyHeading} className="flex flex-col gap-2" data-part="history">
          <h3 className="m-0 text-body font-semibold">{t.consent.historyHeading}</h3>
          {data.history.length === 0 ? (
            <p className="m-0 text-body text-muted-foreground" data-part="history-empty">
              {t.consent.historyEmpty}
            </p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {data.history.map((r, index) => (
                <motion.li
                  key={r.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.02, ease }}
                  className="rounded-inner border border-border px-3 py-2"
                  data-record={r.id}
                  data-decision={r.decision}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={r.decision === 'granted' ? 'paid' : 'highRisk'}>
                      {r.decision === 'granted' ? t.consent.recordGranted : t.consent.recordWithdrawn}
                    </Badge>
                    <span className="font-medium">{t.consent.purposes[r.purpose] ?? r.purpose}</span>
                    <span className="text-meta text-muted-foreground">{day(r.decidedAt, locale)}</span>
                  </div>
                  <p className="m-0 mt-1 text-meta text-muted-foreground">{t.consent.recordLine(r.givenByName, r.relationship)}</p>
                  <p className="m-0 text-meta text-muted-foreground">
                    {t.consent.recordMeta(
                      t.consent.methods[r.method] ?? r.method,
                      r.evidenceRef ?? t.consent.noEvidence,
                      r.noticeVersion ?? '-',
                      r.recordedBy,
                    )}
                  </p>
                </motion.li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {write ? (
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-card px-6 py-4">
          <Button variant="destructive" onClick={() => setMode('withdraw')} data-action="withdraw-open">
            {t.consent.withdrawStart}
          </Button>
          <Button onClick={() => setMode('grant')} data-action="grant-open">
            {t.consent.grantHeading}
          </Button>
        </footer>
      ) : null}
    </div>
  );
}

function PurposeSelect({
  id,
  value,
  onChange,
  t,
}: {
  id: string;
  value: ConsentPurpose;
  onChange: (p: ConsentPurpose) => void;
  t: Strings;
}) {
  return (
    <Select
      id={id}
      label={t.consent.purpose}
      value={value}
      onChange={(v) => onChange(v as ConsentPurpose)}
      options={PURPOSES.map((p) => ({ value: p, label: t.consent.purposes[p] ?? p }))}
    />
  );
}

function MethodSelect({
  id,
  value,
  onChange,
  t,
}: {
  id: string;
  value: ConsentMethod;
  onChange: (m: ConsentMethod) => void;
  t: Strings;
}) {
  return (
    <Select
      id={id}
      label={t.consent.method}
      value={value}
      onChange={(v) => onChange(v as ConsentMethod)}
      options={METHODS.map((m) => ({ value: m, label: t.consent.methods[m] ?? m }))}
    />
  );
}

function FormError({ error, t }: { error: unknown; t: Strings }) {
  const failure = writeFailure(t, error);
  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18, ease }}
      role="alert"
      className="rounded-inner border border-destructive/30 bg-destructive/10 px-3 py-2 text-body"
      data-part="form-error"
      data-status={error instanceof ConsentError ? error.status : 0}
    >
      <strong className="block">{failure.heading}</strong>
      {failure.said ? <span data-part="said">{failure.said}</span> : null}
    </motion.div>
  );
}

function Invalid({ text }: { text: string | null }) {
  return (
    <AnimatePresence initial={false}>
      {text ? (
        <motion.p
          key="invalid"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="alert"
          className="m-0 text-body text-destructive"
          data-part="invalid"
        >
          {text}
        </motion.p>
      ) : null}
    </AnimatePresence>
  );
}

/** The evidence a grant carries, for one pupil or many: method, reference, notice version, date and a note. */
function EvidenceFields({
  prefix,
  method,
  setMethod,
  evidence,
  setEvidence,
  evidenceHint,
  notice,
  setNotice,
  date,
  setDate,
  note,
  setNote,
  t,
}: {
  prefix: string;
  method: ConsentMethod;
  setMethod: (m: ConsentMethod) => void;
  evidence: string;
  setEvidence: (v: string) => void;
  evidenceHint: string;
  notice: string;
  setNotice: (v: string) => void;
  date: string;
  setDate: (v: string) => void;
  note: string;
  setNote: (v: string) => void;
  t: Strings;
}) {
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${prefix}-method`}>{t.consent.method}</Label>
        <MethodSelect id={`${prefix}-method`} value={method} onChange={setMethod} t={t} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${prefix}-evidence`}>{t.consent.evidence}</Label>
        <Input id={`${prefix}-evidence`} value={evidence} onChange={(e) => setEvidence(e.target.value)} maxLength={200} autoComplete="off" />
        <span className="text-meta text-muted-foreground">{evidenceHint}</span>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${prefix}-notice`}>{t.consent.notice}</Label>
          <Input id={`${prefix}-notice`} value={notice} onChange={(e) => setNotice(e.target.value)} maxLength={40} autoComplete="off" />
          <span className="text-meta text-muted-foreground">{t.consent.noticeHint}</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${prefix}-date`}>{t.consent.date}</Label>
          <DateInput id={`${prefix}-date`} value={date} max={todayOf()} onChange={(v) => setDate(v)} />
          <span className="text-meta text-muted-foreground">{t.consent.dateHint}</span>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${prefix}-note`}>{t.consent.note}</Label>
        <Input id={`${prefix}-note`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} autoComplete="off" />
      </div>
    </>
  );
}

function GrantForm({
  studentId,
  name,
  purpose,
  guardian,
  source,
  t,
  onRecorded,
  onBack,
}: {
  studentId: string;
  name: string;
  purpose: ConsentPurpose;
  guardian: { name: string; relationship: string } | null;
  source: ConsentSource;
  t: Strings;
  onRecorded: (message: string) => void;
  onBack: () => void;
}) {
  const [p, setP] = useState<ConsentPurpose>(purpose);
  // The guardian on file, as a start: the office corrects it when someone else signed.
  const [guardianName, setGuardianName] = useState(guardian?.name ?? '');
  const [relationship, setRelationship] = useState(guardian?.relationship ?? '');
  const [method, setMethod] = useState<ConsentMethod>('signed_form');
  const [evidence, setEvidence] = useState('');
  const [notice, setNotice] = useState('');
  const [date, setDate] = useState(() => todayOf());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  // One key per form: a second press of the button after a lost reply records nothing twice.
  const key = useRef(newKey());

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (!guardianName.trim() || !relationship.trim() || !evidence.trim() || !notice.trim()) {
      setInvalid(t.consent.required);
      return;
    }
    const decidedAt = decidedAtOf(date);
    if (!decidedAt) {
      setInvalid(t.consent.badDate);
      return;
    }
    setInvalid(null);
    setBusy(true);
    source
      .grant(studentId, {
        purpose: p,
        method,
        idempotencyKey: key.current,
        evidenceRef: evidence.trim(),
        noticeVersion: notice.trim(),
        decidedAt,
        givenByName: guardianName.trim(),
        relationship: relationship.trim(),
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      .then(() => {
        key.current = newKey();
        onRecorded(t.consent.granted(name, t.consent.purposes[p] ?? p));
      })
      .catch((e: unknown) => setError(e))
      .finally(() => setBusy(false));
  };

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" data-form="grant" noValidate>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-6">
        <div>
          <h3 className="m-0 text-body font-semibold">{t.consent.grantHeading}</h3>
          <p className="m-0 text-meta text-muted-foreground">{t.consent.grantLead}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="grant-purpose">{t.consent.purpose}</Label>
          <PurposeSelect id="grant-purpose" value={p} onChange={setP} t={t} />
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="grant-guardian">{t.consent.guardian}</Label>
            <Input id="grant-guardian" value={guardianName} onChange={(e) => setGuardianName(e.target.value)} maxLength={120} autoComplete="off" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="grant-relationship">{t.consent.relationship}</Label>
            <Input id="grant-relationship" value={relationship} onChange={(e) => setRelationship(e.target.value)} maxLength={40} autoComplete="off" />
          </div>
        </div>
        <EvidenceFields
          prefix="grant"
          {...{ method, setMethod, evidence, setEvidence, notice, setNotice, date, setDate, note, setNote, t }}
          evidenceHint={t.consent.evidenceHint}
        />
        <Invalid text={invalid} />
        <AnimatePresence initial={false}>{error ? <FormError key="error" error={error} t={t} /> : null}</AnimatePresence>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-card px-6 py-4">
        <Button type="button" variant="secondary" disabled={busy} onClick={onBack} data-action="grant-back">
          {t.consent.back}
        </Button>
        <Button type="submit" disabled={busy} data-action="record-grant">
          {busy ? t.consent.saving : t.consent.recordGrant}
        </Button>
      </footer>
    </form>
  );
}

function WithdrawForm({
  studentId,
  name,
  purpose,
  guardian,
  source,
  t,
  onRecorded,
  onBack,
}: {
  studentId: string;
  name: string;
  purpose: ConsentPurpose;
  guardian: { name: string; relationship: string } | null;
  source: ConsentSource;
  t: Strings;
  onRecorded: (message: string) => void;
  onBack: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [p, setP] = useState<ConsentPurpose>(purpose);
  const [guardianName, setGuardianName] = useState(guardian?.name ?? '');
  const [relationship, setRelationship] = useState(guardian?.relationship ?? '');
  const [method, setMethod] = useState<ConsentMethod>('in_person');
  const [evidence, setEvidence] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const key = useRef(newKey());

  const review = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!guardianName.trim() || !relationship.trim()) {
      setInvalid(t.consent.required);
      return;
    }
    setInvalid(null);
    setConfirming(true);
  };

  const confirm = () => {
    if (busy) return;
    setBusy(true);
    source
      .withdraw(studentId, {
        purpose: p,
        method,
        idempotencyKey: key.current,
        givenByName: guardianName.trim(),
        relationship: relationship.trim(),
        ...(evidence.trim() ? { evidenceRef: evidence.trim() } : {}),
      })
      .then(() => {
        key.current = newKey();
        setConfirming(false);
        onRecorded(t.consent.withdrawn(name, t.consent.purposes[p] ?? p));
      })
      .catch((e: unknown) => {
        // Back to the form, with the API's sentence above it.
        setConfirming(false);
        setError(e);
      })
      .finally(() => setBusy(false));
  };

  return (
    <form onSubmit={review} className="flex min-h-0 flex-1 flex-col" data-form="withdraw" noValidate>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-6">
        <div>
          <h3 className="m-0 text-body font-semibold">{t.consent.withdrawHeading}</h3>
          <p className="m-0 text-meta text-muted-foreground">{t.consent.withdrawLead}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="withdraw-purpose">{t.consent.purpose}</Label>
          <PurposeSelect id="withdraw-purpose" value={p} onChange={setP} t={t} />
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="withdraw-guardian">{t.consent.guardian}</Label>
            <Input id="withdraw-guardian" value={guardianName} onChange={(e) => setGuardianName(e.target.value)} maxLength={120} autoComplete="off" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="withdraw-relationship">{t.consent.relationship}</Label>
            <Input id="withdraw-relationship" value={relationship} onChange={(e) => setRelationship(e.target.value)} maxLength={40} autoComplete="off" />
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="withdraw-method">{t.consent.method}</Label>
          <MethodSelect id="withdraw-method" value={method} onChange={setMethod} t={t} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="withdraw-evidence">{t.consent.evidence}</Label>
          <Input id="withdraw-evidence" value={evidence} onChange={(e) => setEvidence(e.target.value)} maxLength={200} autoComplete="off" />
        </div>
        <Invalid text={invalid} />
        <AnimatePresence initial={false}>{error ? <FormError key="error" error={error} t={t} /> : null}</AnimatePresence>
        <AnimatePresence initial={false}>
          {confirming ? (
            <motion.div
              key="confirm"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease }}
              role="alertdialog"
              aria-label={t.consent.confirmTitle(t.consent.purposes[p] ?? p)}
              className="flex flex-col gap-2 rounded-inner border border-destructive/30 bg-destructive/10 px-3 py-3"
              data-part="confirm"
            >
              <strong>{t.consent.confirmTitle(t.consent.purposes[p] ?? p)}</strong>
              <span data-part="confirm-body">{t.consent.confirmBody}</span>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-card px-6 py-4">
        {confirming ? (
          <>
            <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => setConfirming(false)} data-action="cancel-withdraw">
              {t.consent.cancel}
            </Button>
            <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={confirm} data-action="confirm-withdraw">
              {busy ? t.consent.saving : t.consent.confirmAction}
            </Button>
          </>
        ) : (
          <>
            <Button type="button" variant="secondary" size="sm" onClick={onBack} data-action="withdraw-back">
              {t.consent.back}
            </Button>
            <Button type="submit" variant="destructive" size="sm" data-action="withdraw-review">
              {t.consent.withdrawStart}
            </Button>
          </>
        )}
      </footer>
    </form>
  );
}

/*
 * One set of evidence for every ticked pupil (S4-WEB-86). Who consented is not
 * asked: each pupil's record names their guardian on file, and the dialog says
 * up front how many have none and will be skipped. After the submit it shows
 * what was recorded and every pupil skipped, with the reason.
 */
function BulkGrant({
  rows,
  purpose,
  source,
  t,
  onRecorded,
  onClose,
}: {
  rows: ConsentRegisterRow[];
  purpose: ConsentPurpose;
  source: ConsentSource;
  t: Strings;
  onRecorded: () => void;
  onClose: () => void;
}) {
  const [method, setMethod] = useState<ConsentMethod>('signed_form');
  const [evidence, setEvidence] = useState('');
  const [notice, setNotice] = useState('');
  const [date, setDate] = useState(() => todayOf());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [result, setResult] = useState<ConsentBulkRecorded | null>(null);
  const key = useRef(newKey());
  const names = useMemo(() => new Map(rows.map((r) => [r.studentId, r.fullName])), [rows]);
  const unguarded = rows.filter((r) => !r.guardianName).length;
  const purposeName = t.consent.purposes[purpose] ?? purpose;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    if (!evidence.trim() || !notice.trim()) {
      setInvalid(t.consent.required);
      return;
    }
    const decidedAt = decidedAtOf(date);
    if (!decidedAt) {
      setInvalid(t.consent.badDate);
      return;
    }
    setInvalid(null);
    setBusy(true);
    source
      .bulkGrant({
        purpose,
        studentIds: rows.map((r) => r.studentId),
        method,
        idempotencyKey: key.current,
        evidenceRef: evidence.trim(),
        noticeVersion: notice.trim(),
        decidedAt,
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      .then((done) => {
        setResult(done);
        onRecorded();
      })
      .catch((e: unknown) => setError(e))
      .finally(() => setBusy(false));
  };

  const header = (
    <DialogHeader className="border-b border-border px-6 pb-4 pt-5">
      <DialogTitle className="text-[20px] font-extrabold tracking-tight">{t.consent.bulkTitle(rows.length, purposeName)}</DialogTitle>
      <DialogDescription>{t.consent.bulkLead}</DialogDescription>
    </DialogHeader>
  );

  if (result) {
    return (
      <div className="flex min-h-0 flex-1 flex-col" data-part="bulk-result">
        {header}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-6">
          <p className="m-0 text-body font-semibold" role="status" data-part="bulk-recorded">
            {t.consent.bulkDone(result.recorded)}
          </p>
          {result.replayed > 0 ? <p className="m-0 text-meta text-muted-foreground">{t.consent.bulkReplayed(result.replayed)}</p> : null}
          {result.skipped.length > 0 ? (
            <section className="flex flex-col gap-1.5" data-part="bulk-skipped">
              <h3 className="m-0 text-body font-semibold">{t.consent.bulkSkipped(result.skipped.length)}</h3>
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {result.skipped.map((s) => (
                  <li key={s.studentId} className="flex flex-wrap justify-between gap-2 border-b border-border py-1 last:border-b-0" data-skipped={s.studentId} data-reason={s.reason}>
                    <span className="font-medium">{s.fullName ?? names.get(s.studentId) ?? t.consent.unknownPupil}</span>
                    <span className="text-meta text-muted-foreground">{t.consent.skipReasons[s.reason] ?? s.reason}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
        <footer className="flex justify-end border-t border-border bg-card px-6 py-4">
          <Button onClick={onClose} data-action="bulk-done">
            {t.consent.done}
          </Button>
        </footer>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" data-form="bulk" noValidate>
      {header}
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-6">
        <p className="m-0 text-body" data-part="bulk-who">
          {t.consent.bulkWho(rows.slice(0, 3).map((r) => r.fullName), rows.length)}
        </p>
        {unguarded > 0 ? (
          <p className="m-0 rounded-inner border border-border bg-[var(--cos-state-loading-bg)] px-3 py-2 text-meta" data-part="bulk-unguarded">
            {t.consent.bulkNoGuardian(unguarded)}
          </p>
        ) : null}
        <EvidenceFields
          prefix="bulk"
          {...{ method, setMethod, evidence, setEvidence, notice, setNotice, date, setDate, note, setNote, t }}
          evidenceHint={t.consent.bulkEvidenceHint}
        />
        <Invalid text={invalid} />
        <AnimatePresence initial={false}>{error ? <FormError key="error" error={error} t={t} /> : null}</AnimatePresence>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-card px-6 py-4">
        <Button type="button" variant="secondary" disabled={busy} onClick={onClose} data-action="bulk-cancel">
          {t.consent.cancel}
        </Button>
        <Button type="submit" disabled={busy} data-action="bulk-record">
          {busy ? t.consent.saving : t.consent.bulkRecord(rows.length)}
        </Button>
      </footer>
    </form>
  );
}

/** The same card in grey, so nothing moves when the data lands. */
function ConsentSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-part="skeleton">
      <div className="flex flex-wrap gap-1.5">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} width={150} height={32} />
        ))}
      </div>
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton width="35%" height={18} />
        <div className="flex flex-wrap gap-1.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} width={110} height={28} />
          ))}
        </div>
        <Skeleton width="40%" height={36} />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} height={44} />
        ))}
      </Card>
    </div>
  );
}
