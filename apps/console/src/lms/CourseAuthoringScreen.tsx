import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ArrowUp, Lock, Plus, PlaySquare, X } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardTitle, EmptyState, Input, Select, Textarea } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { GoLink, useGo } from '../lib/go.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useLmsLevel } from './ChannelPanel.js';
import { isOffline } from './LibraryPanel.js';
import { NetworkPanel } from './NetworkPanel.js';
import type { NetworkSource } from './network.source.js';
import { SalesPanel } from './SalesPanel.js';
import type { SalesSource } from './sales.source.js';
import { CourseListSkeleton, CourseRow } from './CoursesScreen.js';
import { LmsError, LmsWriteError, type ContentItem } from './lms.source.js';
import type { Colleague, CourseDetail, CoursePage } from './courses.source.js';
import type { AuthoringSource, CourseListing } from './authoring.source.js';
import {
  academicYearFor,
  addLesson,
  lessonsOf,
  moveLesson,
  moveSection,
  percentText,
  placeLesson,
  removeLesson,
  renameSection,
  rupees,
  sameOrder,
  sectionsOf,
  splitSection,
  taxOf,
  termsFrom,
  parsePercent,
  parseRupees,
  type Lesson,
} from './authoring.js';

/**
 * Course authoring, /lms/author (S3-WEB-06).
 *
 * The Courses screen (S3-WEB-08, /lms/courses) is where a course is run: its
 * learners and its discussion. This is where one is made, and the two link to
 * each other rather than merging (owner question D1 leaves that open; the
 * default is to keep both).
 *
 * A course is built from sections and lessons. A lesson is a library item, and
 * the library's gate holds: a lesson is pending until a person with approve
 * access approves it, and the database refuses an unapproved lesson in a
 * playlist, so "send for review" here is the existing review flow and not a new
 * one. Publishing and pricing are approve-level as well. Price is the taxable
 * value; GST is added on top at the rate the school sets (ADR 0012).
 *
 * What is offered follows the person's level on Smart LMS (read, write,
 * approve), which comes from the grant rows via the modules context. The API is
 * the boundary either way - this decides only what to offer.
 */
export const AUTHOR_PAGE_SIZE = 50;

export function CourseAuthoringScreen({
  source,
  initialCourseId,
  network,
  sales,
}: {
  source: AuthoringSource;
  initialCourseId?: string | undefined;
  /** The course's place on the network catalogue (S3-WEB-14). Absent, the panel is not offered. */
  network?: NetworkSource | undefined;
  /** The course's sales and their GST documents (S2-PAY-17). Absent, the panel is not offered. */
  sales?: SalesSource | undefined;
}) {
  const t = useStrings();
  const { user, branch } = useTenant();
  const level = useLmsLevel();
  const mayWrite = level === undefined || level === 'W' || level === 'A';

  const [listed, setListed] = useState<CoursePage | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [chosen, setChosen] = useState<string | null>(initialCourseId ?? null);
  const [starting, setStarting] = useState(false);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setListed(null);
    source
      .courses({ branchId: branch?.id, pageSize: AUTHOR_PAGE_SIZE })
      .then((page) => {
        if (mine !== token.current) return;
        setListed(page);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setFailure(error instanceof LmsError ? error.status : 0);
        setOffline(isOffline());
      });
  }, [source, branch?.id]);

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

  const status = authorListStatus({ t, listed, failure, offline, roles: user.roles, onRetry: load });
  const go = useGo();
  /*
   * Nothing to author, and nothing being started: the whole screen is the
   * empty state (S4-WEB-20). It used to be a small card in the left column
   * with a blank right column beside it and a Refresh button - which gives
   * back the same empty list. Now it fills the width and offers the one thing
   * that fills it.
   */
  const nothingYet = status.kind === 'empty' && !starting;
  const current = listed ? (listed.items.find((c) => c.id === chosen) ?? null) : null;
  // A course just created is not in the list we hold until it is read again.
  const open = chosen !== null && (current !== null || (listed !== null && !starting));

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="course-authoring">
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.authoring.title}</h1>
          <p className="m-0 mt-1 text-body text-muted-foreground">{t.authoring.lead}</p>
        </div>
        {mayWrite && !nothingYet ? (
          <Button type="button" size="sm" data-part="new-course" onClick={() => setStarting(true)}>
            <Plus aria-hidden="true" />
            {t.authoring.newCourse}
          </Button>
        ) : null}
      </header>

      {nothingYet ? (
        <EmptyState
          data-part="author-empty"
          tint="rose"
          icon={<PlaySquare />}
          title={t.authoring.empty}
          line={t.authoring.emptyLine}
          action={
            mayWrite
              ? { label: t.authoring.newCourse, icon: <Plus className="size-4" />, onClick: () => setStarting(true) }
              : { label: t.authoring.browseCourses, onClick: () => go('/lms/courses') }
          }
        />
      ) : status.kind === 'empty' && starting ? (
        // The first course: the form alone, full width. A list column beside
        // it would only repeat that there are no courses.
        <NewCourseForm
          source={source}
          branchId={branch?.id ?? null}
          t={t}
          onCancel={() => setStarting(false)}
          onCreated={(course) => {
            setStarting(false);
            setChosen(course.id);
            load();
          }}
        />
      ) : (
      <div className="grid items-start gap-[var(--cos-space-base)] xl:grid-cols-[minmax(260px,0.7fr)_minmax(0,1.6fr)]">
        <Card pad="default" className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-panel="author-courses">
          <CardTitle>{t.authoring.listTitle}</CardTitle>
          <Screen
            status={status}
            {...(offline && listed && loadedAt ? { offline: { since: loadedAt } } : {})}
            skeleton={<CourseListSkeleton />}
          >
            {listed ? (
              <>
                <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.authoring.listTitle}>
                  {listed.items.map((course, index) => (
                    <motion.li
                      key={course.id}
                      layout
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, delay: index * 0.02, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <CourseRow
                        course={course}
                        on={course.id === chosen}
                        t={t}
                        onClick={() => {
                          setStarting(false);
                          setChosen(course.id);
                        }}
                      />
                    </motion.li>
                  ))}
                </ul>
                {listed.total > listed.items.length ? (
                  <p className="m-0 text-meta text-muted-foreground tabular-nums" data-part="more">
                    {t.authoring.more(listed.items.length, listed.total)}
                  </p>
                ) : null}
              </>
            ) : null}
          </Screen>
        </Card>

        <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]">
          {starting ? (
            <NewCourseForm
              source={source}
              branchId={branch?.id ?? null}
              t={t}
              onCancel={() => setStarting(false)}
              onCreated={(course) => {
                setStarting(false);
                setChosen(course.id);
                load();
              }}
            />
          ) : open && chosen ? (
            <AuthorPane
              key={chosen}
              source={source}
              network={network}
              sales={sales}
              courseId={chosen}
              level={level}
              me={{ userId: user.id, name: user.name }}
              roles={user.roles}
              t={t}
              onChanged={load}
            />
          ) : status.kind === 'ready' ? (
            <p className="m-0 rounded-inner border border-dashed border-border p-4 text-body text-muted-foreground" data-part="pick-one">
              {t.authoring.pickOne}
            </p>
          ) : null}
        </div>
      </div>
      )}
    </div>
  );
}

