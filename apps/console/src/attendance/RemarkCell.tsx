import { useEffect, useRef, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { Input } from '../ui/index.js';
import { cn } from '../lib/cn.js';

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
 * It also saves on its own, because a remark is not part of the register the
 * teacher submits at the end - it is a note taken while walking the room, and
 * a note that needs a separate Save is a note that is lost when somebody walks
 * away.
 */
export function RemarkCell({
  studentId,
  initial,
  placeholder,
  label,
  savedLabel,
  onSave,
}: {
  studentId: string;
  initial: string;
  placeholder: string;
  label: string;
  savedLabel: string;
  /** Resolves when the server has it. Rejecting leaves the text alone. */
  onSave: (studentId: string, note: string) => Promise<void>;
}) {
  const [value, setValue] = useState(initial);
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');

  /*
   * The last text the server was told.
   *
   * Without it, the effect below fires once on mount and writes the note that
   * was just read back from the server - forty students, forty pointless
   * round trips every time the register opens.
   */
  const committed = useRef(initial);

  // A different student in the same cell - the page changed underneath it.
  useEffect(() => {
    setValue(initial);
    committed.current = initial;
    setState('idle');
  }, [studentId, initial]);

  useEffect(() => {
    if (value === committed.current) return;

    /*
     * Six hundred milliseconds after the last keystroke.
     *
     * Long enough that "sick" is one request rather than four, short enough
     * that a teacher who types a note and immediately closes the tab has
     * almost certainly had it saved. Every keystroke clears the previous
     * timer, so a fast typist sends once.
     */
    const timer = setTimeout(() => {
      const text = value;
      setState('saving');
      onSave(studentId, text)
        .then(() => {
          committed.current = text;
          setState('saved');
        })
        // Left as it is, deliberately: the text stays in the box and the tick
        // does not appear, so the next keystroke tries again. Clearing it
        // would throw away what somebody typed because a network blinked.
        .catch(() => setState('idle'));
    }, 600);

    return () => clearTimeout(timer);
  }, [value, studentId, onSave]);

  return (
    <span className="relative flex items-center">
      <Input
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setState('idle');
        }}
        placeholder={placeholder}
        aria-label={label}
        maxLength={280}
        className="h-8 w-full min-w-40 pr-7 text-[11.5px]"
      />
      {/*
        The state of the save, inside the field.

        Beside it, the column would jump wider the moment a tick appeared and
        every row would shift. aria-live so somebody not watching the box is
        still told it saved.
      */}
      <span
        className={cn(
          'pointer-events-none absolute right-2 flex items-center transition-opacity',
          state === 'idle' ? 'opacity-0' : 'opacity-100',
        )}
        aria-live="polite"
      >
        {state === 'saving' ? (
          <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
        ) : state === 'saved' ? (
          <>
            <Check className="size-3.5 text-[var(--ais-color-semantic-success)]" />
            <span className="sr-only">{savedLabel}</span>
          </>
        ) : null}
      </span>
    </span>
  );
}
