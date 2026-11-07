import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Flag, X } from 'lucide-react';
import { Skeleton } from '../components/index.js';
import { GoLink } from '../lib/go.js';
import { Badge, Button, Card, Input, Textarea } from '../ui/index.js';
import type { Strings } from '../i18n/strings.js';
import {
  buildConfirmation,
  entriesOf,
  entryProblem,
  pct,
  reasonGiven,
  sheetRefusal,
  totalState,
  type SheetRefusal,
} from './rules.js';
import {
  SheetsError,
  type AnswerSheetQuestion,
  type AnswerSheetRead,
  type ScanImage,
  type SheetsSource,
} from './sheets.source.js';

const EASE = [0.22, 1, 0.36, 1] as const;

type Picture = { kind: 'loading' } | { kind: 'none' } | { kind: 'failed' } | { kind: 'ready'; image: ScanImage };

/** The sentence for a refusal. The no-consent ones carry the way to fix it. */
export function Refusal({ t, refusal, role = 'alert' }: { t: Strings; refusal: SheetRefusal; role?: 'alert' | 'status' }) {
  const needsConsent = refusal === 'noConsent' || refusal === 'consentWithdrawn';
  return (
    <p role={role} className="m-0 text-body text-foreground" data-part="refusal" data-refusal={refusal}>
      {t.sheets.refusals[refusal]}
      {needsConsent ? (
        <>
          {' '}
          <GoLink to="/consent" className="font-semibold underline" data-part="consent-link">
            {t.sheets.consentLink}
          </GoLink>
        </>
      ) : null}
    </p>
  );
}

/**
 * One read in the queue: the scan with the flagged region marked on it, the
 * model's mark and confidence per question (editable), the total against the
 * sheet's own, and the decision. Confirming sends a correction for every
 * flagged question; rejecting needs a reason. Until one of them is pressed,
 * nothing here has touched the pupil's marks.
 */
