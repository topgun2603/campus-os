import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { FileDown, Sparkles } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle, Label, Select } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { byCell, dayName, gapsOf, isTeaching, sectionsOf, shownDays, teachersOf } from './timetable.js';
import { TimetableError } from './timetable.source.js';
import type { Period, TimetableEntry, TimetableGrid, TimetableSource } from './timetable.source.js';
import { ease, failureText } from './shared.js';
import { CoversPanel } from './CoversPanel.js';
import { ResolvePanel } from './ResolvePanel.js';
import { TimetablePdfDialog } from './TimetablePdf.js';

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

/* Storage that cannot throw, as in auth/session.ts: a private window simply forgets. */
function readKept(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Nothing to do: the campus is chosen again after a reload.
  }
}

/** Which of the five states the screen is in. Offline is the banner above, not a state. */
export function timetableStatus({
  t,
  grid,
  scoped,
  failure,
  offline,
  roles,
  onRetry,
  looked,
}: {
  t: Strings;
  grid: TimetableGrid | null;
  /** The campus and year asked about, so an empty week says which (S4-WEB-142). */
  looked?: { campus: string; year: string } | undefined;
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
    const what = looked?.campus && looked.year ? t.timetable.emptyFor(looked.campus, looked.year) : t.timetable.empty;
    return { kind: 'empty', what, action: t.timetable.refresh, onAction: onRetry, note: t.timetable.emptyLead };
  }
  return { kind: 'ready' };
}

