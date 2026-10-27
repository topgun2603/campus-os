import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle, Input, Label } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { KINDS, byMonth, dayLabel, daysBetween, formProblem, monthLabel } from './calendar.js';
import type { FormProblem } from './calendar.js';
import { CalendarError } from './calendar.source.js';
import type { CalendarEntry, CalendarKind, CalendarSource, SchoolCalendar } from './calendar.source.js';

/**
 * /calendar: the school's holidays, closures, exam days and events (S3-WEB-11).
 *
 * The console's half of S3-API-34. Everybody who belongs to a campus reads it;
 * writing is a grant, never a role: W on `attendance`, and the API also wants
 * the grant to reach the whole campus. The screen holds only the strongest
 * level (`useModules`) and offers the controls to W and A; whatever the API
 * still refuses - a class teacher's narrower reach, say - it shows in the
 * API's own words. The API remains the boundary.
 */
const MODULE = 'attendance';

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** The sentence for a form problem, in the reader's language. */
export function problemText(t: Strings, problem: FormProblem): string {
  return t.calendar.problems[problem];
}

/** What to say about a refused or failed write. The API's sentence wins; it names the mistake. */
export function writeFailure(t: Strings, error: unknown, fallback: string): string {
  if (error instanceof CalendarError) {
    if (error.status === 0) return t.calendar.offlineWrite;
    if (error.said) return error.said;
  }
  return fallback;
}

/** Which of the five states the screen is in. Offline is the banner above, not a state. */
export function calendarStatus({
  t,
  calendar,
  failure,
  offline,
  roles,
  mayWrite,
  onRetry,
}: {
  t: Strings;
  calendar: SchoolCalendar | null;
  failure: number | null;
  offline: boolean;
  /** Whether the person is offered the form: a writer with nothing yet still gets to add the first entry. */
  mayWrite: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.calendar.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.calendar.offline : t.calendar.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!calendar) return { kind: 'loading' };
  // Nothing to read, and no form to put the first entry on with: an empty page.
  if (calendar.entries.length === 0 && (calendar.campuses.length === 0 || !mayWrite)) {
    return { kind: 'empty', what: t.calendar.empty, action: t.calendar.refresh, onAction: onRetry, note: t.calendar.emptyLead };
  }
  return { kind: 'ready' };
}

/** The strongest level held on attendance; undefined with no modules context, null without the module. */
export function useCalendarLevel(): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === MODULE)?.level ?? null;
}

const ease = [0.22, 1, 0.36, 1] as const;

const KIND_TONE: Record<CalendarKind, 'highRisk' | 'pending' | 'selected' | 'paid'> = {
  holiday: 'paid',
  non_working: 'highRisk',
  exam: 'pending',
  event: 'selected',
};

const selectClass =
  'h-10 w-full rounded-inner border border-border-strong bg-card px-3 text-body text-foreground disabled:opacity-60';

