import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Input, Label, Textarea } from '../ui/index.js';
import { FormDialog } from '../ui/form-dialog.js';
import type { InternalStrings } from '../i18n/internal-assessment.strings.js';
import { AssessmentError } from './assessment.source.js';
import { figureOf, inputsLine, typed } from './internal.js';
import type { SheetCounts } from './internal.js';
import type { InternalCell, InternalComponent, InternalEntry } from './internal.source.js';

/**
 * The internal assessment's forms (S4-WEB-105): one calculated mark confirmed,
 * overridden or cleared; confirm everything; publish; recall with a reason.
 * Each opens over the page with a header, a body that scrolls inside and a fixed
 * footer where the API's own refusal is said.
 */

export function failureOf(t: InternalStrings, error: unknown): string {
  if (error instanceof AssessmentError) {
    if (error.status === 0) return t.offlineWrite;
    if (error.said) return error.said;
  }
  return t.actionFailed;
}

/** One call at a time, with its refusal kept for the footer. */
function useCall(t: InternalStrings) {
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
  width = 520,
  onClose,
  children,
}: {
  name: string;
  title: ReactNode;
  description: ReactNode;
  error: string | null;
  actions: ReactNode;
  width?: number;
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
      width={width}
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

// ------------------------------------------------------------ one cell

export function CellDialog({
  t,
  studentName,
  component,
  cell,
  canWrite,
  onApply,
  onClose,
}: {
  t: InternalStrings;
  studentName: string;
  component: InternalComponent;
  cell: InternalCell | undefined;
  canWrite: boolean;
  /** Saves one entry. Resolves when the API took it; throws its refusal otherwise. */
  onApply: (entry: Omit<InternalEntry, 'studentId' | 'componentId'>) => Promise<void>;
  onClose: () => void;
}) {
  const c = t.cellDialog;
  const figure = figureOf(cell);
  const worked = cell?.calculated?.value ?? null;
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const { busy, error, setError, run } = useCall(t);
  const kept = cell?.value ?? null;
  const line = inputsLine(t, cell);

  const override = () => {
    if (value.trim() === '') return setError(c.valueNeeded);
    if (reason.trim() === '') return setError(c.reasonNeeded);
    run(() => onApply({ action: 'override', value: Number(value), reason: reason.trim() }));
  };

  return (
    <Frame
      name="internal-cell"
      title={c.title(studentName, component.label)}
      description={canWrite ? c.lead : c.readOnlyLead}
      error={error}
      onClose={onClose}
      actions={
        <>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose} data-action="cell-cancel">
            {c.cancel}
          </Button>
          {canWrite && kept !== null ? (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => run(() => onApply({ action: 'clear' }))} data-action="cell-clear">
              {c.clear}
            </Button>
          ) : null}
          {canWrite ? (
            <>
              <Button type="button" variant="secondary" disabled={busy} onClick={override} data-action="cell-override">
                {busy ? c.working : c.override}
              </Button>
              <Button
                type="button"
                disabled={busy || worked === null}
                onClick={() => run(() => onApply({ action: 'confirm' }))}
                data-action="cell-confirm"
              >
                {busy ? c.working : c.confirm}
              </Button>
            </>
          ) : null}
        </>
      }
    >
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body" data-part="cell-facts">
        <dt className="text-muted-foreground">{c.calculated}</dt>
        <dd className="m-0 font-semibold" data-part="cell-calculated">
          {worked === null ? c.cannotCalculate : `${worked} / ${component.maxMarks}`}
        </dd>
        {line ? (
          <>
            <dt className="text-muted-foreground" />
            <dd className="m-0 text-meta text-muted-foreground" data-part="cell-inputs">
              {line}
            </dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">{c.keptNow}</dt>
        <dd className="m-0 font-semibold" data-part="cell-kept">
          {kept === null ? c.nothingKept : `${kept} / ${component.maxMarks}`}
          {figure.kind === 'kept' && figure.overridden && cell?.reason ? (
            <span className="ml-2 text-meta font-normal text-muted-foreground" data-part="cell-reason">
              {cell.reason}
            </span>
          ) : null}
        </dd>
      </dl>
      {canWrite ? (
        <>
          <p className="m-0 text-meta text-muted-foreground">{c.confirmHint}</p>
          <div className="flex flex-col gap-3 border-t border-border pt-4" data-part="override-form">
            <p className="m-0 text-body font-semibold">{c.overrideHeading}</p>
            <div className="flex w-40 flex-col gap-1.5">
              <Label htmlFor="override-value">{`${c.value} (${t.outOf(component.maxMarks)})`}</Label>
              <Input
                id="override-value"
                inputMode="decimal"
                autoComplete="off"
                value={value}
                onChange={(e) => {
                  const next = typed(e.target.value, component.maxMarks);
                  if (next.ok) {
                    setError(null);
                    setValue(next.text);
                  }
                }}
                data-field="override-value"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="override-reason">{c.reason}</Label>
              <Textarea
                id="override-reason"
                value={reason}
                placeholder={c.reasonPlaceholder}
                onChange={(e) => {
                  setError(null);
                  setReason(e.target.value);
                }}
                data-field="override-reason"
              />
            </div>
          </div>
        </>
      ) : null}
    </Frame>
  );
}

// ------------------------------------------------------------ confirm all

export function ConfirmAllDialog({
  t,
  count,
  onConfirm,
  onClose,
}: {
  t: InternalStrings;
  count: number;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const c = t.confirmAllDialog;
  const { busy, error, run } = useCall(t);
  return (
    <Frame
      name="internal-confirm-all"
      title={c.title}
      description={c.lead}
      error={error}
      onClose={onClose}
      actions={
        <>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose} data-action="confirm-all-cancel">
            {c.cancel}
          </Button>
          <Button type="button" disabled={busy || count === 0} onClick={() => run(onConfirm)} data-action="confirm-all-confirm">
            {busy ? c.working : c.confirm}
          </Button>
        </>
      }
    >
      <p className="m-0 text-body font-semibold" data-part="confirm-all-count">
        {count === 0 ? c.nothing : c.count(count)}
      </p>
    </Frame>
  );
}

// ------------------------------------------------------------ publish

export function PublishDialog({
  t,
  counts,
  unsaved,
  onPublish,
  onClose,
}: {
  t: InternalStrings;
  counts: SheetCounts;
  unsaved: boolean;
  /** Resolves when the API took it; throws the API's refusal otherwise. */
  onPublish: () => Promise<void>;
  onClose: () => void;
}) {
  const c = t.publishDialog;
  const { busy, error, run } = useCall(t);
  const blocked = counts.incomplete > 0 || unsaved;
  return (
    <Frame
      name="internal-publish"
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
        <li data-count="complete">{c.complete(counts.complete)}</li>
        <li data-count="incomplete">{c.incomplete(counts.incomplete)}</li>
      </ul>
      {counts.incomplete > 0 ? (
        <p className="m-0 text-body text-destructive" data-part="publish-blocked">
          {c.incompleteBlock}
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

// ------------------------------------------------------------ recall

export function RecallDialog({
  t,
  onRecall,
  onClose,
}: {
  t: InternalStrings;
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
      name="internal-recall"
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
        <Label htmlFor="internal-recall-reason">{c.reason}</Label>
        <Textarea
          id="internal-recall-reason"
          value={reason}
          placeholder={c.placeholder}
          onChange={(e) => setReason(e.target.value)}
          data-field="recall-reason"
        />
      </div>
    </Frame>
  );
}