/** Which of the five states the list of courses is in. */
export function authorListStatus({
  t,
  listed,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  listed: CoursePage | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.authoring.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.authoring.offline : t.authoring.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!listed) return { kind: 'loading' };
  if (listed.items.length === 0) {
    // Drawn by the screen itself as a whole-width EmptyState, whose one action
    // is New course; this is what Screen would say if it were ever asked.
    return { kind: 'empty', what: t.authoring.empty, action: t.authoring.newCourse, note: t.authoring.emptyLine };
  }
  return { kind: 'ready' };
}

/** Which of the states one course is in. */
export function authorPaneStatus({
  t,
  course,
  failure,
  offline,
  roles,
  onRetry,
}: {
  t: Strings;
  course: CourseDetail | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: t.authoring.module, roles: [...roles], onRefused: () => undefined };
    }
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.authoring.offline : failure === 404 ? t.authoring.gone : t.authoring.courseFailed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!course) return { kind: 'loading' };
  return { kind: 'ready' };
}

/** What to say when a write was refused: the server's own sentence where it gave one. */
export function authorRefusal(error: unknown, t: Strings): string {
  if (error instanceof LmsError && error.status === 0) return t.authoring.notSentOffline;
  if (error instanceof LmsWriteError && error.said) return t.authoring.refused(error.said);
  return t.authoring.refusedPlain;
}

// ----------------------------------------------------------------- new course

export function NewCourseForm({
  source,
  branchId,
  t,
  onCancel,
  onCreated,
}: {
  source: AuthoringSource;
  branchId: string | null;
  t: Strings;
  onCancel: () => void;
  onCreated: (course: CourseDetail) => void;
}) {
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [year, setYear] = useState(() => academicYearFor(new Date()));
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  const problem = !title.trim()
    ? t.authoring.newForm.titleNeeded
    : !/^\d{4}-\d{2}$/.test(year.trim())
      ? t.authoring.newForm.yearInvalid
      : null;

  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="new-course">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (problem || !branchId) {
            setSaid(problem ?? t.authoring.newForm.noCampus);
            return;
          }
          setBusy(true);
          setSaid(null);
          source
            .createCourse({
              branchId,
              title: title.trim(),
              academicYear: year.trim(),
              ...(summary.trim() ? { summary: summary.trim() } : {}),
            })
            .then(onCreated)
            .catch((error: unknown) => {
              setBusy(false);
              setSaid(authorRefusal(error, t));
            });
        }}
      >
        <CardTitle>{t.authoring.newCourse}</CardTitle>
        {branchId ? null : (
          <p className="m-0 text-meta text-muted-foreground" data-part="no-campus">
            {t.authoring.newForm.noCampus}
          </p>
        )}
        <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
          {t.authoring.newForm.courseTitle}
          <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} data-field="title" />
        </label>
        <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
          {t.authoring.newForm.summary}
          <Textarea value={summary} maxLength={2000} rows={3} onChange={(e) => setSummary(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
          {t.authoring.newForm.year}
          <Input value={year} maxLength={7} onChange={(e) => setYear(e.target.value)} data-field="year" />
          <span className="font-normal text-muted-foreground">{t.authoring.newForm.yearHint}</span>
        </label>
        {said ? (
          <p className="m-0 text-meta text-destructive" role="alert" data-part="said">
            {said}
          </p>
        ) : null}
        <span className="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            {t.authoring.newForm.cancel}
          </Button>
          <Button type="submit" size="sm" disabled={busy || !branchId} data-part="create-course">
            {busy ? t.authoring.newForm.creating : t.authoring.newForm.create}
          </Button>
        </span>
      </form>
    </Card>
  );
}

