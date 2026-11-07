import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Check, Info, Loader2 } from 'lucide-react';
import { Input } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { remarkSaver, type RemarkSaver, type RemarkState, type SaveOutcome } from './remark-saver.js';

export interface RemarkLabels {
  placeholder: string;
  /** "Remark for Asha Menon" - the box has no visible label of its own. */
  label: string;
  saved: string;
  saving: string;
  failed: string;
  retry: string;
  /** No mark on file yet, so the remark goes with the register. */
  held: string;
}

/**
 * The remark beside a mark, saving itself.
 *
 * Its own component for a reason that is not tidiness. The column definitions
 * are memoised, and a remark held in the screen's state put `remarks` in that
 * memo's dependencies - so every keystroke rebuilt the columns, TanStack
 * rendered a NEW input element, React unmounted the old one, and the caret
 * went with it. One letter per focus. Holding the text in the cell keeps the
 * columns stable, which is what keeps the caret in the box.
 *
 * It also saves on its own, because a remark is a note taken while walking the
 * room, and a note that needs a separate Save is a note that is lost when
 * somebody walks away. When and how it saves is `remark-saver.ts`; this is the
 * box and what it says about the save.
 *
 * One cell is one student for its whole life. The screen keys it by student,
 * so a re-sorted page builds a new cell rather than handing this one somebody
 * else's name - and the old one sends what it was holding as it goes.
 */
export function RemarkCell({
  studentId,
  initial,
  saved = initial,
  onFile,
  labels,
  onSave,
  onDraft,
}: {
  studentId: string;
  /** The text the box opens with - a draft, if one was typed before it last went away. */
  initial: string;
  /**
   * What the server has. When the box opens with a draft the server does not,
   * the draft is sent again rather than the box claiming it is saved.
   */
  saved?: string;
  /** Whether this child has a mark on file, which a remark is written beside. */
  onFile: boolean;
  labels: RemarkLabels;
  /**
   * Saves one remark, or removes it when the text is blank. Never rejects:
   * the outcome says what happened.
   */
  onSave: (studentId: string, note: string) => Promise<SaveOutcome>;
  /**
   * The text, on every keystroke, without waiting for the debounce.
   *
   * Into a ref on the screen, not its state, so nothing re-renders. It is what
   * the register's own submit reads, so a remark typed a moment before Submit
   * goes with the register even though its own save has not fired yet.
   */
  onDraft: (studentId: string, note: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const [state, setState] = useState<RemarkState>('idle');

  // The latest handlers, so the saver made once can call whatever the screen
  // passes now.
  const save = useRef(onSave);
  save.current = onSave;

  const saver = useRef<RemarkSaver | null>(null);
  useEffect(() => {
    // Made here rather than during render, so StrictMode's mount, unmount,
    // mount leaves a live saver rather than the one it just disposed.
    const made = remarkSaver({
      initial: saved,
      save: (text) => save.current(studentId, text),
      onState: setState,
    });
    saver.current = made;
    // Opened onto a draft the server never took - a save that failed, or a
    // remark held for a child not yet marked, on a row that was paged away and
    // back. Said and sent again, rather than shown as if it were on file.
    if (initial !== saved) made.change(initial);
    return () => made.dispose();
    // Empty on purpose: the cell is one student and one remark for its life -
    // see above - so there is nothing for this to follow.
  }, []);

  // The register landed, so a remark that was waiting for a mark can go now.
  useEffect(() => {
    if (onFile) saver.current?.marked();
  }, [onFile]);

  return (
    <span className="flex flex-col gap-0.5" data-remark={state}>
      <span className="relative flex items-center">
        <Input
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            onDraft(studentId, e.target.value);
            saver.current?.change(e.target.value);
          }}
          // Leaving the box is "I am done with this one", so there is no reason
          // to make the server wait out the rest of the debounce.
          onBlur={() => saver.current?.flush()}
          placeholder={labels.placeholder}
          aria-label={labels.label}
          maxLength={280}
          className={cn(
            'h-8 w-full min-w-40 pr-7 text-meta',
            // A save that did not land is the one row in forty that needs
            // somebody, so its box says so before the line under it is read.
            state === 'failed' && 'border-destructive',
          )}
        />
        {/*
          The state of the save, inside the field.

          Beside it, the column would jump wider the moment a tick appeared and
          every row would shift.
        */}
        <span className="pointer-events-none absolute right-2 flex items-center">
          <RemarkMark state={state} />
        </span>
      </span>
      <RemarkStatus state={state} labels={labels} onRetry={() => saver.current?.retry()} />
    </span>
  );
}

/** The small mark inside the box. Decorative: the words are below or sr-only. */
function RemarkMark({ state }: { state: RemarkState }) {
  return (
    <AnimatePresence initial={false} mode="wait">
      {state === 'idle' || state === 'pending' ? null : (
        <motion.span
          key={state}
          className="flex"
          aria-hidden="true"
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.8 }}
          transition={{ duration: 0.14 }}
        >
          {state === 'saving' ? (
            <motion.span
              className="flex"
              animate={{ rotate: 360 }}
              transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
            >
              <Loader2 className="size-3.5 text-muted-foreground" />
            </motion.span>
          ) : state === 'saved' ? (
            <Check className="size-3.5 text-[var(--cos-color-semantic-success)]" />
          ) : state === 'failed' ? (
            <AlertCircle className="size-3.5 text-[var(--cos-color-semantic-danger)]" />
          ) : (
            <Info className="size-3.5 text-muted-foreground" />
          )}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

/**
 * What the save means, in words.
 *
 * A tick is enough for "saved", and an icon is not enough for "not saved": a
 * red dot in a box of forty is easy to miss, and the cost of missing it is a
 * parent told nothing about why their child was marked late. So a failure says
 * so in a line under the box, with the retry right there - and the text stays
 * in the box, because clearing it would throw away what somebody typed because
 * a network blinked.
 *
 * Always in the tree, so the live region exists before there is anything to
 * announce; a region that appears with its message is often not read.
 */
export function RemarkStatus({
  state,
  labels,
  onRetry,
}: {
  state: RemarkState;
  labels: Pick<RemarkLabels, 'saved' | 'saving' | 'failed' | 'retry' | 'held'>;
  onRetry: () => void;
}) {
  return (
    <span role="status" aria-live="polite">
      {state === 'saved' ? <span className="sr-only">{labels.saved}</span> : null}
      {state === 'saving' ? <span className="sr-only">{labels.saving}</span> : null}
      {state === 'failed' ? (
        <span data-part="remark-note" className={cn(NOTE, 'font-semibold text-destructive')}>
          {labels.failed}{' '}
          <button
            type="button"
            className="cursor-pointer border-0 bg-transparent p-0 text-inherit underline [font:inherit]"
            onClick={onRetry}
          >
            {labels.retry}
          </button>
        </span>
      ) : null}
      {state === 'held' ? (
        <span data-part="remark-note" className={NOTE}>
          {labels.held}
        </span>
      ) : null}
    </span>
  );
}

/*
 * The line under the box, for the two answers a tick cannot give - "not saved"
 * and "waiting for the register" - so an ordinary row keeps its height and only the
 * row that needs attention grows. It wraps inside the column rather than
 * widening it.
 */
const NOTE =
  'block max-w-64 whitespace-normal text-label leading-snug text-[var(--cos-color-text-secondary)]';
