import { useEffect, useState } from 'react';
import { Loader2, TriangleAlert } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from './index.js';

/**
 * Delete, confirmed by typing the thing's own name.
 *
 * A Yes/No dialog is dismissed by muscle memory - the second one somebody
 * meets in a session is answered before it is read. Typing the name cannot be
 * done by accident: it takes the hand off the mouse and requires reading the
 * one word that says WHICH thing is about to go.
 *
 * Reserved for deletions that cannot be undone. Anything recoverable should
 * not ask this much - the register's retire, for instance, hides an option and
 * keeps every record that holds it, and a ceremony in front of that would
 * teach people to type past this one too.
 */
export function ConfirmDelete({
  open,
  title,
  body,
  /** The exact text that must be typed. Usually the thing's own name. */
  confirmWord,
  confirmLabel,
  typePrompt,
  cancelLabel,
  busy = false,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmWord: string;
  confirmLabel: string;
  /** "Type <name> to confirm" - the caller owns the sentence and the language. */
  typePrompt: string;
  cancelLabel: string;
  busy?: boolean;
  error?: string | null | undefined;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState('');

  // Emptied whenever it opens, and whenever it is pointed at something else.
  // A box still holding the last name is a box that arms the button before
  // anybody has read the new question.
  useEffect(() => {
    if (open) setTyped('');
  }, [open, confirmWord]);

  /*
   * Trimmed, and case-insensitive.
   *
   * The point is deliberateness, not transcription. Somebody who types the
   * name correctly and adds a trailing space has confirmed; making them hunt
   * for the space teaches them to paste it instead, which defeats the whole
   * mechanism.
   */
  const armed = typed.trim().toLocaleLowerCase() === confirmWord.trim().toLocaleLowerCase();

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--ais-pill-high-risk-bg)] text-[var(--ais-pill-high-risk-ink)]">
              <TriangleAlert className="size-4" />
            </span>
            {title}
          </DialogTitle>
          <DialogDescription>{body}</DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (armed && !busy) onConfirm();
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-medium text-[var(--ais-color-text-secondary)]">
              {typePrompt}
            </span>
            <Input
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              // Every one of these is off: a browser filling in the name of
              // the thing being deleted would hand back the ceremony.
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
            />
          </label>

          {error ? (
            <p className="m-0 text-[12px] text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {cancelLabel}
            </Button>
            {/*
              Enabled only once the word matches. A destructive button that is
              live from the moment the dialog opens is a Yes/No dialog wearing
              a text box.
            */}
            <Button
              type="submit"
              variant="destructive"
              disabled={!armed || busy}
              className={armed ? 'bg-destructive text-destructive-foreground hover:opacity-90' : ''}
            >
              {busy ? <Loader2 className="animate-spin" /> : null}
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