// ----------------------------------------------------------------------- pane

function AuthorPane({
  source,
  network,
  sales,
  courseId,
  level,
  me,
  roles,
  t,
  onChanged,
}: {
  source: AuthoringSource;
  network: NetworkSource | undefined;
  sales: SalesSource | undefined;
  courseId: string;
  level: string | null | undefined;
  me: Colleague;
  roles: readonly string[];
  t: Strings;
  onChanged: () => void;
}) {
  const mayWrite = level === undefined || level === 'W' || level === 'A';
  const mayApprove = level === undefined || level === 'A';

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [draft, setDraft] = useState<Lesson[]>([]);
  const [library, setLibrary] = useState<ContentItem[] | null>(null);
  const [libraryFailed, setLibraryFailed] = useState(false);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setCourse(null);
    setLibrary(null);
    setLibraryFailed(false);
    source
      .course(courseId)
      .then((next) => {
        if (mine !== token.current) return;
        setCourse(next);
        setDraft(lessonsOf(next.items));
      })
      .catch((error: unknown) => {
        if (mine === token.current) setFailure(error instanceof LmsError ? error.status : 0);
      });
    // The library is read apart from the course: a library that cannot be read
    // costs the picker, not the outline.
    source
      .lessons()
      .then((items) => {
        if (mine === token.current) setLibrary(items);
      })
      .catch(() => {
        if (mine !== token.current) return;
        setLibrary([]);
        setLibraryFailed(true);
      });
  }, [source, courseId]);

  useEffect(load, [load]);

  const saved = useMemo(() => (course ? lessonsOf(course.items) : []), [course]);
  const dirty = course ? !sameOrder(draft, saved) : false;
  const status = authorPaneStatus({ t, course, failure, offline: isOffline(), roles, onRetry: load });

  const accepted = (next: CourseDetail) => {
    setCourse(next);
    setDraft(lessonsOf(next.items));
    onChanged();
  };

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]">
      <Card pad="default" className="flex min-w-0 flex-col gap-[var(--cos-space-tight)]" data-panel="author-course">
        <Screen status={status} skeleton={<PaneSkeleton />}>
          {course ? <AuthorHeader course={course} t={t} /> : null}
        </Screen>
      </Card>

      {course ? (
        <>
          <OutlineEditor
            source={source}
            course={course}
            draft={draft}
            setDraft={setDraft}
            dirty={dirty}
            mayWrite={mayWrite}
            t={t}
            onSaved={accepted}
            onDiscard={() => setDraft(saved)}
          />
          {mayWrite ? (
            <LessonPicker
              draft={draft}
              library={library}
              failed={libraryFailed}
              t={t}
              onAdd={(item, section) =>
                setDraft((d) => addLesson(d, libraryLesson(item, section)))
              }
            />
          ) : null}
          {mayWrite ? (
            <NewLessonForm
              source={source}
              t={t}
              onCreated={(item) => setLibrary((l) => [item, ...(l ?? [])])}
            />
          ) : null}
          <ReviewPanel
            source={source}
            course={course}
            library={library}
            dirty={dirty}
            hasLessons={saved.length > 0}
            mayApprove={mayApprove}
            t={t}
            onReviewed={(item) =>
              setLibrary((l) => (l ?? []).map((x) => (x.id === item.id ? { ...x, ...item } : x)))
            }
            onPublished={accepted}
          />
          <PricePanel
            source={source}
            course={course}
            me={me}
            mayApprove={mayApprove}
            t={t}
          />
          {network && course.status === 'published' ? (
            <NetworkPanel source={network} courseId={course.id} mayApprove={mayApprove} t={t} />
          ) : null}
          {sales && course.status === 'published' ? (
            <SalesPanel source={sales} courseId={course.id} t={t} />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function libraryLesson(item: ContentItem, section: string | null): Lesson {
  return {
    contentItemId: item.id,
    title: item.title,
    kind: item.kind,
    durationSeconds: item.durationSeconds ?? null,
    isRequired: true,
    lockedUntilPreviousComplete: false,
    sectionTitle: section,
  };
}

const COURSE_TONE = { published: 'paid', draft: 'pending', archived: 'skipped' } as const;

function AuthorHeader({ course, t }: { course: CourseDetail; t: Strings }) {
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{course.title}</CardTitle>
        <Badge tone={COURSE_TONE[course.status]}>{t.authoring.status[course.status]}</Badge>
      </header>
      {course.summary ? <p className="m-0 text-body text-foreground">{course.summary}</p> : null}
      <p className="m-0 flex flex-wrap items-center justify-between gap-2 text-meta text-muted-foreground tabular-nums">
        <span>{[course.academicYear, t.courses.items(course.itemCount)].join(' · ')}</span>
        <GoLink to="/lms/courses" className="font-semibold text-primary underline-offset-4 hover:underline" data-part="learners-link">
          {t.authoring.learnersLink}
        </GoLink>
      </p>
    </>
  );
}

// -------------------------------------------------------------------- outline

export function OutlineEditor({
  source,
  course,
  draft,
  setDraft,
  dirty,
  mayWrite,
  t,
  onSaved,
  onDiscard,
}: {
  source: AuthoringSource;
  course: CourseDetail;
  draft: Lesson[];
  setDraft: (next: Lesson[] | ((d: Lesson[]) => Lesson[])) => void;
  dirty: boolean;
  mayWrite: boolean;
  t: Strings;
  onSaved: (course: CourseDetail) => void;
  onDiscard: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const runs = sectionsOf(draft);
  const split = splitSection(draft);

  const save = () => {
    if (split) {
      setSaid(t.authoring.outline.split(split));
      return;
    }
    setBusy(true);
    setSaid(null);
    source
      .savePlaylist(course.id, draft)
      .then((next) => {
        setBusy(false);
        setJustSaved(true);
        onSaved(next);
      })
      .catch((error: unknown) => {
        setBusy(false);
        setSaid(authorRefusal(error, t));
      });
  };

  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-panel="outline">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{t.authoring.outline.heading}</CardTitle>
        <span className="text-meta text-muted-foreground" data-part="outline-state" aria-live="polite">
          {dirty ? t.authoring.outline.unsaved : justSaved ? t.authoring.outline.saved : ''}
        </span>
      </header>
      <p className="m-0 text-meta text-muted-foreground">{t.authoring.outline.lead}</p>
      {mayWrite ? null : (
        <p className="m-0 text-meta text-muted-foreground" data-part="read-only">
          {t.authoring.outline.readOnly}
        </p>
      )}

      {draft.length === 0 ? (
        <div className="rounded-inner border border-dashed border-border p-4" data-part="outline-empty">
          <p className="m-0 text-row-title font-semibold text-foreground">{t.authoring.outline.empty}</p>
          <p className="m-0 mt-1 text-meta text-muted-foreground">{t.authoring.outline.emptyLead}</p>
        </div>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-3 p-0" aria-label={t.authoring.outline.heading}>
          <AnimatePresence initial={false}>
            {runs.map((run, index) => (
              <motion.li
                key={run.title ?? `none-${index}`}
                layout
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="flex flex-col gap-2 rounded-inner border border-border bg-background p-3"
                data-section={run.title ?? ''}
              >
                <SectionHeader
                  run={run}
                  index={index}
                  last={runs.length - 1}
                  mayWrite={mayWrite}
                  draft={draft}
                  setDraft={setDraft}
                  t={t}
                />
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  <AnimatePresence initial={false}>
                    {run.lessons.map((lesson, at) => (
                      <LessonRow
                        key={lesson.contentItemId}
                        lesson={lesson}
                        first={at === 0}
                        last={at === run.lessons.length - 1}
                        mayWrite={mayWrite}
                        sections={runs.map((r) => r.title).filter((x): x is string => x !== null)}
                        draft={draft}
                        setDraft={setDraft}
                        t={t}
                      />
                    ))}
                  </AnimatePresence>
                </ul>
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      )}

      {split ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="split">
          {t.authoring.outline.split(split)}
        </p>
      ) : null}
      {said ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="said">
          {said}
        </p>
      ) : null}

      {mayWrite ? (
        <span className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" disabled={!dirty || busy} onClick={onDiscard}>
            {t.authoring.outline.discard}
          </Button>
          <Button type="button" size="sm" disabled={!dirty || busy} onClick={save} data-part="save-outline">
            {busy ? t.authoring.outline.saving : t.authoring.outline.save}
          </Button>
        </span>
      ) : null}
    </Card>
  );
}

function SectionHeader({
  run,
  index,
  last,
  mayWrite,
  draft,
  setDraft,
  t,
}: {
  run: { title: string | null; lessons: Lesson[] };
  index: number;
  last: number;
  mayWrite: boolean;
  draft: Lesson[];
  setDraft: (next: Lesson[]) => void;
  t: Strings;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(run.title ?? '');
  const [taken, setTaken] = useState(false);
  const label = run.title ?? t.authoring.outline.unsectioned;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {editing && run.title !== null ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const result = renameSection(draft, run.title as string, name);
            if (!result.ok) {
              setTaken(true);
              return;
            }
            setTaken(false);
            setEditing(false);
            setDraft(result.lessons);
          }}
        >
          <Input
            value={name}
            maxLength={120}
            aria-label={t.authoring.outline.sectionName}
            onChange={(e) => setName(e.target.value)}
            data-field="section-name"
          />
          <Button type="submit" size="sm">
            {t.authoring.outline.rename}
          </Button>
          {taken ? (
            <span className="text-meta text-destructive" role="alert">
              {t.authoring.outline.renameTaken}
            </span>
          ) : null}
        </form>
      ) : (
        <h3 className="m-0 text-row-title font-bold text-foreground" data-part="section-title">
          {label}
        </h3>
      )}
      {mayWrite ? (
        <span className="flex items-center gap-1">
          {run.title !== null && !editing ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
              {t.authoring.outline.rename}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t.authoring.outline.moveSectionUp(label)}
            disabled={index === 0}
            data-part="section-up"
            onClick={() => setDraft(moveSection(draft, index, -1))}
          >
            <ArrowUp aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t.authoring.outline.moveSectionDown(label)}
            disabled={index === last}
            data-part="section-down"
            onClick={() => setDraft(moveSection(draft, index, 1))}
          >
            <ArrowDown aria-hidden="true" />
          </Button>
        </span>
      ) : null}
    </div>
  );
}

