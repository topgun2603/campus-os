import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookOpen, GraduationCap, UserRound, UserX, Users } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Card,
  CardDescription,
  CardTitle,
  Label,
  Select,
  StatCard,
  StatRow,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  tintSolid,
  tintWash,
} from '../ui/index.js';
import type { Tint } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { byCell, dayName, gapsOf, isTeaching, sectionsOf, shownDays, subjectsOf, teachersOf, weekOf } from './timetable.js';
import type { Subject, WeekOf } from './timetable.js';
import { TimetableError } from './timetable.source.js';
import type { Period, TimetableEntry, TimetableGrid, TimetableSource } from './timetable.source.js';
import { ease, failureText } from './shared.js';
import { CoversPanel } from './CoversPanel.js';
import { ResolvePanel } from './ResolvePanel.js';

/**
 * /timetable: the week, its gaps, the day's covers and a re-solve (S3-WEB-01).
 *
 * The console's half of S3-API-01. Reading the grid is `student_records` R.
 * Everything that changes it, and ranking who could cover, is `roles_audit`
 * (README row 19), so the screen holds the strongest level on each module from
 * the person's grants and offers controls to whoever holds them. It never
 * looks at a role name. The API stays the boundary: whatever it still refuses
 * is shown in its own words.
 *
 * Substitute ranking is the API's rules (subject fit, then the lightest load),
 * not a model. The re-solve is a solver's proposal: the grid changes only when
 * a person commits it.
 */
export { failureText };

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** The strongest level held on a module; undefined with no modules context (everything shows, the API decides), null without it. */
export function useLevel(module: string): string | null | undefined {
  const modules = useModules();
  if (!modules) return undefined;
  return modules.modules.find((m) => m.key === module)?.level ?? null;
}

export const atLeast = (level: string | null | undefined, floor: 'R' | 'W'): boolean =>
  level === undefined || (level !== null && (floor === 'R' ? ['R', 'W', 'A'] : ['W', 'A']).includes(level));

/** Which of the five states the screen is in. Offline is the banner above, not a state. */
export function timetableStatus({
  t,
  grid,
  scoped,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  grid: TimetableGrid | null;
  /** Whether a campus and a year are known to ask about at all. */
  scoped: boolean;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.timetable.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.timetable.offline : t.timetable.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!scoped) {
    return { kind: 'empty', what: t.timetable.empty, action: t.timetable.refresh, onAction: onRetry, note: t.timetable.emptyLead };
  }
  if (!grid) return { kind: 'loading' };
  if (grid.entries.length === 0) {
    return { kind: 'empty', what: t.timetable.empty, action: t.timetable.refresh, onAction: onRetry, note: t.timetable.emptyLead };
  }
  return { kind: 'ready' };
}

