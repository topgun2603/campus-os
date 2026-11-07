import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle, Input, Label } from '../ui/index.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { classOf, classesIn, decidedAtOf, newKey, todayOf } from './consent.js';
import { ConsentError, METHODS, PURPOSES } from './consent.source.js';
import type {
  ConsentGap,
  ConsentGapPage,
  ConsentMethod,
  ConsentPurpose,
  ConsentSource,
  PupilConsent,
} from './consent.source.js';
import { DateInput } from '../ui/index.js';

/**
 * /consent: which pupils the school still lacks consent for, a pupil's
 * append-only consent history, and recording a grant or a withdrawal (S4-WEB-11).
 * The console's half of S4-API-06.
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
  gaps,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  gaps: ConsentGapPage | null;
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
  if (!gaps) return { kind: 'loading' };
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
  const [gaps, setGaps] = useState<ConsentGapPage | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [klass, setKlass] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  const asked = useRef(purpose);
  asked.current = purpose;
  const token = useRef(0);

  const read = useCallback(
    (quiet: boolean) => {
      const mine = ++token.current;
      if (!quiet) {
        setFailure(null);
        setGaps(null);
      }
      return source
        .gaps(asked.current)
        .then((next) => {
          if (mine !== token.current) return;
          setGaps(next);
          setLoadedAt(new Date());
        })
        .catch((error: unknown) => {
          if (mine !== token.current || quiet) return;
          setFailure(error instanceof ConsentError ? error.status : 0);
          setOffline(isOffline());
        });
    },
    [source],
  );
  const load = useCallback(() => void read(false), [read]);
  useEffect(load, [load]);

  const choosePurpose = (next: ConsentPurpose) => {
    if (next === purpose) return;
    asked.current = next;
    setPurpose(next);
    setKlass('');
    void read(false);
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

  const status = consentStatus({ t, gaps, failure, offline, roles: user.roles, onRetry: load });
  const write = mayWrite && !offline;
  const classes = useMemo(() => (gaps ? classesIn(gaps.items) : []), [gaps]);
  const shown = useMemo(
    () => (gaps ? gaps.items.filter((g) => !klass || classOf(g) === klass) : []),
    [gaps, klass],
  );

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="consent">
      <header className="min-w-0">
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.consent.title}</h1>
        <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.consent.lead}</p>
      </header>

      <Screen
        status={status}
        {...(offline && gaps && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<ConsentSkeleton />}
      >
        {gaps ? (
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

            <div className="grid gap-[var(--cos-space-base)] lg:grid-cols-[minmax(0,1.2fr)_minmax(320px,1fr)]">
              <Card pad="default" className="flex min-w-0 flex-col gap-3" data-panel="gaps">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <CardTitle>{t.consent.gapsHeading}</CardTitle>
                    <CardDescription data-part="gap-count">{t.consent.gapsCount(shown.length, gaps.total)}</CardDescription>
                  </div>
                  {classes.length > 1 ? (
                    <div className="flex min-w-[200px] flex-col gap-1.5">
                      <Label htmlFor="consent-class">{t.consent.classFilter}</Label>
                      <select
                        id="consent-class"
                        value={klass}
                        onChange={(e) => setKlass(e.target.value)}
                        className="h-10 rounded-inner border border-border-strong bg-card px-3 text-body text-foreground"
                      >
                        <option value="">{t.consent.allClasses}</option>
                        {classes.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                </div>

                {gaps.items.length === 0 ? (
                  <p className="m-0 text-body text-muted-foreground" data-part="no-gaps">
                    {t.consent.noGaps(t.consent.purposes[purpose] ?? purpose)}
                  </p>
                ) : shown.length === 0 ? (
                  <p className="m-0 text-body text-muted-foreground" data-part="no-gaps-in-class">
                    {t.consent.noGapsInClass}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-body" data-part="gap-table">
                      <thead>
                        <tr className="text-meta text-muted-foreground">
                          <th className="py-1.5 pr-3 font-semibold">{t.consent.colPupil}</th>
                          <th className="py-1.5 pr-3 font-semibold">{t.consent.colAdmission}</th>
                          <th className="py-1.5 pr-3 font-semibold">{t.consent.colClass}</th>
                          <th className="py-1.5 pr-3 font-semibold">{t.consent.colState}</th>
                          <th className="py-1.5" />
                        </tr>
                      </thead>
                      <tbody>
                        {shown.map((gap, index) => (
                          <GapRow
                            key={gap.studentId}
                            gap={gap}
                            index={index}
                            t={t}
                            locale={locale}
                            active={selected === gap.studentId}
                            onOpen={() => setSelected(gap.studentId)}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              <Card pad="default" className="flex min-w-0 flex-col gap-4" data-panel="pupil">
                {selected ? (
                  <PupilPanel
                    key={selected}
                    studentId={selected}
                    purpose={purpose}
                    source={source}
                    t={t}
                    locale={locale}
                    write={write}
                    onChanged={() => void read(true)}
                  />
                ) : (
                  <p className="m-0 text-body text-muted-foreground" data-part="pick-pupil">
                    {t.consent.pickPupil}
                  </p>
                )}
              </Card>
            </div>
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

function GapRow({
  gap,
  index,
  t,
  locale,
  active,
  onOpen,
}: {
  gap: ConsentGap;
  index: number;
  t: Strings;
  locale: string;
  active: boolean;
  onOpen: () => void;
}) {
  return (
    <motion.tr
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.02, ease }}
      className={active ? 'bg-muted' : undefined}
      data-gap={gap.studentId}
    >
      <td className="py-2 pr-3 font-medium">{gap.fullName}</td>
      <td className="py-2 pr-3 text-muted-foreground">{gap.admissionNo}</td>
      <td className="py-2 pr-3 text-muted-foreground">{classOf(gap)}</td>
      <td className="py-2 pr-3">
        {gap.state === 'withdrawn' ? (
          <Badge tone="highRisk" data-state="withdrawn">
            {t.consent.stateWithdrawn(gap.since ? day(gap.since, locale) : '')}
          </Badge>
        ) : (
          <Badge tone="pending" data-state="none">
            {t.consent.stateNone}
          </Badge>
        )}
      </td>
      <td className="py-2 text-right">
        <Button size="sm" variant="secondary" onClick={onOpen} aria-label={t.consent.open(gap.fullName)} data-action="open-pupil">
          {t.consent.open(gap.fullName)}
        </Button>
      </td>
    </motion.tr>
  );
}

type PupilState = { kind: 'loading' } | { kind: 'failed'; status: number } | { kind: 'ready'; data: PupilConsent };

function PupilPanel({
  studentId,
  purpose,
  source,
  t,
  locale,
  write,
  onChanged,
}: {
  studentId: string;
  purpose: ConsentPurpose;
  source: ConsentSource;
  t: Strings;
  locale: string;
  write: boolean;
  onChanged: () => void;
}) {
  const [state, setState] = useState<PupilState>({ kind: 'loading' });
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(
    (quiet: boolean) => {
      if (!quiet) setState({ kind: 'loading' });
      return source
        .pupil(studentId)
        .then((data) => setState({ kind: 'ready', data }))
        .catch((error: unknown) => {
          if (quiet) return;
          setState({ kind: 'failed', status: error instanceof ConsentError ? error.status : 0 });
        });
    },
    [source, studentId],
  );
  useEffect(() => {
    void load(false);
  }, [load]);

  const recorded = (message: string) => {
    setNotice(message);
    void load(true);
    onChanged();
  };

  if (state.kind === 'loading') {
    return (
      <div className="flex flex-col gap-3" data-part="pupil-loading" role="status" aria-label={t.consent.pupilLoading}>
        <Skeleton width="50%" height={20} />
        <Skeleton height={44} />
        <Skeleton height={44} />
        <Skeleton height={88} />
      </div>
    );
  }
  if (state.kind === 'failed') {
    return (
      <div className="flex flex-col items-start gap-2" data-part="pupil-failed" role="alert">
        <p className="m-0 text-body">{state.status === 403 ? t.consent.notAllowed : t.consent.pupilFailed}</p>
        <Button size="sm" variant="secondary" onClick={() => void load(false)} data-action="retry-pupil">
          {t.consent.refresh}
        </Button>
      </div>
    );
  }

  const { data } = state;
  return (
    <div className="flex flex-col gap-4" data-pupil={data.studentId}>
      <div>
        <CardTitle>{data.studentName}</CardTitle>
        <CardDescription>{data.admissionNo}</CardDescription>
      </div>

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

      {write ? (
        <>
          <GrantForm studentId={data.studentId} name={data.studentName} purpose={purpose} source={source} t={t} onRecorded={recorded} />
          <WithdrawForm studentId={data.studentId} name={data.studentName} purpose={purpose} source={source} t={t} onRecorded={recorded} />
        </>
      ) : null}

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
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value as ConsentPurpose)}
      className="h-10 rounded-inner border border-border-strong bg-card px-3 text-body text-foreground"
    >
      {PURPOSES.map((p) => (
        <option key={p} value={p}>
          {t.consent.purposes[p]}
        </option>
      ))}
    </select>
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
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value as ConsentMethod)}
      className="h-10 rounded-inner border border-border-strong bg-card px-3 text-body text-foreground"
    >
      {METHODS.map((m) => (
        <option key={m} value={m}>
          {t.consent.methods[m]}
        </option>
      ))}
    </select>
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

function GrantForm({
  studentId,
  name,
  purpose,
  source,
  t,
  onRecorded,
}: {
  studentId: string;
  name: string;
  purpose: ConsentPurpose;
  source: ConsentSource;
  t: Strings;
  onRecorded: (message: string) => void;
}) {
  const [p, setP] = useState<ConsentPurpose>(purpose);
  const [guardian, setGuardian] = useState('');
  const [relationship, setRelationship] = useState('');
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
    if (!guardian.trim() || !relationship.trim() || !evidence.trim() || !notice.trim()) {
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
        givenByName: guardian.trim(),
        relationship: relationship.trim(),
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      .then(() => {
        key.current = newKey();
        setEvidence('');
        setNote('');
        onRecorded(t.consent.granted(name, t.consent.purposes[p] ?? p));
      })
      .catch((e: unknown) => setError(e))
      .finally(() => setBusy(false));
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2.5" data-form="grant" noValidate>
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
          <Input id="grant-guardian" value={guardian} onChange={(e) => setGuardian(e.target.value)} maxLength={120} autoComplete="off" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="grant-relationship">{t.consent.relationship}</Label>
          <Input id="grant-relationship" value={relationship} onChange={(e) => setRelationship(e.target.value)} maxLength={40} autoComplete="off" />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="grant-method">{t.consent.method}</Label>
        <MethodSelect id="grant-method" value={method} onChange={setMethod} t={t} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="grant-evidence">{t.consent.evidence}</Label>
        <Input id="grant-evidence" value={evidence} onChange={(e) => setEvidence(e.target.value)} maxLength={200} autoComplete="off" />
        <span className="text-meta text-muted-foreground">{t.consent.evidenceHint}</span>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="grant-notice">{t.consent.notice}</Label>
          <Input id="grant-notice" value={notice} onChange={(e) => setNotice(e.target.value)} maxLength={40} autoComplete="off" />
          <span className="text-meta text-muted-foreground">{t.consent.noticeHint}</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="grant-date">{t.consent.date}</Label>
          <DateInput id="grant-date" value={date} max={todayOf()} onChange={(v) => setDate(v)} />
          <span className="text-meta text-muted-foreground">{t.consent.dateHint}</span>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="grant-note">{t.consent.note}</Label>
        <Input id="grant-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} autoComplete="off" />
      </div>
      <AnimatePresence initial={false}>
        {invalid ? (
          <motion.p
            key="invalid"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="alert"
            className="m-0 text-body text-destructive"
            data-part="invalid"
          >
            {invalid}
          </motion.p>
        ) : null}
        {error ? <FormError key="error" error={error} t={t} /> : null}
      </AnimatePresence>
      <div>
        <Button type="submit" disabled={busy} data-action="record-grant">
          {busy ? t.consent.saving : t.consent.recordGrant}
        </Button>
      </div>
    </form>
  );
}

function WithdrawForm({
  studentId,
  name,
  purpose,
  source,
  t,
  onRecorded,
}: {
  studentId: string;
  name: string;
  purpose: ConsentPurpose;
  source: ConsentSource;
  t: Strings;
  onRecorded: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [p, setP] = useState<ConsentPurpose>(purpose);
  const [guardian, setGuardian] = useState('');
  const [relationship, setRelationship] = useState('');
  const [method, setMethod] = useState<ConsentMethod>('in_person');
  const [evidence, setEvidence] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const key = useRef(newKey());

  const review = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!guardian.trim() || !relationship.trim()) {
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
        givenByName: guardian.trim(),
        relationship: relationship.trim(),
        ...(evidence.trim() ? { evidenceRef: evidence.trim() } : {}),
      })
      .then(() => {
        key.current = newKey();
        setConfirming(false);
        setOpen(false);
        setGuardian('');
        setRelationship('');
        setEvidence('');
        onRecorded(t.consent.withdrawn(name, t.consent.purposes[p] ?? p));
      })
      .catch((e: unknown) => {
        // Back to the form, with the API's sentence above it.
        setConfirming(false);
        setError(e);
      })
      .finally(() => setBusy(false));
  };

  if (!open) {
    return (
      <div data-form="withdraw-closed">
        <Button variant="destructive" size="sm" onClick={() => setOpen(true)} data-action="withdraw-open">
          {t.consent.withdrawStart}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={review} className="flex flex-col gap-2.5" data-form="withdraw" noValidate>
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
          <Input id="withdraw-guardian" value={guardian} onChange={(e) => setGuardian(e.target.value)} maxLength={120} autoComplete="off" />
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
      <AnimatePresence initial={false}>
        {invalid ? (
          <motion.p
            key="invalid"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="alert"
            className="m-0 text-body text-destructive"
            data-part="invalid"
          >
            {invalid}
          </motion.p>
        ) : null}
        {error ? <FormError key="error" error={error} t={t} /> : null}
      </AnimatePresence>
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
            <div className="flex gap-2">
              <Button variant="destructive" size="sm" disabled={busy} onClick={confirm} data-action="confirm-withdraw">
                {busy ? t.consent.saving : t.consent.confirmAction}
              </Button>
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirming(false)} data-action="cancel-withdraw">
                {t.consent.cancel}
              </Button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
      {!confirming ? (
        <div className="flex gap-2">
          <Button type="submit" variant="destructive" size="sm" data-action="withdraw-review">
            {t.consent.withdrawStart}
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(false)} data-action="withdraw-close">
            {t.consent.cancel}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

/** The same cards in grey, so nothing moves when the data lands. */
function ConsentSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-part="skeleton">
      <div className="flex flex-wrap gap-1.5">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} width={150} height={32} />
        ))}
      </div>
      <div className="grid gap-[var(--cos-space-base)] lg:grid-cols-[minmax(0,1.2fr)_minmax(320px,1fr)]">
        <Card pad="default" className="flex flex-col gap-3">
          <Skeleton width="35%" height={18} />
          <Skeleton height={44} />
          <Skeleton height={44} />
          <Skeleton height={44} />
        </Card>
        <Card pad="default" className="flex flex-col gap-3">
          <Skeleton width="60%" height={16} />
          <Skeleton height={80} />
        </Card>
      </div>
    </div>
  );
}