function LessonRow({
  lesson,
  first,
  last,
  mayWrite,
  sections,
  draft,
  setDraft,
  t,
}: {
  lesson: Lesson;
  first: boolean;
  last: boolean;
  mayWrite: boolean;
  sections: string[];
  draft: Lesson[];
  setDraft: (next: Lesson[]) => void;
  t: Strings;
}) {
  const patch = (change: Partial<Lesson>) =>
    setDraft(draft.map((l) => (l.contentItemId === lesson.contentItemId ? { ...l, ...change } : l)));

  return (
    <motion.li
      layout
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="flex flex-wrap items-center justify-between gap-2 rounded-inner border border-border bg-card p-2"
      data-lesson={lesson.contentItemId}
    >
      <span className="flex min-w-0 flex-col">
        <span className="text-body font-semibold text-foreground">{lesson.title}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-meta text-muted-foreground tabular-nums">
          {t.authoring.outline.kind[lesson.kind]}
          {lesson.durationSeconds ? ` · ${t.authoring.outline.minutes(Math.max(1, Math.round(lesson.durationSeconds / 60)))}` : ''}
          <Badge tone={lesson.isRequired ? 'selected' : 'skipped'}>
            {lesson.isRequired ? t.authoring.outline.required : t.authoring.outline.optional}
          </Badge>
          {lesson.lockedUntilPreviousComplete ? (
            <Badge tone="pending">
              <Lock className="size-3" aria-hidden="true" />
              {t.authoring.outline.locked}
            </Badge>
          ) : null}
        </span>
      </span>
      {mayWrite ? (
        <span className="flex flex-wrap items-center gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => patch({ isRequired: !lesson.isRequired })}>
            {lesson.isRequired ? t.authoring.outline.optional : t.authoring.outline.required}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={lesson.lockedUntilPreviousComplete}
            onClick={() => patch({ lockedUntilPreviousComplete: !lesson.lockedUntilPreviousComplete })}
          >
            <Lock aria-hidden="true" />
            <span className="sr-only">{t.authoring.outline.locked}</span>
          </Button>
          {sections.length > 0 ? (
            <Select
              label={t.authoring.outline.moveTo}
              value={lesson.sectionTitle ?? ''}
              onChange={(value) => setDraft(placeLesson(draft, lesson.contentItemId, value || null))}
              options={sections.map((s) => ({ value: s, label: s }))}
              clearable
              placeholder={t.authoring.outline.unsectioned}
              className="h-8 w-44"
            />
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t.authoring.outline.moveUp(lesson.title)}
            disabled={first}
            data-part="lesson-up"
            onClick={() => setDraft(moveLesson(draft, lesson.contentItemId, -1))}
          >
            <ArrowUp aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t.authoring.outline.moveDown(lesson.title)}
            disabled={last}
            data-part="lesson-down"
            onClick={() => setDraft(moveLesson(draft, lesson.contentItemId, 1))}
          >
            <ArrowDown aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t.authoring.outline.remove(lesson.title)}
            data-part="lesson-remove"
            onClick={() => setDraft(removeLesson(draft, lesson.contentItemId))}
          >
            <X aria-hidden="true" />
          </Button>
        </span>
      ) : null}
    </motion.li>
  );
}

