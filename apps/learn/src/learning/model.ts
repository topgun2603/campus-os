/**
 * My learning and the player, with no React in them (S4-PUB-04): what to
 * continue, what comes next, which lessons are locked, how a progress write
 * survives a dropped connection, and when a playback link must be fetched
 * again. The parts that can go wrong quietly are held by tests, not by eye.
 *
 * The shapes are the API's (`/v1/open/purchases`, `.../lessons`,
 * `.../playback`), as this site's own route handlers pass them on.
 */

// ------------------------------------------------------------------ shapes

export type PurchaseStatus = 'pending' | 'paid' | 'failed' | 'refunded';

/** Where a refund request stands (S4-PUB-25): the API's own words. */
export type RefundStatus = 'refunding' | 'open' | 'refunded' | 'declined' | 'failed';

/** Why the refund policy alone would not refund it now: it then goes to AI School to decide. */
export type RefundRefusal = 'not_paid' | 'window_closed' | 'watched_too_much';

export interface Purchase {
  id: string;
  courseId: string;
  courseTitle: string;
  sellerName: string;
  /** Which child it was bought for; null when the account holder bought it for themselves. */
  learnerId: string | null;
  status: PurchaseStatus;
  /** Whether the course is theirs to learn from now. */
  access: boolean;
  paidAt: string | null;
  /** Share of the course watched, in basis points (1250 is 12.5%). */
  watchedBp: number;
  createdAt: string;
  /** What was paid, tax included, in paise. */
  totalPaise: number;
  /** Whether the refund promise alone would refund it now: at once, from the seller. */
  refundable: boolean;
  /** The end of the refund window it was sold with. */
  refundableUntil: string | null;
  refundRefusal: RefundRefusal | null;
  /** This account's request, once one was made: one per purchase. */
  refundRequestStatus: RefundStatus | null;
}

/** The shortest and longest reason the API takes. */
export const REFUND_REASON_MIN = 3;
export const REFUND_REASON_MAX = 1000;

/**
 * What My learning offers on a purchase (S4-PUB-25): a refund to ask for,
 * which way it would go, or where an asked one stands. Only a paid purchase
 * with no request yet can be asked about; one request per purchase.
 */
export type RefundOffer =
  | { kind: 'none' }
  | { kind: 'ask'; route: 'policy' | 'dispute' }
  | { kind: 'asked'; status: RefundStatus };

export function refundOffer(p: Purchase): RefundOffer {
  if (p.refundRequestStatus) return { kind: 'asked', status: p.refundRequestStatus };
  if (p.status !== 'paid') return { kind: 'none' };
  return { kind: 'ask', route: p.refundable ? 'policy' : 'dispute' };
}

export interface Child {
  id: string;
  fullName: string;
  gradeLabel: string | null;
}

export interface Library {
  purchases: Purchase[];
  children: Child[];
}

export type LessonKind = 'video' | 'notes' | 'question_bank' | 'pack' | 'checkpoint' | 'text' | 'quiz' | 'assignment';

/** A text lesson's body as the reader draws it (S4-PUB-14): picture ids to their links. */
export interface LessonTextBody {
  body: string;
  version: number;
  wordCount: number;
  images: Record<string, string>;
}

export interface LessonProgress {
  contentItemId: string;
  furthestPositionMs: number;
  watchedMs: number;
  firstOpenedAt: string;
  completedAt: string | null;
}

export interface Lesson {
  contentItemId: string;
  position: number;
  sectionTitle: string | null;
  title: string;
  description: string | null;
  kind: LessonKind;
  durationSeconds: number | null;
  required: boolean;
  lockedUntilPreviousComplete: boolean;
  hasMedia: boolean;
  /** The film's shape (S4-PUB-12): a vertical lesson is framed as a phone would show it. */
  orientation: 'vertical' | 'horizontal' | null;
  progress: LessonProgress | null;
}

export interface CourseLessons {
  purchaseId: string;
  courseTitle: string;
  sellerName: string;
  watchedBp: number;
  lessons: Lesson[];
}

