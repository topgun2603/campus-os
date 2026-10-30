'use client';

/**
 * My learning (S4-PUB-04): every course the account bought, for the account
 * holder and for each child they added, with a learner switch over them
 * (ADR-0020 section 4: the child learns under the parent's account), a
 * "continue where you left off" card, and a shelf of courses with their
 * progress.
 *
 * `MyLearning` fetches through this site's route handlers; `LibraryView`
 * draws a state, so the tests render every state with no network.
 */
import { motion } from 'framer-motion';
import { ArrowRight, CheckCircle2, Clock3, PlayCircle, RotateCcw, UserRoundPlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Locale } from '../i18n.ts';
import { cn } from '../lib/cn.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import type { LoadError } from './client.ts';
import { getJson, recentCourses, rememberLearner, rememberedLearner } from './client.ts';
import type { CourseLessons, Lesson, Library, Purchase, Recent } from './model.ts';
import {
  continueLesson,
  coursesFor,
  defaultLearner,
  learnerTabs,
  minutes,
  percent,
  pickContinue,
  SELF,
  shelfOrder,
  stageOf,
  refundOffer,
} from './model.ts';
import { CourseCover, Initial, Panel, ProgressBar } from './parts.tsx';
import type { RefundAnswer } from './refund.tsx';
import { RefundMenu, refundLine } from './refund.tsx';
import type { LearnStrings } from './strings.ts';
import { learnStrings } from './strings.ts';

export type LibraryState = { kind: 'loading' } | { kind: 'ready'; library: Library } | { kind: 'failed'; error: LoadError };

export interface ContinueInfo {
  purchase: Purchase;
  /** Null while the course's lessons are loading, or if they could not be. */
  lesson: Lesson | null;
  index: number;
  total: number;
  secondsLeft: number | null;
}

const EASE = [0.22, 1, 0.36, 1] as const;

export const playerHref = (purchaseId: string, lessonId?: string | null): string =>
  `/learn/${purchaseId}${lessonId ? `?lesson=${encodeURIComponent(lessonId)}` : ''}`;

// ----------------------------------------------------------------- container

export function MyLearning({ locale, selfName }: { locale: Locale; selfName: string }) {
  const s = learnStrings(locale);
  const [state, setState] = useState<LibraryState>({ kind: 'loading' });
  const [learner, setLearner] = useState<string>(SELF);
  const [recent, setRecent] = useState<Recent>({});
  const [cont, setCont] = useState<ContinueInfo | null>(null);

  const load = useCallback(() => {
    setState({ kind: 'loading' });
    void getJson<Library>('/api/learning/library').then((r) => {
      if (!r.ok) {
        setState({ kind: 'failed', error: r.error });
        return;
      }
      setRecent(recentCourses());
      setLearner(defaultLearner(r.data, rememberedLearner()));
      setState({ kind: 'ready', library: r.data });
    });
  }, []);

  useEffect(load, [load]);

  /** A refund just asked for: shown on the tile at once, without reloading the page (S4-PUB-25). */
  const refunded = useCallback((id: string, a: RefundAnswer) => {
    setState((st) =>
      st.kind !== 'ready'
        ? st
        : {
            ...st,
            library: {
              ...st.library,
              purchases: st.library.purchases.map((p) =>
                p.id !== id
                  ? p
                  : { ...p, refundRequestStatus: a.status, ...(a.status === 'refunded' ? { status: 'refunded' as const, access: false } : {}) },
              ),
            },
          },
    );
  }, []);

  // Offline when the page opened: try again the moment the connection is back.
  const offline = state.kind === 'failed' && state.error === 'offline';
  useEffect(() => {
    if (!offline) return undefined;
    window.addEventListener('online', load);
    return () => window.removeEventListener('online', load);
  }, [offline, load]);

  const pick = (id: string) => {
    setLearner(id);
    rememberLearner(id);
  };

  // The continue card's lesson: the picked course's lessons, read once it is known.
  const picked = useMemo(
    () => (state.kind === 'ready' ? pickContinue(coursesFor(state.library, learner), recent) : null),
    [state, learner, recent],
  );
  useEffect(() => {
    if (!picked) {
      setCont(null);
      return undefined;
    }
    let live = true;
    setCont({ purchase: picked, lesson: null, index: 0, total: 0, secondsLeft: null });
    void getJson<CourseLessons>(`/api/learning/purchases/${picked.id}/lessons`).then((r) => {
      if (!live || !r.ok) return;
      const lessons = r.data.lessons;
      const lesson = continueLesson(lessons, recent[picked.id]?.lessonId);
      const index = lesson ? lessons.indexOf(lesson) : 0;
      const left = lessons.reduce((sum, l) => (l.progress?.completedAt ? sum : sum + Math.max(0, (l.durationSeconds ?? 0) - (l.progress?.furthestPositionMs ?? 0) / 1000)), 0);
      setCont({ purchase: picked, lesson, index, total: lessons.length, secondsLeft: left > 0 ? left : null });
    });
    return () => {
      live = false;
    };
  }, [picked, recent]);

  return <LibraryView s={s} state={state} selfName={selfName} learner={learner} onLearner={pick} recent={recent} cont={cont} onRetry={load} onRefundAsked={refunded} />;
}

