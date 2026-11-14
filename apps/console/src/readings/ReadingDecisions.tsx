import { useState } from 'react';
import { Check, PencilLine, Plus, Trash2, X } from 'lucide-react';
import { Button, Label, Textarea } from '../ui/index.js';
import { FormDialog } from '../ui/form-dialog.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { ReadingReviewError } from './reading-review.source.js';
import type { ApproveEditedReading, ReadingDecider, ReviewedReading } from './reading-review.source.js';

/**
 * A teacher's three decisions on one AI reading (S4-WEB-96): Approve, Edit
 * then approve, Drop - the same on the review queue and on the pupil's
 * profile card. Edit and Drop open dialogs (owner, 2026-11-12: a form opens a
 * dialog, never below the page).
 *
 * Nothing here decides anything itself: each choice is a call to the API's
 * confirm or reject of the reading, and the reading shown afterwards is the
 * one the API answers with.
 */
export type Decision = 'approved' | 'edited' | 'dropped';

/** The plain-language reason a decision did not go through. */
export function decisionFailure(t: Strings, error: unknown): { message: string; refresh: boolean } {
  const p = t.readingReview.problem;
  if (error instanceof ReadingReviewError) {
    if (error.status === 0) return { message: p.offline, refresh: false };
    if (error.status === 409) return { message: p.decided, refresh: true };
    if (error.status === 410) return { message: p.expired, refresh: false };
    if (error.status === 404) return { message: p.notFound, refresh: true };
    if (error.status === 403) return { message: p.notAllowed, refresh: false };
    if (error.status === 422) return { message: p.badFigure, refresh: false };
  }
  return { message: p.failed, refresh: false };
}

export function ReadingActions({
  reading,
  name,
  decider,
  disabled = false,
  onDecided,
  onStale,
}: {
  reading: ReviewedReading;
  /** The pupil's name, for the dialogs' titles and the notice. */
  name: string;
  decider: ReadingDecider;
  disabled?: boolean;
  onDecided: (next: ReviewedReading, decision: Decision) => void;
  /** Decided elsewhere, or out of reach now: the caller reloads. */
  onStale?: () => void;
}) {
  const t = useStrings();
  const r = t.readingReview;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [dropping, setDropping] = useState(false);

  const run = async (decision: Decision, act: () => Promise<ReviewedReading>): Promise<boolean> => {
    setBusy(true);
    setProblem(null);
    try {
      const next = await act();
      onDecided(next, decision);
      return true;
    } catch (error) {
      const f = decisionFailure(t, error);
      setProblem(f.message);
      if (f.refresh) onStale?.();
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2" data-part="decisions">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={() => void run('approved', () => decider.approve(reading.id))}
          disabled={busy || disabled}
          data-action="approve"
        >
          <Check className="size-3.5" aria-hidden="true" />
          {busy ? r.saving : r.approve}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)} disabled={busy || disabled} data-action="edit">
          <PencilLine className="size-3.5" aria-hidden="true" />
          {r.editApprove}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setDropping(true)} disabled={busy || disabled} data-action="drop">
          <Trash2 className="size-3.5" aria-hidden="true" />
          {r.drop}
        </Button>
      </div>
      {problem ? (
        <p role="alert" className="m-0 text-body text-destructive" data-part="decision-problem">
          {problem}
        </p>
      ) : null}

      <EditReadingDialog
        open={editing}
        reading={reading}
        name={name}
        busy={busy}
        problem={editing ? problem : null}
        onClose={() => setEditing(false)}
        onSave={async (body) => {
          if (await run('edited', () => decider.approveEdited(reading.id, body))) setEditing(false);
        }}
      />
      <DropReadingDialog
        open={dropping}
        name={name}
        busy={busy}
        problem={dropping ? problem : null}
        onClose={() => setDropping(false)}
        onDrop={async (reason) => {
          if (await run('dropped', () => decider.drop(reading.id, reason))) setDropping(false);
        }}
      />
    </div>
  );
}

interface DraftPoint {
  point: string;
  figureKeys: string[];
}