export interface PlaybackGrant {
  contentItemId: string;
  /** Already rewritten by this site's server to something the page may load. */
  url: string;
  expiresAt: string;
  expiresInSeconds: number;
  contentType: string;
  durationSeconds?: number | null;
  provider: 'file' | 'mux';
}

export interface ProgressPacket {
  contentItemId: string;
  furthestPositionMs: number;
  watchedMs: number;
  completed: boolean;
  clientTs: string;
  idempotencyKey: string;
}

export interface ProgressResult {
  records: LessonProgress[];
  watchedBp: number;
}

// --------------------------------------------------------------- numbers

/** 3725000 -> "1:02:05", 65000 -> "1:05". Never negative, never fractional. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** 600 -> "10 min", 4500 -> "1 hr 15 min", 30 -> "1 min". Null when unknown. */
export function minutes(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return null;
  const m = Math.max(1, Math.round(seconds / 60));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 ? `${h} hr` : `${h} hr ${rest} min`;
}

/** Basis points as a whole percentage for a bar: 1250 -> 13. Clamped to 0..100. */
export function percent(bp: number): number {
  if (!Number.isFinite(bp)) return 0;
  return Math.min(100, Math.max(0, Math.round(bp / 100)));
}

// --------------------------------------------------------------- lessons

export const isDone = (lesson: Pick<Lesson, 'progress'>): boolean => Boolean(lesson.progress?.completedAt);

/** Started and not finished. */
export const isStarted = (lesson: Pick<Lesson, 'progress'>): boolean =>
  !isDone(lesson) && (lesson.progress?.furthestPositionMs ?? 0) > 0;

/**
 * A lesson the course says waits for the one before it, while that one is not
 * finished. The API enforces nothing here (a grant is still given), so this is
 * the course's pacing, shown honestly: a locked lesson says why.
 */
export function isLocked(lessons: readonly Lesson[], index: number): boolean {
  const lesson = lessons[index];
  if (!lesson || !lesson.lockedUntilPreviousComplete || index === 0) return false;
  const previous = lessons[index - 1];
  return previous ? !isDone(previous) : false;
}

export type LessonState = 'done' | 'started' | 'locked' | 'open';

export function lessonState(lessons: readonly Lesson[], index: number): LessonState {
  const lesson = lessons[index];
  if (!lesson) return 'open';
  if (isDone(lesson)) return 'done';
  if (isLocked(lessons, index)) return 'locked';
  return isStarted(lesson) ? 'started' : 'open';
}

export interface Section {
  key: string;
  title: string | null;
  items: { lesson: Lesson; index: number }[];
  done: number;
  seconds: number;
}

/**
 * Lessons grouped as the course lays them out: consecutive lessons under the
 * same section title form one section. A course with no titles is one
 * untitled section.
 */
export function sections(lessons: readonly Lesson[]): Section[] {
  const out: Section[] = [];
  lessons.forEach((lesson, index) => {
    const title = lesson.sectionTitle?.trim() || null;
    let last = out[out.length - 1];
    if (!last || last.title !== title) {
      last = { key: `${out.length}:${title ?? ''}`, title, items: [], done: 0, seconds: 0 };
      out.push(last);
    }
    last.items.push({ lesson, index });
    if (isDone(lesson)) last.done += 1;
    last.seconds += lesson.durationSeconds ?? 0;
  });
  return out;
}

export function doneCount(lessons: readonly Lesson[]): number {
  return lessons.reduce((n, l) => n + (isDone(l) ? 1 : 0), 0);
}

/**
 * Where to pick up a course: the lesson last opened on this device if it is
 * still in the course and not finished; otherwise the first lesson started and
 * not finished; otherwise the first not finished and not locked; otherwise
 * (all finished) the first lesson, to watch again.
 */
export function continueLesson(lessons: readonly Lesson[], lastOpened?: string | null): Lesson | null {
  if (lessons.length === 0) return null;
  if (lastOpened) {
    const i = lessons.findIndex((l) => l.contentItemId === lastOpened);
    const hint = lessons[i];
    if (hint && !isDone(hint) && !isLocked(lessons, i)) return hint;
  }
  const started = lessons.find(isStarted);
  if (started) return started;
  const fresh = lessons.find((l, i) => !isDone(l) && !isLocked(lessons, i));
  return fresh ?? lessons[0] ?? null;
}

