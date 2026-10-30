import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Captions,
  CaptionsOff,
  Check,
  Lock,
  Maximize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Search,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Card, CardDescription, CardTitle } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useTenant } from '../shell/tenant-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { isOffline } from './LibraryPanel.js';
import { loadHlsJs, preferHlsJs, type HlsInstance, type HlsLoader } from './hls.js';
import { LmsError } from './lms.source.js';
import type { CourseDetail, CourseLearner } from './courses.source.js';
import {
  FINISHED_WITHIN_MS,
  ProgressQueue,
  clock,
  cueAt,
  pieces,
  resumeAt,
  vttFrom,
  type FlushResult,
} from './player.js';
import type {
  LessonDetail,
  LessonRow,
  LessonTranscript,
  PlaybackGrant,
  PlayerSource,
  TranscriptCue,
} from './player.source.js';

/**
 * The lesson player, /lms/courses/:id/play (S3-WEB-04).
 *
 * The course's playlist down the side as chapters, one lesson's video in the
 * middle with controls a keyboard and a screen reader can use, and the
 * transcript under it: searchable, with every line a button that jumps there.
 *
 * Two things here are deliberate and easy to lose.
 *
 * Captions are a real WebVTT track built from the transcript's cues, not an
 * overlay, so the browser's own caption menu, size and colour settings apply.
 * And progress is only ever recorded for a learner somebody chose: staff
 * watching a lesson to check it are previewing, and a preview writes nothing.
 * When a learner is chosen the place is queued and sent as the endpoint the
 * phones use expects - one packet, numbers that only grow, a key that changes
 * only when they do - so a dropped connection costs a retry and no more.
 */
export const SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
export const SAVE_EVERY_MS = 15_000;
const SEARCH_DELAY_MS = 250;

type SaveState = 'none' | 'saved' | 'queued' | 'refused' | 'forbidden';

export interface PlayerScreenProps {
  source: PlayerSource;
  courseId: string;
  /** The chapter to open on arrival; otherwise the first one this learner may open. */
  initialLessonId?: string | undefined;
  /** Turns the API's relative playback path into one this page can load. */
  resolveUrl?: ((path: string) => string) | undefined;
  /** Loads hls.js for a stream this browser cannot play itself. Tests swap it; the default imports the library. */
  loadHls?: HlsLoader | undefined;
  /** Where "back to courses" goes. Absent in tests, which render the screen alone. */
  onBack?: (() => void) | undefined;
  /** What the back link says, when it goes somewhere other than the courses. */
  backLabel?: string | undefined;
  /** The line under the title, when the player is not a school's own (a reviewer's preview). */
  lead?: string | undefined;
  /** The error a failed load is explained by, for a status this caller knows better than the player. */
  explain?: ((status: number) => string | undefined) | undefined;
  /** The module named when the load is refused (403). */
  module?: string | undefined;
}