/** Edit then approve: the teacher's words for the family; the figures each point cites stay with it. */
export function EditReadingDialog({
  open,
  reading,
  name,
  busy,
  problem,
  onClose,
  onSave,
}: {
  open: boolean;
  reading: ReviewedReading;
  name: string;
  busy: boolean;
  problem: string | null;
  onClose: () => void;
  onSave: (body: ApproveEditedReading) => Promise<void>;
}) {
  const r = useStrings().readingReview;
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      name="edit-reading"
      title={r.editDialog.title(name)}
      description={r.editDialog.lead}
      width={720}
      footer={null}
    >
      <EditForm reading={reading} busy={busy} problem={problem} onCancel={onClose} onSave={onSave} />
    </FormDialog>
  );
}

function EditForm({
  reading,
  busy,
  problem,
  onCancel,
  onSave,
}: {
  reading: ReviewedReading;
  busy: boolean;
  problem: string | null;
  onCancel: () => void;
  onSave: (body: ApproveEditedReading) => Promise<void>;
}) {
  const r = useStrings().readingReview;
  const keep = (points: ReviewedReading['strengths']): DraftPoint[] =>
    points.map((p) => ({ point: p.point, figureKeys: p.figures.map((f) => f.key) }));
  const [summary, setSummary] = useState(reading.summary);
  const [strengths, setStrengths] = useState<DraftPoint[]>(() => keep(reading.strengths));
  const [concerns, setConcerns] = useState<DraftPoint[]>(() => keep(reading.concerns));
  const [steps, setSteps] = useState<string[]>(() => reading.nextSteps.map((s) => s.step));
  const [blocked, setBlocked] = useState(false);
  const labelOf = new Map(reading.figures.map((f) => [f.key, f.label]));
  for (const p of [...reading.strengths, ...reading.concerns]) for (const f of p.figures) labelOf.set(f.key, f.label);

  const save = () => {
    if (summary.trim() === '') {
      setBlocked(true);
      return;
    }
    const filled = (list: DraftPoint[]) =>
      list.filter((p) => p.point.trim() !== '').map((p) => ({ point: p.point.trim(), figureKeys: p.figureKeys }));
    void onSave({
      summary: summary.trim(),
      strengths: filled(strengths),
      concerns: filled(concerns),
      nextSteps: steps.filter((s) => s.trim() !== '').map((step) => ({ step: step.trim() })),
    });
  };

  const pointList = (
    id: 'strengths' | 'concerns',
    title: string,
    list: DraftPoint[],
    set: (next: DraftPoint[]) => void,
    add: string,
  ) => (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" data-part={`edit-${id}`}>
      <legend className="mb-1 text-body font-semibold">{title}</legend>
      {list.map((p, i) => (
        <div key={i} className="flex flex-col gap-1" data-point={i}>
          <div className="flex items-start gap-2">
            <Textarea
              aria-label={`${title}: ${r.editDialog.point(i + 1)}`}
              value={p.point}
              rows={2}
              maxLength={500}
              onChange={(e) => set(list.map((x, j) => (j === i ? { ...x, point: e.target.value } : x)))}
            />
            <Button
              size="sm"
              variant="secondary"
              aria-label={`${r.editDialog.remove}: ${r.editDialog.point(i + 1)}`}
              onClick={() => set(list.filter((_, j) => j !== i))}
              data-action="remove-point"
            >
              <X className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
          {p.figureKeys.length ? (
            <p className="m-0 text-meta text-muted-foreground" data-part="cites">
              {r.editDialog.cites}: {p.figureKeys.map((k) => labelOf.get(k) ?? k).join(' · ')}
            </p>
          ) : null}
        </div>
      ))}
      {list.length < 10 ? (
        <div>
          <Button size="sm" variant="secondary" onClick={() => set([...list, { point: '', figureKeys: [] }])} data-action={`add-${id}`}>
            <Plus className="size-3.5" aria-hidden="true" />
            {add}
          </Button>
        </div>
      ) : null}
    </fieldset>
  );

  return (
    <div className="flex flex-col gap-5" data-part="edit-form">
      <div className="flex flex-col gap-1">
        <Label htmlFor="reading-summary">{r.editDialog.summary}</Label>
        <Textarea
          id="reading-summary"
          value={summary}
          rows={3}
          maxLength={2000}
          aria-invalid={blocked}
          onChange={(e) => {
            setSummary(e.target.value);
            setBlocked(false);
          }}
        />
        {blocked ? (
          <p role="alert" className="m-0 text-meta text-destructive" data-part="summary-required">
            {r.editDialog.summaryRequired}
          </p>
        ) : null}
      </div>
      {pointList('strengths', r.strengths, strengths, setStrengths, r.editDialog.addStrength)}
      {pointList('concerns', r.concerns, concerns, setConcerns, r.editDialog.addConcern)}
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" data-part="edit-steps">
        <legend className="mb-1 text-body font-semibold">{r.nextSteps}</legend>
        {steps.map((s, i) => (
          <div key={i} className="flex items-start gap-2">
            <Textarea
              aria-label={`${r.nextSteps}: ${r.editDialog.step(i + 1)}`}
              value={s}
              rows={1}
              maxLength={500}
              onChange={(e) => setSteps(steps.map((x, j) => (j === i ? e.target.value : x)))}
            />
            <Button
              size="sm"
              variant="secondary"
              aria-label={`${r.editDialog.remove}: ${r.editDialog.step(i + 1)}`}
              onClick={() => setSteps(steps.filter((_, j) => j !== i))}
            >
              <X className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        ))}
        {steps.length < 10 ? (
          <div>
            <Button size="sm" variant="secondary" onClick={() => setSteps([...steps, ''])} data-action="add-step">
              <Plus className="size-3.5" aria-hidden="true" />
              {r.editDialog.addStep}
            </Button>
          </div>
        ) : null}
      </fieldset>
      {problem ? (
        <p role="alert" className="m-0 text-body text-destructive" data-part="dialog-problem">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
        <Button variant="secondary" onClick={onCancel} disabled={busy} data-action="cancel">
          {r.cancel}
        </Button>
        <Button onClick={save} disabled={busy} data-action="save-edit">
          {busy ? r.saving : r.editDialog.save}
        </Button>
      </div>
    </div>
  );
}

/** Drop, saying why: required, and kept on the record. */
export function DropReadingDialog({
  open,
  name,
  busy,
  problem,
  onClose,
  onDrop,
}: {
  open: boolean;
  name: string;
  busy: boolean;
  problem: string | null;
  onClose: () => void;
  onDrop: (reason: string) => Promise<void>;
}) {
  const r = useStrings().readingReview;
  return (
    <FormDialog open={open} onClose={onClose} name="drop-reading" title={r.dropDialog.title(name)} description={r.dropDialog.lead} width={560}>
      <DropForm busy={busy} problem={problem} onCancel={onClose} onDrop={onDrop} />
    </FormDialog>
  );
}

function DropForm({
  busy,
  problem,
  onCancel,
  onDrop,
}: {
  busy: boolean;
  problem: string | null;
  onCancel: () => void;
  onDrop: (reason: string) => Promise<void>;
}) {
  const r = useStrings().readingReview;
  const [reason, setReason] = useState('');
  const [blocked, setBlocked] = useState(false);
  const send = () => {
    if (reason.trim() === '') {
      setBlocked(true);
      return;
    }
    void onDrop(reason.trim());
  };
  return (
    <div className="flex flex-col gap-3" data-part="drop-form">
      <Label htmlFor="drop-reason">{r.dropDialog.reason}</Label>
      <Textarea
        id="drop-reason"
        value={reason}
        rows={3}
        maxLength={500}
        aria-invalid={blocked}
        onChange={(e) => {
          setReason(e.target.value);
          setBlocked(false);
        }}
      />
      {blocked ? (
        <p role="alert" className="m-0 text-meta text-destructive" data-part="reason-required">
          {r.dropDialog.reasonRequired}
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="m-0 text-body text-destructive" data-part="dialog-problem">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
        <Button variant="secondary" onClick={onCancel} disabled={busy} data-action="cancel">
          {r.cancel}
        </Button>
        <Button onClick={send} disabled={busy} data-action="save-drop">
          {busy ? r.saving : r.dropDialog.save}
        </Button>
      </div>
    </div>
  );
}
