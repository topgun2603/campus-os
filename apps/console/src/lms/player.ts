import { ProgressError } from './player.source.js';
import type { PlayerSource, ProgressPacket, ProgressRecord, TranscriptCue } from './player.source.js';

/**
 * The player's logic with no React in it (S3-WEB-04), so the parts that can be
 * wrong quietly - a caption track, a "which line is playing", a progress write
 * that must survive a dropped connection - are held by tests instead of by eye.
 */

/** 3725000 -> "1:02:05", 65000 -> "1:05". Never negative, never fractional. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/**
 * The cue playing at `ms`, as an index into cues that are in timecode order, or
 * -1 in the gaps between them. Binary search: a lecture is ~900 cues and this
 * runs on every timeupdate.
 */
export function cueAt(cues: readonly Pick<TranscriptCue, 'startsAtMs' | 'endsAtMs'>[], ms: number): number {
  let lo = 0;
  let hi = cues.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cue = cues[mid];
    if (cue && cue.startsAtMs <= ms) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (found < 0) return -1;
  return ms < (cues[found]?.endsAtMs ?? 0) ? found : -1;
}

function stamp(ms: number): string {
  const total = Math.max(0, Math.floor(ms));
  const h = Math.floor(total / 3_600_000);
  const m = Math.floor((total % 3_600_000) / 60_000);
  const s = Math.floor((total % 60_000) / 1000);
  const milli = total % 1000;
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)}.${p(milli, 3)}`;
}

/**
 * A WebVTT track from transcript cues, so the browser's own caption menu and
 * styling are used rather than a hand-drawn overlay a screen reader cannot
 * find. The text is escaped: a cue is a model's reading of speech and may
 * contain `<` or `&`, which WebVTT would otherwise take for markup.
 */
export function vttFrom(cues: readonly Pick<TranscriptCue, 'startsAtMs' | 'endsAtMs' | 'body'>[]): string {
  const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const blocks = cues.map((c, i) => {
    // A zero- or negative-length cue is dropped by browsers; give it a breath.
    const end = Math.max(c.endsAtMs, c.startsAtMs + 500);
    // A blank line ends a cue in WebVTT, so none may appear in the body.
    const body = esc(c.body).replace(/\n{2,}/g, '\n').trim();
    return `${i + 1}\n${stamp(c.startsAtMs)} --> ${stamp(end)}\n${body}`;
  });
  return `WEBVTT\n\n${blocks.join('\n\n')}\n`;
}

/** A line split around the searched phrase, so the match can be marked without innerHTML. */
export interface Piece {
  text: string;
  hit: boolean;
}

export function pieces(body: string, query: string): Piece[] {
  const q = query.trim();
  if (!q) return [{ text: body, hit: false }];
  const out: Piece[] = [];
  const lower = body.toLocaleLowerCase();
  const needle = q.toLocaleLowerCase();
  let from = 0;
  for (;;) {
    const at = lower.indexOf(needle, from);
    if (at < 0 || needle.length === 0) break;
    if (at > from) out.push({ text: body.slice(from, at), hit: false });
    out.push({ text: body.slice(at, at + needle.length), hit: true });
    from = at + needle.length;
  }
  if (from < body.length) out.push({ text: body.slice(from), hit: false });
  return out.length > 0 ? out : [{ text: body, hit: false }];
}

/** Where to start: a finished lesson starts over, anything else resumes. */
export function resumeAt(progress: Pick<ProgressRecord, 'furthestPositionMs' | 'completedAt'> | null | undefined): number {
  if (!progress || progress.completedAt) return 0;
  // Five seconds back, so the sentence being said when they left is heard whole.
  return Math.max(0, progress.furthestPositionMs - 5000);
}

/** Within this much of the end a lesson counts as watched. */
export const FINISHED_WITHIN_MS = 3000;

export type FlushResult = 'idle' | 'busy' | 'saved' | 'failed' | 'refused';

export interface QueueOptions {
  studentId: string;
  contentItemId: string;
  /** Time already on file, so a second visit adds to it instead of restarting the tally. */
  watchedBaseMs?: number;
  /** Where the furthest point already stands. */
  furthestBaseMs?: number;
  now?: () => Date;
}

/**
 * One learner's progress in one lesson, queued until the server has it.
 *
 * What makes the write safe to repeat, in the order the API relies on it:
 *  - one packet per child and lesson, because the endpoint refuses a batch with
 *    the same pair twice - so newer numbers replace the unsent ones;
 *  - the key stays the same while the numbers do, and changes when they do, so
 *    the audit trail can tell "the same packet again" from "watched more";
 *  - a packet that did not arrive stays queued and is sent again as it was;
 *  - the numbers only ever grow (a high-water mark and a running total), so a
 *    late retry cannot rewind a child and the server's clamp has nothing to
 *    undo;
 *  - 4xx drops the packet: retrying a refusal forever would hide it.
 */
export class ProgressQueue {
  /** The last status the server answered with; 0 when it never did. For saying why. */
  lastStatus = 200;
  private pending: ProgressPacket | null = null;
  private inflight = false;
  private seq = 0;
  private furthest: number;
  private watched: number;
  private done = false;
  private readonly now: () => Date;

  constructor(
    private readonly source: Pick<PlayerSource, 'sync'>,
    private readonly options: QueueOptions,
  ) {
    this.furthest = options.furthestBaseMs ?? 0;
    this.watched = options.watchedBaseMs ?? 0;
    this.now = options.now ?? (() => new Date());
  }

  /** Whether there is anything unsent. */
  get waiting(): boolean {
    return this.pending !== null;
  }

  /** Record that the learner is at `positionMs` and has watched `addedMs` more. */
  note(positionMs: number, addedMs: number, completed = false): void {
    const position = Math.max(0, Math.floor(positionMs));
    const nextFurthest = Math.max(this.furthest, position);
    const nextWatched = this.watched + Math.max(0, Math.floor(addedMs));
    const nextDone = this.done || completed;
    // Nothing moved: a pause, or a seek back. Nothing new to queue.
    if (nextFurthest === this.furthest && nextWatched === this.watched && nextDone === this.done) return;
    this.furthest = nextFurthest;
    this.watched = nextWatched;
    this.done = nextDone;
    this.seq += 1;
    this.pending = {
      studentId: this.options.studentId,
      contentItemId: this.options.contentItemId,
      furthestPositionMs: this.furthest,
      watchedMs: this.watched,
      completed: this.done,
      clientTs: this.now().toISOString(),
      idempotencyKey: `${this.options.studentId}:${this.options.contentItemId}:${this.seq}`,
    };
  }

  async flush(): Promise<FlushResult> {
    if (!this.pending) return 'idle';
    if (this.inflight) return 'busy';
    const sending = this.pending;
    this.inflight = true;
    try {
      const result = await this.source.sync([sending]);
      this.lastStatus = 200;
      // Newer numbers may have been noted while this was in the air: keep them.
      if (this.pending === sending) this.pending = null;
      // The server clamps (a position past the end is pulled back), and its row is
      // the truth. Never let our high-water mark sit above it.
      const row = result.records[0];
      if (row) this.furthest = Math.min(this.furthest, row.furthestPositionMs);
      // `skipped` means the child is outside this person's reach: the packet is
      // gone and a retry cannot fix it.
      return result.skipped > 0 ? 'refused' : 'saved';
    } catch (error) {
      const status = error instanceof ProgressError ? error.status : 0;
      this.lastStatus = status;
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        if (this.pending === sending) this.pending = null;
        return 'refused';
      }
      return 'failed';
    } finally {
      this.inflight = false;
    }
  }
}