export function PlayerScreen({
  source,
  courseId,
  initialLessonId,
  resolveUrl,
  loadHls = loadHlsJs,
  onBack,
  backLabel,
  lead,
  explain,
  module,
}: PlayerScreenProps) {
  const t = useStrings();
  const { user } = useTenant();

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [learners, setLearners] = useState<CourseLearner[] | null>(null);
  const [learnersFailed, setLearnersFailed] = useState(false);
  const [student, setStudent] = useState('');
  const [rows, setRows] = useState<Map<string, LessonRow>>(new Map());
  const [chosen, setChosen] = useState<string | undefined>(initialLessonId);
  /** Chapters finished in this sitting, shown as finished before the server has been asked again. */
  const [finished, setFinished] = useState<ReadonlySet<string>>(new Set());
  const [reload, setReload] = useState(0);

  const token = useRef(0);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setCourse(null);
    source
      .course(courseId)
      .then((found) => {
        if (mine !== token.current) return;
        setCourse(found);
        setLoadedAt(new Date());
      })
      .catch((error: unknown) => {
        if (mine !== token.current) return;
        setFailure(error instanceof LmsError ? error.status : 0);
        setOffline(isOffline());
      });
    // Who progress can be kept for is a nicety: failing to list them leaves a preview.
    source
      .learners(courseId)
      .then((list) => {
        if (mine !== token.current) return;
        setLearners(list);
        setLearnersFailed(false);
      })
      .catch(() => {
        if (mine !== token.current) return;
        setLearners([]);
        setLearnersFailed(true);
      });
  }, [source, courseId]);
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

  // One learner's place in every chapter: which are open, which are finished, where to resume.
  useEffect(() => {
    if (!student) {
      setRows(new Map());
      return undefined;
    }
    let live = true;
    source
      .lessonsFor(courseId, student)
      .then((found) => {
        if (live) setRows(new Map(found.lessons.map((l) => [l.contentItemId, l])));
      })
      .catch(() => {
        if (live) setRows(new Map());
      });
    return () => {
      live = false;
    };
  }, [source, courseId, student, reload]);

  const status = playerStatus({ t, course, failure, offline, roles: user.roles, onRetry: load, explain, module });
  const items = course?.items ?? [];
  const current =
    items.find((i) => i.contentItemId === chosen) ??
    items.find((i) => rows.get(i.contentItemId)?.open !== false) ??
    items[0] ??
    null;
  const currentIndex = current ? items.findIndex((i) => i.id === current.id) : -1;

  return (
    <div className="flex flex-col gap-[var(--ais-space-base)]" data-screen="player">
      <header className="min-w-0">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="mb-1 rounded-chip border-0 bg-transparent p-0 text-meta font-semibold text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {backLabel ?? t.player.backToCourses}
          </button>
        ) : null}
        <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{course?.title ?? t.player.title}</h1>
        <p className="m-0 mt-1 text-body text-muted-foreground" data-part="player-lead">
          {lead ?? t.player.lead}
        </p>
      </header>

      <Screen
        status={status}
        {...(offline && course && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<PlayerSkeleton />}
      >
        {course && current ? (
          <div className="grid items-start gap-[var(--ais-space-base)] xl:grid-cols-[minmax(0,1.6fr)_minmax(280px,0.8fr)]">
            <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]">
              <LearnerPick
                t={t}
                learners={learners}
                failed={learnersFailed}
                value={student}
                onChange={setStudent}
              />
              <LessonPane
                key={`${current.contentItemId}:${student}`}
                source={source}
                item={current}
                position={currentIndex + 1}
                total={items.length}
                studentId={student}
                row={rows.get(current.contentItemId) ?? null}
                resolveUrl={resolveUrl}
                loadHls={loadHls}
                onFinished={(id) => setFinished((was) => (was.has(id) ? was : new Set(was).add(id)))}
                onSaved={() => setReload((n) => n + 1)}
              />
            </div>
            <Chapters
              t={t}
              items={items}
              rows={rows}
              finished={finished}
              current={current.contentItemId}
              onPick={(id) => setChosen(id)}
              chosenStudent={student !== ''}
            />
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

/** The five states of the course load. 404 is a course gone from this school, said as such. */
export function playerStatus({
  t,
  course,
  failure,
  offline,
  roles,
  onRetry,
  explain,
  module,
}: {
  t: Strings;
  course: CourseDetail | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onRetry: () => void;
  explain?: ((status: number) => string | undefined) | undefined;
  module?: string | undefined;
}): ScreenStatus {
  if (failure !== null) {
    if (failure === 403) {
      return { kind: 'noPermission', module: module ?? t.player.module, roles: [...roles], onRefused: () => undefined };
    }
    const known = offline || failure === 0 ? undefined : explain?.(failure);
    return {
      kind: 'error',
      what:
        known ?? (failure === 404 ? t.player.gone : offline || failure === 0 ? t.player.offline : t.player.failed),
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!course) return { kind: 'loading' };
  if (course.items.length === 0) {
    return { kind: 'empty', what: t.player.emptyCourse, action: t.player.refresh, onAction: onRetry, note: t.player.emptyCourseLead };
  }
  return { kind: 'ready' };
}

function PlayerSkeleton() {
  // The loaded layout, block for block: the video, its control bar, the
  // transcript, and the chapter column.
  return (
    <div className="grid gap-[var(--ais-space-base)] xl:grid-cols-[minmax(0,1.6fr)_minmax(280px,0.8fr)]" aria-hidden="true">
      <div className="flex flex-col gap-[var(--ais-space-base)]">
        <Skeleton width="100%" height={40} />
        <Card pad="default" className="flex flex-col gap-3">
          <div className="aspect-video w-full rounded-card bg-muted" />
          <Skeleton width="100%" height={40} />
          <Skeleton width="48%" height={16} />
        </Card>
        <Card pad="default" className="flex flex-col gap-2">
          <Skeleton width="30%" height={18} />
          <Skeleton width="100%" height={40} />
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} width={`${90 - i * 7}%`} height={16} />
          ))}
        </Card>
      </div>
      <Card pad="default" className="flex flex-col gap-2">
        <Skeleton width="40%" height={18} />
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} width="100%" height={52} />
        ))}
      </Card>
    </div>
  );
}

