import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DatePicker,
  Field,
  Input,
  Select,
  Textarea,
} from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { useStrings } from '../i18n/context.js';
import type { AcademicYearView, BankItem, NewExam } from './exams.source.js';
import { DIFFICULTIES, difficultyLabel, type SignOffGate, type TaggedItem } from './studio.js';

/**
 * The studio's dialogs. Each one collects a decision and hands it back; the
 * screen sends it, and a refusal comes back here as the server's sentence.
 */

function Refusal({ error }: { error?: string | null | undefined }) {
  return error ? (
    <p className="m-0 text-meta text-destructive" role="alert" data-part="refusal">
      {error}
    </p>
  ) : null;
}

function Footer({
  busy,
  disabled,
  label,
  onClose,
}: {
  busy: boolean;
  disabled: boolean;
  label: string;
  onClose: () => void;
}) {
  const t = useStrings();
  return (
    <DialogFooter>
      <Button type="button" variant="ghost" onClick={onClose}>
        {t.exams.cancel}
      </Button>
      <Button type="submit" disabled={busy || disabled}>
        {busy ? <Loader2 className="animate-spin" /> : null}
        {label}
      </Button>
    </DialogFooter>
  );
}

// ----------------------------------------------------------- an exam

/** Scheduling an exam: one class, a name, and the window it is sat in. */
export function ScheduleExamDialog({
  academic,
  busy,
  error,
  onSave,
  onClose,
}: {
  academic: AcademicYearView | null;
  busy: boolean;
  error?: string | null | undefined;
  onSave: (exam: NewExam) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const classes = (academic?.classes ?? []).filter((c) => c.active);
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [name, setName] = useState('');
  const [termLabel, setTermLabel] = useState('');
  const [startsOn, setStartsOn] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const ordered = !startsOn || !endsOn || endsOn >= startsOn;
  // The first class until somebody picks one: Radix cannot show a value the state does not hold.
  const chosenClass = classId || classes[0]?.id || '';
  const ready = Boolean(chosenClass && name.trim() && startsOn && endsOn && ordered);

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md" data-dialog="schedule">
        <DialogHeader>
          <DialogTitle>{t.exams.schedule}</DialogTitle>
          <DialogDescription>{t.exams.scheduleLead}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready || busy) return;
            onSave({
              classId: chosenClass,
              name: name.trim(),
              termLabel: termLabel.trim() || undefined,
              startsOn,
              endsOn,
            });
          }}
        >
          {academic === null ? (
            <p className="m-0 text-meta text-muted-foreground">{t.exams.loadingClasses}</p>
          ) : (
            <Field label={t.exams.klass}>
              <Select
                label={t.exams.klass}
                value={chosenClass}
                onChange={setClassId}
                options={classes.map((c) => ({ value: c.id, label: `${c.name} · ${c.academicYear}` }))}
              />
            </Field>
          )}
          <Field label={t.exams.examName} hint={t.exams.examNameHint}>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required name="exam-name" />
          </Field>
          <Field label={t.exams.termLabel} hint={t.exams.termHint}>
            <Input value={termLabel} onChange={(e) => setTermLabel(e.target.value)} maxLength={60} name="term-label" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t.exams.startsOn} htmlFor="exam-starts-on">
              <DatePicker id="exam-starts-on" label={t.exams.startsOn} value={startsOn} onChange={setStartsOn} />
            </Field>
            <Field label={t.exams.endsOn} htmlFor="exam-ends-on">
              <DatePicker
                id="exam-ends-on"
                label={t.exams.endsOn}
                value={endsOn}
                onChange={setEndsOn}
                {...(startsOn ? { min: startsOn } : {})}
              />
            </Field>
          </div>
          {ordered ? null : <p className="m-0 text-meta text-destructive">{t.exams.endsBeforeStarts}</p>}
          <Refusal error={error} />
          <Footer busy={busy} disabled={!ready} label={t.exams.schedule} onClose={onClose} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------ the bank

