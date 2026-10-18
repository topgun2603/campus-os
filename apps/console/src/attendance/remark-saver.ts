/**
 * What a remark cell does with its text, without React.
 *
 * Kept apart from the cell so the parts that lose a teacher's words - the
 * debounce, a save that fails, two saves that cross on the wire - can be tested
 * with a clock rather than a browser. The cell owns the text; this decides when
 * it goes to the server and says, through `onState`, what the person should be
 * shown about it.
 */
export type RemarkState =
  /** Nothing typed since the remark was read, or nothing to say. */
  | 'idle'
  /** Typed, and waiting out the debounce. */
  | 'pending'
  | 'saving'
  | 'saved'
  /** The server does not have it. The text is still in the box. */
  | 'failed'
  /**
   * The child has no mark on file yet, so the remark is waiting for one.
   *
   * A remark is written beside a mark, and saving one no longer records a mark
   * with it - that is what made a note count a child as taken. So a remark for
   * a child nobody has marked stays in the box and goes with the register; when
   * the register lands the box is told (`marked`) and saves it then.
   */
  | 'held';

/**
 * What a save came back as.
 *
 * `unreachable` is worth trying again on its own; `refused` is the server
 * saying no to this remark, and will say it identically every time. `held` is
 * the server saying "not yet": there is no mark to write it beside.
 */
export type SaveOutcome = 'sent' | 'refused' | 'unreachable' | 'held';

export interface RemarkSaver {
  /** The text in the box, on every keystroke. */
  change(text: string): void;
  /** Save now whatever is waiting. On blur, and before the cell goes away. */
  flush(): void;
  /** The person asked for another try. */
  retry(): void;
  /** The child has a mark on file now, so a remark that was held can go. */
  marked(): void;
  /** The cell is gone. A save still waiting is sent, not dropped. */
  dispose(): void;
}

export const DEBOUNCE_MS = 600;
/** The first automatic retry after the network failed, doubling to the cap. */
export const RETRY_MS = 5_000;
export const RETRY_CAP_MS = 60_000;

export function remarkSaver({
  initial,
  save,
  onState,
  delay = DEBOUNCE_MS,
}: {
  /** The remark as it was read from the server. */
  initial: string;
  /** Sends one remark. Blank text is a request to remove the one on file. */
  save: (text: string) => Promise<SaveOutcome>;
  onState: (state: RemarkState) => void;
  delay?: number;
}): RemarkSaver {
  /** The last text the server confirmed. */
  let committed = initial;
  /** The text in the box now. */
  let latest = initial;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryIn = RETRY_MS;
  let inFlight = false;
  let disposed = false;
  /** Whether anything has been saved from this cell, so "back as it was" can say which. */
  let everSaved = false;
  let state: RemarkState = 'idle';

  const set = (next: RemarkState) => {
    if (next === state) return;
    state = next;
    // A cell that has gone has nobody to tell. The save itself still runs.
    if (!disposed) onState(next);
  };

  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const clearRetry = () => {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
  };

  const send = () => {
    clear();
    if (latest === committed) {
      set(everSaved ? 'saved' : 'idle');
      return;
    }
    if (latest.trim() === '' && committed.trim() === '') {
      // Blank over blank: there is nothing on file to remove. A blank over a
      // remark is a removal, and goes like any other save.
      set(everSaved ? 'saved' : 'idle');
      return;
    }
    /*
     * One save at a time.
     *
     * Two requests from one cell can arrive in either order, and the server
     * keeps whichever lands last - so "sick" overtaking "sick, sent home" would
     * leave the shorter one on file and a tick in the box. The newer text goes
     * when the one on the wire settles.
     */
    if (inFlight) return;

    const text = latest;
    inFlight = true;
    clearRetry();
    set('saving');

    void save(text)
      .catch((): SaveOutcome => 'unreachable')
      .then((outcome) => {
        inFlight = false;
        if (outcome === 'sent') {
          committed = text;
          everSaved = true;
          retryIn = RETRY_MS;
          // Typed while it was on the wire: that text is the one that counts.
          if (latest !== committed) {
            if (!timer) send();
            else set('pending');
            return;
          }
          set('saved');
          return;
        }

        if (outcome === 'held') {
          // Not a failure and not retried on a timer: the answer will be the
          // same until somebody marks the child, and `marked` says when.
          set('held');
          return;
        }

        set('failed');
        // Not after the cell is gone: a timer that outlives the row would be
        // a request nobody can see the answer to. The register the teacher
        // submits still carries the text, which is where it is not lost.
        if (outcome === 'unreachable' && !disposed) {
          retryTimer = setTimeout(() => {
            retryTimer = null;
            send();
          }, retryIn);
          retryIn = Math.min(retryIn * 2, RETRY_CAP_MS);
        }
      });
  };

  return {
    change(text) {
      latest = text;
      clearRetry();
      clear();
      // Typed back to what the server has - unless a different text is on the
      // wire, which will land after this and must then be put right.
      if (latest === committed && !inFlight) {
        set(everSaved ? 'saved' : 'idle');
        return;
      }
      set('pending');
      timer = setTimeout(send, delay);
    },
    flush() {
      if (timer || state === 'failed') send();
    },
    retry() {
      retryIn = RETRY_MS;
      send();
    },
    marked() {
      if (state === 'held') send();
    },
    dispose() {
      // Sent rather than dropped: the cell unmounts when the page turns, the
      // filter changes or a mark is sorted away, and the last few letters were
      // typed a moment before that.
      if (timer) send();
      clearRetry();
      disposed = true;
    },
  };
}