/** The lesson after this one, in course order; null at the end. */
export function nextLesson(lessons: readonly Lesson[], currentId: string): Lesson | null {
  const i = lessons.findIndex((l) => l.contentItemId === currentId);
  return i < 0 ? null : (lessons[i + 1] ?? null);
}

export function previousLesson(lessons: readonly Lesson[], currentId: string): Lesson | null {
  const i = lessons.findIndex((l) => l.contentItemId === currentId);
  return i <= 0 ? null : (lessons[i - 1] ?? null);
}

/** Where to start a lesson: a finished one starts over, anything else resumes. */
export function resumeAt(progress: Pick<LessonProgress, 'furthestPositionMs' | 'completedAt'> | null | undefined): number {
  if (!progress || progress.completedAt) return 0;
  // Five seconds back, so the sentence being said when they left is heard whole.
  return Math.max(0, progress.furthestPositionMs - 5000);
}

/** Within this much of the end a lesson counts as watched. */
export const FINISHED_WITHIN_MS = 3000;

/** Lessons merged with what the server stored after a progress write. */
export function withProgress(lessons: readonly Lesson[], records: readonly LessonProgress[]): Lesson[] {
  if (records.length === 0) return [...lessons];
  const by = new Map(records.map((r) => [r.contentItemId, r]));
  return lessons.map((l) => {
    const r = by.get(l.contentItemId);
    return r ? { ...l, progress: r } : l;
  });
}

// --------------------------------------------------------------- library

export type CourseStage = 'new' | 'inProgress' | 'complete' | 'pending' | 'refunded' | 'unavailable';

export function stageOf(p: Purchase): CourseStage {
  if (p.status === 'pending') return 'pending';
  if (p.status === 'refunded') return 'refunded';
  if (!p.access) return 'unavailable';
  if (p.watchedBp >= 10000) return 'complete';
  return p.watchedBp > 0 ? 'inProgress' : 'new';
}

/** Who a course is for: `self` for the account holder, else the child's id. */
export const SELF = 'self';
export const learnerOf = (p: Pick<Purchase, 'learnerId'>): string => p.learnerId ?? SELF;

/** The courses one learner sees: failed payments are never shown. */
export function coursesFor(library: Library, learner: string): Purchase[] {
  return library.purchases.filter((p) => p.status !== 'failed' && learnerOf(p) === learner);
}

export interface LearnerTab {
  id: string;
  name: string;
  count: number;
}

/** The learner switch: the account holder first, then each child, with how many courses each has. */
export function learnerTabs(library: Library, selfName: string): LearnerTab[] {
  return [
    { id: SELF, name: selfName, count: coursesFor(library, SELF).length },
    ...library.children.map((c) => ({ id: c.id, name: c.fullName, count: coursesFor(library, c.id).length })),
  ];
}

/**
 * Which learner the page opens on: the one picked last time if they are still
 * in the family, else the account holder if they have courses, else the
 * first child who has, else the account holder.
 */
export function defaultLearner(library: Library, remembered: string | null | undefined): string {
  const ids = new Set([SELF, ...library.children.map((c) => c.id)]);
  if (remembered && ids.has(remembered)) return remembered;
  if (coursesFor(library, SELF).length > 0) return SELF;
  const child = library.children.find((c) => coursesFor(library, c.id).length > 0);
  return child?.id ?? SELF;
}

/** When a course was last opened on this device, by purchase id. */
export type Recent = Record<string, { lessonId: string; at: number }>;

/**
 * The course the continue card offers: the one opened most recently on this
 * device, else the furthest along that is not finished, else the newest
 * bought. Only courses that can be watched now.
 */