// --------------------------------------------------------------------- view

export function LibraryView({
  s,
  state,
  selfName,
  learner,
  onLearner,
  recent = {},
  cont,
  onRetry,
  onRefundAsked,
}: {
  s: LearnStrings;
  state: LibraryState;
  selfName: string;
  learner: string;
  onLearner?: (id: string) => void;
  recent?: Recent;
  cont: ContinueInfo | null;
  onRetry?: () => void;
  /** A refund asked for on a tile (S4-PUB-25); without it the tiles offer none. */
  onRefundAsked?: (id: string, a: RefundAnswer) => void;
}) {
  if (state.kind === 'loading') return <LibrarySkeleton label={s.libraryLoading} />;
  if (state.kind === 'failed') return <LibraryFailed s={s} error={state.error} onRetry={onRetry} />;

  const { library } = state;
  const tabs = learnerTabs(library, s.youNamed(selfName));
  const courses = shelfOrder(coursesFor(library, learner), recent);
  const child = library.children.find((c) => c.id === learner);

  return (
    <div data-state="ready" className="page-wrap pt-8 sm:pt-12">
      <LibraryHead s={s} />
      {tabs.length > 1 ? <LearnerSwitch s={s} tabs={tabs} current={learner} onPick={onLearner} /> : null}

      {courses.length === 0 ? (
        <Panel
          kind="empty"
          title={child ? s.emptyChildTitle(child.fullName) : s.emptyTitle}
          body={child ? s.emptyChildBody : s.emptyBody}
          action={{ label: s.browse, href: '/search' }}
          secondary={library.children.length === 0 ? { label: s.addChild, href: '/family/add' } : undefined}
        />
      ) : (
        <>
          {cont && coursesFor(library, learner).some((p) => p.id === cont.purchase.id) ? <ContinueCard s={s} info={cont} /> : null}
          <section aria-labelledby="all-courses" className="mt-12">
            <div className="mb-5 flex items-end justify-between gap-4">
              <h2 id="all-courses" className="text-xl font-extrabold tracking-tight sm:text-2xl">
                {s.allCourses} <span className="ml-1 text-base font-semibold text-muted-foreground tabular-nums">{courses.length}</span>
              </h2>
              <a href="/search" className="inline-flex items-center gap-1.5 rounded-button px-1 text-sm font-bold text-primary hover:text-deep">
                {s.browse} <ArrowRight className="size-4" aria-hidden="true" />
              </a>
            </div>
            <motion.ul
              className="grid grid-cols-1 gap-5 min-[520px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
              initial="hidden"
              animate="shown"
              variants={{ hidden: {}, shown: { transition: { staggerChildren: 0.05 } } }}
            >
              {courses.map((p) => (
                <motion.li key={p.id} className="relative min-w-0" variants={{ hidden: { opacity: 0, y: 16 }, shown: { opacity: 1, y: 0 } }} transition={{ ease: EASE }}>
                  <CourseTile s={s} purchase={p} lastLesson={recent[p.id]?.lessonId ?? null} />
                  {/* Beside the tile's link, over its cover's corner: never inside it. */}
                  {onRefundAsked ? (
                    <span className="absolute right-4 top-4 z-[1]">
                      <RefundMenu s={s} purchase={p} onAsked={(a) => onRefundAsked(p.id, a)} />
                    </span>
                  ) : null}
                </motion.li>
              ))}
            </motion.ul>
          </section>
        </>
      )}
    </div>
  );
}

