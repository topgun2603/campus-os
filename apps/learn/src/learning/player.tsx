'use client';

/**
 * The lesson player (S4-PUB-04): a bought course, its curriculum beside the
 * video with a tick for every finished lesson, the lesson picked up where it
 * was left, and the next one offered when this one ends.
 *
 * - Playback is the API's ten-minute grant (Mux HLS, or the API's own signed
 *   file route served through this site). When it runs out mid-lesson the
 *   player asks for another and carries on from the same second.
 * - Progress is queued per lesson in the browser's storage and posted to the
 *   API with an idempotency key, so a dropped connection or a reload loses
 *   nothing and a replay changes nothing.
 * - Keyboard: space or K, arrows, J and L, M, C, F, 0-9, Shift+N and Shift+P.
 *   Captions are the stream's own text tracks, shown through the browser.
 *
 * `Player` fetches; `PlayerView`, `Curriculum` and the stage panels draw, so
 * the tests render every state with no network.
 */
import { AnimatePresence, motion } from 'framer-motion';
import {
  Captions,
  CaptionsOff,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  BookOpenText,
  CloudOff,
  Download,
  ExternalLink,
  FileText,
  Keyboard,
  ListChecks,
  Lock,
  Maximize,
  Minimize,
  Pause,
  Play,
  PlayCircle,
  RotateCcw,
  RotateCw,
  TriangleAlert,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Locale } from '../i18n.ts';
import { cn } from '../lib/cn.ts';
import { Button } from '../ui/button.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { postJson } from '../auth/client.ts';
import { Spinner } from '../ui/motion.tsx';
import type { LoadError } from './client.ts';
import { getJson, progressStore, recentCourses, rememberOpened, syncProgress } from './client.ts';
import type { HlsInstance } from './hls.ts';
import { loadHls, preferHlsJs } from './hls.ts';
import { playerHref } from './library.tsx';
import type { CourseLessons, GrantOutcome, Lesson, LessonTextBody, PlaybackGrant } from './model.ts';
import { AssignmentStage } from './assignment-stage.tsx';
import { LessonText } from './lesson-text.tsx';
import type { LearnerQuiz, QuizAnswer, QuizResult } from './quiz-model.ts';
import { answeredAll } from './quiz-model.ts';
import { QuizQuestions, QuizResultView } from './quiz-view.tsx';
import {
  clock,
  continueLesson,
  doneCount,
  FINISHED_WITHIN_MS,
  GrantKeeper,
  isLocked,
  lessonState,
  minutes,
  nextLesson,
  percent,
  previousLesson,
  ProgressQueue,
  resumeAt,
  sections,
  withProgress,
} from './model.ts';
import { Panel, Ring } from './parts.tsx';
import type { LearnStrings } from './strings.ts';
import { learnStrings } from './strings.ts';
import { RateCourse } from '../reviews/rate-course.tsx';
import { PlayerDoubts } from '../doubts/player-doubts.tsx';

export type CourseState = { kind: 'loading' } | { kind: 'ready'; course: CourseLessons } | { kind: 'failed'; error: LoadError };
export type SaveState = 'idle' | 'saved' | 'queued' | 'refused';

const EASE = [0.22, 1, 0.36, 1] as const;
const SAVE_EVERY_MS = 15_000;
const UP_NEXT_SECONDS = 5;
const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;

// ----------------------------------------------------------------- container