export function pickContinue(courses: readonly Purchase[], recent: Recent = {}): Purchase | null {
  const open = courses.filter((p) => stageOf(p) === 'inProgress' || stageOf(p) === 'new');
  if (open.length === 0) return null;
  const seen = open.filter((p) => recent[p.id]).sort((a, b) => (recent[b.id]?.at ?? 0) - (recent[a.id]?.at ?? 0));
  if (seen[0]) return seen[0];
  const going = open.filter((p) => p.watchedBp > 0).sort((a, b) => b.watchedBp - a.watchedBp);
  if (going[0]) return going[0];
  return [...open].sort((a, b) => Date.parse(b.paidAt ?? b.createdAt) - Date.parse(a.paidAt ?? a.createdAt))[0] ?? null;
}

/** Course order on the shelf: in progress first, then new, then finished, then the rest. */
export function shelfOrder(courses: readonly Purchase[], recent: Recent = {}): Purchase[] {
  const rank: Record<CourseStage, number> = { inProgress: 0, new: 1, complete: 2, pending: 3, unavailable: 4, refunded: 5 };
  return [...courses].sort((a, b) => {
    const r = rank[stageOf(a)] - rank[stageOf(b)];
    if (r !== 0) return r;
    const recency = (recent[b.id]?.at ?? 0) - (recent[a.id]?.at ?? 0);
    if (recency !== 0) return recency;
    return Date.parse(b.paidAt ?? b.createdAt) - Date.parse(a.paidAt ?? a.createdAt);
  });
}

// ------------------------------------------------------------ the grant

/**
 * A playback link lasts ten minutes, on purpose. The keeper holds the current
 * one and fetches another when it has run out (or is about to), so a long
 * lesson keeps playing; a link refused before it should have expired is a real
 * failure and is not retried in a loop.
 */
export type GrantOutcome =
  | { ok: true; grant: PlaybackGrant }
  | { ok: false; error: string };

export class GrantKeeper {
  private grant: PlaybackGrant | null = null;
  /** How many times a fresh link was fetched because the old one ran out. */
  renewals = 0;

  constructor(
    private readonly fetchGrant: () => Promise<GrantOutcome>,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Within five seconds of the end counts as gone: a request in flight would land after it. */
  expired(grant: PlaybackGrant | null = this.grant): boolean {
    if (!grant) return true;
    const at = Date.parse(grant.expiresAt);
    return !Number.isFinite(at) || at - 5000 <= this.now();
  }

  /** The link to play from: the one held while it lasts, a fresh one otherwise. */
  async current(): Promise<GrantOutcome> {
    if (this.grant && !this.expired()) return { ok: true, grant: this.grant };
    const renewing = this.grant !== null;
    const outcome = await this.fetchGrant();
    if (outcome.ok) {
      this.grant = outcome.grant;
      if (renewing) this.renewals += 1;
    }
    return outcome;
  }

  /**
   * The video failed. If the link had run out, fetch another and say so; if it
   * had not, the failure is something else and the caller shows it.
   */
  async afterError(): Promise<GrantOutcome | null> {
    if (!this.grant || !this.expired()) return null;
    return this.current();
  }
}

// --------------------------------------------------------------- progress

export type FlushResult = 'idle' | 'busy' | 'saved' | 'failed' | 'refused';

export type SyncOutcome = { ok: true; result: ProgressResult } | { ok: false; status: number };

export interface ProgressStore {
  load(): ProgressPacket[];
  save(packets: ProgressPacket[]): void;
}

export const memoryStore = (): ProgressStore => {
  let held: ProgressPacket[] = [];
  return { load: () => held, save: (p) => (held = p) };
};

/**
 * One course's watch progress, queued until the server has it.
 *
 * - one packet per lesson, because the API refuses a batch with the same
 *   lesson twice - so newer numbers replace the unsent ones;
 * - the numbers only grow (a high-water mark and a running total), so a late
 *   retry cannot rewind and the server's clamp has nothing to undo;
 * - the key changes when the numbers do and stays put while they do not, so a
 *   retry is the same packet again;
 * - the queue is kept in the store (the browser's local storage), so progress
 *   made offline survives a reload and is sent when the connection is back;
 * - a 4xx other than 408 and 429 drops the batch: retrying a refusal forever
 *   would hide it.
 */
export class ProgressQueue {
  lastStatus = 200;
  private pending = new Map<string, ProgressPacket>();
  private inflight = false;
  private readonly tally = new Map<string, { furthest: number; watched: number; done: boolean; seq: number }>();