/**
 * Choosing a bank question: to add to the paper, or to swap in for one.
 *
 * Filtered on the client because the list is one subject's bank, already
 * fetched for the paper's tags - a request per keystroke would ask the
 * server a question whose answer is on the screen.
 */
export function BankPickerDialog({
  mode,
  candidates,
  replacing,
  busy,
  error,
  onPick,
  onClose,
}: {
  mode: 'add' | 'swap';
  candidates: readonly BankItem[];
  /** The question being swapped out, when swapping. */
  replacing?: TaggedItem | null | undefined;
  busy: boolean;
  error?: string | null | undefined;
  onPick: (item: BankItem) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const [chapter, setChapter] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [chosen, setChosen] = useState('');
  const chapters = useMemo(() => [...new Set(candidates.map((c) => c.chapter))].sort(), [candidates]);
  const shown = candidates.filter(
    (c) => (!chapter || c.chapter === chapter) && (!difficulty || c.difficulty === difficulty),
  );
  const picked = candidates.find((c) => c.id === chosen) ?? null;

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-2xl" data-dialog={`bank-${mode}`}>
        <DialogHeader>
          <DialogTitle>{mode === 'swap' ? t.exams.swapTitle(replacing?.item.ordinal ?? 0) : t.exams.addFromBank}</DialogTitle>
          <DialogDescription>{mode === 'swap' ? t.exams.swapLead : t.exams.addLead}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!picked || busy) return;
            onPick(picked);
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Select
              label={t.exams.chapter}
              value={chapter}
              onChange={setChapter}
              placeholder={t.exams.anyChapter}
              clearable
              options={chapters.map((c) => ({ value: c, label: c }))}
            />
            <Select
              label={t.exams.difficultyLabel}
              value={difficulty}
              onChange={setDifficulty}
              placeholder={t.exams.anyDifficulty}
              clearable
              options={DIFFICULTIES.map((d) => ({ value: d, label: t.exams.difficulty[d] }))}
            />
          </div>
          {shown.length === 0 ? (
            <p className="m-0 text-body text-muted-foreground" data-part="bank-empty">
              {candidates.length === 0 ? t.exams.bankEmpty : t.exams.bankNoneMatch}
            </p>
          ) : (
            <ul className="m-0 flex max-h-80 list-none flex-col gap-1.5 overflow-y-auto p-0" role="listbox" aria-label={t.exams.bankLabel}>
              {shown.map((b) => (
                <li key={b.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={b.id === chosen}
                    data-bank={b.id}
                    onClick={() => setChosen(b.id)}
                    className={cn(
                      'flex w-full cursor-pointer flex-col gap-1.5 rounded-inner border bg-card p-3 text-left',
                      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      b.id === chosen ? 'border-primary shadow-raised' : 'border-border hover:border-primary',
                    )}
                  >
                    <span className="line-clamp-3 text-body text-foreground">{b.prompt}</span>
                    <span className="flex flex-wrap gap-1.5">
                      <Badge tone="skipped">{b.chapter}</Badge>
                      <Badge tone="skipped">{t.exams.marks(b.marks)}</Badge>
                      <Badge tone="read">{difficultyLabel(t, b.difficulty)}</Badge>
                      {b.reviewState === 'approved' ? null : <Badge tone="pending">{t.exams.awaitingApproval}</Badge>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Refusal error={error} />
          <Footer
            busy={busy}
            disabled={!picked}
            label={mode === 'swap' ? t.exams.swapConfirm : t.exams.addConfirm}
            onClose={onClose}
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------- a typed question

/** A question somebody types straight onto this paper. Its answer goes with it, or it cannot be marked. */
export function TypeQuestionDialog({
  busy,
  error,
  onSave,
  onClose,
}: {
  busy: boolean;
  error?: string | null | undefined;
  onSave: (q: { prompt: string; answerKey: string; marks: number }) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const [prompt, setPrompt] = useState('');
  const [answerKey, setAnswerKey] = useState('');
  const [marks, setMarks] = useState('');
  const worth = /^\d+$/.test(marks) ? Number(marks) : 0;
  const ready = prompt.trim() !== '' && answerKey.trim() !== '' && worth >= 1 && worth <= 100;
  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-lg" data-dialog="type">
        <DialogHeader>
          <DialogTitle>{t.exams.typeQuestion}</DialogTitle>
          <DialogDescription>{t.exams.typeLead}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready || busy) return;
            onSave({ prompt: prompt.trim(), answerKey: answerKey.trim(), marks: worth });
          }}
        >
          <Field label={t.exams.question}>
            <Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} maxLength={8000} name="prompt" />
          </Field>
          <Field label={t.exams.answerKey} hint={t.exams.answerKeyHint}>
            <Textarea value={answerKey} onChange={(e) => setAnswerKey(e.target.value)} rows={2} maxLength={8000} name="answer-key" />
          </Field>
          <Field label={t.exams.marksLabel}>
            <Input inputMode="numeric" value={marks} onChange={(e) => setMarks(e.target.value)} className="w-24" name="marks" />
          </Field>
          <Refusal error={error} />
          <Footer busy={busy} disabled={!ready} label={t.exams.addConfirm} onClose={onClose} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------ the HOD

/**
 * The HOD's sign-off: a date the paper is sealed until.
 *
 * What still stands in the way is listed above the button, counted from what
 * the screen can see. The button is not disabled by it: the seal trigger is
 * the authority, and an HOD pressing it anyway is told why in the database's
 * own words rather than by a button that will not say.
 */
export function SignOffDialog({
  defaultDate,
  gate,
  busy,
  error,
  onSave,
  onClose,
}: {
  defaultDate: string;
  gate: SignOffGate;
  busy: boolean;
  error?: string | null | undefined;
  onSave: (sealedUntil: string) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const [date, setDate] = useState(defaultDate);
  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md" data-dialog="sign-off">
        <DialogHeader>
          <DialogTitle>{t.exams.signOff}</DialogTitle>
          <DialogDescription>{t.exams.signOffLead}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!date || busy) return;
            onSave(date);
          }}
        >
          <Field label={t.exams.sealedUntil} hint={t.exams.sealedHint} htmlFor="sealed-until">
            <DatePicker id="sealed-until" label={t.exams.sealedUntil} value={date} onChange={setDate} />
          </Field>
          {gate.clear ? null : (
            <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-meta text-muted-foreground" data-part="gate">
              {gate.unconfirmed ? <li>{t.exams.gateUnconfirmed(gate.unconfirmed)}</li> : null}
              {gate.unapproved ? <li>{t.exams.gateUnapproved(gate.unapproved)}</li> : null}
              {gate.marksGap ? <li>{t.exams.gateMarks(gate.marksGap)}</li> : null}
            </ul>
          )}
          <Refusal error={error} />
          <Footer busy={busy} disabled={!date} label={t.exams.signOff} onClose={onClose} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Sending a paper back to its author. A judgement about somebody's work says why. */
export function ReturnDialog({
  busy,
  error,
  onSave,
  onClose,
}: {
  busy: boolean;
  error?: string | null | undefined;
  onSave: (reason: string) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const [reason, setReason] = useState('');
  const ready = reason.trim().length >= 3;
  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md" data-dialog="return">
        <DialogHeader>
          <DialogTitle>{t.exams.returnPaper}</DialogTitle>
          <DialogDescription>{t.exams.returnLead}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready || busy) return;
            onSave(reason.trim());
          }}
        >
          <Field label={t.exams.reason}>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={1000} name="reason" />
          </Field>
          <Refusal error={error} />
          <Footer busy={busy} disabled={!ready} label={t.exams.returnPaper} onClose={onClose} />
        </form>
      </DialogContent>
    </Dialog>
  );
}