export function CalendarScreen({ source }: { source: CalendarSource }) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const level = useCalendarLevel();
  /** Whether to offer the controls at all. No modules context shows them and lets the API decide. */
  const mayWrite = level === undefined || level === 'W' || level === 'A';

  const [calendar, setCalendar] = useState<SchoolCalendar | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [campusId, setCampusId] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  const token = useRef(0);
  const read = useCallback(
    (quiet: boolean) => {
      const mine = ++token.current;
      if (!quiet) {
        setFailure(null);
        setCalendar(null);
      }
      return source
        .read()
        .then((next) => {
          if (mine !== token.current) return;
          setCalendar(next);
          setLoadedAt(new Date());
        })
        .catch((error: unknown) => {
          if (mine !== token.current) return;
          // A re-read after a save that fails leaves what is on screen alone.
          if (quiet) return;
          setFailure(error instanceof CalendarError ? error.status : 0);
          setOffline(isOffline());
        });
    },
    [source],
  );
  const load = useCallback(() => void read(false), [read]);

  useEffect(load, [load]);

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

  const status = calendarStatus({ t, calendar, failure, offline, roles: user.roles, mayWrite, onRetry: load });
  const write = mayWrite && !offline;
  /** After a write: the server's calendar replaces ours, so the list is what the apps will see. */
  const changed = (): void => {
    void read(true);
  };

  const shown = calendar ? calendar.entries.filter((e) => !campusId || e.branchId === campusId) : [];
  const campusName = (id: string) => calendar?.campuses.find((c) => c.id === id)?.name ?? '';

  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-screen="calendar">
      <header className="min-w-0">
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.calendar.title}</h1>
        <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.calendar.lead}</p>
      </header>

      <Screen
        status={status}
        {...(offline && calendar && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<CalendarSkeleton />}
      >
        {calendar ? (
          <div className="flex flex-col gap-[var(--ais-space-base)]">
            {!mayWrite ? (
              <p
                className="m-0 rounded-inner border border-border bg-[var(--ais-state-loading-bg)] px-3 py-2 text-body text-muted-foreground"
                data-part="read-only"
              >
                {t.calendar.readOnly}
              </p>
            ) : offline ? (
              <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
                {t.calendar.offlineWrite}
              </p>
            ) : null}

            {write ? (
              <EntryForm
                mode="add"
                campuses={calendar.campuses}
                t={t}
                onSubmit={(f) =>
                  source
                    .create({
                      branchId: f.branchId,
                      kind: f.kind,
                      title: f.title.trim(),
                      ...(f.note.trim() ? { note: f.note.trim() } : {}),
                      startsOn: f.startsOn,
                      ...(f.endsOn ? { endsOn: f.endsOn } : {}),
                    })
                    .then(changed)
                }
              />
            ) : null}

            <Card pad="default" className="flex flex-col gap-3" data-panel="entries">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <CardTitle>{t.calendar.title}</CardTitle>
                  <CardDescription>{t.calendar.emptyLead}</CardDescription>
                </div>
                {calendar.campuses.length > 1 ? (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="calendar-campus">{t.calendar.campus}</Label>
                    <select
                      id="calendar-campus"
                      className={selectClass}
                      value={campusId}
                      onChange={(e) => {
                        setCampusId(e.target.value);
                        setEditing(null);
                      }}
                    >
                      <option value="">{t.calendar.allCampuses}</option>
                      {calendar.campuses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
              </div>

              {shown.length === 0 ? (
                <p className="m-0 text-body text-muted-foreground" data-part="no-entries">
                  {campusId ? t.calendar.filteredEmpty : t.calendar.empty}
                </p>
              ) : (
                byMonth(shown).map((group) => (
                  <section key={group.month} className="flex flex-col gap-2" data-month={group.month}>
                    <h2 className="m-0 text-row-title font-bold">{monthLabel(group.month, locale)}</h2>
                    <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={monthLabel(group.month, locale)}>
                      {group.entries.map((entry, index) => (
                        <motion.li
                          key={entry.id}
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.02, ease }}
                          data-entry={entry.id}
                        >
                          <EntryRow
                            entry={entry}
                            campus={calendar.campuses.length > 1 ? campusName(entry.branchId) : ''}
                            write={write}
                            editing={editing === entry.id}
                            locale={locale}
                            t={t}
                            onEdit={() => setEditing(entry.id)}
                            onClose={() => setEditing(null)}
                            onSave={(f) =>
                              source
                                .update(entry.id, {
                                  kind: f.kind,
                                  title: f.title.trim(),
                                  note: f.note.trim() ? f.note.trim() : null,
                                  startsOn: f.startsOn,
                                  endsOn: f.endsOn || f.startsOn,
                                })
                                .then(() => {
                                  setEditing(null);
                                  changed();
                                })
                            }
                            onRemove={() => source.remove(entry.id).then(changed)}
                          />
                        </motion.li>
                      ))}
                    </ul>
                  </section>
                ))
              )}
            </Card>
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

/** The form card and the list card, in grey, so nothing moves when the data lands. */
function CalendarSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-part="skeleton">
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton width="30%" height={18} />
        <Skeleton height={40} />
        <Skeleton width={140} height={36} />
      </Card>
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton width="25%" height={18} />
        <Skeleton height={56} />
        <Skeleton height={56} />
        <Skeleton height={56} />
      </Card>
    </div>
  );
}

interface FormValues {
  branchId: string;
  kind: CalendarKind;
  title: string;
  note: string;
  startsOn: string;
  endsOn: string;
}

/** One entry, with its dates, kind and whether the school is shut. */
function EntryRow({
  entry,
  campus,
  write,
  editing,
  locale,
  t,
  onEdit,
  onClose,
  onSave,
  onRemove,
}: {
  entry: CalendarEntry;
  campus: string;
  write: boolean;
  editing: boolean;
  locale: string;
  t: Strings;
  onEdit: () => void;
  onClose: () => void;
  onSave: (f: FormValues) => Promise<unknown>;
  onRemove: () => Promise<unknown>;
}) {
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const one = entry.startsOn === entry.endsOn;
  const length = daysBetween(entry.startsOn, entry.endsOn) + 1;
  const when = one
    ? dayLabel(entry.startsOn, locale)
    : t.calendar.range(dayLabel(entry.startsOn, locale), dayLabel(entry.endsOn, locale));

  const remove = () => {
    setRemoving(true);
    setError(null);
    onRemove()
      .then(() => {
        if (mounted.current) setAsking(false);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e, t.calendar.removeFailed));
      })
      .finally(() => {
        if (mounted.current) setRemoving(false);
      });
  };

  return (
    <div
      className={cn('rounded-inner border border-border bg-card p-3', editing && 'border-border-strong')}
      data-part="entry"
      data-kind={entry.kind}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-[140px]">
          <p className="m-0 text-body font-semibold" data-part="when">
            {when}
          </p>
          <p className="m-0 text-meta text-muted-foreground">{t.calendar.days(length)}</p>
        </div>
        <div className="min-w-0 flex-1">
          <p className="m-0 text-row-title font-semibold" data-part="title">
            {entry.title}
          </p>
          {entry.note ? <p className="m-0 text-meta text-muted-foreground">{entry.note}</p> : null}
          {campus ? (
            <p className="m-0 text-meta text-muted-foreground" data-part="campus">
              {campus}
            </p>
          ) : null}
        </div>
        <Badge tone={KIND_TONE[entry.kind]} data-part="kind">
          {t.calendar.kinds[entry.kind]}
        </Badge>
        <span className="text-meta text-muted-foreground" data-part="closed">
          {entry.schoolClosed ? t.calendar.closed : t.calendar.open}
        </span>
        {write && !editing && !asking ? (
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onEdit} data-action="edit-entry">
              {t.calendar.edit}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setAsking(true)} data-action="remove-entry">
              {t.calendar.remove}
            </Button>
          </div>
        ) : null}
      </div>

      <AnimatePresence initial={false}>
        {asking && write ? (
          <motion.div
            key="ask"
            className="mt-3 flex flex-wrap items-center gap-3 overflow-hidden"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease }}
            data-part="remove-ask"
          >
            <p className="m-0 text-body">{t.calendar.removeAsk(entry.title)}</p>
            <Button variant="destructive" size="sm" disabled={removing} onClick={remove} data-action="confirm-remove">
              {removing ? t.calendar.removing : t.calendar.remove}
            </Button>
            <Button variant="ghost" size="sm" disabled={removing} onClick={() => setAsking(false)} data-action="keep-entry">
              {t.calendar.removeKeep}
            </Button>
          </motion.div>
        ) : null}
        {error ? (
          <motion.p
            key="remove-error"
            role="alert"
            className="m-0 mt-2 text-body text-destructive"
            data-part="remove-error"
            initial={{ opacity: 0, y: -2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15, ease }}
          >
            {error}
          </motion.p>
        ) : null}
        {editing && write ? (
          <motion.div
            key="editor"
            className="mt-3 overflow-hidden"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease }}
          >
            <EntryForm
              mode="edit"
              campuses={[]}
              initial={{
                branchId: entry.branchId,
                kind: entry.kind,
                title: entry.title,
                note: entry.note ?? '',
                startsOn: entry.startsOn,
                endsOn: one ? '' : entry.endsOn,
              }}
              t={t}
              onSubmit={onSave}
              onCancel={onClose}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/** Adds an entry, or changes one: the same fields, checked as the API checks them. */