export function SheetReview({
  t,
  source,
  read,
  canWrite,
  offline,
  onDecided,
  onStale,
}: {
  t: Strings;
  source: SheetsSource;
  read: AnswerSheetRead;
  canWrite: boolean;
  offline: boolean;
  /** The read was confirmed or rejected: the queue should drop it. */
  onDecided: (proposalId: string, message: string) => void;
  /** The API says the read is out of date: the queue should be read again. */
  onStale: () => void;
}) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [focus, setFocus] = useState<string | null>(
    () => read.questions.find((q) => q.needsReview)?.number ?? read.questions[0]?.number ?? null,
  );
  const [picture, setPicture] = useState<Picture>(read.scanId ? { kind: 'loading' } : { kind: 'none' });
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<SheetRefusal | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonMissing, setReasonMissing] = useState(false);
  const [attempted, setAttempted] = useState(false);

  const scanId = read.scanId;
  useEffect(() => {
    if (!scanId) {
      setPicture({ kind: 'none' });
      return undefined;
    }
    let live = true;
    let made: string | null = null;
    setPicture({ kind: 'loading' });
    source.image(scanId).then(
      (image) => {
        if (!live) {
          if (image.url.startsWith('blob:')) URL.revokeObjectURL(image.url);
          return;
        }
        made = image.url;
        setPicture({ kind: 'ready', image });
      },
      () => {
        if (live) setPicture({ kind: 'failed' });
      },
    );
    return () => {
      live = false;
      if (made?.startsWith('blob:')) URL.revokeObjectURL(made);
    };
  }, [source, scanId]);

  const entries = entriesOf(read, typed);
  const total = totalState(read, typed);
  const confirmation = buildConfirmation(read, typed);
  const t2 = t.sheets;

  const fail = (error: unknown, op: 'confirm' | 'reject') => {
    const status = error instanceof SheetsError ? error.status : 0;
    const code = error instanceof SheetsError ? error.code : '';
    const why = sheetRefusal(status, code, op);
    setRefusal(why);
    if (why === 'stale') onStale();
  };

  const confirm = async () => {
    setAttempted(true);
    if (!confirmation) return;
    if (offline) {
      setRefusal('offline');
      return;
    }
    setBusy(true);
    setRefusal(null);
    try {
      await source.confirm(read.proposalId, confirmation);
      onDecided(read.proposalId, t2.confirmed);
    } catch (error: unknown) {
      fail(error, 'confirm');
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    if (!reasonGiven(reason)) {
      setReasonMissing(true);
      return;
    }
    if (offline) {
      setRefusal('offline');
      return;
    }
    setBusy(true);
    setRefusal(null);
    try {
      await source.reject(read.proposalId, reason.trim());
      onDecided(read.proposalId, t2.rejected);
    } catch (error: unknown) {
      fail(error, 'reject');
    } finally {
      setBusy(false);
    }
  };

  const focused = read.questions.find((q) => q.number === focus) ?? null;

  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2, ease: EASE }}
      className="list-none"
      data-read={read.proposalId}
      data-flagged={read.needsReview}
    >
      <Card className="flex flex-col gap-[var(--cos-space-base)]" data-part="sheet">
        <header className="flex flex-wrap items-center gap-2">
          <h3 className="m-0 text-card-title font-bold">{read.studentName}</h3>
          <span className="text-meta text-muted-foreground">{read.admissionNo}</span>
          {read.needsReview ? (
            <Badge tone="pending" data-part="flag">
              <Flag aria-hidden="true" className="mr-1 inline size-3" />
              {t2.flagged}
            </Badge>
          ) : (
            <Badge tone="paid" data-part="flag">
              {t2.clear}
            </Badge>
          )}
          {read.confidence !== null ? (
            <span className="text-meta text-muted-foreground tabular-nums">
              {t2.confidence(Math.round(read.confidence * 100))}
            </span>
          ) : null}
          <span className="ml-auto text-meta text-muted-foreground">{t2.readBy(read.model)}</span>
        </header>

        <div className="grid items-start gap-[var(--cos-space-base)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Scan t={t} picture={picture} read={read} focused={focused} />

          <div className="flex min-w-0 flex-col gap-[var(--cos-space-tight)]">
            <ul className="m-0 flex list-none flex-col gap-[var(--cos-space-tight)] p-0" data-part="questions">
              {read.questions.map((q) => (
                <QuestionRow
                  key={q.number}
                  t={t}
                  read={read}
                  question={q}
                  text={entries[q.number] ?? ''}
                  focused={focus === q.number}
                  showProblem={attempted || typed[q.number] !== undefined}
                  disabled={!canWrite || busy}
                  onFocus={() => setFocus(q.number)}
                  onChange={(value) => {
                    setTyped((current) => ({ ...current, [q.number]: value }));
                    setRefusal(null);
                  }}
                />
              ))}
            </ul>

            <TotalLine t={t} state={total} sum={confirmation?.total ?? null} />
          </div>
        </div>

        {refusal ? <Refusal t={t} refusal={refusal} /> : null}
        {attempted && !confirmation ? (
          <p role="alert" className="m-0 text-meta text-foreground" data-part="confirm-blocked">
            {t2.confirmBlocked}
          </p>
        ) : null}

        <AnimatePresence initial={false} mode="wait">
          {!canWrite ? null : rejecting ? (
            <motion.form
              key="reject"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: EASE }}
              className="flex flex-col gap-2"
              data-part="reject-form"
              onSubmit={(event) => {
                event.preventDefault();
                void reject();
              }}
            >
              <label className="text-body font-semibold" htmlFor={`reject-${read.proposalId}`}>
                {t2.rejectTitle}
              </label>
              <Textarea
                id={`reject-${read.proposalId}`}
                value={reason}
                aria-label={t2.reasonLabel}
                aria-invalid={reasonMissing}
                maxLength={500}
                onChange={(event) => {
                  setReason(event.target.value);
                  setReasonMissing(false);
                }}
              />
              {reasonMissing ? (
                <p role="alert" className="m-0 text-meta text-foreground" data-part="reason-required">
                  {t2.reasonRequired}
                </p>
              ) : null}
              <span className="flex flex-wrap gap-2">
                <Button type="submit" size="sm" disabled={busy} data-action="reject-send">
                  <X aria-hidden="true" />
                  {t2.rejectSend}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  data-action="reject-cancel"
                  onClick={() => {
                    setRejecting(false);
                    setReasonMissing(false);
                  }}
                >
                  {t2.cancel}
                </Button>
              </span>
            </motion.form>
          ) : (
            <motion.span
              key="decide"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: EASE }}
              className="flex flex-wrap gap-2"
              data-part="decide"
            >
              <Button size="sm" disabled={busy || offline} onClick={() => void confirm()} data-action="confirm">
                <Check aria-hidden="true" />
                {busy ? t2.confirming : t2.confirm}
              </Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRejecting(true)} data-action="reject">
                <X aria-hidden="true" />
                {t2.reject}
              </Button>
            </motion.span>
          )}
        </AnimatePresence>
      </Card>
    </motion.li>
  );
}