// ---------------------------------------------------------------------- picker

function LessonPicker({
  draft,
  library,
  failed,
  t,
  onAdd,
}: {
  draft: Lesson[];
  library: ContentItem[] | null;
  failed: boolean;
  t: Strings;
  onAdd: (item: ContentItem, section: string | null) => void;
}) {
  const [section, setSection] = useState('');
  const inCourse = new Set(draft.map((l) => l.contentItemId));
  const choices = (library ?? []).filter((i) => i.schoolReviewState === 'approved' && !inCourse.has(i.id));

  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-panel="picker">
      <CardTitle>{t.authoring.add.heading}</CardTitle>
      <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
        {t.authoring.add.toSection}
        <Input
          value={section}
          maxLength={120}
          list="author-sections"
          placeholder={t.authoring.outline.sectionNamePlaceholder}
          onChange={(e) => setSection(e.target.value)}
          data-field="into-section"
        />
        <datalist id="author-sections">
          {sectionsOf(draft)
            .filter((r) => r.title !== null)
            .map((r) => (
              <option key={r.title as string} value={r.title as string} />
            ))}
        </datalist>
      </label>
      {library === null ? (
        <div className="flex flex-col gap-2" aria-hidden="true" data-skeleton="picker">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} width={`${80 - i * 10}%`} height={32} />
          ))}
        </div>
      ) : failed ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="picker-failed">
          {t.authoring.add.failed}
        </p>
      ) : choices.length === 0 ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="picker-empty">
          {t.authoring.add.none}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {choices.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-inner border border-border bg-card p-2"
              data-pick={item.id}
            >
              <span className="flex min-w-0 flex-col">
                <span className="text-body font-semibold text-foreground">{item.title}</span>
                <span className="text-meta text-muted-foreground">{t.authoring.outline.kind[item.kind]}</span>
              </span>
              <Button type="button" size="sm" variant="secondary" onClick={() => onAdd(item, section.trim() || null)}>
                <Plus aria-hidden="true" />
                {t.authoring.add.add}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ new lesson

export function NewLessonForm({
  source,
  t,
  onCreated,
}: {
  source: AuthoringSource;
  t: Strings;
  onCreated: (item: ContentItem) => void;
}) {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<'video' | 'notes' | 'question_bank' | 'pack' | 'checkpoint'>('video');
  const [seconds, setSeconds] = useState('');
  const [language, setLanguage] = useState<'en' | 'ta' | 'hi'>('en');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [created, setCreated] = useState(false);

  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-panel="new-lesson">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const length = Number(seconds);
          if (!title.trim()) return setSaid(t.authoring.newLesson.titleNeeded);
          if (kind === 'video' && !(Number.isInteger(length) && length >= 1)) {
            return setSaid(t.authoring.newLesson.secondsNeeded);
          }
          setBusy(true);
          setSaid(null);
          setCreated(false);
          source
            .createLesson({
              kind,
              title: title.trim(),
              language,
              origin: 'staff',
              ...(kind === 'video' ? { durationSeconds: length } : {}),
            })
            .then((item) => {
              setBusy(false);
              setCreated(true);
              setTitle('');
              setSeconds('');
              onCreated(item);
            })
            .catch((error: unknown) => {
              setBusy(false);
              setSaid(authorRefusal(error, t));
            });
        }}
      >
        <CardTitle>{t.authoring.newLesson.heading}</CardTitle>
        <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
          {t.authoring.newLesson.title}
          <Input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} data-field="lesson-title" />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <Select
            label={t.authoring.newLesson.kind}
            value={kind}
            onChange={(v) => setKind(v as typeof kind)}
            options={(['video', 'notes', 'question_bank', 'pack', 'checkpoint'] as const).map((k) => ({
              value: k,
              label: t.authoring.outline.kind[k],
            }))}
          />
          <Select
            label={t.authoring.newLesson.language}
            value={language}
            onChange={(v) => setLanguage(v === 'ta' || v === 'hi' ? v : 'en')}
            options={[
              { value: 'en', label: t.authoring.newLesson.english },
              { value: 'ta', label: t.authoring.newLesson.tamil },
              { value: 'hi', label: t.authoring.newLesson.hindi },
            ]}
          />
          {kind === 'video' ? (
            <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
              {t.authoring.newLesson.seconds}
              <Input
                inputMode="numeric"
                value={seconds}
                onChange={(e) => setSeconds(e.target.value)}
                data-field="lesson-seconds"
              />
            </label>
          ) : null}
        </div>
        <p className="m-0 text-meta text-muted-foreground">{t.authoring.newLesson.mediaNote}</p>
        {said ? (
          <p className="m-0 text-meta text-destructive" role="alert" data-part="said">
            {said}
          </p>
        ) : null}
        {created ? (
          <p className="m-0 text-meta text-foreground" role="status" data-part="created">
            {t.authoring.newLesson.created}
          </p>
        ) : null}
        <span className="flex justify-end">
          <Button type="submit" size="sm" disabled={busy} data-part="create-lesson">
            {busy ? t.authoring.newLesson.creating : t.authoring.newLesson.create}
          </Button>
        </span>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------------- review