export function TimetableScreen({ source }: { source: TimetableSource }) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const tenant = useTenant();
  const auditLevel = useLevel('roles_audit');
  const mayWrite = atLeast(auditLevel, 'W');
  const mayRank = atLeast(auditLevel, 'R');

  const [branchId, setBranchId] = useState(() => tenant.branch?.id ?? tenant.branches[0]?.id ?? '');
  const academicYear = tenant.term?.academicYear ?? '';
  const scoped = branchId !== '' && academicYear !== '';
  /** Stable between renders: the panels re-read when the scope changes, not when the screen redraws. */
  const scope = useMemo(() => ({ branchId, academicYear }), [branchId, academicYear]);

  const [grid, setGrid] = useState<TimetableGrid | null>(null);
  const [offDays, setOffDays] = useState<number[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  /** Whose week is drawn. A grid of every section at once could only count lessons, so one is always chosen. */
  const [of, setOf] = useState<WeekOf>('section');
  const [sectionId, setSectionId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  /** Bumped when a committed proposal has replaced the grid, so the side panels re-read. */
  const [gridVersion, setGridVersion] = useState(0);

  const token = useRef(0);
  const read = useCallback(
    (quiet: boolean) => {
      if (!scoped) return Promise.resolve();
      const mine = ++token.current;
      if (!quiet) {
        setFailure(null);
        setGrid(null);
      }
      return Promise.all([source.grid(scope), source.offDays(branchId)])
        .then(([next, off]) => {
          if (mine !== token.current) return;
          setGrid(next);
          setOffDays(off);
          setLoadedAt(new Date());
        })
        .catch((error: unknown) => {
          if (mine !== token.current || quiet) return;
          setFailure(error instanceof TimetableError ? error.status : 0);
          setOffline(isOffline());
        });
    },
    [source, branchId, scope, scoped],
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

  const status = timetableStatus({ t, grid, scoped, failure, offline, roles: tenant.user.roles, onRetry: load });
  const write = mayWrite && !offline;

  const entries = grid?.entries ?? [];
  const sections = sectionsOf(entries);
  const teachers = teachersOf(entries);
  const subjects = subjectsOf(entries);
  // The pick falls back to the first in the list, so the grid opens on a real week, not an empty one.
  const chosenSection = sections.some((x) => x.id === sectionId) ? sectionId : (sections[0]?.id ?? '');
  const chosenTeacher = teachers.some((x) => x.id === teacherId) ? teacherId : (teachers[0]?.id ?? '');
  const chosen = of === 'section' ? chosenSection : chosenTeacher;
  const shown = weekOf(entries, of, chosen);
  const chosenName =
    of === 'section'
      ? (sections.find((x) => x.id === chosen)?.label ?? '')
      : (teachers.find((x) => x.id === chosen)?.name ?? '');
  /** The campus's gaps, whoever's week is drawn: a gap in 9-C is not fixed by looking at 9-B. */
  const gaps = gapsOf(entries);
  const periods = grid?.periods ?? [];
  const days = shownDays(offDays, entries);

  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-screen="timetable">
      <header className="min-w-0">
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.timetable.title}</h1>
        <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.timetable.lead}</p>
      </header>

      <Screen
        status={status}
        {...(offline && grid && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<TimetableSkeleton />}
      >
        {grid ? (
          <div className="flex flex-col gap-[var(--ais-space-base)]">
            {!mayWrite ? (
              <p
                className="m-0 rounded-inner border border-border bg-[var(--ais-state-loading-bg)] px-3 py-2 text-body text-muted-foreground"
                data-part="read-only"
              >
                {t.timetable.readOnly}
              </p>
            ) : offline ? (
              <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
                {t.timetable.offlineWrite}
              </p>
            ) : null}

            <StatRow>
              <StatCard label={t.calendarsUi.tt.statLessons} value={entries.length.toLocaleString('en-IN')} note={t.calendarsUi.tt.lessonsNote} icon={<BookOpen />} tint="blue" />
              <StatCard label={t.calendarsUi.tt.statSections} value={sections.length.toLocaleString('en-IN')} note={t.calendarsUi.tt.sectionsNote} icon={<Users />} tint="teal" />
              <StatCard label={t.calendarsUi.tt.statTeachers} value={teachers.length.toLocaleString('en-IN')} note={t.calendarsUi.tt.teachersNote} icon={<GraduationCap />} tint="purple" />
              <StatCard label={t.calendarsUi.tt.statGaps} value={gaps.length.toLocaleString('en-IN')} note={t.calendarsUi.tt.gapsNote} icon={<UserX />} tint={gaps.length > 0 ? 'rose' : 'green'} />
            </StatRow>

            <Card pad="default" className="flex flex-col gap-3" data-panel="grid">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <CardTitle>{t.timetable.gridTitle}</CardTitle>
                  <CardDescription>{t.timetable.gridLead}</CardDescription>
                </div>
                {tenant.branches.length > 1 ? (
                  <Filter label={t.timetable.campus} id="tt-campus">
                    <Select
                      id="tt-campus"
                      label={t.timetable.campus}
                      className="w-[12rem]"
                      value={branchId}
                      onChange={(next) => {
                        setBranchId(next);
                        setSectionId('');
                        setTeacherId('');
                      }}
                      options={tenant.branches.map((b) => ({ value: b.id, label: b.name }))}
                    />
                  </Filter>
                ) : null}
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <Tabs
                  label={t.calendarsUi.tt.weekOf}
                  value={of}
                  onChange={setOf}
                  items={[
                    { value: 'section', label: t.calendarsUi.tt.bySection, icon: <Users aria-hidden="true" /> },
                    { value: 'teacher', label: t.calendarsUi.tt.byTeacher, icon: <UserRound aria-hidden="true" /> },
                  ]}
                />
                {of === 'section' ? (
                  <Filter label={t.timetable.section} id="tt-section">
                    <Select
                      id="tt-section"
                      label={t.timetable.section}
                      className="w-[12rem]"
                      value={chosenSection}
                      onChange={setSectionId}
                      placeholder={t.calendarsUi.tt.pickSection}
                      options={sections.map((x) => ({ value: x.id, label: x.label }))}
                    />
                  </Filter>
                ) : (
                  <Filter label={t.timetable.teacher} id="tt-teacher">
                    <Select
                      id="tt-teacher"
                      label={t.timetable.teacher}
                      className="w-[14rem]"
                      value={chosenTeacher}
                      onChange={setTeacherId}
                      placeholder={t.calendarsUi.tt.pickTeacher}
                      options={teachers.map((x) => ({ value: x.id, label: x.name }))}
                    />
                  </Filter>
                )}
              </div>
              <p className="m-0 text-meta text-muted-foreground" data-part="counts">
                {chosenName ? `${chosenName} · ` : ''}
                {t.timetable.lessons(shown.length)} · {t.timetable.gaps(gapsOf(shown).length)}
              </p>
              {chosen && shown.length === 0 ? (
                <p className="m-0 text-body text-muted-foreground" data-part="nothing-for">
                  {t.calendarsUi.tt.nothingFor(chosenName)}
                </p>
              ) : null}
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`${of}:${chosen}`}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16, ease }}
                >
                  <Grid periods={periods} days={days} entries={shown} of={of} subjects={subjects} locale={locale} t={t} />
                </motion.div>
              </AnimatePresence>
              <SubjectLegend subjects={subjects} t={t} />
            </Card>

            <Card pad="default" className="flex flex-col gap-3" data-panel="gaps">
              <div>
                <CardTitle>{t.timetable.gapsTitle}</CardTitle>
                <CardDescription>{t.timetable.gapsLead}</CardDescription>
              </div>
              {gaps.length === 0 ? (
                <p className="m-0 text-body text-muted-foreground" data-part="no-gaps">
                  {t.timetable.noGaps}
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {gaps.map((g, index) => (
                    <motion.li
                      key={g.id}
                      className="flex flex-wrap items-center gap-3 rounded-inner border border-border bg-card px-3 py-2 text-body"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.02, ease }}
                      data-gap={g.id}
                    >
                      <Badge tone="highRisk">{t.timetable.gapBadge}</Badge>
                      <span>
                        {t.timetable.gapRow(
                          g.sectionLabel,
                          g.subjectName ?? t.timetable.noSubject,
                          dayName(g.dayOfWeek, locale),
                          periods.find((p) => p.id === g.periodId)?.name ?? '',
                        )}
                      </span>
                    </motion.li>
                  ))}
                </ul>
              )}
            </Card>

            <CoversPanel
              source={source}
              branchId={branchId}
              mayWrite={write}
              mayRank={mayRank && !offline}
              offline={offline}
              gridVersion={gridVersion}
              t={t}
              locale={locale}
            />

            {mayRank ? (
              <ResolvePanel
                source={source}
                scope={scope}
                days={days.filter((d) => !(offDays ?? [7]).includes(d))}
                current={entries}
                mayWrite={write}
                gridVersion={gridVersion}
                onCommitted={() => {
                  setGridVersion((v) => v + 1);
                  void read(true);
                }}
                t={t}
              />
            ) : null}
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