export function Player({ locale, purchaseId, initialLesson }: { locale: Locale; purchaseId: string; initialLesson: string | null }) {
  const s = learnStrings(locale);
  const [state, setState] = useState<CourseState>({ kind: 'loading' });
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>('idle');
  const queue = useMemo(() => new ProgressQueue(purchaseId, (packets) => syncProgress(purchaseId, packets), progressStore(purchaseId)), [purchaseId]);

  const load = useCallback(() => {
    setState({ kind: 'loading' });
    void getJson<CourseLessons>(`/api/learning/purchases/${purchaseId}/lessons`).then((r) => {
      if (!r.ok) {
        setState({ kind: 'failed', error: r.error });
        return;
      }
      const lessons = r.data.lessons;
      lessons.forEach((l) => queue.seed(l));
      setState({ kind: 'ready', course: r.data });
      setCurrentId((id) => {
        if (id && lessons.some((l) => l.contentItemId === id)) return id;
        const asked = initialLesson && lessons.some((l) => l.contentItemId === initialLesson) ? initialLesson : null;
        return asked ?? continueLesson(lessons, recentCourses()[purchaseId]?.lessonId)?.contentItemId ?? null;
      });
    });
  }, [purchaseId, initialLesson, queue]);
  useEffect(load, [load]);

  const offline = state.kind === 'failed' && state.error === 'offline';
  useEffect(() => {
    if (!offline) return undefined;
    window.addEventListener('online', load);
    return () => window.removeEventListener('online', load);
  }, [offline, load]);

  // ---- progress: sent every so often, on leaving, and when the connection is back
  const flush = useCallback(async () => {
    const { result, saved } = await queue.flush();
    if (result === 'saved' && saved) {
      setSave(queue.waiting > 0 ? 'queued' : 'saved');
      setState((st) =>
        st.kind === 'ready'
          ? { kind: 'ready', course: { ...st.course, watchedBp: Math.max(st.course.watchedBp, saved.watchedBp), lessons: withProgress(st.course.lessons, saved.records) } }
          : st,
      );
    } else if (result === 'failed') setSave('queued');
    else if (result === 'refused') setSave('refused');
  }, [queue]);

  useEffect(() => {
    const timer = window.setInterval(() => void flush(), SAVE_EVERY_MS);
    const hidden = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    const back = () => void flush();
    window.addEventListener('online', back);
    document.addEventListener('visibilitychange', hidden);
    if (queue.waiting > 0) void flush(); // progress left over from last time, or from offline
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', back);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [flush, queue]);

  const select = useCallback(
    (id: string) => {
      void flush();
      setCurrentId(id);
      try {
        window.history.replaceState(null, '', playerHref(purchaseId, id));
      } catch {
        // A sandboxed frame: the address bar just stays where it was.
      }
      if (!window.matchMedia('(min-width: 1024px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [flush, purchaseId],
  );

  useEffect(() => {
    if (currentId) rememberOpened(purchaseId, currentId);
  }, [purchaseId, currentId]);

  /** A lesson finished: ticked at once, sent now rather than at the next beat. */
  const finished = useCallback(
    (id: string) => {
      setState((st) => {
        if (st.kind !== 'ready') return st;
        const lessons = st.course.lessons.map((l) =>
          l.contentItemId === id && !l.progress?.completedAt
            ? {
                ...l,
                progress: {
                  contentItemId: id,
                  furthestPositionMs: l.progress?.furthestPositionMs ?? 0,
                  watchedMs: l.progress?.watchedMs ?? 0,
                  firstOpenedAt: l.progress?.firstOpenedAt ?? new Date().toISOString(),
                  completedAt: new Date().toISOString(),
                },
              }
            : l,
        );
        return { kind: 'ready', course: { ...st.course, lessons } };
      });
      void flush();
    },
    [flush],
  );

  const course = state.kind === 'ready' ? state.course : null;
  const lessons = course?.lessons ?? [];
  const index = lessons.findIndex((l) => l.contentItemId === currentId);
  const lesson = lessons[index] ?? null;

  const stage =
    course && lesson ? (
      <Stage
        key={lesson.contentItemId}
        s={s}
        purchaseId={purchaseId}
        lesson={lesson}
        locked={isLocked(lessons, index)}
        next={nextLesson(lessons, lesson.contentItemId)}
        prev={previousLesson(lessons, lesson.contentItemId)}
        courseDone={doneCount(lessons) === lessons.length}
        queue={queue}
        onFinished={finished}
        onSelect={select}
      />
    ) : null;

  // Doubts on this lesson or the whole course (S4-PUB-21), under the lesson.
  const current = state.kind === 'ready' ? (state.course.lessons.find((l) => l.contentItemId === currentId) ?? null) : null;
  const doubts = state.kind === 'ready' ? (
    <PlayerDoubts purchaseId={purchaseId} lesson={current ? { id: current.contentItemId, title: current.title } : null} locale={locale} />
  ) : null;

  return <PlayerView s={s} state={state} currentId={currentId} onSelect={select} onRetry={load} stage={stage} save={save} rate={<RateCourse purchaseId={purchaseId} locale={locale} />} doubts={doubts} onMarkDone={(id) => {
    queue.note(id, 0, 0, true);
    finished(id);
  }} />;
}

// --------------------------------------------------------------------- view

export function PlayerView({
  s,
  state,
  currentId,
  onSelect,
  onRetry,
  stage,
  save = 'idle',
  onMarkDone,
  rate,
  doubts,
}: {
  s: LearnStrings;
  state: CourseState;
  currentId: string | null;
  onSelect?: (id: string) => void;
  onRetry?: () => void;
  stage?: ReactNode;
  save?: SaveState;
  onMarkDone?: (id: string) => void;
  /** "Rate this course", in the top bar (S4-PUB-20). */
  rate?: ReactNode;
  /** The doubts section, under the lesson (S4-PUB-21). */
  doubts?: ReactNode;
}) {
  if (state.kind === 'loading') return <PlayerSkeleton label={s.playerLoading} />;
  if (state.kind === 'failed') return <PlayerFailed s={s} error={state.error} onRetry={onRetry} />;

  const { course } = state;
  const lessons = course.lessons;
  const done = doneCount(lessons);
  const pct = percent(course.watchedBp);
  const index = lessons.findIndex((l) => l.contentItemId === currentId);
  const lesson = lessons[index] ?? null;
  const prev = lesson ? previousLesson(lessons, lesson.contentItemId) : null;
  const next = lesson ? nextLesson(lessons, lesson.contentItemId) : null;

  return (
    <div data-state="ready" className="bg-background">
      <TopBar s={s} title={course.courseTitle} seller={course.sellerName} done={done} total={lessons.length} pct={pct} rate={rate} />
      {lessons.length === 0 ? (
        <div className="page-wrap">
          <Panel kind="empty" title={s.emptyCourseTitle} body={s.emptyCourseBody} action={{ label: s.backToLibrary, href: '/my-learning' }} />
        </div>
      ) : (
        <div className="mx-auto max-w-[1680px] lg:grid lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
          <div className="min-w-0">
            <div className={lesson?.kind === 'text' || lesson?.kind === 'quiz' || lesson?.kind === 'assignment' ? 'bg-muted/40' : 'bg-ink'}>{stage ?? <div className="aspect-video w-full" />}</div>
            {lesson ? (
              <div className="px-4 pb-10 pt-6 sm:px-6 lg:px-10">
                <p className="text-sm font-semibold text-muted-foreground">
                  {s.lessonOf(index + 1, lessons.length)}
                  {lesson.sectionTitle ? <span> · {lesson.sectionTitle}</span> : null}
                </p>
                <h1 className="mt-1.5 text-balance text-2xl font-extrabold leading-tight tracking-tight sm:text-[28px]">{lesson.title}</h1>
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <Button variant="outline" disabled={!prev} onClick={() => prev && onSelect?.(prev.contentItemId)}>
                    <ChevronLeft aria-hidden="true" /> {s.previous}
                  </Button>
                  <Button disabled={!next} onClick={() => next && onSelect?.(next.contentItemId)}>
                    {s.nextLesson} <ChevronRight aria-hidden="true" />
                  </Button>
                  {lesson.kind !== 'video' && !lesson.progress?.completedAt && !isLocked(lessons, index) ? (
                    <Button variant="secondary" onClick={() => onMarkDone?.(lesson.contentItemId)}>
                      <Check aria-hidden="true" /> {s.markDone}
                    </Button>
                  ) : null}
                  <SaveNote s={s} save={save} />
                </div>
                {lesson.description ? (
                  <section className="mt-8 max-w-3xl border-t pt-6" aria-labelledby="about-lesson">
                    <h2 id="about-lesson" className="text-lg font-extrabold tracking-tight">
                      {s.aboutLesson}
                    </h2>
                    <p className="mt-2 whitespace-pre-line text-pretty leading-relaxed text-foreground/85">{lesson.description}</p>
                  </section>
                ) : null}
                {doubts}
              </div>
            ) : null}
          </div>
          <aside className="border-t bg-card lg:sticky lg:top-[69px] lg:h-[calc(100dvh-69px)] lg:overflow-y-auto lg:border-l lg:border-t-0" aria-label={s.courseContent}>
            <Curriculum s={s} lessons={lessons} currentId={currentId} onSelect={onSelect} />
          </aside>
        </div>
      )}
    </div>
  );
}

function TopBar({ s, title, seller, done, total, pct, rate }: { s: LearnStrings; title: string; seller: string; done: number; total: number; pct: number; rate?: ReactNode }) {
  return (
    <div className="border-b bg-card">
      <div className="mx-auto flex max-w-[1680px] items-center gap-3 px-4 py-3 sm:gap-4 sm:px-6 lg:px-8">
        <a
          href="/my-learning"
          className="inline-flex h-10 flex-none items-center gap-1 rounded-button pl-1.5 pr-3 text-sm font-bold text-primary transition-colors hover:bg-accent"
        >
          <ChevronLeft className="size-5" aria-hidden="true" />
          <span className="max-sm:sr-only">{s.backToLibrary}</span>
        </a>
        <span className="h-6 w-px flex-none bg-border max-sm:hidden" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-extrabold tracking-tight sm:text-base">{title}</p>
          <p className="truncate text-xs text-muted-foreground">
            {s.by} {seller}
          </p>
        </div>
        <div className="flex flex-none items-center gap-3">
          {rate}
          <span className="text-right text-xs leading-tight max-sm:hidden">
            <span className="block font-bold tabular-nums">{s.lessonsDone(done, total)}</span>
            <span className="block text-muted-foreground tabular-nums">{s.percentDone(pct)}</span>
          </span>
          <Ring value={pct} size={40} stroke={4}>
            <span className="text-[10px] font-extrabold tabular-nums">{pct}%</span>
          </Ring>
        </div>
      </div>
    </div>
  );
}

function SaveNote({ s, save }: { s: LearnStrings; save: SaveState }) {
  return (
    <AnimatePresence initial={false} mode="wait">
      {save === 'idle' ? null : (
        <motion.span
          key={save}
          role="status"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className={cn('inline-flex items-center gap-1.5 text-sm font-medium', save === 'refused' ? 'text-destructive' : 'text-muted-foreground')}
        >
          {save === 'saved' ? <CheckCircle2 className="size-4 text-primary" aria-hidden="true" /> : save === 'queued' ? <CloudOff className="size-4" aria-hidden="true" /> : <TriangleAlert className="size-4" aria-hidden="true" />}
          {save === 'saved' ? s.saved : save === 'queued' ? s.savedOffline : s.saveRefused}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

// --------------------------------------------------------------- curriculum

export function Curriculum({ s, lessons, currentId, onSelect }: { s: LearnStrings; lessons: readonly Lesson[]; currentId: string | null; onSelect?: ((id: string) => void) | undefined }) {
  const groups = useMemo(() => sections(lessons), [lessons]);
  const currentKey = groups.find((g) => g.items.some((i) => i.lesson.contentItemId === currentId))?.key;
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const done = doneCount(lessons);
  const rowRef = useRef<HTMLButtonElement | null>(null);

  // The playing lesson stays in view in the sidebar (not on a phone, where the list is below the page).
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia('(min-width: 1024px)').matches) return;
    rowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [currentId]);

  return (
    <div>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-card/95 px-5 py-4 backdrop-blur">
        <h2 className="text-base font-extrabold tracking-tight">{s.courseContent}</h2>
        <span className="text-xs font-semibold text-muted-foreground tabular-nums">{s.lessonsDone(done, lessons.length)}</span>
      </div>
      {groups.map((g, gi) => {
        const open = closed[g.key] === undefined ? groups.length <= 4 || g.key === currentKey || gi === 0 : !closed[g.key];
        const id = `section-${gi}`;
        return (
          <section key={g.key} className="border-b last:border-b-0">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={id}
              onClick={() => setClosed((c) => ({ ...c, [g.key]: open }))}
              className="flex w-full items-center gap-3 bg-muted/70 px-5 py-3.5 text-left transition-colors hover:bg-muted"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-extrabold">{g.title ?? s.untitledSection}</span>
                <span className="mt-0.5 block text-xs font-medium text-muted-foreground tabular-nums">{s.sectionSummary(g.done, g.items.length, minutes(g.seconds))}</span>
              </span>
              <motion.span animate={{ rotate: open ? 180 : 0 }} className="flex-none text-muted-foreground">
                <ChevronDown className="size-5" aria-hidden="true" />
              </motion.span>
            </button>
            <AnimatePresence initial={false}>
              {open ? (
                <motion.ol
                  id={id}
                  key="list"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.25, ease: EASE }}
                  className="overflow-hidden"
                >
                  {g.items.map(({ lesson, index }) => {
                    const current = lesson.contentItemId === currentId;
                    const st = lessonState(lessons, index);
                    const len = minutes(lesson.durationSeconds);
                    return (
                      <li key={lesson.contentItemId}>
                        <button
                          type="button"
                          ref={current ? rowRef : undefined}
                          data-lesson={lesson.contentItemId}
                          data-lesson-state={st}
                          aria-current={current ? 'true' : undefined}
                          onClick={() => onSelect?.(lesson.contentItemId)}
                          title={st === 'locked' ? s.locked : undefined}
                          className={cn(
                            'relative flex w-full items-start gap-3 px-5 py-3 text-left transition-colors outline-none focus-visible:bg-accent',
                            current ? 'bg-accent' : 'hover:bg-muted/60',
                          )}
                        >
                          {current ? <motion.span layoutId="lesson-bar" className="absolute inset-y-0 left-0 w-1 bg-primary" /> : null}
                          <StatusGlyph state={st} lesson={lesson} s={s} />
                          <span className="min-w-0 flex-1">
                            <span className={cn('block text-sm leading-snug', current ? 'font-bold text-foreground' : 'font-medium', st === 'locked' && 'text-muted-foreground')}>
                              <span className="mr-1.5 text-muted-foreground tabular-nums">{index + 1}.</span>
                              {lesson.title}
                            </span>
                            <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                              {lesson.kind === 'video' ? <PlayCircle className="size-3.5" aria-hidden="true" /> : lesson.kind === 'text' ? <BookOpenText className="size-3.5" aria-hidden="true" /> : lesson.kind === 'quiz' ? <ListChecks className="size-3.5" aria-hidden="true" /> : <FileText className="size-3.5" aria-hidden="true" />}
                              {len ?? (lesson.kind === 'video' ? '' : lesson.kind === 'text' ? s.readingLabel : lesson.kind === 'quiz' ? s.quizLabel : lesson.kind === 'assignment' ? s.assignmentLabel : s.notesTitle)}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </motion.ol>
              ) : null}
            </AnimatePresence>
          </section>
        );
      })}
    </div>
  );
}

function StatusGlyph({ state, lesson, s }: { state: ReturnType<typeof lessonState>; lesson: Lesson; s: LearnStrings }) {
  if (state === 'done') {
    return (
      <motion.span
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 500, damping: 26 }}
        className="mt-0.5 flex size-5 flex-none items-center justify-center rounded-full bg-primary text-primary-foreground"
      >
        <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
        <span className="sr-only">{s.done}</span>
      </motion.span>
    );
  }
  if (state === 'locked') {
    return (
      <span className="mt-0.5 flex size-5 flex-none items-center justify-center text-muted-foreground">
        <Lock className="size-4" aria-hidden="true" />
        <span className="sr-only">{s.locked}</span>
      </span>
    );
  }
  if (state === 'started') {
    const len = (lesson.durationSeconds ?? 0) * 1000;
    const v = len > 0 ? Math.round(((lesson.progress?.furthestPositionMs ?? 0) / len) * 100) : 30;
    return <Ring value={Math.max(8, v)} size={20} stroke={2.5} className="mt-0.5" />;
  }
  return <span className="mt-0.5 size-5 flex-none rounded-full border-2 border-input" aria-hidden="true" />;
}

// -------------------------------------------------------------------- stage

type Media = { state: 'loading' } | { state: 'ready'; grant: PlaybackGrant } | { state: 'failed'; error: LoadError | 'video' | 'hls' };

function Stage({
  s,
  purchaseId,
  lesson,
  locked,
  next,
  prev,
  courseDone,
  queue,
  onFinished,
  onSelect,
}: {
  s: LearnStrings;
  purchaseId: string;
  lesson: Lesson;
  locked: boolean;
  next: Lesson | null;
  prev: Lesson | null;
  courseDone: boolean;
  queue: ProgressQueue;
  onFinished: (id: string) => void;
  onSelect: (id: string) => void;
}) {
  const id = lesson.contentItemId;
  const [media, setMedia] = useState<Media>({ state: 'loading' });
  const keeper = useMemo(
    () =>
      new GrantKeeper(() =>
        getJson<PlaybackGrant>(`/api/learning/purchases/${purchaseId}/lessons/${id}/playback`).then(
          (r): GrantOutcome => (r.ok ? { ok: true, grant: r.data } : { ok: false, error: r.error }),
        ),
      ),
    [purchaseId, id],
  );

  const fetchMedia = useCallback(() => {
    setMedia({ state: 'loading' });
    void keeper.current().then((r) => setMedia(r.ok ? { state: 'ready', grant: r.grant } : { state: 'failed', error: r.error as LoadError }));
  }, [keeper]);

  useEffect(() => {
    if (locked || !lesson.hasMedia) return;
    fetchMedia();
  }, [locked, lesson.hasMedia, fetchMedia]);

  if (locked) {
    return (
      <StageFrame>
        <StagePanel
          icon={<Lock className="size-7" aria-hidden="true" />}
          title={s.lockedTitle}
          body={s.lockedBody}
          state="locked"
          action={prev ? { label: s.goToPrevious, onClick: () => onSelect(prev.contentItemId) } : undefined}
        />
      </StageFrame>
    );
  }
  if (lesson.kind === 'assignment') {
    return <AssignmentStage s={s} purchaseId={purchaseId} lessonId={id} onPassed={() => onFinished(id)} Failure={({ error, onRetry }) => <StageFailure s={s} error={error} onRetry={onRetry} />} />;
  }
  if (lesson.kind === 'quiz') {
    // The server finishes the lesson on the first pass; the page only catches up.
    return <QuizStage s={s} purchaseId={purchaseId} lessonId={id} onPassed={() => onFinished(id)} />;
  }
  if (lesson.kind === 'text') {
    return (
      <TextStage
        s={s}
        purchaseId={purchaseId}
        lessonId={id}
        done={Boolean(lesson.progress?.completedAt)}
        onRead={() => {
          queue.note(id, 0, 0, true);
          onFinished(id);
        }}
      />
    );
  }
  if (!lesson.hasMedia) {
    return (
      <StageFrame>
        <StagePanel icon={<FileText className="size-7" aria-hidden="true" />} title={s.noMediaTitle} body={s.noMediaBody} state="noMedia" />
      </StageFrame>
    );
  }
  if (media.state === 'loading') {
    return (
      <StageFrame>
        <div data-state="loading" className="flex size-full items-center justify-center text-white/80" aria-busy="true">
          <Spinner className="[&_svg]:size-10" />
          <span className="sr-only">{s.playerLoading}</span>
        </div>
      </StageFrame>
    );
  }
  if (media.state === 'failed') return <StageFailure s={s} error={media.error} onRetry={fetchMedia} />;

  if (lesson.kind !== 'video' && media.grant.provider === 'file') {
    return <FileStage s={s} title={lesson.title} grant={media.grant} />;
  }
  if (lesson.kind !== 'video' || (!media.grant.contentType.startsWith('video') && media.grant.provider !== 'mux')) {
    return (
      <StageFrame>
        <StagePanel
          icon={<FileText className="size-7" aria-hidden="true" />}
          title={s.notesTitle}
          body={s.notesBody}
          state="notes"
          action={{ label: s.openNotes, href: media.grant.url, external: true }}
        />
      </StageFrame>
    );
  }

  return (
    <VideoStage
      s={s}
      lesson={lesson}
      grant={media.grant}
      keeper={keeper}
      next={next}
      courseDone={courseDone}
      queue={queue}
      onFinished={onFinished}
      onSelect={onSelect}
      prev={prev}
      onFailed={(error) => setMedia({ state: 'failed', error })}
      onRenewed={(grant) => setMedia({ state: 'ready', grant })}
    />
  );
}

type QuizLoad =
  | { state: 'loading' }
  | { state: 'ready'; quiz: LearnerQuiz }
  | { state: 'empty' }
  | { state: 'failed'; error: LoadError };

type Handing = { state: 'idle' } | { state: 'sending' } | { state: 'kept' } | { state: 'failed' };
type KeptAnswers = { answers: Record<string, QuizAnswer>; attemptKey: string };

const answersKey = (purchaseId: string, lessonId: string) => `learn.quiz.${purchaseId}.${lessonId}`;
function keep(key: string, value: KeptAnswers | null): void {
  try {
    if (value) window.localStorage.setItem(key, JSON.stringify(value));
    else window.localStorage.removeItem(key);
  } catch {
    // Private mode: the answers live only in this tab.
  }
}
function keptAnswers(key: string): KeptAnswers | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as KeptAnswers) : null;
  } catch {
    return null;
  }
}
const newAttemptKey = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `a${Date.now()}${Math.random().toString(36).slice(2)}`;

/**
 * A quiz (S4-PUB-15): every question on one page, handed in once, marked on
 * the server. The answers and this attempt's key are kept on the device
 * until the result comes back, so a dropped connection loses nothing and a
 * retry is the same attempt, counted once.
 */
function QuizStage({ s, purchaseId, lessonId, onPassed }: { s: LearnStrings; purchaseId: string; lessonId: string; onPassed: () => void }) {
  const storeKey = answersKey(purchaseId, lessonId);
  const [load, setLoad] = useState<QuizLoad>({ state: 'loading' });
  const [answers, setAnswers] = useState<Record<string, QuizAnswer>>({});
  const [attemptKey, setAttemptKey] = useState('');
  const [handing, setHanding] = useState<Handing>({ state: 'idle' });
  const [result, setResult] = useState<QuizResult | null>(null);

  const fetchQuiz = useCallback(() => {
    setLoad({ state: 'loading' });
    void getJson<LearnerQuiz>(`/api/learning/purchases/${purchaseId}/lessons/${lessonId}/quiz`).then((r) => {
      if (r.ok) setLoad({ state: 'ready', quiz: r.data });
      else setLoad(r.error === 'notFound' ? { state: 'empty' } : { state: 'failed', error: r.error });
    });
  }, [purchaseId, lessonId]);

  useEffect(() => {
    const saved = keptAnswers(storeKey);
    setAnswers(saved?.answers ?? {});
    setAttemptKey(saved?.attemptKey ?? newAttemptKey());
    fetchQuiz();
  }, [fetchQuiz, storeKey]);

  const answer = (qid: string, a: QuizAnswer) =>
    setAnswers((now) => {
      const next = { ...now, [qid]: a };
      keep(storeKey, { answers: next, attemptKey });
      return next;
    });

  const handIn = async () => {
    setHanding({ state: 'sending' });
    keep(storeKey, { answers, attemptKey });
    const r = await postJson<QuizResult>(`/api/learning/purchases/${purchaseId}/lessons/${lessonId}/quiz/attempts`, { answers, idempotencyKey: attemptKey });
    if (!r.ok) {
      if (r.error === 'offline') return setHanding({ state: 'kept' });
      if ((r.error as string) === 'noAttempts') {
        setHanding({ state: 'idle' });
        return fetchQuiz();
      }
      return setHanding({ state: 'failed' });
    }
    keep(storeKey, null);
    setHanding({ state: 'idle' });
    setResult(r.data);
    if (r.data.passed) onPassed();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const again = () => {
    setResult(null);
    setAnswers({});
    setAttemptKey(newAttemptKey());
    keep(storeKey, null);
    fetchQuiz();
  };

  if (load.state === 'failed') return <StageFailure s={s} error={load.error} onRetry={fetchQuiz} />;
  const quiz = load.state === 'ready' ? load.quiz : null;
  const noneLeft = quiz?.attemptsLeft === 0;
  const complete = quiz ? answeredAll(quiz.questions, answers) : false;
  return (
    <div data-state={load.state === 'ready' ? (result ? 'result' : 'quiz') : load.state} className="bg-muted/40 px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-[760px]">
        {load.state === 'loading' ? (
          <div aria-busy="true" className="grid gap-4">
            <span className="sr-only">{s.playerLoading}</span>
            <Skeleton className="h-6" width="40%" />
            <Skeleton className="h-[180px] w-full rounded-card" />
            <Skeleton className="h-[180px] w-full rounded-card" />
          </div>
        ) : !quiz || quiz.questions.length === 0 ? (
          <p className="rounded-card border bg-card px-6 py-12 text-center text-muted-foreground" data-state="empty">
            {s.quizEmpty}
          </p>
        ) : result ? (
          <QuizResultView t={s} questions={quiz.questions} result={result} passMarkPct={quiz.passMarkPct} onRetry={again} />
        ) : (
          <>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                <ListChecks className="size-4 text-primary" aria-hidden="true" />
                {s.quizIntro(quiz.questions.length, quiz.passMarkPct)}
                {quiz.attemptsLeft !== null ? ` · ${quiz.attemptsLeft > 0 ? s.quizAttemptsLeft(quiz.attemptsLeft) : s.quizNoAttempts}` : ''}
              </p>
              {quiz.best ? <p className="text-sm font-bold text-primary">{s.quizBest(quiz.best.scorePct, quiz.best.passed)}</p> : null}
            </div>
            <QuizQuestions t={s} questions={quiz.questions} answers={answers} onAnswer={answer} disabled={handing.state === 'sending' || noneLeft} />
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-card border bg-card p-4 shadow-soft">
              <p
                className={cn('text-sm', handing.state === 'kept' || handing.state === 'failed' ? 'font-semibold text-destructive' : 'text-muted-foreground')}
                role="status"
              >
                {handing.state === 'kept' ? s.quizKept : handing.state === 'failed' ? s.quizFailed : noneLeft ? s.quizNoAttempts : complete ? '' : s.quizAnswerAll}
              </p>
              <Button onClick={() => void handIn()} disabled={noneLeft || handing.state === 'sending' || !complete}>
                {handing.state === 'sending' ? <Spinner className="[&_svg]:size-4" /> : <Check aria-hidden="true" />}
                {handing.state === 'sending' ? s.quizSubmitting : s.quizSubmit}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

type TextLoad = { state: 'loading' } | { state: 'ready'; text: LessonTextBody } | { state: 'failed'; error: LoadError };

/**
 * A text lesson (S4-PUB-14): the written page, typeset, on a light ground.
 * Reading to the end - its last line on screen - finishes the lesson, once.
 */
function TextStage({ s, purchaseId, lessonId, done, onRead }: { s: LearnStrings; purchaseId: string; lessonId: string; done: boolean; onRead: () => void }) {
  const [load, setLoad] = useState<TextLoad>({ state: 'loading' });
  const end = useRef<HTMLDivElement>(null);
  const sent = useRef(done);

  const fetchText = useCallback(() => {
    setLoad({ state: 'loading' });
    void getJson<LessonTextBody>(`/api/learning/purchases/${purchaseId}/lessons/${lessonId}/text`).then((r) =>
      setLoad(r.ok ? { state: 'ready', text: r.data } : { state: 'failed', error: r.error }),
    );
  }, [purchaseId, lessonId]);

  useEffect(() => fetchText(), [fetchText]);

  useEffect(() => {
    const el = end.current;
    if (load.state !== 'ready' || !el || sent.current || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !sent.current) {
        sent.current = true;
        onRead();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [load.state, onRead]);

  if (load.state === 'failed') return <StageFailure s={s} error={load.error} onRetry={fetchText} />;
  return (
    <div data-state={load.state === 'loading' ? 'loading' : 'text'} className="bg-muted/40 px-4 py-8 sm:px-6 sm:py-12">
      <article className="mx-auto max-w-[760px] rounded-card border bg-card px-5 py-8 shadow-soft sm:px-10 sm:py-12">
        {load.state === 'loading' ? (
          <div aria-busy="true" className="grid gap-3">
            <span className="sr-only">{s.playerLoading}</span>
            <Skeleton className="h-9" width="62%" />
            <Skeleton className="mt-3 h-4" width="100%" />
            <Skeleton className="h-4" width="96%" />
            <Skeleton className="h-4" width="88%" />
            <Skeleton className="mt-4 h-4" width="94%" />
            <Skeleton className="h-4" width="72%" />
          </div>
        ) : load.text.body ? (
          <>
            <p className="mb-6 flex items-center gap-2 text-sm font-semibold text-muted-foreground">
              <BookOpenText className="size-4 text-primary" aria-hidden="true" />
              {s.readingTime(Math.max(1, Math.round(load.text.wordCount / 200)))}
            </p>
            <LessonText body={load.text.body} images={load.text.images} />
          </>
        ) : (
          <p className="text-center text-muted-foreground" data-state="empty">
            {s.textEmpty}
          </p>
        )}
        <div ref={end} aria-hidden="true" className="h-px" />
      </article>
    </div>
  );
}

/** A file lesson's extension, for the download's name and the card's label. */
const EXTENSION: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/**
 * A file lesson (S4-PUB-13): a PDF reads in the browser's own viewer on the
 * page, a picture shows, and slides or a Word document download - each
 * through the lesson's short-lived link, which only a learner who holds the
 * course is given.
 */
export function FileStage({ s, title, grant }: { s: LearnStrings; title: string; grant: PlaybackGrant }) {
  const ext = EXTENSION[grant.contentType] ?? 'file';
  const name = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'lesson'}.${ext}`;
  const bar = (
    <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5 text-white">
      <p className="flex min-w-0 items-center gap-2 text-sm font-semibold">
        <FileText className="size-4 flex-none text-cta" aria-hidden="true" />
        <span className="truncate">{title}</span>
        <span className="flex-none rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide">{ext}</span>
      </p>
      <div className="flex flex-none gap-2">
        <Button asChild size="sm" variant="ghost" className="text-white hover:bg-white/10 hover:text-white">
          <a href={grant.url} target="_blank" rel="noopener">
            <ExternalLink aria-hidden="true" /> <span className="hidden sm:inline">{s.openInTab}</span>
          </a>
        </Button>
        <Button asChild size="sm" variant="cta">
          <a href={grant.url} download={name}>
            <Download aria-hidden="true" /> <span className="hidden sm:inline">{s.download}</span>
          </a>
        </Button>
      </div>
    </div>
  );
  if (ext === 'pdf') {
    return (
      <div data-state="file" data-file="pdf" className="mx-auto flex h-[calc(100dvh-160px)] min-h-[420px] w-full flex-col bg-ink">
        {bar}
        <iframe src={grant.url} title={title} className="min-h-0 w-full flex-1 bg-white" />
      </div>
    );
  }
  if (grant.contentType.startsWith('image/')) {
    return (
      <div data-state="file" data-file="image" className="mx-auto flex max-h-[calc(100dvh-160px)] w-full flex-col bg-ink">
        {bar}
        {/* The lesson's own picture through its signed link: next/image would cache what must not be. */}
        <img src={grant.url} alt={title} className="mx-auto max-h-[calc(100dvh-220px)] w-auto max-w-full object-contain" />
      </div>
    );
  }
  return (
    <StageFrame>
      <StagePanel
        icon={<FileText className="size-7" aria-hidden="true" />}
        title={s.fileTitle(ext.toUpperCase())}
        body={s.fileBody}
        state="file"
        action={{ label: s.download, href: grant.url, download: name }}
      />
    </StageFrame>
  );
}

function StageFrame({ children }: { children: ReactNode }) {
  return <div className="relative mx-auto aspect-video max-h-[calc(100dvh-160px)] w-full bg-ink text-white">{children}</div>;
}

export function StagePanel({
  icon,
  title,
  body,
  state,
  action,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  state: string;
  action?: { label: string; onClick?: () => void; href?: string; external?: boolean; download?: string } | undefined;
}) {
  return (
    <motion.div
      data-state={state}
      role={state === 'error' ? 'alert' : 'status'}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center"
    >
      <span className="mb-4 flex size-14 items-center justify-center rounded-[18px] bg-white/10 text-cta">{icon}</span>
      <p className="text-balance text-lg font-extrabold sm:text-xl">{title}</p>
      <p className="mt-1.5 max-w-md text-pretty text-sm text-white/70 sm:text-base">{body}</p>
      {action ? (
        action.href ? (
          <Button asChild variant="cta" className="mt-6">
            <a href={action.href} {...(action.external ? { target: '_blank', rel: 'noopener' } : {})} {...(action.download ? { download: action.download } : {})}>
              {action.label} {action.external ? <ExternalLink aria-hidden="true" /> : null}
            </a>
          </Button>
        ) : (
          <Button variant="cta" className="mt-6" onClick={action.onClick}>
            {action.label}
          </Button>
        )
      ) : null}
    </motion.div>
  );
}

export function StageFailure({ s, error, onRetry }: { s: LearnStrings; error: LoadError | 'video' | 'hls'; onRetry?: () => void }) {
  const retry = onRetry ? { label: s.retry, onClick: onRetry } : undefined;
  let panel: ReactNode;
  if (error === 'offline') panel = <StagePanel icon={<WifiOff className="size-7" aria-hidden="true" />} title={s.videoOfflineTitle} body={s.videoOfflineBody} state="offline" action={retry} />;
  else if (error === 'notOwned') panel = <StagePanel icon={<Lock className="size-7" aria-hidden="true" />} title={s.notOwnedTitle} body={s.notOwnedBody} state="noPermission" action={{ label: s.backToLibrary, href: '/my-learning' }} />;
  else if (error === 'expired') panel = <StagePanel icon={<Lock className="size-7" aria-hidden="true" />} title={s.expiredTitle} body={s.expiredBody} state="expired" action={{ label: s.signInAgain, href: '/sign-in?next=%2Fmy-learning' }} />;
  else if (error === 'processing') panel = <StagePanel icon={<Clock3 className="size-7" aria-hidden="true" />} title={s.processingTitle} body={s.processingBody} state="processing" action={retry} />;
  else if (error === 'notFound') panel = <StagePanel icon={<FileText className="size-7" aria-hidden="true" />} title={s.noMediaTitle} body={s.noMediaBody} state="noMedia" />;
  else if (error === 'hls') panel = <StagePanel icon={<TriangleAlert className="size-7" aria-hidden="true" />} title={s.videoErrorTitle} body={s.hlsUnsupported} state="error" />;
  else panel = <StagePanel icon={<TriangleAlert className="size-7" aria-hidden="true" />} title={s.videoErrorTitle} body={s.videoErrorBody} state="error" action={retry} />;
  return <StageFrame>{panel}</StageFrame>;
}

// -------------------------------------------------------------- the video

/** A live or still-indexing stream reports Infinity, NaN or 0 for its length: none of them is one. */
const knownLength = (el: HTMLMediaElement): boolean => Number.isFinite(el.duration) && el.duration > 0;

function VideoStage({
  s,
  lesson,
  grant,
  keeper,
  next,
  prev,
  courseDone,
  queue,
  onFinished,
  onSelect,
  onFailed,
  onRenewed,
}: {
  s: LearnStrings;
  lesson: Lesson;
  grant: PlaybackGrant;
  keeper: GrantKeeper;
  next: Lesson | null;
  prev: Lesson | null;
  courseDone: boolean;
  queue: ProgressQueue;
  onFinished: (id: string) => void;
  onSelect: (id: string) => void;
  onFailed: (error: 'video' | 'offline' | 'hls' | LoadError) => void;
  onRenewed: (grant: PlaybackGrant) => void;
}) {
  const id = lesson.contentItemId;
  const video = useRef<HTMLVideoElement | null>(null);
  const frame = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [now, setNow] = useState(0);
  const [length, setLength] = useState((lesson.durationSeconds ?? grant.durationSeconds ?? 0) * 1000);
  const [buffered, setBuffered] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [speed, setSpeed] = useState(1);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [captions, setCaptions] = useState(0);
  const [captionsOn, setCaptionsOn] = useState(false);
  const [full, setFull] = useState(false);
  const [active, setActive] = useState(true);
  const [help, setHelp] = useState(false);
  const [resumed, setResumed] = useState<number | null>(null);
  const [renewing, setRenewing] = useState(false);
  const [ended, setEnded] = useState(false);
  const [countdown, setCountdown] = useState(UP_NEXT_SECONDS);
  const hls = useRef<HlsInstance | null>(null);
  const last = useRef({ at: 0, playing: false });
  const resumeFrom = useRef<{ at: number; play: boolean } | null>(null);
  const picked = useRef(false);
  const finishedOnce = useRef(Boolean(lesson.progress?.completedAt));

  // ---- the stream: native, or through hls.js for Mux in Chrome, Edge and Firefox
  const viaHls = grant.provider === 'mux' && preferHlsJs();
  const failedRef = useRef(onFailed);
  failedRef.current = onFailed;

  const renew = useCallback(async () => {
    const el = video.current;
    const at = el?.currentTime ?? 0;
    const wasPlaying = el ? !el.paused : false;
    const fresh = await keeper.afterError();
    if (!fresh) {
      failedRef.current(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'video');
      return;
    }
    if (!fresh.ok) {
      failedRef.current(fresh.error as LoadError);
      return;
    }
    resumeFrom.current = { at, play: wasPlaying };
    setRenewing(true);
    onRenewed(fresh.grant);
  }, [keeper, onRenewed]);
  const renewRef = useRef(renew);
  renewRef.current = renew;

  useEffect(() => {
    const el = video.current;
    if (!viaHls || !el) return undefined;
    let live = true;
    let engine: HlsInstance | null = null;
    loadHls().then(
      (Hls) => {
        if (!live) return;
        if (!Hls.isSupported()) {
          failedRef.current('hls');
          return;
        }
        engine = new Hls({ enableWorker: true });
        hls.current = engine;
        let recovered = false;
        engine.on(Hls.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
            recovered = true;
            engine?.recoverMediaError();
            return;
          }
          void renewRef.current();
        });
        engine.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => setCaptions(engine?.subtitleTracks.length ?? 0));
        engine.subtitleDisplay = false;
        engine.attachMedia(el);
        engine.loadSource(grant.url);
      },
      () => {
        if (live) failedRef.current('hls');
      },
    );
    return () => {
      live = false;
      engine?.destroy();
      hls.current = null;
    };
  }, [viaHls, grant.url]);

  // ---- captions: the stream's own text tracks
  useEffect(() => {
    const el = video.current;
    if (!el?.textTracks) return undefined;
    const count = () => setCaptions(Array.from(el.textTracks).filter((t) => t.kind === 'captions' || t.kind === 'subtitles').length);
    count();
    el.textTracks.addEventListener('addtrack', count);
    el.textTracks.addEventListener('removetrack', count);
    return () => {
      el.textTracks.removeEventListener('addtrack', count);
      el.textTracks.removeEventListener('removetrack', count);
    };
  }, [grant.url]);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    for (const t of Array.from(el.textTracks ?? [])) {
      if (t.kind === 'captions' || t.kind === 'subtitles') t.mode = captionsOn ? 'showing' : 'hidden';
    }
    if (hls.current) {
      hls.current.subtitleDisplay = captionsOn;
      if (captionsOn && hls.current.subtitleTrack < 0 && hls.current.subtitleTracks.length > 0) hls.current.subtitleTrack = 0;
    }
  }, [captionsOn, captions]);

  // ---- the element's own events
  const onLoaded = () => {
    const el = video.current;
    if (!el) return;
    if (knownLength(el)) setLength(el.duration * 1000);
    el.playbackRate = speed;
    if (resumeFrom.current) {
      const { at, play } = resumeFrom.current;
      resumeFrom.current = null;
      el.currentTime = at;
      setRenewing(false);
      if (play) void el.play()?.catch(() => undefined);
      return;
    }
    if (!picked.current) {
      picked.current = true;
      const from = resumeAt(lesson.progress);
      if (from > 0 && (!knownLength(el) || from < el.duration * 1000 - FINISHED_WITHIN_MS)) {
        el.currentTime = from / 1000;
        setNow(from);
        setResumed(from);
        window.setTimeout(() => setResumed(null), 4000);
      }
    }
  };

  const onTime = () => {
    const el = video.current;
    if (!el) return;
    const ms = el.currentTime * 1000;
    setNow(ms);
    if (el.buffered.length > 0) setBuffered(el.buffered.end(el.buffered.length - 1) * 1000);
    // Time spent is time that went by while playing, not the distance sought across.
    const stamp = performance.now();
    const gap = stamp - last.current.at;
    if (last.current.playing && gap > 0 && gap < 2500) {
      const nearEnd = el.duration > 0 && el.duration * 1000 - ms <= FINISHED_WITHIN_MS;
      queue.note(id, ms, gap, nearEnd);
      if (nearEnd && !finishedOnce.current) {
        finishedOnce.current = true;
        onFinished(id);
      }
    }
    last.current = { at: stamp, playing: !el.paused };
  };

  const onEnded = () => {
    setPlaying(false);
    if (!finishedOnce.current) {
      finishedOnce.current = true;
      queue.note(id, length, 0, true);
      onFinished(id);
    }
    setCountdown(UP_NEXT_SECONDS);
    setEnded(true);
  };

  const onError = () => {
    if (viaHls) return; // hls.js reports its own failures
    void renew();
  };

  // ---- up next: a short countdown, then the next lesson
  useEffect(() => {
    if (!ended || !next) return undefined;
    if (countdown <= 0) {
      onSelect(next.contentItemId);
      return undefined;
    }
    const t = window.setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [ended, countdown, next, onSelect]);

  // ---- controls
  const toggle = useCallback(() => {
    const el = video.current;
    if (!el) return;
    setEnded(false);
    if (el.paused) void el.play()?.catch(() => undefined);
    else el.pause();
  }, []);

  const seekMs = useCallback((ms: number) => {
    const el = video.current;
    if (!el) return;
    const limit = knownLength(el) ? el.duration : Infinity;
    el.currentTime = Math.min(Math.max(0, ms / 1000), limit);
    setNow(el.currentTime * 1000);
    last.current = { at: performance.now(), playing: false };
    setEnded(false);
  }, []);

  const setRate = (r: number) => {
    setSpeed(r);
    if (video.current) video.current.playbackRate = r;
    setSpeedOpen(false);
  };

  const toggleMute = useCallback(() => {
    const el = video.current;
    if (!el) return;
    el.muted = !el.muted;
    if (!el.muted && el.volume === 0) el.volume = 0.6;
  }, []);

  const fullscreen = useCallback(async () => {
    const el = frame.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      // A browser that refuses full screen leaves the video where it was.
    }
  }, []);

  useEffect(() => {
    const change = () => setFull(document.fullscreenElement === frame.current);
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);

  // ---- the controls fade while playing and the pointer is still
  const idle = useRef<number | undefined>(undefined);
  const poke = useCallback(() => {
    setActive(true);
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => setActive(false), 2600);
  }, []);
  useEffect(() => () => window.clearTimeout(idle.current), []);

  // ---- keys, anywhere on the page except where typing
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const el = video.current;
      if (!el) return;
      const key = event.key.toLowerCase();
      let handled = true;
      if (event.shiftKey && key === 'n') {
        if (next) onSelect(next.contentItemId);
      } else if (event.shiftKey && key === 'p') {
        if (prev) onSelect(prev.contentItemId);
      } else if (event.key === '?') setHelp((h) => !h);
      else if (event.key === 'Escape') {
        setHelp(false);
        setSpeedOpen(false);
        handled = false;
      } else if (key === ' ' || key === 'k') {
        // A focused button already acts on space; do not play twice.
        if (tag === 'BUTTON' && key === ' ') return;
        toggle();
      } else if (event.key === 'ArrowLeft') seekMs(el.currentTime * 1000 - 5000);
      else if (event.key === 'ArrowRight') seekMs(el.currentTime * 1000 + 5000);
      else if (key === 'j') seekMs(el.currentTime * 1000 - 10000);
      else if (key === 'l') seekMs(el.currentTime * 1000 + 10000);
      else if (key === 'm') toggleMute();
      else if (key === 'c') {
        if (captions > 0) setCaptionsOn((v) => !v);
      } else if (key === 'f') void fullscreen();
      else if (/^[0-9]$/.test(event.key) && knownLength(el)) seekMs((el.duration * 1000 * Number(event.key)) / 10);
      else handled = false;
      if (handled) {
        event.preventDefault();
        poke();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev, onSelect, toggle, seekMs, toggleMute, fullscreen, captions, poke]);

  const showControls = !playing || active || speedOpen || help;

  const pct = length > 0 ? Math.min(100, (now / length) * 100) : 0;
  const bufPct = length > 0 ? Math.min(100, (buffered / length) * 100) : 0;

  return (
    <div
      ref={frame}
      data-state="playing"
      className={cn(
        'group/stage relative mx-auto overflow-hidden bg-black text-white',
        // A vertical lesson stands as a phone would show it, not letterboxed into a wide frame (S4-PUB-12).
        lesson.orientation === 'vertical'
          ? 'aspect-[9/16] h-[calc(100dvh-160px)] max-h-[880px] w-auto max-w-full rounded-[22px]'
          : 'aspect-video max-h-[calc(100dvh-160px)] w-full',
        full && 'max-h-none',
        !showControls && 'cursor-none',
      )}
      onPointerMove={poke}
      onPointerLeave={() => playing && setActive(false)}
    >
      <video
        ref={video}
        className="size-full bg-black object-contain"
        playsInline
        preload="metadata"
        src={viaHls ? undefined : grant.url}
        onClick={toggle}
        onDoubleClick={() => void fullscreen()}
        onLoadedMetadata={onLoaded}
        onTimeUpdate={onTime}
        onProgress={onTime}
        onPlay={() => {
          setPlaying(true);
          setStarted(true);
          setEnded(false);
          last.current = { at: performance.now(), playing: true };
          poke();
        }}
        onPause={() => {
          setPlaying(false);
          last.current = { at: performance.now(), playing: false };
        }}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onCanPlay={() => setWaiting(false)}
        onEnded={onEnded}
        onError={onError}
        onVolumeChange={() => {
          const el = video.current;
          if (!el) return;
          setMuted(el.muted || el.volume === 0);
          setVolume(el.volume);
        }}
      />

      {/* The big play button before the first play */}
      <AnimatePresence>
        {!started && !ended ? (
          <motion.button
            key="big-play"
            type="button"
            onClick={toggle}
            aria-label={s.play}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.1 }}
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.95 }}
            className="absolute left-1/2 top-1/2 flex size-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-cta sm:size-20 text-cta-foreground shadow-[0_12px_40px_-8px_rgba(0,0,0,0.6)] outline-none focus-visible:ring-4 focus-visible:ring-white/60"
          >
            <Play className="ml-1 size-7 fill-current sm:size-9" aria-hidden="true" />
          </motion.button>
        ) : null}
      </AnimatePresence>

      {waiting || renewing ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
          <Spinner className="text-white/85 [&_svg]:size-12" />
        </div>
      ) : null}
      {renewing ? <span className="sr-only" role="status">{s.renewing}</span> : null}

      <AnimatePresence>
        {resumed !== null ? (
          <motion.p
            key="resumed"
            role="status"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="absolute left-4 top-4 rounded-button bg-black/70 px-3.5 py-2 text-sm font-semibold backdrop-blur"
          >
            {s.resumedAt(clock(resumed))}
          </motion.p>
        ) : null}
      </AnimatePresence>

      {/* Up next, or the end of the course */}
      <AnimatePresence>
        {ended ? (
          <motion.div
            key="ended"
            data-state="ended"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
          >
            {next ? (
              <div className="w-full max-w-md text-center">
                <p className="text-xs font-bold uppercase tracking-wider text-cta">{s.upNext}</p>
                <p className="mt-2 text-balance text-xl font-extrabold sm:text-2xl">{next.title}</p>
                <p className="mt-1 text-sm text-white/70" aria-live="polite">
                  {s.playingIn(countdown)}
                </p>
                <div className="mt-6 flex items-center justify-center gap-3">
                  <Button variant="outline" className="border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={() => setEnded(false)}>
                    {s.cancel}
                  </Button>
                  <Button variant="cta" onClick={() => onSelect(next.contentItemId)}>
                    <Play className="fill-current" aria-hidden="true" /> {s.playNow}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="max-w-md text-center">
                <span className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-cta text-cta-foreground">
                  <CheckCircle2 className="size-7" aria-hidden="true" />
                </span>
                <p className="text-xl font-extrabold sm:text-2xl">{courseDone ? s.courseFinished : s.done}</p>
                {courseDone ? <p className="mt-1.5 text-sm text-white/70">{s.courseFinishedBody}</p> : null}
                <div className="mt-6 flex items-center justify-center gap-3">
                  <Button variant="outline" className="border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={toggle}>
                    <RotateCcw aria-hidden="true" /> {s.watchAgain}
                  </Button>
                  <Button asChild variant="cta">
                    <a href="/my-learning">{s.backToLibrary}</a>
                  </Button>
                </div>
              </div>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* The control bar */}
      <motion.div
        initial={false}
        animate={{ opacity: showControls && !ended ? 1 : 0 }}
        transition={{ duration: 0.2 }}
        className={cn('absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pb-2 pt-12 sm:px-4', (!showControls || ended) && 'pointer-events-none')}
      >
        <div className="group/seek relative h-4">
          <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-white/25 transition-[height] group-hover/seek:h-1.5">
            <div className="absolute inset-y-0 left-0 bg-white/40" style={{ width: `${bufPct}%` }} />
            <div className="absolute inset-y-0 left-0 bg-cta" style={{ width: `${pct}%` }} />
          </div>
          <div
            className="pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 scale-0 rounded-full bg-cta shadow transition-transform group-hover/seek:scale-100 group-focus-within/seek:scale-100"
            style={{ left: `${pct}%` }}
            aria-hidden="true"
          />
          <input
            type="range"
            min={0}
            max={Math.max(1, Math.round(length / 1000))}
            step={1}
            value={Math.round(now / 1000)}
            onChange={(e) => seekMs(Number(e.target.value) * 1000)}
            aria-label={s.seek}
            aria-valuetext={`${clock(now)} / ${clock(length)}`}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </div>
        <div className="mt-1 flex items-center gap-0.5 sm:gap-1">
          <CtrlButton label={playing ? s.pause : s.play} onClick={toggle}>
            {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
          </CtrlButton>
          <CtrlButton label="-10s" onClick={() => seekMs(now - 10000)} className="max-[420px]:hidden">
            <RotateCcw />
          </CtrlButton>
          <CtrlButton label="+10s" onClick={() => seekMs(now + 10000)} className="max-[420px]:hidden">
            <RotateCw />
          </CtrlButton>
          <div className="group/vol flex items-center">
            <CtrlButton label={muted ? s.unmute : s.mute} onClick={toggleMute}>
              {muted ? <VolumeX /> : <Volume2 />}
            </CtrlButton>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const el = video.current;
                if (!el) return;
                el.volume = Number(e.target.value);
                el.muted = el.volume === 0;
              }}
              aria-label={s.volume}
              className="h-1 w-0 cursor-pointer accent-[var(--cta)] opacity-0 transition-[width,opacity] group-hover/vol:w-20 group-hover/vol:opacity-100 focus-visible:w-20 focus-visible:opacity-100 max-md:hidden"
            />
          </div>
          <span className="ml-1.5 whitespace-nowrap text-xs font-semibold tabular-nums text-white/90 sm:text-sm">
            {clock(now)} <span className="text-white/55">/ {clock(length)}</span>
          </span>
          <span className="flex-1" />
          <div className="relative">
            <button
              type="button"
              onClick={() => setSpeedOpen((o) => !o)}
              aria-haspopup="menu"
              aria-expanded={speedOpen}
              aria-label={`${s.speed}: ${speed}×`}
              className="h-9 rounded-md px-2 text-sm font-bold tabular-nums text-white/95 outline-none transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white/70"
            >
              {speed}×
            </button>
            <AnimatePresence>
              {speedOpen ? (
                <motion.ul
                  role="menu"
                  aria-label={s.speed}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  transition={{ duration: 0.15 }}
                  className="absolute bottom-11 right-0 z-10 min-w-24 overflow-hidden rounded-xl bg-black/90 py-1 shadow-xl ring-1 ring-white/10 backdrop-blur"
                >
                  {SPEEDS.map((r) => (
                    <li key={r} role="none">
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={r === speed}
                        onClick={() => setRate(r)}
                        className={cn('flex w-full items-center justify-between gap-3 px-3.5 py-1.5 text-left text-sm tabular-nums hover:bg-white/10', r === speed && 'font-bold text-cta')}
                      >
                        {r}× {r === speed ? <Check className="size-4" aria-hidden="true" /> : null}
                      </button>
                    </li>
                  ))}
                </motion.ul>
              ) : null}
            </AnimatePresence>
          </div>
          <CtrlButton
            label={captions === 0 ? s.noCaptions : captionsOn ? s.captionsOff : s.captionsOn}
            onClick={() => setCaptionsOn((v) => !v)}
            disabled={captions === 0}
            pressed={captionsOn && captions > 0}
          >
            {captionsOn && captions > 0 ? <Captions /> : <CaptionsOff />}
          </CtrlButton>
          <CtrlButton label={s.shortcuts} onClick={() => setHelp(true)} className="max-md:hidden">
            <Keyboard />
          </CtrlButton>
          <CtrlButton label={full ? s.exitFullscreen : s.fullscreen} onClick={() => void fullscreen()}>
            {full ? <Minimize /> : <Maximize />}
          </CtrlButton>
        </div>
      </motion.div>

      <AnimatePresence>{help ? <Shortcuts s={s} onClose={() => setHelp(false)} /> : null}</AnimatePresence>
    </div>
  );
}

function CtrlButton({
  label,
  onClick,
  children,
  className,
  disabled,
  pressed,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={disabled}
      {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}
      className={cn(
        'flex size-9 flex-none items-center justify-center rounded-md text-white/95 outline-none transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-40 disabled:hover:bg-transparent sm:size-10 [&_svg]:size-5',
        className,
      )}
    >
      {children}
    </button>
  );
}

function Shortcuts({ s, onClose }: { s: LearnStrings; onClose: () => void }) {
  const close = useRef<HTMLButtonElement | null>(null);
  useEffect(() => close.current?.focus(), []);
  return (
    <motion.div
      key="help"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 z-20 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <motion.div initial={{ y: 12, scale: 0.98 }} animate={{ y: 0, scale: 1 }} className="w-full max-w-sm rounded-[20px] bg-card p-5 text-foreground shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="shortcuts-title" className="text-base font-extrabold">
            {s.shortcuts}
          </h2>
          <button ref={close} type="button" onClick={onClose} aria-label={s.close} className="flex size-9 items-center justify-center rounded-full hover:bg-muted">
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {s.shortcutList.map(([k, v]) => (
            <div key={k} className="contents">
              <dt>
                <kbd className="rounded-md border bg-muted px-1.5 py-0.5 font-sans text-xs font-bold">{k}</kbd>
              </dt>
              <dd className="text-muted-foreground">{v}</dd>
            </div>
          ))}
        </dl>
      </motion.div>
    </motion.div>
  );
}

// ------------------------------------------------------------------ states

function PlayerFailed({ s, error, onRetry }: { s: LearnStrings; error: LoadError; onRetry?: (() => void) | undefined }) {
  const retry = onRetry ? { label: s.retry, onClick: onRetry } : undefined;
  let panel: ReactNode;
  let state: string;
  if (error === 'offline') {
    state = 'offline';
    panel = <Panel kind="offline" title={s.offlineTitle} body={s.videoOfflineBody} action={retry} />;
  } else if (error === 'notOwned' || error === 'forbidden') {
    state = 'noPermission';
    panel =
      error === 'forbidden' ? (
        <Panel kind="noPermission" title={s.teacherTitle} body={s.teacherBody} action={{ label: s.browse, href: '/search' }} />
      ) : (
        <Panel kind="noPermission" title={s.notOwnedTitle} body={s.notOwnedBody} action={{ label: s.backToLibrary, href: '/my-learning' }} secondary={{ label: s.browse, href: '/search' }} />
      );
  } else if (error === 'expired') {
    state = 'expired';
    panel = <Panel kind="expired" title={s.expiredTitle} body={s.expiredBody} action={{ label: s.signInAgain, href: '/sign-in?next=%2Fmy-learning' }} />;
  } else {
    state = 'error';
    panel = <Panel kind="error" title={s.errorTitle} body={s.errorBody} action={retry} secondary={{ label: s.backToLibrary, href: '/my-learning' }} />;
  }
  return (
    <div data-state={state} className="page-wrap pt-6">
      {panel}
    </div>
  );
}

/** The loading state: the top bar, the black stage and the curriculum, at their real sizes. */
export function PlayerSkeleton({ label }: { label: string }) {
  return (
    <div data-state="loading" aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="border-b bg-card" aria-hidden="true">
        <div className="mx-auto flex max-w-[1680px] items-center gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <Skeleton className="h-10 rounded-button" width={130} />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-4" width="min(360px, 70%)" />
            <Skeleton className="h-3" width={120} />
          </div>
          <Skeleton className="size-10 rounded-full" />
        </div>
      </div>
      <div className="mx-auto max-w-[1680px] lg:grid lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]" aria-hidden="true">
        <div className="min-w-0">
          <div className="mx-auto aspect-video max-h-[calc(100dvh-160px)] w-full bg-ink" />
          <div className="flex flex-col gap-3 px-4 pb-10 pt-6 sm:px-6 lg:px-10">
            <Skeleton className="h-4" width={160} />
            <Skeleton className="h-8" width="min(520px, 85%)" />
            <div className="mt-2 flex gap-3">
              <Skeleton className="h-11 rounded-button" width={120} />
              <Skeleton className="h-11 rounded-button" width={150} />
            </div>
          </div>
        </div>
        <div className="border-t bg-card lg:border-l lg:border-t-0">
          <div className="flex items-center justify-between border-b px-5 py-4">
            <Skeleton className="h-5" width={140} />
            <Skeleton className="h-3" width={70} />
          </div>
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="flex items-start gap-3 px-5 py-3">
              <Skeleton className="size-5 rounded-full" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-3.5" width={`${60 + ((i * 13) % 30)}%`} />
                <Skeleton className="h-3" width={60} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