function LibraryHead({ s }: { s: LearnStrings }) {
  return (
    <div className="mb-7">
      <h1 className="text-balance text-3xl font-extrabold tracking-tight sm:text-[40px] sm:leading-tight">{s.myLearning}</h1>
      <p className="mt-2 max-w-2xl text-pretty text-muted-foreground sm:text-lg">{s.myLearningBody}</p>
    </div>
  );
}

function LearnerSwitch({ s, tabs, current, onPick }: { s: LearnStrings; tabs: { id: string; name: string; count: number }[]; current: string; onPick?: ((id: string) => void) | undefined }) {
  return (
    <div className="mb-8">
      <p id="learner-switch" className="mb-2.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
        {s.learningFor}
      </p>
      <div role="radiogroup" aria-labelledby="learner-switch" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden">
        {tabs.map((tab) => {
          const on = tab.id === current;
          return (
            <motion.button
              key={tab.id}
              type="button"
              role="radio"
              aria-checked={on}
              data-learner={tab.id}
              onClick={() => onPick?.(tab.id)}
              whileTap={{ scale: 0.96 }}
              className={cn(
                'relative inline-flex h-11 flex-none items-center gap-2.5 rounded-button border pl-2 pr-4 text-sm font-semibold transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                on ? 'border-primary text-primary-foreground' : 'bg-card text-foreground hover:border-primary/40 hover:bg-accent',
              )}
            >
              {on ? <motion.span layoutId="learner-pill" className="absolute inset-0 -z-0 rounded-button bg-primary" transition={{ type: 'spring', stiffness: 420, damping: 34 }} /> : null}
              <span className="relative z-10 flex items-center gap-2.5">
                <Initial name={tab.name} active={on} />
                <span className="max-w-[12rem] truncate">{tab.name}</span>
                <span className={cn('rounded-full px-1.5 text-xs tabular-nums', on ? 'bg-white/20' : 'bg-muted text-muted-foreground')}>{tab.count}</span>
              </span>
            </motion.button>
          );
        })}
        <a
          href="/family/add"
          className="inline-flex h-11 flex-none items-center gap-2 rounded-button border border-dashed px-4 text-sm font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
        >
          <UserRoundPlus className="size-4" aria-hidden="true" /> {s.addChild}
        </a>
      </div>
    </div>
  );
}

function ContinueCard({ s, info }: { s: LearnStrings; info: ContinueInfo }) {
  const p = info.purchase;
  const pct = percent(p.watchedBp);
  const started = p.watchedBp > 0;
  const left = minutes(info.secondsLeft);
  return (
    <motion.section
      aria-labelledby="continue-title"
      data-continue={p.id}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ease: EASE }}
      className="overflow-hidden rounded-card border bg-card shadow-card"
    >
      <div className="grid md:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <a href={playerHref(p.id, info.lesson?.contentItemId)} tabIndex={-1} aria-hidden="true" className="group block">
          <CourseCover id={p.courseId} title={p.courseTitle} className="aspect-video h-full w-full md:aspect-auto md:min-h-[220px]">
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex size-16 items-center justify-center rounded-full bg-white/25 backdrop-blur-sm transition-[background-color,transform] group-hover:scale-105 group-hover:bg-cta group-hover:text-cta-foreground">
                <PlayCircle className="size-8" />
              </span>
            </span>
          </CourseCover>
        </a>
        <div className="flex min-w-0 flex-col gap-4 p-5 sm:p-7">
          <p className="text-xs font-bold uppercase tracking-wider text-primary">{s.continueKicker}</p>
          <div className="min-w-0">
            <h2 id="continue-title" className="text-balance text-2xl font-extrabold leading-tight tracking-tight sm:text-[28px]">
              {p.courseTitle}
            </h2>
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {s.by} <span className="font-semibold text-foreground/85">{p.sellerName}</span>
            </p>
          </div>
          <div className="min-h-12 rounded-[16px] bg-muted px-4 py-3">
            {info.lesson ? (
              <p className="flex min-w-0 items-center gap-3 text-sm">
                <PlayCircle className="size-5 flex-none text-primary" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-muted-foreground">{s.continueLesson(info.index + 1, info.total)}</span>
                  <span className="block truncate font-bold">{info.lesson.title}</span>
                </span>
              </p>
            ) : (
              <span className="flex flex-col gap-2" aria-hidden="true">
                <Skeleton className="h-3" width="30%" />
                <Skeleton className="h-4" width="70%" />
              </span>
            )}
          </div>
          <div className="mt-auto flex flex-wrap items-center gap-x-6 gap-y-4">
            <div className="min-w-[200px] flex-1">
              <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                <span className="font-bold tabular-nums">{s.percentDone(pct)}</span>
                {left ? (
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <Clock3 className="size-4" aria-hidden="true" /> {s.timeLeft(left)}
                  </span>
                ) : null}
              </div>
              <ProgressBar value={pct} label={s.percentDone(pct)} />
            </div>
            <Button asChild variant="cta" size="lg" className="max-sm:w-full">
              <a href={playerHref(p.id, info.lesson?.contentItemId)}>
                <PlayCircle aria-hidden="true" /> {started ? s.resume : s.start}
              </a>
            </Button>
          </div>
        </div>
      </div>
    </motion.section>
  );
}