function Filter({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-[140px] flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

/** Which colour is which subject, under the week. */
function SubjectLegend({ subjects, t }: { subjects: readonly Subject[]; t: Strings }) {
  if (subjects.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-wrap items-center gap-x-4 gap-y-1 p-0 text-meta text-muted-foreground" aria-label={t.calendarsUi.tt.subjectLegend} data-part="subject-legend">
      {subjects.map((s) => (
        <li key={s.id} className="flex items-center gap-1.5" data-subject={s.id}>
          <span aria-hidden="true" className={cn('size-2.5 rounded-full', tintSolid({ tint: s.tint }))} />
          {s.name}
        </li>
      ))}
    </ul>
  );
}

/** Periods down, days across. A break is a band; a teaching period holds the lesson itself. */
function Grid({
  periods,
  days,
  entries,
  of,
  subjects,
  locale,
  t,
}: {
  periods: readonly Period[];
  days: readonly number[];
  entries: readonly TimetableEntry[];
  /** A section's week names the teacher on each lesson; a teacher's names the class. */
  of: WeekOf;
  subjects: readonly Subject[];
  locale: string;
  t: Strings;
}) {
  const cells = byCell(entries);
  const tintOf = (id: string | null | undefined): Tint | null => subjects.find((s) => s.id === id)?.tint ?? null;
  return (
    <div className="overflow-x-auto rounded-inner border border-border" data-part="grid-scroll">
      <Table className="min-w-[720px] table-fixed" data-part="grid">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col" className="w-[128px]" />
            {days.map((d) => (
              <TableHead key={d} scope="col" data-day={d}>
                {dayName(d, locale)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {periods.map((p) => (
            <TableRow key={p.id} data-period={p.id} data-kind={p.kind} className="hover:bg-transparent">
              <th scope="row" className="border-r border-border p-2 text-left align-top">
                <span className="block text-row-title font-semibold">{p.name}</span>
                <span className="block text-meta tabular-nums text-muted-foreground">
                  {p.startsAt}–{p.endsAt}
                </span>
              </th>
              {isTeaching(p) ? (
                days.map((d) => (
                  <TableCell key={d} className="p-1.5 align-top" data-cell={`${d}:${p.id}`}>
                    <Cell lessons={cells.get(`${d}:${p.id}`) ?? []} of={of} tintOf={tintOf} t={t} />
                  </TableCell>
                ))
              ) : (
                <TableCell
                  colSpan={days.length}
                  className="bg-[var(--ais-state-loading-bg)] p-2 text-center text-meta text-muted-foreground"
                  data-part="band"
                >
                  {t.timetable.breakRow}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * One period on one day: the lesson in its subject's colour, with the class
 * and the teacher. A gap - no teacher - is rose and says so. Two lessons in one
 * teacher's cell is a clash, and both are drawn.
 */
function Cell({
  lessons,
  of,
  tintOf,
  t,
}: {
  lessons: readonly TimetableEntry[];
  of: WeekOf;
  tintOf: (subjectId: string | null | undefined) => Tint | null;
  t: Strings;
}) {
  if (lessons.length === 0) {
    return <span className="block px-2 py-1.5 text-meta text-[var(--ais-color-text-faint)]">{t.timetable.free}</span>;
  }
  return (
    <div className="flex flex-col gap-1">
      {lessons.map((l) => {
        const gap = l.teacherStaffId === null;
        const tint = tintOf(l.subjectId);
        return (
          <div
            key={l.id}
            className={cn(
              'flex flex-col gap-0.5 rounded-inner px-2 py-1.5',
              gap
                ? cn(tintWash({ tint: 'rose' }), 'border border-dashed border-current')
                : tint
                  ? tintWash({ tint })
                  : 'bg-muted',
            )}
            data-entry={l.id}
            data-subject={l.subjectId ?? undefined}
            data-gap={gap ? 'true' : undefined}
          >
            <span className="truncate text-meta font-bold" data-part="subject">
              {l.subjectName ?? t.timetable.noSubject}
            </span>
            {/* A section's week already says which class; a teacher's needs it. */}
            {of === 'teacher' ? (
              <span className="truncate text-meta" data-part="class">
                {l.sectionLabel}
              </span>
            ) : null}
            {gap ? (
              <Badge tone="highRisk" className="w-fit">
                {t.timetable.gapBadge}
              </Badge>
            ) : of === 'section' ? (
              <span className="truncate text-meta" data-part="teacher">
                {l.teacherName}
              </span>
            ) : null}
            {l.room ? <span className="truncate text-meta opacity-80">{l.room}</span> : null}
          </div>
        );
      })}
    </div>
  );
}

/** The filters, the week and the panels in grey, so nothing moves when the data lands. */
export function TimetableSkeleton() {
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
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-2">
            <Skeleton width={120} height={18} />
            <Skeleton width={300} height={12} />
          </div>
          <div className="flex gap-3">
            <Skeleton width={140} height={40} />
            <Skeleton width={140} height={40} />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <div key={row} className="flex gap-2">
              <Skeleton width={120} height={44} />
              {[0, 1, 2, 3, 4].map((col) => (
                <Skeleton key={col} height={44} />
              ))}
            </div>
          ))}
        </div>
      </Card>
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton width="20%" height={18} />
        <Skeleton height={40} />
        <Skeleton height={40} />
      </Card>
      <Card pad="default" className="flex flex-col gap-3">
        <Skeleton width="20%" height={18} />
        <Skeleton height={56} />
      </Card>
    </div>
  );
}