function LearnerPick({
  t,
  learners,
  failed,
  value,
  onChange,
}: {
  t: Strings;
  learners: CourseLearner[] | null;
  failed: boolean;
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <Card pad="default" className="flex flex-col gap-1" data-part="learner">
      <label htmlFor="player-learner" className="text-meta font-semibold">
        {t.player.recordFor}
      </label>
      <select
        id="player-learner"
        value={value}
        disabled={!learners}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-[var(--ais-layout-touch-target)] rounded-inner border border-border-strong bg-card px-3 text-body focus-visible:ring-2 focus-visible:ring-ring"
      >
        <option value="">{t.player.preview}</option>
        {(learners ?? []).map((l) => (
          <option key={l.studentId} value={l.studentId}>
            {l.studentName}
          </option>
        ))}
      </select>
      <p className="m-0 text-meta text-muted-foreground" data-part="preview-note">
        {value ? ' ' : failed ? t.player.learnersFailed : t.player.previewNote}
      </p>
    </Card>
  );
}

function Chapters({
  t,
  items,
  rows,
  finished: finishedHere,
  current,
  onPick,
  chosenStudent,
}: {
  t: Strings;
  items: CourseDetail['items'];
  rows: Map<string, LessonRow>;
  finished: ReadonlySet<string>;
  current: string;
  onPick: (contentItemId: string) => void;
  chosenStudent: boolean;
}) {
  return (
    <Card pad="default" className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-panel="chapters">
      <div>
        <CardTitle>{t.player.chapters}</CardTitle>
        <CardDescription>
          {t.player.chaptersLead} · {t.player.chapterCount(items.length)}
        </CardDescription>
      </div>
      <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t.player.chapters}>
        {items.map((item, index) => {
          const row = rows.get(item.contentItemId);
          // Without a learner nothing is known to be locked, so nothing is offered as locked.
          const locked = chosenStudent && row?.open === false;
          const finished = Boolean(row?.progress?.completedAt) || (chosenStudent && finishedHere.has(item.contentItemId));
          const on = item.contentItemId === current;
          const pct =
            row?.progress && item.durationSeconds
              ? Math.min(99, Math.round((row.progress.furthestPositionMs / (item.durationSeconds * 1000)) * 100))
              : 0;
          return (
            <motion.li
              key={item.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: index * 0.02, ease: [0.22, 1, 0.36, 1] }}
            >
              <button
                type="button"
                disabled={locked}
                aria-current={on ? 'true' : undefined}
                onClick={() => onPick(item.contentItemId)}
                data-chapter={item.contentItemId}
                className={cn(
                  'flex w-full min-w-0 items-center gap-3 rounded-card border bg-card p-3 text-left',
                  'min-h-[var(--ais-layout-touch-target)] focus-visible:ring-2 focus-visible:ring-ring',
                  on ? 'border-primary' : 'border-border',
                  locked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-muted',
                )}
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-chip bg-muted text-meta font-bold tabular-nums">
                  {finished ? <Check aria-hidden="true" className="size-4" /> : locked ? <Lock aria-hidden="true" className="size-4" /> : index + 1}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-body font-semibold">{item.title}</span>
                  <span className="text-meta text-muted-foreground">
                    {t.player.kindNames[item.kind]}
                    {item.durationSeconds ? ` · ${clock(item.durationSeconds * 1000)}` : ''}
                    {item.isRequired ? ` · ${t.player.required}` : ''}
                  </span>
                  {locked ? <span className="text-meta text-muted-foreground">{t.player.lockedWhy}</span> : null}
                </span>
                {on ? <Badge>{t.player.nowPlaying}</Badge> : null}
                {!on && finished ? <Badge>{t.player.done}</Badge> : null}
                {!on && !finished && pct > 0 ? <Badge>{t.player.inProgress(pct)}</Badge> : null}
              </button>
            </motion.li>
          );
        })}
      </ol>
    </Card>
  );
}

type Media =
  | { state: 'loading' }
  | { state: 'ready'; grant: PlaybackGrant }
  | { state: 'none' } // no media yet (404/409)
  | { state: 'forbidden' }
  | { state: 'failed'; offline: boolean };

type Words =
  | { state: 'loading' }
  | { state: 'ready'; transcript: LessonTranscript }
  | { state: 'failed'; offline: boolean; status: number };