function CourseTile({ s, purchase: p, lastLesson }: { s: LearnStrings; purchase: Purchase; lastLesson: string | null }) {
  const stage = stageOf(p);
  const pct = percent(p.watchedBp);
  const playable = stage === 'new' || stage === 'inProgress' || stage === 'complete';
  const offer = refundOffer(p);
  const asked = offer.kind === 'asked' ? offer : null;
  const body = (
    <>
      <CourseCover id={p.courseId} title={p.courseTitle} className={cn('aspect-[16/10] rounded-[20px]', !playable && 'grayscale-[0.6]')}>
        {playable ? (
          <span className="absolute bottom-3 right-3 flex size-10 items-center justify-center rounded-full bg-white/22 backdrop-blur-sm transition-colors group-hover:bg-cta group-hover:text-cta-foreground">
            {stage === 'complete' ? <RotateCcw className="size-4" /> : <PlayCircle className="size-5" />}
          </span>
        ) : null}
      </CourseCover>
      <div className="flex flex-1 flex-col gap-1.5 px-2.5 pb-2.5 pt-3.5">
        <h3 className="line-clamp-2 text-[17px] font-bold leading-snug tracking-tight transition-colors group-hover:text-primary">{p.courseTitle}</h3>
        <p className="truncate text-sm text-muted-foreground">
          {s.by} <span className="font-semibold text-foreground/85">{p.sellerName}</span>
        </p>
        <div className="mt-auto pt-4">
          {asked && asked.status !== 'refunded' ? (
            <div className="mb-3 flex flex-col gap-1" data-part="refund-status" data-refund={asked.status}>
              <Badge variant={refundLine(s, asked.status).tone} className="self-start">
                {refundLine(s, asked.status).label}
              </Badge>
              <p className="text-xs text-muted-foreground">{refundLine(s, asked.status).body}</p>
            </div>
          ) : null}
          {playable ? (
            <>
              <ProgressBar value={pct} label={s.percentDone(pct)} className="h-1" />
              <p className="mt-2 flex items-center justify-between gap-2 text-xs font-semibold">
                {stage === 'complete' ? (
                  <span className="inline-flex items-center gap-1 text-primary">
                    <CheckCircle2 className="size-3.5" aria-hidden="true" /> {s.stageComplete}
                  </span>
                ) : (
                  <span className="text-muted-foreground tabular-nums">{stage === 'new' ? s.stageNew : s.percentDone(pct)}</span>
                )}
                <span className="text-primary">{stage === 'complete' ? s.watchAgain : stage === 'new' ? s.startLesson : s.continueCourse}</span>
              </p>
            </>
          ) : (
            <div className="flex flex-col gap-1.5">
              <Badge variant={stage === 'pending' ? 'highlight' : 'outline'}>
                {stage === 'pending' ? s.stagePending : stage === 'refunded' ? s.stageRefunded : s.stageUnavailable}
              </Badge>
              <p className="text-xs text-muted-foreground">
                {stage === 'pending' ? s.stagePendingBody : stage === 'refunded' ? s.stageRefundedBody : s.stageUnavailableBody}
              </p>
            </div>
          )}
        </div>
      </div>
    </>
  );
  const shell = 'group flex h-full flex-col rounded-card border bg-card p-2 shadow-soft';
  if (!playable) {
    return (
      <div className={cn(shell, 'opacity-90')} data-stage={stage}>
        {body}
      </div>
    );
  }
  return (
    <motion.a
      href={playerHref(p.id, lastLesson)}
      data-stage={stage}
      className={cn(shell, 'outline-none transition-[box-shadow,border-color] hover:border-primary/25 hover:shadow-card focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-offset-2')}
      whileHover={{ y: -5 }}
      whileTap={{ scale: 0.985 }}
      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
    >
      {body}
    </motion.a>
  );
}