function QuestionRow({
  t,
  read,
  question,
  text,
  focused,
  showProblem,
  disabled,
  onFocus,
  onChange,
}: {
  t: Strings;
  read: AnswerSheetRead;
  question: AnswerSheetQuestion;
  text: string;
  focused: boolean;
  showProblem: boolean;
  disabled: boolean;
  onFocus: () => void;
  onChange: (value: string) => void;
}) {
  const t2 = t.sheets;
  const problem = showProblem ? entryProblem(question, text) : null;
  const id = `mark-${read.proposalId}-${question.number}`;
  return (
    <li
      className={
        'flex flex-col gap-1 rounded-inner border px-3 py-2 ' +
        (focused ? 'border-[var(--cos-color-accent-indigo-deep)]' : 'border-border')
      }
      data-question={question.number}
      data-needs-review={question.needsReview}
    >
      <span className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="text-body font-bold">
          {t2.questionN(question.number)}
        </label>
        {question.needsReview ? (
          <Badge tone="pending" data-part="question-flag">
            {t2.needsCheck}
          </Badge>
        ) : null}
        <span className="text-meta text-muted-foreground tabular-nums" data-part="confidence">
          {t2.confidence(Math.round(question.confidence * 100))}
        </span>
        <span className="ml-auto text-meta text-muted-foreground" data-part="ai-mark">
          {question.marks === null ? t2.unreadMark : t2.aiMark(String(question.marks))}
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <Input
          id={id}
          inputMode="decimal"
          className="w-24"
          value={text}
          disabled={disabled}
          aria-label={`${t2.questionN(question.number)} ${t2.yourMark}`}
          aria-invalid={problem !== null}
          onFocus={onFocus}
          onChange={(event) => onChange(event.target.value)}
        />
        <span className="text-meta text-muted-foreground">{t2.outOf(question.maxMarks)}</span>
        {question.region ? (
          <button
            type="button"
            className="text-meta underline"
            onClick={onFocus}
            data-action="show-region"
          >
            {t2.regionOn(question.number, question.region.page)}
          </button>
        ) : (
          <span className="text-meta text-muted-foreground">{t2.noRegion}</span>
        )}
      </span>
      {problem ? (
        <p role="alert" className="m-0 text-meta text-foreground" data-part="mark-problem">
          {problem === 'missing' ? t2.markMissing : t2.markInvalid(question.maxMarks)}
        </p>
      ) : null}
    </li>
  );
}

function TotalLine({
  t,
  state,
  sum,
}: {
  t: Strings;
  state: ReturnType<typeof totalState>;
  sum: number | null;
}) {
  const t2 = t.sheets;
  return (
    <div className="flex flex-col gap-1 rounded-inner bg-muted px-3 py-2" data-part="total" data-total={state.kind}>
      <span className="text-body font-bold">{t2.totalTitle}</span>
      {state.kind === 'mismatch' ? (
        <>
          <p className="m-0 text-body text-foreground" role="alert" data-part="total-mismatch">
            <Flag aria-hidden="true" className="mr-1 inline size-3.5" />
            {t2.mismatch(state.written, state.sum ?? 0)}
          </p>
        </>
      ) : state.kind === 'agrees' ? (
        <>
          {sum !== null ? <span className="text-meta text-muted-foreground tabular-nums">{t2.questionsSum(sum)}</span> : null}
          <span className="text-meta text-muted-foreground" data-part="total-agrees">
            {t2.agrees}
          </span>
        </>
      ) : (
        <span className="text-meta text-muted-foreground">{t2.noWritten}</span>
      )}
    </div>
  );
}

/** The scan with the focused question's region drawn on it, and the other flagged ones lightly. */
function Scan({
  t,
  picture,
  read,
  focused,
}: {
  t: Strings;
  picture: Picture;
  read: AnswerSheetRead;
  focused: AnswerSheetQuestion | null;
}) {
  const t2 = t.sheets;
  if (picture.kind === 'loading') {
    return (
      <div className="flex flex-col gap-2" data-part="scan-loading" role="status" aria-label={t2.scanLoading}>
        <Skeleton width="100%" height={260} />
        <p className="m-0 text-meta text-muted-foreground">{t2.scanLoading}</p>
      </div>
    );
  }
  if (picture.kind === 'none') {
    return (
      <p className="m-0 text-meta text-muted-foreground" data-part="scan-none">
        {t2.scanNone}
      </p>
    );
  }
  if (picture.kind === 'failed') {
    return (
      <p role="alert" className="m-0 text-meta text-foreground" data-part="scan-failed">
        {t2.scanFailed}
      </p>
    );
  }
  if (picture.image.contentType === 'application/pdf') {
    return (
      <p className="m-0 text-meta text-muted-foreground" data-part="scan-pdf">
        <a href={picture.image.url} target="_blank" rel="noreferrer" className="underline">
          {t2.scanPdf}
        </a>
      </p>
    );
  }
  const marked = read.questions.filter((q) => q.region && q.region.page === 1 && (q.needsReview || q === focused));
  return (
    <div className="relative w-full overflow-hidden rounded-inner border border-border" data-part="scan">
      <img src={picture.image.url} alt={t2.scanFor(read.studentName)} className="block h-auto w-full" />
      <AnimatePresence initial={false}>
        {marked.map((q) => {
          const r = q.region;
          if (!r) return null;
          const on = q === focused;
          return (
            <motion.span
              key={q.number}
              aria-hidden="true"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: EASE }}
              className={
                'pointer-events-none absolute rounded-inner border-2 ' +
                (on
                  ? 'border-[var(--cos-color-accent-indigo-deep)] bg-[color-mix(in_srgb,var(--cos-pill-pending-bg)_55%,transparent)]'
                  : 'border-[var(--cos-pill-pending-ink)] border-dashed')
              }
              style={{ left: pct(r.x), top: pct(r.y), width: pct(r.width), height: pct(r.height) }}
              data-region={q.number}
              data-focused={on}
            />
          );
        })}
      </AnimatePresence>
    </div>
  );
}
