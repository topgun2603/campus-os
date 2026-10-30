import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { CalendarCheck, CalendarDays, CalendarX, FileText, Plus, Sun } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  DatePicker,
  Input,
  Label,
  Select,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  StatCard,
  StatRow,
  tintSolid,
  tintWash,
} from '../ui/index.js';
import type { Tint } from '../ui/index.js';
import { MonthCalendar } from './MonthCalendar.js';
import { cn } from '../lib/cn.js';
import { GoLink } from '../lib/go.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { dayLabel, monthLabel } from '../calendar/calendar.js';
import {
  STATUS_TONE,
  chipsFor,
  classesAt,
  daysBetween,
  draftOf,
  emptyForm,
  eventsOn,
  formFromEvent,
  formProblem,
  holidaysOn,
  monthOf,
  monthWindow,
  patchOf,
  realDay,
  shiftMonth,
  sortEvents,
  tally,
  timeSpan,
  todayLocal,
} from './events.js';
import type { EventForm, EventProblem } from './events.js';
import { EventsError } from './events.source.js';
import type { AudienceClass, CalendarEntry, EventsSnapshot, EventsSource, SchoolEvent } from './events.source.js';

/**
 * /events: what the school puts on, for a campus, a class or a section, and the
 * holidays beside it (S4-WEB-05). The console's half of S4-API-04.
 *
 * Reading is `events` R and writing is W - a grant, never a role name. The
 * screen offers the controls to W and A and shows whatever the API still
 * refuses - an audience the grant does not reach, a cancelled event published
 * again - in the API's own words. The API remains the boundary.
 *
 * Publishing is the one act that tells people, so it asks first and says who
 * will be told. Holidays and closures are not events: they are the school
 * calendar's (S3-API-34), which attendance reads for closed days, and are added
 * here to the same calendar rather than to a second list.
 */
const MODULE = 'events';
/** The calendar's holidays are written under attendance. */
const HOLIDAY_MODULE = 'attendance';
const ease = [0.22, 1, 0.36, 1] as const;

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** The sentence for a form problem, in the reader's language. */
export function problemText(t: Strings, problem: EventProblem): string {
  return t.events.problems[problem];
}

/** What to say about a refused or failed write. The API's sentence wins; it names the mistake. */
export function writeFailure(t: Strings, error: unknown, fallback: string = t.events.actionFailed): string {
  if (error instanceof EventsError) {
    if (error.status === 0) return t.events.offlineWrite;
    if (error.said) return error.said;
  }
  return fallback;
}

/** Which of the five states the screen is in. Offline is the banner above, not a state. */
export function eventsStatus({
  t,
  snapshot,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  snapshot: EventsSnapshot | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.events.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.events.offline : t.events.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!snapshot) return { kind: 'loading' };
  // No campus to put anything on and nothing on any: an empty page. A month with
  // nothing in it is not this - the month grid is still how you move to another.
  if (snapshot.campuses.length === 0 && snapshot.events.length === 0 && snapshot.holidays.length === 0) {
    return { kind: 'empty', what: t.events.empty, action: t.events.refresh, onAction: onRetry, note: t.events.emptyLead };
  }
  return { kind: 'ready' };
}

/** The strongest level held on a module; undefined with no modules context, null without the module. */
function useLevel(key: string): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === key)?.level ?? null;
}

const writes = (level: string | null | undefined): boolean => level === undefined || level === 'W' || level === 'A';

type Editing = { mode: 'new' } | { mode: 'edit'; event: SchoolEvent } | null;