function LibraryFailed({ s, error, onRetry }: { s: LearnStrings; error: LoadError; onRetry?: (() => void) | undefined }) {
  const retry = onRetry ? { label: s.retry, onClick: onRetry } : { label: s.retry, href: '/my-learning' };
  let panel;
  if (error === 'offline') panel = <Panel kind="offline" title={s.offlineTitle} body={s.offlineBody} action={retry} />;
  else if (error === 'expired') panel = <Panel kind="expired" title={s.expiredTitle} body={s.expiredBody} action={{ label: s.signInAgain, href: '/sign-in?next=%2Fmy-learning' }} />;
  else if (error === 'forbidden') panel = <Panel kind="noPermission" title={s.teacherTitle} body={s.teacherBody} action={{ label: s.browse, href: '/search' }} />;
  else panel = <Panel kind="error" title={s.errorTitle} body={s.errorBody} action={retry} />;
  return (
    <div data-state={error === 'offline' ? 'offline' : error === 'forbidden' ? 'noPermission' : error === 'expired' ? 'expired' : 'error'} className="page-wrap pt-8 sm:pt-12">
      <LibraryHead s={s} />
      {panel}
    </div>
  );
}

/** The loading state: the same boxes the page fills, at the same sizes, so nothing shifts. */
export function LibrarySkeleton({ label }: { label: string }) {
  return (
    <div data-state="loading" aria-busy="true" aria-live="polite" className="page-wrap pt-8 sm:pt-12">
      <span className="sr-only">{label}</span>
      <div className="mb-7" aria-hidden="true">
        <Skeleton className="h-10" width={260} />
        <Skeleton className="mt-3 h-5" width="min(560px, 90%)" />
      </div>
      <div className="mb-8 flex gap-2" aria-hidden="true">
        <Skeleton className="h-11 rounded-button" width={150} />
        <Skeleton className="h-11 rounded-button" width={130} />
        <Skeleton className="h-11 rounded-button" width={140} />
      </div>
      <div className="overflow-hidden rounded-card border bg-card shadow-card" aria-hidden="true">
        <div className="grid md:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
          <Skeleton className="aspect-video w-full rounded-none md:aspect-auto md:min-h-[220px]" />
          <div className="flex flex-col gap-4 p-5 sm:p-7">
            <Skeleton className="h-3" width="35%" />
            <Skeleton className="h-7" width="75%" />
            <Skeleton className="h-4" width="30%" />
            <Skeleton className="h-12 rounded-[16px]" />
            <div className="flex items-center gap-6">
              <Skeleton className="h-2 flex-1" />
              <Skeleton className="h-12 rounded-button" width={140} />
            </div>
          </div>
        </div>
      </div>
      <div className="mt-12" aria-hidden="true">
        <Skeleton className="mb-5 h-7" width={180} />
        <ul className="grid grid-cols-1 gap-5 min-[520px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="flex flex-col rounded-card border bg-card p-2 shadow-soft">
              <Skeleton className="aspect-[16/10] w-full rounded-[20px]" />
              <div className="flex flex-col gap-2.5 px-2.5 pb-2.5 pt-4">
                <Skeleton className="h-4" width="85%" />
                <Skeleton className="h-3.5" width="50%" />
                <Skeleton className="mt-4 h-1" />
                <Skeleton className="h-3" width="40%" />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