const REVIEW_TONE = { pending: 'pending', approved: 'paid', rejected: 'highRisk' } as const;

export function ReviewPanel({
  source,
  course,
  library,
  dirty,
  hasLessons,
  mayApprove,
  t,
  onReviewed,
  onPublished,
}: {
  source: AuthoringSource;
  course: CourseDetail;
  library: ContentItem[] | null;
  dirty: boolean;
  hasLessons: boolean;
  mayApprove: boolean;
  t: Strings;
  onReviewed: (item: ContentItem) => void;
  onPublished: (course: CourseDetail) => void;
}) {
  const waiting = (library ?? []).filter((i) => i.schoolReviewState === 'pending');
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  const decide = (item: ContentItem, decision: 'approve' | 'reject') => {
    if (decision === 'reject' && !note.trim()) {
      setSaid(t.authoring.review.reasonNeeded);
      return;
    }
    setBusy(item.id);
    setSaid(null);
    source
      .review(item.id, { decision, ...(decision === 'reject' ? { note: note.trim() } : {}) })
      .then((done) => {
        setBusy(null);
        setRejecting(null);
        setNote('');
        onReviewed(done);
      })
      .catch((error: unknown) => {
        setBusy(null);
        setSaid(authorRefusal(error, t));
      });
  };

  const [publishing, setPublishing] = useState(false);
  const publishBlock = !mayApprove
    ? t.authoring.review.publishNeedsReviewer
    : dirty
      ? t.authoring.review.publishUnsaved
      : !hasLessons
        ? t.authoring.review.publishEmpty
        : null;

  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-panel="review">
      <CardTitle>{t.authoring.review.heading}</CardTitle>
      <p className="m-0 text-meta text-muted-foreground">{t.authoring.review.lead}</p>

      {library === null ? (
        <div aria-hidden="true" data-skeleton="review" className="flex flex-col gap-2">
          <Skeleton width="70%" height={28} />
          <Skeleton width="55%" height={28} />
        </div>
      ) : waiting.length === 0 ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="review-empty">
          {t.authoring.review.nothingWaiting}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {waiting.map((item) => (
            <motion.li
              key={item.id}
              layout
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex flex-col gap-2 rounded-inner border border-border bg-card p-2"
              data-review={item.id}
            >
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-body font-semibold text-foreground">{item.title}</span>
                <Badge tone={REVIEW_TONE[item.schoolReviewState]}>{t.authoring.review[item.schoolReviewState]}</Badge>
              </span>
              {mayApprove ? (
                rejecting === item.id ? (
                  <span className="flex flex-wrap items-end gap-2">
                    <label className="flex min-w-0 flex-1 flex-col gap-1 text-meta font-semibold text-foreground">
                      {t.authoring.review.reason}
                      <Input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} data-field="reject-note" />
                    </label>
                    <Button type="button" size="sm" variant="destructive" disabled={busy === item.id} onClick={() => decide(item, 'reject')} data-part="confirm-reject">
                      {t.authoring.review.reject}
                    </Button>
                  </span>
                ) : (
                  <span className="flex gap-2">
                    <Button type="button" size="sm" disabled={busy === item.id} onClick={() => decide(item, 'approve')} data-part="approve">
                      {t.authoring.review.approve}
                    </Button>
                    <Button type="button" size="sm" variant="secondary" onClick={() => setRejecting(item.id)} data-part="reject">
                      {t.authoring.review.reject}
                    </Button>
                  </span>
                )
              ) : (
                <span className="text-meta text-muted-foreground" data-part="reviewer-only">
                  {t.authoring.review.reviewerOnly}
                </span>
              )}
            </motion.li>
          ))}
        </ul>
      )}

      {said ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="said">
          {said}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        {course.status === 'published' ? (
          <Badge tone="paid" data-part="published">
            {t.authoring.review.published}
          </Badge>
        ) : (
          <>
            <span className="text-meta text-muted-foreground" data-part="publish-note">
              {publishBlock ?? ''}
            </span>
            <Button
              type="button"
              size="sm"
              disabled={publishBlock !== null || publishing}
              data-part="publish"
              onClick={() => {
                setPublishing(true);
                setSaid(null);
                source
                  .publish(course.id)
                  .then((next) => {
                    setPublishing(false);
                    onPublished(next);
                  })
                  .catch((error: unknown) => {
                    setPublishing(false);
                    setSaid(authorRefusal(error, t));
                  });
              }}
            >
              {publishing ? t.authoring.review.publishing : t.authoring.review.publish}
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

// ----------------------------------------------------------------------- price

export function PricePanel({
  source,
  course,
  me,
  mayApprove,
  t,
}: {
  source: AuthoringSource;
  course: CourseDetail;
  me: Colleague;
  mayApprove: boolean;
  t: Strings;
}) {
  const [listing, setListing] = useState<CourseListing | null | undefined>(undefined);
  const [colleagues, setColleagues] = useState<Colleague[]>([]);
  const [price, setPrice] = useState('');
  const [gst, setGst] = useState('');
  const [sac, setSac] = useState('');
  const [share, setShare] = useState('');
  const [creator, setCreator] = useState(me.userId);
  const [errors, setErrors] = useState<ReturnType<typeof errorsOf>>({});
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let live = true;
    source
      .listing(course.id)
      .then((found) => {
        if (!live) return;
        setListing(found);
        if (found) {
          setPrice(String(found.pricePaise / 100));
          setGst(percentText(found.gstRateBp));
          setSac(found.hsnSac);
          setShare(percentText(found.creatorShareBp));
          setCreator(found.creatorUserId);
        }
      })
      .catch(() => {
        if (live) setListing(null);
      });
    source
      .colleagues()
      .then((list) => {
        if (live) setColleagues(list);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [source, course.id]);

  const preview = useMemo(() => {
    const p = parseRupees(price);
    const g = parsePercent(gst, 5000);
    if (!p.ok || !g.ok) return null;
    const tax = taxOf(p.value, g.value);
    return { price: p.value, tax, total: p.value + tax };
  }, [price, gst]);

  const creators = [
    { value: me.userId, label: t.authoring.price.you(me.name) },
    ...colleagues.filter((c) => c.userId !== me.userId).map((c) => ({ value: c.userId, label: c.name })),
  ];
  const published = course.status === 'published';

  const submit = (onSale: boolean) => {
    if (!mayApprove) return;
    const result = termsFrom({ price, gst, sac, share });
    if (!result.ok) {
      setErrors(errorsOf(result.errors));
      return;
    }
    setErrors({});
    setBusy(true);
    setSaid(null);
    setSaved(false);
    source
      .setListing(course.id, {
        pricePaise: result.pricePaise,
        gstRateBp: result.gstRateBp,
        hsnSac: result.hsnSac,
        creatorUserId: creator,
        creatorShareBp: result.creatorShareBp,
        onSale,
      })
      .then((done) => {
        setBusy(false);
        setSaved(true);
        setListing(done);
      })
      .catch((error: unknown) => {
        setBusy(false);
        setSaid(authorRefusal(error, t));
      });
  };

  const field = (key: keyof typeof errors) => {
    const k = errors[key];
    return k ? t.authoring.price.errors[k] : null;
  };

  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-3" data-panel="price">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{t.authoring.price.heading}</CardTitle>
        {listing ? (
          <Badge tone={listing.onSale ? 'paid' : 'skipped'}>
            {listing.onSale ? t.authoring.price.onSale : t.authoring.price.offSale}
          </Badge>
        ) : null}
      </header>
      <p className="m-0 text-meta text-muted-foreground">{t.authoring.price.lead}</p>

      {listing === undefined ? (
        <div className="flex flex-col gap-2" aria-hidden="true" data-skeleton="price">
          <Skeleton width="40%" height={32} />
          <Skeleton width="60%" height={32} />
        </div>
      ) : (
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit(true);
          }}
        >
          <Money label={t.authoring.price.price} hint={t.authoring.price.priceHint} error={field('price')} value={price} onChange={setPrice} name="price" disabled={!mayApprove} />
          <Money label={t.authoring.price.gst} hint={t.authoring.price.gstHint} error={field('gst')} value={gst} onChange={setGst} name="gst" disabled={!mayApprove} />
          <Money label={t.authoring.price.sac} hint={t.authoring.price.sacHint} error={field('sac')} value={sac} onChange={setSac} name="sac" disabled={!mayApprove} />
          <Money label={t.authoring.price.share} hint={t.authoring.price.shareHint} error={field('share')} value={share} onChange={setShare} name="share" disabled={!mayApprove} />
          <div className="sm:col-span-2">
            <Select label={t.authoring.price.creator} value={creator} onChange={setCreator} options={creators} disabled={!mayApprove} />
          </div>

          {preview ? (
            <p className="m-0 text-body font-semibold text-foreground tabular-nums sm:col-span-2" data-part="preview">
              {t.authoring.price.preview(rupees(preview.price), rupees(preview.tax), rupees(preview.total))}
            </p>
          ) : null}
          {said ? (
            <p className="m-0 text-meta text-destructive sm:col-span-2" role="alert" data-part="said">
              {said}
            </p>
          ) : null}
          {saved ? (
            <p className="m-0 text-meta text-foreground sm:col-span-2" role="status" data-part="saved">
              {t.authoring.price.saved}
            </p>
          ) : null}
          {!mayApprove ? (
            <p className="m-0 text-meta text-muted-foreground sm:col-span-2" data-part="price-needs-reviewer">
              {t.authoring.price.needsReviewer}
            </p>
          ) : !published ? (
            <p className="m-0 text-meta text-muted-foreground sm:col-span-2" data-part="price-not-published">
              {t.authoring.price.notPublished}
            </p>
          ) : null}
          <span className={cn('flex justify-end gap-2 sm:col-span-2')}>
            {listing?.onSale && mayApprove ? (
              <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => submit(false)} data-part="take-off">
                {t.authoring.price.takeOff}
              </Button>
            ) : null}
            <Button type="submit" size="sm" disabled={busy || !mayApprove} data-part="save-price">
              {busy ? t.authoring.price.saving : t.authoring.price.save}
            </Button>
          </span>
        </form>
      )}
    </Card>
  );
}

function errorsOf(e: Partial<Record<'price' | 'gst' | 'sac' | 'share', 'empty' | 'format' | 'range' | 'rate' | 'sac' | 'share'>>) {
  return e;
}

function Money({
  label,
  hint,
  error,
  value,
  onChange,
  name,
  disabled,
}: {
  label: string;
  hint: string;
  error: string | null;
  value: string;
  onChange: (v: string) => void;
  name: string;
  disabled: boolean;
}) {
  return (
    <label className="flex flex-col gap-1 text-meta font-semibold text-foreground">
      {label}
      <Input
        value={value}
        inputMode="decimal"
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
        data-field={name}
      />
      {error ? (
        <span className="font-normal text-destructive" role="alert" data-error={name}>
          {error}
        </span>
      ) : (
        <span className="font-normal text-muted-foreground">{hint}</span>
      )}
    </label>
  );
}

function PaneSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--cos-space-tight)]" aria-hidden="true" data-skeleton="author-course">
      <span className="flex items-center justify-between">
        <Skeleton width={220} height={18} />
        <Skeleton width={64} height={18} />
      </span>
      <Skeleton width="80%" height={13} />
      <Skeleton width="45%" height={11} />
      <Skeleton width="100%" height={72} />
    </div>
  );
}