export function EventsScreen({ source, today }: { source: EventsSource; today?: string }) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  /** Whether to offer the controls at all. No modules context shows them and lets the API decide. */
  const mayWrite = writes(useLevel(MODULE));
  const mayHoliday = writes(useLevel(HOLIDAY_MODULE));

  const now = today ?? todayLocal();
  const [month, setMonth] = useState(() => monthOf(now));
  const [snapshot, setSnapshot] = useState<EventsSnapshot | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [campusId, setCampusId] = useState('');
  const [editing, setEditing] = useState<Editing>(null);
  const [holidayOpen, setHolidayOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** The day whose list the side panel shows. Today when it is in the month shown. */
  const [pickedDay, setPickedDay] = useState<string | null>(null);

  const asked = useRef(month);
  asked.current = month;
  const token = useRef(0);

  const read = useCallback(
    (mode: 'first' | 'switch' | 'after') => {
      const mine = ++token.current;
      if (mode === 'first') {
        setFailure(null);
        setSnapshot(null);
      }
      return source
        .read(monthWindow(asked.current))
        .then((next) => {
          if (mine !== token.current) return;
          setFailure(null);
          setSnapshot(next);
          setLoadedAt(new Date());
        })
        .catch((error: unknown) => {
          if (mine !== token.current) return;
          // A re-read after a change that fails leaves what is on screen alone.
          if (mode === 'after') return;
          setFailure(error instanceof EventsError ? error.status : 0);
          setOffline(isOffline());
        });
    },
    [source],
  );
  const load = useCallback(() => void read('first'), [read]);
  useEffect(load, [load]);

  const goTo = (next: string) => {
    if (next === asked.current) return;
    asked.current = next;
    setMonth(next);
    setEditing(null);
    void read('switch');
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

  const status = eventsStatus({ t, snapshot, failure, offline, roles: user.roles, onRetry: load });
  const write = mayWrite && !offline;
  /** After a change the server's numbers replace ours, so what is shown is what the apps see. */
  const changed = (message: string): void => {
    setNotice(message);
    void read('after');
  };

  const shown = useMemo(() => {
    if (!snapshot) return null;
    const keep = (branchId: string) => !campusId || branchId === campusId;
    return {
      events: sortEvents(snapshot.events.filter((e) => keep(e.branchId))),
      holidays: snapshot.holidays.filter((h) => keep(h.branchId)),
    };
  }, [snapshot, campusId]);

  const selectedDay = pickedDay && monthOf(pickedDay) === month ? pickedDay : monthOf(now) === month ? now : null;
  const setSelectedDay = (day: string): void => setPickedDay(day);

  const campusName = (id: string): string => snapshot?.campuses.find((c) => c.id === id)?.name ?? '';

  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-screen="events">
      <header className="min-w-0">
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.events.title}</h1>
        <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.events.lead}</p>
      </header>

      <Screen
        status={status}
        {...(offline && snapshot && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<EventsSkeleton />}
      >
        {snapshot && shown ? (
          <div className="flex flex-col gap-[var(--ais-space-base)]">
            {!mayWrite ? (
              <p
                className="m-0 rounded-inner border border-border bg-[var(--ais-state-loading-bg)] px-3 py-2 text-body text-muted-foreground"
                data-part="read-only"
              >
                {t.events.readOnly}
              </p>
            ) : offline ? (
              <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
                {t.events.offlineWrite}
              </p>
            ) : null}

            <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="notice">
              {notice}
            </p>

            <Tally events={shown.events} holidays={shown.holidays} t={t} />

            <div className="grid gap-[var(--ais-space-base)] xl:grid-cols-[minmax(0,1fr)_22rem]">
              <Card pad="default" className="flex min-w-0 flex-col gap-3" data-panel="month">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={t.events.previousMonth}
                      data-action="month-previous"
                      onClick={() => goTo(shiftMonth(month, -1))}
                    >
                      ‹
                    </Button>
                    <CardTitle className="min-w-[10ch] text-center" data-part="month-label">
                      {monthLabel(month, locale)}
                    </CardTitle>
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={t.events.nextMonth}
                      data-action="month-next"
                      onClick={() => goTo(shiftMonth(month, 1))}
                    >
                      ›
                    </Button>
                    {month !== monthOf(now) ? (
                      <Button size="sm" variant="ghost" data-action="month-today" onClick={() => goTo(monthOf(now))}>
                        {t.events.thisMonth}
                      </Button>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {snapshot.campuses.length > 1 ? (
                      <Select
                        id="events-campus"
                        label={t.events.campus}
                        className="w-[11rem]"
                        value={campusId}
                        onChange={setCampusId}
                        placeholder={t.events.allCampuses}
                        clearable
                        options={snapshot.campuses.map((c) => ({ value: c.id, label: c.name }))}
                      />
                    ) : null}
                    {write ? (
                      <>
                        <Button
                          size="sm"
                          data-action="new-event"
                          onClick={() => {
                            setHolidayOpen(false);
                            setEditing({ mode: 'new' });
                          }}
                        >
                          <Plus aria-hidden="true" />
                          {t.events.newEvent}
                        </Button>
                        {mayHoliday ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            data-action="add-holiday"
                            onClick={() => {
                              setEditing(null);
                              setHolidayOpen(true);
                            }}
                          >
                            <Sun aria-hidden="true" />
                            {t.events.addHoliday}
                          </Button>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                </div>

                <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-meta text-muted-foreground" data-part="legend">
                  {LEGEND.map((l) => (
                    <li key={l.key} className="flex items-center gap-1.5">
                      <span aria-hidden="true" className={cn('size-2.5 rounded-full', tintSolid({ tint: l.tint }))} />
                      {l.label(t)}
                    </li>
                  ))}
                </ul>

                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={month}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16, ease }}
                  >
                    <MonthCalendar
                      month={month}
                      today={now}
                      selected={selectedDay}
                      onSelect={setSelectedDay}
                      chipsOn={(day) => chipsFor(shown.events, shown.holidays, day)}
                      locale={locale}
                      moreLabel={t.calendarsUi.moreChips}
                    />
                  </motion.div>
                </AnimatePresence>
              </Card>

              <DayPanel
                day={selectedDay}
                events={shown.events}
                holidays={shown.holidays}
                t={t}
                locale={locale}
                campusName={snapshot.campuses.length > 1 ? campusName : () => ''}
                onAdd={
                  write
                    ? () => {
                        setHolidayOpen(false);
                        setEditing({ mode: 'new' });
                      }
                    : null
                }
              />
            </div>

            <Sheet open={write && editing !== null} onOpenChange={(open) => (open ? undefined : setEditing(null))}>
              <SheetContent aria-describedby={undefined}>
                {editing ? (
                  <EventFormCard
                    key={editing.mode === 'edit' ? `edit-${editing.event.id}` : 'new'}
                    editing={editing}
                    snapshot={snapshot}
                    defaultCampus={campusId || snapshot.campuses[0]?.id || ''}
                    today={selectedDay ?? now}
                    t={t}
                    locale={locale}
                    source={source}
                    onClose={() => setEditing(null)}
                    onSaved={(event) => {
                      setEditing(null);
                      changed(t.events.saved(event.title));
                    }}
                  />
                ) : null}
              </SheetContent>
            </Sheet>
            <Sheet open={write && mayHoliday && holidayOpen} onOpenChange={(open) => (open ? undefined : setHolidayOpen(false))}>
              <SheetContent aria-describedby={undefined}>
                <HolidayFormCard
                  snapshot={snapshot}
                  defaultCampus={campusId || snapshot.campuses[0]?.id || ''}
                  today={selectedDay ?? now}
                  t={t}
                  locale={locale}
                  source={source}
                  onClose={() => setHolidayOpen(false)}
                  onAdded={(entry) => {
                    setHolidayOpen(false);
                    changed(t.events.holidayForm.added(entry.title));
                  }}
                />
              </SheetContent>
            </Sheet>

            <Card pad="default" className="flex flex-col gap-3" data-panel="agenda">
              <div>
                <CardTitle>{t.events.agenda}</CardTitle>
                <CardDescription>
                  <GoLink to="/calendar" className="underline" data-part="calendar-link">
                    {t.events.manageCalendar}
                  </GoLink>
                </CardDescription>
              </div>
              {shown.events.length === 0 && shown.holidays.length === 0 ? (
                <p className="m-0 text-body text-muted-foreground" data-part="none-this-month">
                  {t.events.noneThisMonth}
                </p>
              ) : null}
              {shown.events.length > 0 ? (
                <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.events.title}>
                  {shown.events.map((event, index) => (
                    <motion.li
                      key={event.id}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.02, ease }}
                      data-event={event.id}
                    >
                      <EventRow
                        event={event}
                        t={t}
                        locale={locale}
                        write={write}
                        campus={snapshot.campuses.length > 1 ? campusName(event.branchId) : ''}
                        source={source}
                        onEdit={() => { setHolidayOpen(false); setEditing({ mode: 'edit', event }); }}
                        onChanged={changed}
                      />
                    </motion.li>
                  ))}
                </ul>
              ) : null}
              {shown.holidays.length > 0 ? (
                <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.events.tally.holidays} data-part="holidays">
                  {shown.holidays.map((h) => (
                    <li
                      key={h.id}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-inner border border-border bg-card p-3"
                      data-holiday={h.id}
                    >
                      <span className="min-w-0 flex-1 text-body font-semibold">{h.title}</span>
                      <Badge tone={h.schoolClosed ? 'highRisk' : 'read'}>{t.events.holidayKinds[h.kind]}</Badge>
                      <span className="text-meta text-muted-foreground">
                        {h.startsOn === h.endsOn
                          ? dayLabel(h.startsOn, locale)
                          : t.events.dateRange(dayLabel(h.startsOn, locale), dayLabel(h.endsOn, locale))}
                      </span>
                      {h.schoolClosed ? (
                        <span className="text-meta font-semibold text-destructive">{t.events.closedDay}</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </Card>
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

/** The same cards in grey, so nothing moves when the data lands. */
function EventsSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-part="skeleton">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} pad="default" className="flex flex-col gap-2">
            <Skeleton width="50%" height={12} />
            <Skeleton width="40%" height={26} />
          </Card>
        ))}
      </div>
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton width="30%" height={18} />
        <Skeleton height={280} />
      </Card>
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton width="30%" height={18} />
        <Skeleton height={56} />
        <Skeleton height={56} />
      </Card>
    </div>
  );
}

/** The colour key under the month: what each chip colour means. */
const LEGEND: { key: string; tint: Tint; label: (t: Strings) => string }[] = [
  { key: 'event', tint: 'blue', label: (t) => t.calendarsUi.legend.event },
  { key: 'draft', tint: 'amber', label: (t) => t.events.status.draft },
  { key: 'holiday', tint: 'green', label: (t) => t.calendarsUi.legend.holiday },
  { key: 'closure', tint: 'rose', label: (t) => t.calendarsUi.legend.closure },
  { key: 'exam', tint: 'purple', label: (t) => t.calendarsUi.legend.exam },
];

/** Real counts for the visible month and campus: what the API returned, never a placeholder. */
function Tally({ events, holidays, t }: { events: readonly SchoolEvent[]; holidays: readonly CalendarEntry[]; t: Strings }) {
  const n = tally(events);
  const cells: { key: string; label: string; value: number; tint: Tint; icon: React.ReactNode }[] = [
    { key: 'published', label: t.events.tally.published, value: n.published, tint: 'green', icon: <CalendarCheck /> },
    { key: 'draft', label: t.events.tally.draft, value: n.draft, tint: 'amber', icon: <FileText /> },
    { key: 'cancelled', label: t.events.tally.cancelled, value: n.cancelled, tint: 'rose', icon: <CalendarX /> },
    { key: 'holidays', label: t.events.tally.holidays, value: holidays.filter((h) => h.schoolClosed).length, tint: 'purple', icon: <Sun /> },
  ];
  return (
    <div data-part="tally">
      <StatRow>
        {cells.map((c) => (
          <div key={c.key} data-stat={c.key} className="min-w-0">
            {/* The month shown, never the year: a count with no window reads as a total. */}
            <StatCard label={c.label} value={c.value.toLocaleString('en-IN')} note={t.events.agenda} icon={c.icon} tint={c.tint} />
          </div>
        ))}
      </StatRow>
    </div>
  );
}

/** One row in the side panel: an icon tile, what it is, when and for whom, and its status. */
function DayItem({
  tint,
  icon,
  title,
  lines,
  badge,
  struck = false,
  id,
}: {
  tint: Tint;
  icon: React.ReactNode;
  title: string;
  lines: readonly (string | null)[];
  badge: React.ReactNode;
  struck?: boolean;
  id: string;
}) {
  return (
    <li className="flex items-start gap-3 rounded-inner border border-border bg-card p-3" data-day-item={id}>
      <span
        aria-hidden="true"
        className={cn('flex size-10 shrink-0 items-center justify-center rounded-inner [&_svg]:size-5', tintWash({ tint }))}
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn('text-row-title font-semibold', struck && 'line-through')}>{title}</span>
        {lines.map((line, i) => (line ? (
          <span key={i} className="text-meta text-muted-foreground">
            {line}
          </span>
        ) : null))}
      </span>
      {badge}
    </li>
  );
}

/** The chosen day's events and holidays beside the month. */
function DayPanel({
  day,
  events,
  holidays,
  t,
  locale,
  campusName,
  onAdd,
}: {
  day: string | null;
  events: readonly SchoolEvent[];
  holidays: readonly CalendarEntry[];
  t: Strings;
  locale: string;
  campusName: (id: string) => string;
  onAdd: (() => void) | null;
}) {
  const on = day ? eventsOn(events, day) : [];
  const off = day ? holidaysOn(holidays, day) : [];
  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3 self-start" data-panel="day">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <CardTitle>{t.calendarsUi.dayPanel}</CardTitle>
          <CardDescription data-part="day-label">
            {day ? new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`)) : t.calendarsUi.pickDay}
          </CardDescription>
        </div>
        {day && onAdd ? (
          <Button size="sm" variant="secondary" onClick={onAdd} data-action="add-on-day" aria-label={t.calendarsUi.addOnDay}>
            <Plus aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {day && on.length === 0 && off.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="nothing-on-day">
          {t.calendarsUi.nothingOnDay}
        </p>
      ) : null}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {off.map((h) => (
          <DayItem
            key={h.id}
            id={h.id}
            tint={h.kind === 'exam' ? 'purple' : h.kind === 'non_working' ? 'rose' : 'green'}
            icon={<Sun />}
            title={h.title}
            lines={[campusName(h.branchId) || null, h.schoolClosed ? t.events.closedDay : null]}
            badge={<Badge tone={h.schoolClosed ? 'highRisk' : 'read'}>{t.events.holidayKinds[h.kind]}</Badge>}
          />
        ))}
        {on.map((e) => (
          <DayItem
            key={e.id}
            id={e.id}
            tint={e.status === 'published' ? 'blue' : e.status === 'draft' ? 'amber' : 'rose'}
            icon={<CalendarDays />}
            title={e.title}
            struck={e.status === 'cancelled'}
            lines={[
              `${timeSpan(e) ?? t.events.allDay}${e.location ? ` · ${t.events.locationAt(e.location)}` : ''}`,
              `${t.events.audienceFor(e.audience.label ?? t.events.wholeCampus)}${campusName(e.branchId) ? ` · ${campusName(e.branchId)}` : ''}`,
            ]}
            badge={<Badge tone={STATUS_TONE[e.status]}>{t.events.status[e.status]}</Badge>}
          />
        ))}
      </ul>
    </Card>
  );
}

/** One event: when, for whom, and what can be done about it. */
function EventRow({
  event,
  t,
  locale,
  write,
  campus,
  source,
  onEdit,
  onChanged,
}: {
  event: SchoolEvent;
  t: Strings;
  locale: string;
  write: boolean;
  campus: string;
  source: EventsSource;
  onEdit: () => void;
  onChanged: (message: string) => void;
}) {
  const [asking, setAsking] = useState<'publish' | 'cancel' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const who = event.audience.label ?? t.events.wholeCampus;
  const span = timeSpan(event);
  const when =
    event.startsOn === event.endsOn
      ? dayLabel(event.startsOn, locale)
      : t.events.dateRange(dayLabel(event.startsOn, locale), dayLabel(event.endsOn, locale));

  const inFlight = useRef(false);
  const run = (call: () => Promise<unknown>, message: string) => {
    // A ref, not state: a second tap in the same tick sees the state before it changes.
    if (busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    call()
      .then(() => {
        if (mounted.current) setAsking(null);
        onChanged(message);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        inFlight.current = false;
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <div
      className="rounded-inner border border-border bg-card p-3"
      data-part="event"
      data-status={event.status}
      data-audience={event.audience.kind}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className={cn('m-0 text-row-title font-semibold', event.status === 'cancelled' && 'line-through')} data-part="name">
            {event.title}
          </p>
          <p className="m-0 text-meta text-muted-foreground" data-part="when">
            {when} · {span ?? t.events.allDay}
            {event.location ? ` · ${t.events.locationAt(event.location)}` : ''}
          </p>
          <p className="m-0 text-meta text-muted-foreground" data-part="audience">
            {t.events.audienceFor(who)}
            {campus ? ` · ${campus}` : ''}
          </p>
          {event.description ? <p className="m-0 mt-1 text-body">{event.description}</p> : null}
          {event.status === 'cancelled' && event.cancelReason ? (
            <p className="m-0 mt-1 text-body text-muted-foreground" data-part="cancel-reason">
              {t.events.calledOff(event.cancelReason)}
            </p>
          ) : null}
        </div>
        <Badge tone={STATUS_TONE[event.status]} data-part="status">
          {t.events.status[event.status]}
        </Badge>
      </div>

      {write && event.status !== 'cancelled' && asking === null ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {event.status === 'draft' ? (
            <Button size="sm" disabled={busy} onClick={() => setAsking('publish')} data-action="publish">
              {t.events.publish}
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" disabled={busy} onClick={onEdit} data-action="edit">
            {t.events.edit}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking('cancel')} data-action="cancel">
            {t.events.cancelEvent}
          </Button>
        </div>
      ) : null}

      <AnimatePresence initial={false}>
        {asking === 'publish' ? (
          <motion.div
            key="publish"
            className="mt-2 flex flex-col gap-2 overflow-hidden"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease }}
            data-part="publish-ask"
          >
            <p className="m-0 text-body font-semibold">{t.events.publishAsk(event.title, who)}</p>
            <p className="m-0 text-meta text-muted-foreground">{t.events.publishNote}</p>
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={() => run(() => source.publish(event.id), t.events.published(event.title))}
                data-action="publish-confirm"
              >
                {busy ? t.events.publishing : t.events.publishConfirm}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(null)} data-action="publish-keep">
                {t.events.keep}
              </Button>
            </div>
          </motion.div>
        ) : null}
        {asking === 'cancel' ? (
          <motion.form
            key="cancel"
            className="mt-2 flex flex-col gap-2 overflow-hidden"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease }}
            data-part="cancel-ask"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => source.cancel(event.id, reason), t.events.cancelledDone(event.title));
            }}
          >
            <p className="m-0 text-body font-semibold">{t.events.cancelAsk(event.title, event.status === 'published')}</p>
            <Label htmlFor={`cancel-${event.id}`}>{t.events.cancelReason}</Label>
            <Input
              id={`cancel-${event.id}`}
              value={reason}
              maxLength={500}
              autoComplete="off"
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="flex gap-2">
              <Button type="submit" size="sm" variant="destructive" disabled={busy} data-action="cancel-confirm">
                {busy ? t.events.cancelling : t.events.cancelConfirm}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(null)} data-action="cancel-keep">
                {t.events.keep}
              </Button>
            </div>
          </motion.form>
        ) : null}
        {error ? (
          <motion.p
            key="error"
            role="alert"
            className="m-0 mt-2 text-body text-destructive"
            data-part="event-error"
            initial={{ opacity: 0, y: -2 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15, ease }}
          >
            {error}
          </motion.p>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/** Every section at a campus, as the audience picker offers them: "Grade 8 A". */
function sectionsAt(classes: readonly AudienceClass[], branchId: string): { id: string; label: string }[] {
  return classesAt(classes, branchId).flatMap((c) => c.sections.map((s) => ({ id: s.id, label: `${c.name} ${s.name}` })));
}

/** Create or change an event: what, when, where and for whom. Saving a draft tells nobody. */
function EventFormCard({
  editing,
  snapshot,
  defaultCampus,
  today,
  t,
  locale,
  source,
  onClose,
  onSaved,
}: {
  editing: NonNullable<Editing>;
  snapshot: EventsSnapshot;
  defaultCampus: string;
  today: string;
  t: Strings;
  locale: string;
  source: EventsSource;
  onClose: () => void;
  onSaved: (event: SchoolEvent) => void;
}) {
  const isNew = editing.mode === 'new';
  const [form, setForm] = useState<EventForm>(() =>
    editing.mode === 'edit' ? formFromEvent(editing.event) : emptyForm(today, defaultCampus),
  );
  const [problem, setProblem] = useState<EventProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const set = <K extends keyof EventForm>(key: K, value: EventForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setProblem(null);
  };
  const classes = classesAt(snapshot.classes, form.branchId);
  const sections = sectionsAt(snapshot.classes, form.branchId);
  const narrowable = classes.length > 0;

  const submit = () => {
    if (busy) return;
    const found = formProblem(form);
    if (found) {
      setProblem(found);
      return;
    }
    setBusy(true);
    setError(null);
    (editing.mode === 'edit' ? source.update(editing.event.id, patchOf(form)) : source.create(draftOf(form)))
      .then(onSaved)
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e, t.events.form.saveFailed));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <div className="flex flex-col gap-3" data-panel="event-form">
      <form
        className="flex flex-col gap-4"
        data-form="event"
        data-mode={editing.mode}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <SheetTitle>{isNew ? t.events.form.newTitle : t.events.form.editTitle}</SheetTitle>
        <SheetDescription className="sr-only">{t.events.lead}</SheetDescription>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-1.5 md:col-span-2">
            <Label htmlFor="event-title">{t.events.form.eventTitle}</Label>
            <Input id="event-title" value={form.title} maxLength={120} autoComplete="off" onChange={(e) => set('title', e.target.value)} />
          </div>
          {isNew && snapshot.campuses.length > 1 ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="event-campus">{t.events.form.campus}</Label>
              <Select
                id="event-campus"
                label={t.events.form.campus}
                value={form.branchId}
                onChange={(next) => {
                  // The classes belong to a campus: a choice made at another is not a choice here.
                  setForm((f) => ({ ...f, branchId: next, audience: 'campus', classId: '', sectionId: '' }));
                  setProblem(null);
                }}
                options={snapshot.campuses.map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-location">{t.events.form.location}</Label>
            <Input id="event-location" value={form.location} maxLength={120} autoComplete="off" onChange={(e) => set('location', e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5 md:col-span-2">
            <Label htmlFor="event-description">{t.events.form.description}</Label>
            <Input id="event-description" value={form.description} maxLength={2000} autoComplete="off" onChange={(e) => set('description', e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-starts-on">{t.events.form.startsOn}</Label>
            <DatePicker id="event-starts-on" label={t.events.form.startsOn} locale={locale} placeholder={t.calendarsUi.pickDate} value={form.startsOn} onChange={(day) => set('startsOn', day)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-ends-on">{t.events.form.endsOn}</Label>
            <DatePicker id="event-ends-on" label={t.events.form.endsOn} locale={locale} placeholder={t.calendarsUi.pickDate} clearLabel={t.calendarsUi.clearDate} value={form.endsOn} onChange={(day) => set('endsOn', day)} />
            <span className="text-meta text-muted-foreground">{t.events.form.endsHint}</span>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-starts-at">{t.events.form.startsAt}</Label>
            <Input id="event-starts-at" type="time" value={form.startsAt} onChange={(e) => set('startsAt', e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-ends-at">{t.events.form.endsAt}</Label>
            <Input id="event-ends-at" type="time" value={form.endsAt} onChange={(e) => set('endsAt', e.target.value)} />
            <span className="text-meta text-muted-foreground">{t.events.form.timesHint}</span>
          </div>
        </div>

        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" data-part="audience-picker">
          <legend className="mb-1 p-0 text-body font-semibold">{t.events.form.audience}</legend>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t.events.form.audience}>
            {(['campus', 'class', 'section'] as const).map((kind) => (
              <Button
                key={kind}
                type="button"
                size="sm"
                variant={form.audience === kind ? 'default' : 'secondary'}
                aria-pressed={form.audience === kind}
                disabled={kind !== 'campus' && !narrowable}
                data-audience={kind}
                onClick={() => setForm((f) => ({ ...f, audience: kind, classId: '', sectionId: '' }))}
              >
                {t.events.audience[kind]}
              </Button>
            ))}
          </div>
          {!narrowable ? (
            <p className="m-0 text-meta text-muted-foreground" data-part="no-classes">
              {t.events.form.noClasses}
            </p>
          ) : null}
          {form.audience === 'class' ? (
            <div className="flex max-w-[320px] flex-col gap-1.5">
              <Label htmlFor="event-class">{t.events.form.classLabel}</Label>
              <Select
                id="event-class"
                label={t.events.form.classLabel}
                value={form.classId}
                onChange={(next) => set('classId', next)}
                placeholder={t.events.form.pickClass}
                options={classes.map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
          ) : null}
          {form.audience === 'section' ? (
            <div className="flex max-w-[320px] flex-col gap-1.5">
              <Label htmlFor="event-section">{t.events.form.sectionLabel}</Label>
              <Select
                id="event-section"
                label={t.events.form.sectionLabel}
                value={form.sectionId}
                onChange={(next) => set('sectionId', next)}
                placeholder={t.events.form.pickSection}
                options={sections.map((x) => ({ value: x.id, label: x.label }))}
              />
            </div>
          ) : null}
        </fieldset>

        {problem ? (
          <p role="alert" className="m-0 text-body text-destructive" data-part="problem">
            {problemText(t, problem)}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="m-0 text-body text-destructive" data-part="form-error">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={busy} data-action="save-event">
            {busy ? t.events.form.saving : isNew ? t.events.form.createDraft : t.events.form.save}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose} data-action="close-form">
            {t.events.form.cancel}
          </Button>
        </div>
      </form>
    </div>
  );
}

/** A holiday or closure goes on the school calendar, which attendance already reads for closed days. */
function HolidayFormCard({
  snapshot,
  defaultCampus,
  today,
  t,
  locale,
  source,
  onClose,
  onAdded,
}: {
  snapshot: EventsSnapshot;
  defaultCampus: string;
  today: string;
  t: Strings;
  locale: string;
  source: EventsSource;
  onClose: () => void;
  onAdded: (entry: CalendarEntry) => void;
}) {
  const [branchId, setBranchId] = useState(defaultCampus);
  const [kind, setKind] = useState<'holiday' | 'non_working'>('holiday');
  const [title, setTitle] = useState('');
  const [startsOn, setStartsOn] = useState(today);
  const [endsOn, setEndsOn] = useState('');
  const [problem, setProblem] = useState<EventProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const submit = () => {
    if (busy) return;
    const end = endsOn || startsOn;
    const found: EventProblem | null = !title.trim()
      ? 'title'
      : !branchId
        ? 'campus'
        : !realDay(startsOn)
          ? 'start'
          : !realDay(end)
            ? 'end'
            : end < startsOn
              ? 'order'
              : daysBetween(startsOn, end) >= 365
                ? 'span'
                : null;
    if (found) {
      setProblem(found);
      return;
    }
    setBusy(true);
    setError(null);
    source
      .addHoliday({ branchId, kind, title: title.trim(), startsOn, ...(endsOn && endsOn !== startsOn ? { endsOn } : {}) })
      .then(onAdded)
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e, t.events.holidayForm.failed));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };

  return (
    <div className="flex flex-col gap-3" data-panel="holiday-form">
      <form
        className="flex flex-col gap-4"
        data-form="holiday"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div>
          <SheetTitle>{t.events.holidayForm.title}</SheetTitle>
          <SheetDescription>{t.events.holidayForm.lead}</SheetDescription>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="holiday-kind">{t.events.holidayForm.kind}</Label>
            <Select
              id="holiday-kind"
              label={t.events.holidayForm.kind}
              value={kind}
              onChange={(next) => setKind(next as 'holiday' | 'non_working')}
              options={[
                { value: 'holiday', label: t.events.holidayKinds.holiday },
                { value: 'non_working', label: t.events.holidayKinds.non_working },
              ]}
            />
          </div>
          {snapshot.campuses.length > 1 ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="holiday-campus">{t.events.form.campus}</Label>
              <Select
                id="holiday-campus"
                label={t.events.form.campus}
                value={branchId}
                onChange={setBranchId}
                options={snapshot.campuses.map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5 md:col-span-2">
            <Label htmlFor="holiday-title">{t.events.holidayForm.name}</Label>
            <Input id="holiday-title" value={title} maxLength={120} autoComplete="off" onChange={(e) => { setTitle(e.target.value); setProblem(null); }} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="holiday-starts-on">{t.events.form.startsOn}</Label>
            <DatePicker id="holiday-starts-on" label={t.events.form.startsOn} locale={locale} placeholder={t.calendarsUi.pickDate} value={startsOn} onChange={(day) => { setStartsOn(day); setProblem(null); }} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="holiday-ends-on">{t.events.form.endsOn}</Label>
            <DatePicker id="holiday-ends-on" label={t.events.form.endsOn} locale={locale} placeholder={t.calendarsUi.pickDate} clearLabel={t.calendarsUi.clearDate} value={endsOn} onChange={(day) => { setEndsOn(day); setProblem(null); }} />
            <span className="text-meta text-muted-foreground">{t.events.form.endsHint}</span>
          </div>
        </div>
        {problem ? (
          <p role="alert" className="m-0 text-body text-destructive" data-part="problem">
            {problemText(t, problem)}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="m-0 text-body text-destructive" data-part="form-error">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={busy} data-action="save-holiday">
            {busy ? t.events.holidayForm.adding : t.events.holidayForm.add}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onClose} data-action="close-holiday">
            {t.events.form.cancel}
          </Button>
        </div>
      </form>
    </div>
  );
}