function LessonPane({
  source,
  item,
  position,
  total,
  studentId,
  row,
  resolveUrl,
  loadHls,
  onFinished,
  onSaved,
}: {
  source: PlayerSource;
  item: CourseDetail['items'][number];
  position: number;
  total: number;
  studentId: string;
  row: LessonRow | null;
  resolveUrl: ((path: string) => string) | undefined;
  loadHls: HlsLoader;
  onFinished: (contentItemId: string) => void;
  onSaved: () => void;
}) {
  const t = useStrings();
  const isVideo = item.kind === 'video';
  const video = useRef<HTMLVideoElement | null>(null);

  const [media, setMedia] = useState<Media>(isVideo ? { state: 'loading' } : { state: 'none' });
  const [words, setWords] = useState<Words>({ state: 'loading' });
  const [lesson, setLesson] = useState<LessonDetail | null>(null);
  const [renewed, setRenewed] = useState(false);

  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);
  const [length, setLength] = useState((item.durationSeconds ?? 0) * 1000);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [save, setSave] = useState<SaveState>('none');
  const [resumed, setResumed] = useState<number | null>(null);

  // ---- the video link: fetched, and fetched again when it runs out ------
  const fetchGrant = useCallback(() => {
    return source.playback(item.contentItemId).then(
      (grant) => ({ ok: true as const, grant }),
      (error: unknown) => ({ ok: false as const, status: error instanceof LmsError ? error.status : 0 }),
    );
  }, [source, item.contentItemId]);

  useEffect(() => {
    if (!isVideo) return undefined;
    let live = true;
    setMedia({ state: 'loading' });
    void fetchGrant().then((r) => {
      if (!live) return;
      if (r.ok) setMedia({ state: 'ready', grant: r.grant });
      else if (r.status === 403) setMedia({ state: 'forbidden' });
      else if (r.status === 404 || r.status === 409) setMedia({ state: 'none' });
      else setMedia({ state: 'failed', offline: isOffline() || r.status === 0 });
    });
    source
      .lesson(item.contentItemId)
      .then((l) => live && setLesson(l))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [fetchGrant, isVideo, source, item.contentItemId]);

  const retryMedia = () => {
    setMedia({ state: 'loading' });
    void fetchGrant().then((r) =>
      setMedia(r.ok ? { state: 'ready', grant: r.grant } : { state: 'failed', offline: isOffline() || r.status === 0 }),
    );
  };

  // ---- the transcript: whole, once; searched on the server --------------
  const loadWords = useCallback(() => {
    setWords({ state: 'loading' });
    source.transcript(item.contentItemId).then(
      (transcript) => setWords({ state: 'ready', transcript }),
      (error: unknown) => {
        const status = error instanceof LmsError ? error.status : 0;
        setWords({ state: 'failed', offline: isOffline() || status === 0, status });
      },
    );
  }, [source, item.contentItemId]);
  useEffect(() => {
    if (isVideo) loadWords();
  }, [isVideo, loadWords]);

  const cues: readonly TranscriptCue[] = words.state === 'ready' ? words.transcript.cues : [];

  // ---- captions: a WebVTT track made from the cues ---------------------
  const captionUrl = useMemo(() => {
    if (cues.length === 0 || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
    return URL.createObjectURL(new Blob([vttFrom(cues)], { type: 'text/vtt' }));
  }, [cues]);
  useEffect(() => {
    return () => {
      if (captionUrl) URL.revokeObjectURL(captionUrl);
    };
  }, [captionUrl]);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    for (const track of Array.from(el.textTracks ?? [])) {
      track.mode = captionsOn ? 'showing' : 'hidden';
    }
  }, [captionsOn, captionUrl, media]);

  // ---- progress ---------------------------------------------------------
  const queue = useRef<ProgressQueue | null>(null);
  const last = useRef({ at: 0, playing: false });
  // The learner's row arrives after the pane does. The queue is made on first
  // use, from whatever the row says by then, so its tally starts from what is
  // on file rather than from zero.
  const rowRef = useRef(row);
  rowRef.current = row;
  const queueFor = useCallback((): ProgressQueue | null => {
    if (!studentId) return null;
    queue.current ??= new ProgressQueue(source, {
      studentId,
      contentItemId: item.contentItemId,
      watchedBaseMs: rowRef.current?.progress?.watchedMs ?? 0,
      furthestBaseMs: rowRef.current?.progress?.furthestPositionMs ?? 0,
    });
    return queue.current;
  }, [source, studentId, item.contentItemId]);
  useEffect(() => {
    queue.current = null;
    setSave('none');
    return () => {
      void queue.current?.flush();
    };
  }, [queueFor]);

  const savedRef = useRef(onSaved);
  savedRef.current = onSaved;
  const flush = useCallback(async () => {
    const q = queue.current;
    if (!q) return;
    const result: FlushResult = await q.flush();
    if (result === 'saved') {
      setSave('saved');
      savedRef.current();
    } else if (result === 'failed') setSave('queued');
    else if (result === 'refused') setSave(q.lastStatus === 403 ? 'forbidden' : 'refused');
  }, []);

  useEffect(() => {
    if (!studentId) return undefined;
    const timer = window.setInterval(() => void flush(), SAVE_EVERY_MS);
    const back = () => void flush();
    window.addEventListener('online', back);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', back);
    };
  }, [studentId, flush]);

  // ---- the video's own events ------------------------------------------
  const onTime = () => {
    const el = video.current;
    if (!el) return;
    const ms = el.currentTime * 1000;
    setNow(ms);
    // Time spent is time that went by while playing, not the distance sought across.
    const stamp = performance.now();
    const gap = stamp - last.current.at;
    const q = queueFor();
    if (last.current.playing && gap > 0 && gap < 2500 && q) {
      const nearEnd = el.duration > 0 && el.duration * 1000 - ms <= FINISHED_WITHIN_MS;
      q.note(ms, gap, nearEnd);
      if (nearEnd) onFinished(item.contentItemId);
    }
    last.current = { at: stamp, playing: !el.paused };
  };

  const seekMs = useCallback((ms: number, play = false) => {
    const el = video.current;
    if (!el) return;
    const limit = Number.isFinite(el.duration) ? el.duration : Infinity;
    el.currentTime = Math.min(Math.max(0, ms / 1000), limit);
    setNow(el.currentTime * 1000);
    last.current = { at: performance.now(), playing: false };
    if (play) void el.play()?.catch(() => undefined);
  }, []);

  const toggle = () => {
    const el = video.current;
    if (!el) return;
    if (el.paused) void el.play()?.catch(() => undefined);
    else el.pause();
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const onButton = tag === 'BUTTON';
    const el = video.current;
    if (!el || event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    let handled = true;
    if (key === ' ' || key === 'k') {
      // A focused button already acts on space; do not play twice.
      if (onButton && key === ' ') return;
      toggle();
    } else if (event.key === 'ArrowLeft') seekMs(el.currentTime * 1000 - 5000);
    else if (event.key === 'ArrowRight') seekMs(el.currentTime * 1000 + 5000);
    else if (key === 'j') seekMs(el.currentTime * 1000 - 10000);
    else if (key === 'l') seekMs(el.currentTime * 1000 + 10000);
    else if (key === 'c') setCaptionsOn((v) => !v);
    else if (key === 'm') {
      el.muted = !el.muted;
      setMuted(el.muted);
    } else if (key === 'f') void fullscreen();
    else if (/^[0-9]$/.test(event.key) && Number.isFinite(el.duration)) seekMs((el.duration * 1000 * Number(event.key)) / 10);
    else handled = false;
    if (handled) event.preventDefault();
  };

  const fullscreen = async () => {
    const el = video.current?.parentElement;
    if (!el) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      // A browser that refuses full screen leaves the video where it was.
    }
  };

  // A signed link lasts ten minutes. When the video errors after that, ask again and carry on.
  const renewing = useRef(false);
  const onError = () => {
    if (renewing.current || media.state !== 'ready') return;
    const el = video.current;
    const at = el?.currentTime ?? 0;
    const wasPlaying = el ? !el.paused : false;
    const expired = Date.parse(media.grant.expiresAt) <= Date.now() + 5000;
    if (!expired) {
      setMedia({ state: 'failed', offline: isOffline() });
      return;
    }
    renewing.current = true;
    void fetchGrant().then((r) => {
      renewing.current = false;
      if (!r.ok) {
        setMedia({ state: 'failed', offline: isOffline() || r.status === 0 });
        return;
      }
      setMedia({ state: 'ready', grant: r.grant });
      setRenewed(true);
      const again = video.current;
      if (again) {
        again.addEventListener(
          'loadedmetadata',
          () => {
            again.currentTime = at;
            if (wasPlaying) void again.play()?.catch(() => undefined);
          },
          { once: true },
        );
      }
    });
  };

  const src = media.state === 'ready' ? (resolveUrl ? resolveUrl(media.grant.url) : media.grant.url) : undefined;
  // A Mux stream in a browser that cannot play HLS itself goes through hls.js,
  // attached to this same <video>, so captions, keys and progress are unchanged.
  const viaHls = media.state === 'ready' && media.grant.provider === 'mux' && preferHlsJs();
  const [hlsUnsupported, setHlsUnsupported] = useState(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  useEffect(() => {
    const el = video.current;
    if (!viaHls || !el || !src) return undefined;
    let live = true;
    let hls: HlsInstance | null = null;
    setHlsUnsupported(false);
    loadHls().then(
      (Hls) => {
        if (!live) return;
        if (!Hls.isSupported()) {
          setHlsUnsupported(true);
          return;
        }
        const engine = new Hls();
        hls = engine;
        let recovered = false;
        engine.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          // One try at a media glitch; anything else is the same as the element failing.
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
            recovered = true;
            engine.recoverMediaError();
            return;
          }
          onErrorRef.current();
        });
        engine.attachMedia(el);
        engine.loadSource(src);
      },
      () => {
        if (live) setHlsUnsupported(true);
      },
    );
    return () => {
      live = false;
      hls?.destroy();
    };
  }, [viaHls, src, loadHls]);

  // Picked up once, from wherever the learner's row says, whichever of the
  // video's metadata and the row arrives second.
  const picked = useRef(false);
  const pickUp = useCallback(() => {
    const el = video.current;
    if (!el || picked.current || renewed || el.readyState < 1) return;
    const from = resumeAt(row?.progress);
    if (from <= 0 || el.currentTime !== 0) return;
    picked.current = true;
    el.currentTime = from / 1000;
    setResumed(from);
  }, [row, renewed]);
  useEffect(pickUp, [pickUp]);

  const onLoaded = () => {
    const el = video.current;
    if (!el) return;
    if (Number.isFinite(el.duration)) setLength(el.duration * 1000);
    pickUp();
  };

  // ---- the search --------------------------------------------------------
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<LessonTranscript | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const seen = useRef(0);
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      seen.current += 1;
      setFound(null);
      setSearching(false);
      setSearchFailed(false);
      return undefined;
    }
    setSearching(true);
    const mine = ++seen.current;
    const timer = window.setTimeout(() => {
      source.transcript(item.contentItemId, q).then(
        (result) => {
          if (mine !== seen.current) return;
          setFound(result);
          setSearching(false);
          setSearchFailed(false);
        },
        () => {
          if (mine !== seen.current) return;
          setSearching(false);
          setSearchFailed(true);
        },
      );
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query, source, item.contentItemId]);

  const speaking = cueAt(cues, now);
  const shown = query.trim() && found ? found.cues : cues;
  const saveText =
    save === 'saved'
      ? t.player.saveSaved
      : save === 'queued'
        ? t.player.saveQueued(isOffline())
        : save === 'refused'
          ? t.player.saveRefused
          : save === 'forbidden'
            ? t.player.saveNoPermission
            : '';

  const lang = (lesson?.language ?? 'en').slice(0, 2).toLowerCase();

  return (
    <div className="flex min-w-0 flex-col gap-[var(--ais-space-base)]" data-part="lesson">
      <Card pad="default" className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>{item.title}</CardTitle>
            <CardDescription>{t.player.chapterOf(position, total)}</CardDescription>
          </div>
        </div>

        {!isVideo ? (
          <Notice tone="info" part="not-video">
            {t.player.notAVideo(t.player.kindNames[item.kind])}
          </Notice>
        ) : media.state === 'loading' ? (
          <div className="aspect-video w-full rounded-card bg-muted" data-part="media-loading" aria-busy="true" />
        ) : media.state === 'none' ? (
          <Notice tone="info" part="no-media">
            {t.player.noMedia}
          </Notice>
        ) : media.state === 'forbidden' ? (
          <Notice tone="error" part="media-forbidden">
            {t.player.module}
          </Notice>
        ) : media.state === 'failed' ? (
          <Notice tone="error" part="media-failed">
            <span>{media.offline ? t.player.offline : t.player.mediaFailed}</span>
            <RetryButton label={t.player.retry} onClick={retryMedia} />
          </Notice>
        ) : viaHls && hlsUnsupported ? (
          <Notice tone="info" part="hls-unsupported">
            {t.player.hlsUnsupported}
          </Notice>
        ) : (
          // The one focusable group that owns the shortcuts; the controls inside are ordinary buttons.
          <div
            role="group"
            aria-label={t.player.controls}
            aria-describedby="player-keys"
            tabIndex={0}
            onKeyDown={onKey}
            className="flex flex-col gap-3 rounded-card outline-none focus-visible:ring-2 focus-visible:ring-ring"
            data-part="player"
          >
            <div className="overflow-hidden rounded-card bg-black">
              <video
                ref={video}
                src={viaHls ? undefined : src}
                className="aspect-video w-full"
                playsInline
                preload="metadata"
                onClick={toggle}
                onPlay={() => {
                  setPlaying(true);
                  last.current = { at: performance.now(), playing: true };
                }}
                onPause={() => {
                  setPlaying(false);
                  last.current = { at: performance.now(), playing: false };
                  void flush();
                }}
                onEnded={() => {
                  queueFor()?.note(length, 0, true);
                  onFinished(item.contentItemId);
                  void flush();
                }}
                onTimeUpdate={onTime}
                onLoadedMetadata={onLoaded}
                onDurationChange={onLoaded}
                onError={onError}
              >
                {captionUrl ? (
                  <track kind="captions" src={captionUrl} srcLang={lang} label={t.player.captions} default />
                ) : null}
              </video>
            </div>

            <div className="flex flex-wrap items-center gap-2" data-part="controls">
              <IconButton label={playing ? t.player.pause : t.player.play} onClick={toggle} pressed={playing}>
                {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
              </IconButton>
              <IconButton label={t.player.back10} onClick={() => seekMs(now - 10000)}>
                <RotateCcw aria-hidden="true" />
              </IconButton>
              <IconButton label={t.player.forward10} onClick={() => seekMs(now + 10000)}>
                <RotateCw aria-hidden="true" />
              </IconButton>
              <input
                type="range"
                aria-label={t.player.seek}
                aria-valuetext={t.player.position(clock(now), clock(length))}
                min={0}
                max={Math.max(1, Math.floor(length / 1000))}
                step={1}
                value={Math.min(Math.floor(now / 1000), Math.max(1, Math.floor(length / 1000)))}
                onChange={(e) => seekMs(Number(e.target.value) * 1000)}
                className="h-[var(--ais-layout-touch-target)] min-w-[140px] flex-1 accent-[var(--ais-color-accent-indigo)]"
              />
              <span className="tabular-nums text-meta text-muted-foreground" data-part="clock">
                {t.player.position(clock(now), clock(length))}
              </span>
              <IconButton label={muted ? t.player.unmute : t.player.mute} onClick={() => {
                const el = video.current;
                if (!el) return;
                el.muted = !el.muted;
                setMuted(el.muted);
              }} pressed={muted}>
                {muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
              </IconButton>
              <label className="flex items-center gap-1 text-meta">
                <span className="sr-only">{t.player.speed}</span>
                <select
                  aria-label={t.player.speed}
                  value={speed}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setSpeed(next);
                    if (video.current) video.current.playbackRate = next;
                  }}
                  className="min-h-[var(--ais-layout-touch-target)] rounded-inner border border-border-strong bg-card px-2 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {SPEEDS.map((s) => (
                    <option key={s} value={s}>
                      {s}×
                    </option>
                  ))}
                </select>
              </label>
              <IconButton
                label={cues.length === 0 ? t.player.noCaptions : captionsOn ? t.player.captionsOff : t.player.captionsOn}
                onClick={() => setCaptionsOn((v) => !v)}
                pressed={captionsOn && cues.length > 0}
                disabled={cues.length === 0}
              >
                {captionsOn && cues.length > 0 ? <Captions aria-hidden="true" /> : <CaptionsOff aria-hidden="true" />}
              </IconButton>
              <IconButton label={t.player.fullscreen} onClick={() => void fullscreen()}>
                <Maximize aria-hidden="true" />
              </IconButton>
            </div>
            <p id="player-keys" className="m-0 text-meta text-muted-foreground">
              {t.player.keys}
            </p>
          </div>
        )}

        <div className="min-h-5 text-meta text-muted-foreground" role="status" aria-live="polite" data-part="save">
          <AnimatePresence initial={false}>
            {resumed !== null && !saveText ? (
              <motion.span key="resumed" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {t.player.resumed(clock(resumed))}
              </motion.span>
            ) : saveText ? (
              <motion.span key={save} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {saveText}
              </motion.span>
            ) : null}
          </AnimatePresence>
          {renewed ? <span className="sr-only">{t.player.renewing}</span> : null}
        </div>
      </Card>

      {isVideo ? (
        <TranscriptPanel
          t={t}
          words={words}
          shown={shown}
          speaking={speaking}
          cues={cues}
          query={query}
          onQuery={setQuery}
          found={found}
          searching={searching}
          searchFailed={searchFailed}
          onJump={(cue) => seekMs(cue.startsAtMs, true)}
          onRetry={loadWords}
        />
      ) : null}
    </div>
  );
}