function EntryForm({
  mode,
  campuses,
  initial,
  t,
  onSubmit,
  onCancel,
}: {
  mode: 'add' | 'edit';
  campuses: readonly { id: string; name: string }[];
  initial?: FormValues;
  t: Strings;
  onSubmit: (f: FormValues) => Promise<unknown>;
  onCancel?: () => void;
}) {
  const blank: FormValues = {
    branchId: campuses[0]?.id ?? '',
    kind: 'holiday',
    title: '',
    note: '',
    startsOn: '',
    endsOn: '',
  };
  const [values, setValues] = useState<FormValues>(initial ?? blank);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setSaved(false);
  };
  const problem = formProblem(values);
  const shown = touched && problem ? problemText(t, problem) : null;
  const idPrefix = mode === 'add' ? 'add' : 'edit';

  const submit = () => {
    setTouched(true);
    if (problem || saving) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    onSubmit(values)
      .then(() => {
        if (!mounted.current) return;
        setSaved(true);
        if (mode === 'add') {
          setValues({ ...blank, branchId: values.branchId, kind: values.kind });
          setTouched(false);
        }
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e, t.calendar.saveFailed));
      })
      .finally(() => {
        if (mounted.current) setSaving(false);
      });
  };

  const body = (
    <form
      className="flex flex-col gap-3"
      data-form={mode}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        {mode === 'add' ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-campus`}>{t.calendar.campus}</Label>
            <select
              id={`${idPrefix}-campus`}
              className={selectClass}
              value={values.branchId}
              onChange={(e) => set('branchId', e.target.value)}
            >
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-kind`}>{t.calendar.kind}</Label>
          <select
            id={`${idPrefix}-kind`}
            className={selectClass}
            value={values.kind}
            onChange={(e) => set('kind', e.target.value as CalendarKind)}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t.calendar.kinds[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5 md:col-span-2">
          <Label htmlFor={`${idPrefix}-title`}>{t.calendar.entryTitle}</Label>
          <Input
            id={`${idPrefix}-title`}
            value={values.title}
            maxLength={120}
            autoComplete="off"
            aria-invalid={touched && problem === 'title' ? true : undefined}
            onChange={(e) => set('title', e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5 md:col-span-2">
          <Label htmlFor={`${idPrefix}-note`}>{t.calendar.note}</Label>
          <Input
            id={`${idPrefix}-note`}
            value={values.note}
            maxLength={500}
            autoComplete="off"
            onChange={(e) => set('note', e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-starts`}>{t.calendar.startsOn}</Label>
          <Input
            id={`${idPrefix}-starts`}
            type="date"
            value={values.startsOn}
            aria-invalid={touched && problem === 'start' ? true : undefined}
            onChange={(e) => set('startsOn', e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-ends`}>{t.calendar.endsOn}</Label>
          <Input
            id={`${idPrefix}-ends`}
            type="date"
            value={values.endsOn}
            aria-describedby={`${idPrefix}-ends-hint`}
            aria-invalid={touched && (problem === 'end' || problem === 'order' || problem === 'span') ? true : undefined}
            onChange={(e) => set('endsOn', e.target.value)}
          />
          <p id={`${idPrefix}-ends-hint`} className="m-0 text-meta text-muted-foreground">
            {t.calendar.endsHint}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          size={mode === 'add' ? 'default' : 'sm'}
          disabled={saving}
          data-action={mode === 'add' ? 'add-entry' : 'save-entry'}
        >
          {saving ? t.calendar.saving : mode === 'add' ? t.calendar.add : t.calendar.save}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onCancel} data-action="cancel-edit">
            {t.calendar.cancel}
          </Button>
        ) : null}
        <AnimatePresence initial={false} mode="wait">
          {shown ? (
            <motion.p
              key="problem"
              role="alert"
              className="m-0 text-body text-destructive"
              data-part="problem"
              initial={{ opacity: 0, y: -2 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15, ease }}
            >
              {shown}
            </motion.p>
          ) : error ? (
            <motion.p
              key="error"
              role="alert"
              className="m-0 text-body text-destructive"
              data-part="save-error"
              initial={{ opacity: 0, y: -2 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15, ease }}
            >
              {error}
            </motion.p>
          ) : saved ? (
            <motion.p
              key="saved"
              role="status"
              className="m-0 text-body text-muted-foreground"
              data-part="saved"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            >
              {t.calendar.saved}
            </motion.p>
          ) : null}
        </AnimatePresence>
      </div>
    </form>
  );

  if (mode === 'edit') return body;
  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="add">
      <div>
        <CardTitle>{t.calendar.addTitle}</CardTitle>
        <CardDescription>{t.calendar.addLead}</CardDescription>
      </div>
      {body}
    </Card>
  );
}