export function TimetableScreen({ source, onCreate, campus }: { source: TimetableSource; campus?: string | undefined; onCreate?: (branchId: string) => void }) {
  const t = useStrings();
  const locale = useLanguage()?.locale ?? 'en';
  const tenant = useTenant();
  const auditLevel = useLevel('roles_audit');
  const mayWrite = atLeast(auditLevel, 'W');
  const mayRank = atLeast(auditLevel, 'R');

  // The campus in the address wins; else the one last looked at here; else the
  // header's; else the first. KR School lists Coimbatore first, so a refresh
  // used to open an empty campus with no picker in sight (S4-WEB-142).
  const campusKey = `campus-os:timetable-campus:${tenant.school.id}:${tenant.user.id}`;
  const [branchId, setBranchId] = useState(() => {
    const known = (id: string | null | undefined) => tenant.branches.find((b) => b.id === id)?.id;
    return known(campus) ?? known(readKept(campusKey)) ?? tenant.branch?.id ?? tenant.branches[0]?.id ?? '';
  });
  useEffect(() => keep(campusKey, branchId || null), [campusKey, branchId]);
  const academicYear = tenant.term?.academicYear ?? '';
  const scoped = branchId !== '' && academicYear !== '';
  /** Stable between renders: the panels re-read when the scope changes, not when the screen redraws. */
  const scope = useMemo(() => ({ branchId, academicYear }), [branchId, academicYear]);

  const [grid, setGrid] = useState<TimetableGrid | null>(null);
  const [offDays, setOffDays] = useState<number[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [sectionId, setSectionId] = useState('');
  const [teacherId, setTeacherId] = useState('');
  /** Bumped when a committed proposal has replaced the grid, so the side panels re-read. */
  const [gridVersion, setGridVersion] = useState(0);
  const [pdfOpen, setPdfOpen] = useState(false);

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

  const campusName = tenant.branches.find((b) => b.id === branchId)?.name ?? '';
  const status = timetableStatus({
    t,
    grid,
    scoped,
    failure,
    offline,
    roles: tenant.user.roles,
    onRetry: load,
    looked: { campus: campusName, year: academicYear },
  });
  const pickCampus = (v: string) => {
    setBranchId(v);
    setSectionId('');
    setTeacherId('');
  };
  const write = mayWrite && !offline;

  const entries = grid?.entries ?? [];
  const sections = sectionsOf(entries);
  const teachers = teachersOf(entries);
  const shown = entries.filter(
    (e) => (!sectionId || e.sectionId === sectionId) && (!teacherId || e.teacherStaffId === teacherId),
  );
  const gaps = gapsOf(shown);
  const periods = grid?.periods ?? [];
  const days = shownDays(offDays, entries);

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="timetable">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.timetable.title}</h1>
          <p className="m-0 mt-1 max-w-[70ch] text-body text-muted-foreground">{t.timetable.lead}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {/* Above the grid, not inside it: an empty campus must still offer the others (S4-WEB-142). */}
          {tenant.branches.length > 1 ? (
            <Filter label={t.timetable.campus} id="tt-campus">
              <Select
                id="tt-campus"
                label={t.timetable.campus}
                value={branchId}
                onChange={pickCampus}
                options={tenant.branches.map((b) => ({ value: b.id, label: b.name }))}
              />
            </Filter>
          ) : null}
          {onCreate && mayWrite ? (
            <Button size="lg" onClick={() => onCreate(branchId)} data-action="create-timetable">
              <Sparkles aria-hidden="true" />
              {t.timetableCreator.open}
            </Button>
          ) : null}
        </div>
      </header>

      <Screen
        status={status}
        {...(offline && grid && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<TimetableSkeleton />}
      >
        {grid ? (
          <div className="flex flex-col gap-[var(--cos-space-base)]">
            {!mayWrite ? (
              <p
                className="m-0 rounded-inner border border-border bg-[var(--cos-state-loading-bg)] px-3 py-2 text-body text-muted-foreground"
                data-part="read-only"
              >
                {t.timetable.readOnly}
              </p>
            ) : offline ? (
              <p className="m-0 text-body text-muted-foreground" data-part="offline-write">
                {t.timetable.offlineWrite}
              </p>
            ) : null}

            <Card pad="default" className="flex flex-col gap-3" data-panel="grid">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <CardTitle>{t.timetable.gridTitle}</CardTitle>
                  <CardDescription>{t.timetable.gridLead}</CardDescription>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Filter label={t.timetable.section} id="tt-section">
                    <Select
                      id="tt-section"
                      label={t.timetable.section}
                      value={sectionId}
                      onChange={setSectionId}
                      placeholder={t.timetable.allSections}
                      clearable
                      options={sections.map((s) => ({ value: s.id, label: s.label }))}
                    />
                  </Filter>
                  <Filter label={t.timetable.teacher} id="tt-teacher">
                    <Select
                      id="tt-teacher"
                      label={t.timetable.teacher}
                      value={teacherId}
                      onChange={setTeacherId}
                      placeholder={t.timetable.allTeachers}
                      clearable
                      options={teachers.map((s) => ({ value: s.id, label: s.name }))}
                    />
                  </Filter>
                  <div className="flex flex-col justify-end">
                    <Button variant="secondary" onClick={() => setPdfOpen(true)} data-action="download-pdf">
                      <FileDown aria-hidden="true" />
                      {t.timetable.downloadPdf}
                    </Button>
                  </div>
                </div>
              </div>
              <TimetablePdfDialog
                open={pdfOpen}
                onClose={() => setPdfOpen(false)}
                entries={entries}
                periods={periods}
                days={days}
                locale={locale}
                t={t}
                heading={[tenant.school.name, tenant.branches.find((b) => b.id === branchId)?.name, academicYear].filter(Boolean).join(' · ')}
                initial={teacherId && !sectionId ? { kind: 'teacher', id: teacherId } : { kind: 'class', id: sectionId }}
              />
              <p className="m-0 text-meta text-muted-foreground" data-part="counts">
                {t.timetable.lessons(shown.length)} · {t.timetable.gaps(gaps.length)}
              </p>
              <Grid
                periods={periods}
                days={days}
                entries={shown}
                detail={sectionId !== '' || teacherId !== ''}
                locale={locale}
                t={t}
              />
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
                periods={periods}
                locale={locale}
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

/** Periods down, days across. A break is a band; a teaching period holds the lessons. */
function Grid({
  periods,
  days,
  entries,
  detail,
  locale,
  t,
}: {
  periods: readonly Period[];
  days: readonly number[];
  entries: readonly TimetableEntry[];
  /** One section's or one teacher's week: each lesson drawn out. Otherwise a count per cell. */
  detail: boolean;
  locale: string;
  t: Strings;
}) {
  const cells = byCell(entries);
  return (
    <div className="overflow-x-auto" data-part="grid-scroll">
      <table className="w-full min-w-[640px] border-collapse text-body" data-part="grid">
        <thead>
          <tr>
            <th scope="col" className="w-[132px] border-b border-border p-2 text-left text-meta font-semibold text-muted-foreground" />
            {days.map((d) => (
              <th
                key={d}
                scope="col"
                className="border-b border-border p-2 text-left text-meta font-semibold text-muted-foreground"
                data-day={d}
              >
                {dayName(d, locale)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periods.map((p) => (
            <tr key={p.id} data-period={p.id} data-kind={p.kind}>
              <th scope="row" className="border-b border-border p-2 text-left align-top">
                <span className="block text-row-title font-semibold">{p.name}</span>
                <span className="block text-meta text-muted-foreground">
                  {p.startsAt}–{p.endsAt}
                </span>
              </th>
              {isTeaching(p) ? (
                days.map((d) => {
                  const here = cells.get(`${d}:${p.id}`) ?? [];
                  return (
                    <td key={d} className="border-b border-border p-1.5 align-top" data-cell={`${d}:${p.id}`}>
                      <Cell lessons={here} detail={detail} t={t} />
                    </td>
                  );
                })
              ) : (
                <td
                  colSpan={days.length}
                  className="border-b border-border bg-[var(--cos-state-loading-bg)] p-2 text-meta text-muted-foreground"
                  data-part="band"
                >
                  {t.timetable.breakRow}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Cell({ lessons, detail, t }: { lessons: readonly TimetableEntry[]; detail: boolean; t: Strings }) {
  if (lessons.length === 0) {
    return <span className="text-meta text-muted-foreground">{t.timetable.free}</span>;
  }
  const gaps = gapsOf(lessons).length;
  if (!detail) {
    return (
      <motion.div
        className="flex flex-wrap items-center gap-1.5"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.18 }}
      >
        <span className="text-meta">{t.timetable.lessons(lessons.length)}</span>
        {gaps > 0 ? <Badge tone="highRisk">{t.timetable.gaps(gaps)}</Badge> : null}
      </motion.div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      {lessons.map((l) => (
        <motion.div
          key={l.id}
          className={cn(
            'rounded-inner border bg-card px-2 py-1.5',
            l.teacherStaffId === null ? 'border-[var(--cos-pill-high-risk-ink)]' : 'border-border',
          )}
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease }}
          data-entry={l.id}
          data-gap={l.teacherStaffId === null ? 'true' : undefined}
        >
          <span className="block text-meta font-semibold">
            {l.sectionLabel} · {l.subjectName ?? t.timetable.noSubject}
          </span>
          {l.teacherStaffId === null ? (
            <Badge tone="highRisk">{t.timetable.gapBadge}</Badge>
          ) : (
            <span className="block text-meta text-muted-foreground">{l.teacherName}</span>
          )}
          {l.room ? <span className="block text-meta text-muted-foreground">{l.room}</span> : null}
        </motion.div>
      ))}
    </div>
  );
}

/** The filters, the week and the panels in grey, so nothing moves when the data lands. */
export function TimetableSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-part="skeleton">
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