  constructor(
    private readonly purchaseId: string,
    private readonly sync: (packets: ProgressPacket[]) => Promise<SyncOutcome>,
    private readonly store: ProgressStore = memoryStore(),
    private readonly now: () => Date = () => new Date(),
  ) {
    for (const p of store.load()) {
      this.pending.set(p.contentItemId, p);
      this.tally.set(p.contentItemId, { furthest: p.furthestPositionMs, watched: p.watchedMs, done: p.completed, seq: 0 });
    }
  }

  get waiting(): number {
    return this.pending.size;
  }

  /** Start a lesson's tally from what the server already holds, so a second visit adds to it. */
  seed(lesson: Pick<Lesson, 'contentItemId' | 'progress'>): void {
    const had = this.tally.get(lesson.contentItemId);
    const p = lesson.progress;
    this.tally.set(lesson.contentItemId, {
      furthest: Math.max(had?.furthest ?? 0, p?.furthestPositionMs ?? 0),
      watched: Math.max(had?.watched ?? 0, p?.watchedMs ?? 0),
      done: Boolean(had?.done || p?.completedAt),
      seq: had?.seq ?? 0,
    });
  }

  /** The learner is at `positionMs` in a lesson and has watched `addedMs` more of it. */
  note(contentItemId: string, positionMs: number, addedMs: number, completed = false): void {
    const t = this.tally.get(contentItemId) ?? { furthest: 0, watched: 0, done: false, seq: 0 };
    const furthest = Math.max(t.furthest, Math.max(0, Math.floor(positionMs)));
    const watched = t.watched + Math.max(0, Math.floor(addedMs));
    const done = t.done || completed;
    // Nothing moved: a pause, or a seek back. Nothing new to queue.
    if (furthest === t.furthest && watched === t.watched && done === t.done) return;
    const seq = t.seq + 1;
    this.tally.set(contentItemId, { furthest, watched, done, seq });
    this.pending.set(contentItemId, {
      contentItemId,
      furthestPositionMs: furthest,
      watchedMs: watched,
      completed: done,
      clientTs: this.now().toISOString(),
      idempotencyKey: `${this.purchaseId}:${contentItemId}:${furthest}:${watched}:${done ? 1 : 0}`,
    });
    this.persist();
  }

  async flush(): Promise<{ result: FlushResult; saved?: ProgressResult }> {
    if (this.pending.size === 0) return { result: 'idle' };
    if (this.inflight) return { result: 'busy' };
    const sending = [...this.pending.values()];
    this.inflight = true;
    try {
      const outcome = await this.sync(sending);
      if (outcome.ok) {
        this.lastStatus = 200;
        // Newer numbers noted while this was in the air stay queued.
        for (const p of sending) if (this.pending.get(p.contentItemId) === p) this.pending.delete(p.contentItemId);
        // The server's row is the truth: never let the high-water mark sit above it.
        for (const r of outcome.result.records) {
          const t = this.tally.get(r.contentItemId);
          if (t) t.furthest = Math.min(t.furthest, r.furthestPositionMs);
        }
        this.persist();
        return { result: 'saved', saved: outcome.result };
      }
      this.lastStatus = outcome.status;
      if (outcome.status >= 400 && outcome.status < 500 && outcome.status !== 408 && outcome.status !== 429 && outcome.status !== 401) {
        for (const p of sending) if (this.pending.get(p.contentItemId) === p) this.pending.delete(p.contentItemId);
        this.persist();
        return { result: 'refused' };
      }
      return { result: 'failed' };
    } finally {
      this.inflight = false;
    }
  }

  private persist(): void {
    this.store.save([...this.pending.values()]);
  }
}

// ------------------------------------------------------------ the request

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
