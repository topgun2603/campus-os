import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Label, Textarea } from '../ui/index.js';
import { FormDialog } from '../ui/form-dialog.js';
import type { MarkEntryStrings } from '../i18n/mark-entry.strings.js';
import type { Counts } from './marks.js';
import { MarkError } from './marks.source.js';

/**
 * Mark entry's two forms (S4-WEB-103): confirm the publish, and recall with a
 * reason. Each opens over the page with a header, a body that scrolls inside
 * and a fixed footer where the API's own refusal is said.
 */

export function failureOf(t: MarkEntryStrings, error: unknown): string {
  if (error instanceof MarkError) {
    if (error.status === 0) return t.offlineWrite;
    if (error.said) return error.said;
  }
  return t.actionFailed;
}

/** One call at a time, with its refusal kept for the footer. */
function useCall(t: MarkEntryStrings) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = (call: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    call()
      .catch((e: unknown) => {
        if (mounted.current) setError(failureOf(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  return { busy, error, setError, run };
}

function Frame({
  name,
  title,
  description,
  error,
  actions,
  onClose,
  children,
}: {
  name: string;
  title: ReactNode;
  description: ReactNode;
  error: string | null;
  actions: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <FormDialog
      open
      onClose={onClose}
      name={name}
      title={title}
      description={description}
      width={520}
      footer={
        <>
          <span className="min-w-0 flex-1" role="alert" aria-live="polite">
            {error ? (
              <p className="m-0 text-meta font-medium text-destructive" data-part="dialog-error">
                {error}
              </p>
            ) : null}
          </span>
          <span className="flex flex-wrap gap-2">{actions}</span>
        </>
      }
    >
      {children}
    </FormDialog>
  );
}

export function PublishDialog({
  t,
  counts,
  unsaved,
  onPublish,
  onClose,
}: {
  t: MarkEntryStrings;
  counts: Counts;
  unsaved: boolean;
  /** Resolves when the API took it; throws the API's refusal otherwise. */
  onPublish: () => Promise<void>;
  onClose: () => void;
}) {
  const c = t.publishDialog;
  const { busy, error, run } = useCall(t);
  const blocked = counts.blank > 0 || unsaved;
  return (
    <Frame
      name="mark-publish"
      title={c.title}
      description={c.lead}
      error={error}
      onClose={onClose}
      actions={
        <>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose} data-action="publish-cancel">
            {c.cancel}
          </Button>
          <Button type="button" disabled={busy || blocked} onClick={() => run(onPublish)} data-action="publish-confirm">
            {busy ? c.working : c.confirm}
          </Button>
        </>
      }
    >
      <ul className="m-0 flex list-none flex-wrap gap-4 p-0 text-body font-semibold" data-part="publish-counts">
        <li data-count="marked">{c.marked(counts.marked)}</li>
        <li data-count="absent">{c.absent(counts.absent)}</li>
        <li data-count="blank">{c.blank(counts.blank)}</li>
      </ul>
      {counts.blank > 0 ? (
        <p className="m-0 text-body text-destructive" data-part="publish-blocked">
          {c.blankBlock}
        </p>
      ) : null}
      {unsaved ? (
        <p className="m-0 text-body text-destructive" data-part="publish-unsaved">
          {c.unsavedBlock}
        </p>
      ) : null}
      <p className="m-0 max-w-[60ch] text-body text-muted-foreground">{c.families}</p>
    </Frame>
  );
}

export function RecallDialog({
  t,
  onRecall,
  onClose,
}: {
  t: MarkEntryStrings;
  onRecall: (reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const c = t.recallDialog;
  const [reason, setReason] = useState('');
  const { busy, error, setError, run } = useCall(t);
  const submit = () => {
    const said = reason.trim();
    if (said.length < 3) {
      setError(c.tooShort);
      return;
    }
    run(() => onRecall(said));
  };
  return (
    <Frame
      name="mark-recall"
      title={c.title}
      description={c.lead}
      error={error}
      onClose={onClose}
      actions={
        <>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose} data-action="recall-cancel">
            {c.cancel}
          </Button>
          <Button type="button" disabled={busy} onClick={submit} data-action="recall-confirm">
            {busy ? c.working : c.confirm}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="recall-reason">{c.reason}</Label>
        <Textarea
          id="recall-reason"
          value={reason}
          placeholder={c.placeholder}
          onChange={(e) => setReason(e.target.value)}
          data-field="recall-reason"
        />
      </div>
    </Frame>
  );
}