function Notice({ tone, part, children }: { tone: 'info' | 'error'; part: string; children: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      data-part={part}
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-card border p-4 text-body',
        tone === 'error' ? 'border-[var(--ais-color-semantic-danger)] text-foreground' : 'border-border text-muted-foreground',
      )}
    >
      {children}
    </div>
  );
}

function RetryButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-[var(--ais-layout-touch-target)] rounded-inner border border-border-strong bg-card px-3 font-semibold focus-visible:ring-2 focus-visible:ring-ring"
    >
      {label}
    </button>
  );
}

function IconButton({
  label,
  onClick,
  children,
  pressed,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  pressed?: boolean | undefined;
  disabled?: boolean | undefined;
}) {
  return (
    <motion.button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      whileTap={{ scale: 0.94 }}
      className={cn(
        'inline-flex size-[var(--ais-layout-touch-target)] items-center justify-center rounded-inner border bg-card',
        'focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-5',
        pressed ? 'border-primary' : 'border-border-strong',
        'disabled:cursor-not-allowed disabled:opacity-50',
      )}
    >
      {children}
    </motion.button>
  );
}

function TranscriptPanel({
  t,
  words,
  shown,
  speaking,
  cues,
  query,
  onQuery,
  found,
  searching,
  searchFailed,
  onJump,
  onRetry,
}: {
  t: Strings;
  words: Words;
  shown: readonly TranscriptCue[];
  speaking: number;
  cues: readonly TranscriptCue[];
  query: string;
  onQuery: (q: string) => void;
  found: LessonTranscript | null;
  searching: boolean;
  searchFailed: boolean;
  onJump: (cue: TranscriptCue) => void;
  onRetry: () => void;
}) {
  const live = speaking >= 0 ? cues[speaking] : undefined;
  const q = query.trim();
  const total = words.state === 'ready' ? words.transcript.totalCues : 0;
  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="transcript">
      <div>
        <CardTitle>{t.player.transcript}</CardTitle>
        <CardDescription>{t.player.transcriptLead}</CardDescription>
      </div>

      {words.state === 'loading' ? (
        <div className="flex flex-col gap-2" aria-busy="true" data-part="transcript-loading">
          <Skeleton width="100%" height={40} />
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} width={`${92 - i * 8}%`} height={16} />
          ))}
        </div>
      ) : words.state === 'failed' ? (
        words.status === 403 ? (
          <Notice tone="error" part="transcript-forbidden">
            {t.player.module}
          </Notice>
        ) : (
          <Notice tone="error" part="transcript-failed">
            <span>{words.offline ? t.player.transcriptOffline : t.player.transcriptFailed}</span>
            <button
              type="button"
              onClick={onRetry}
              className="min-h-[var(--ais-layout-touch-target)] rounded-inner border border-border-strong bg-card px-3 font-semibold focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t.player.retry}
            </button>
          </Notice>
        )
      ) : total === 0 ? (
        <div data-part="no-transcript">
          <p className="m-0 font-semibold">{t.player.noTranscript}</p>
          <p className="m-0 text-meta text-muted-foreground">{t.player.noTranscriptLead}</p>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              aria-label={t.player.search}
              placeholder={t.player.searchPlaceholder}
              value={query}
              onChange={(e) => onQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') onQuery('');
              }}
              className="min-h-[var(--ais-layout-touch-target)] w-full rounded-inner border border-border-strong bg-card pl-9 pr-10 text-body focus-visible:ring-2 focus-visible:ring-ring"
            />
            {query ? (
              <button
                type="button"
                aria-label={t.player.clearSearch}
                onClick={() => onQuery('')}
                className="absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-chip focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            ) : null}
          </div>

          <p className="m-0 min-h-5 text-meta text-muted-foreground" role="status" aria-live="polite" data-part="result-count">
            {q
              ? searching
                ? t.player.searching
                : searchFailed
                  ? t.player.transcriptFailed
                  : found
                    ? found.cues.length === 0
                      ? t.player.noMatch(q, found.totalCues)
                      : t.player.matches(found.cues.length, found.totalCues)
                    : ''
              : (live?.body ?? '')}
          </p>

          <ol className="m-0 flex max-h-[420px] list-none flex-col gap-1 overflow-y-auto p-0" aria-label={t.player.transcript} data-part="cues">
            {shown.map((cue) => {
              const on = Boolean(live) && cue.id === live?.id;
              return (
                <li key={cue.id}>
                  <button
                    type="button"
                    onClick={() => onJump(cue)}
                    aria-label={`${t.player.jumpTo(clock(cue.startsAtMs))}: ${cue.body}`}
                    aria-current={on ? 'true' : undefined}
                    data-cue={cue.id}
                    className={cn(
                      'flex w-full min-w-0 items-start gap-3 rounded-inner border-0 p-2 text-left',
                      'min-h-[var(--ais-layout-touch-target)] focus-visible:ring-2 focus-visible:ring-ring',
                      on ? 'bg-muted' : 'bg-transparent hover:bg-muted',
                    )}
                  >
                    <span className="w-12 shrink-0 font-mono text-meta tabular-nums text-primary">{clock(cue.startsAtMs)}</span>
                    <span className="min-w-0 flex-1 text-body">
                      {cue.speaker ? <span className="font-semibold">{cue.speaker}: </span> : null}
                      {pieces(cue.body, q).map((p, i) =>
                        p.hit ? (
                          <mark key={i} className="rounded-sm bg-[var(--ais-color-accent-lime)] px-0.5 text-foreground">
                            {p.text}
                          </mark>
                        ) : (
                          <span key={i}>{p.text}</span>
                        ),
                      )}
                      {cue.source === 'asr' && cue.confidence != null && cue.confidence < 0.7 ? (
                        <span className="block text-meta text-muted-foreground">
                          {t.player.machineLine(Math.round(cue.confidence * 100))}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </Card>
  );
}
