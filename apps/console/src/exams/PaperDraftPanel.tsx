import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Lock, Sparkles, X } from 'lucide-react';
import { Skeleton } from '../components/index.js';
import { Badge, Button, Card, SectionLabel, Textarea } from '../ui/index.js';
import type { Strings } from '../i18n/strings.js';
import { ExamsError, ExamsWriteError, type BankItem, type ExamsSource, type PaperDetail, type PaperDraft } from './exams.source.js';
import { costLabel, draftRefusal, reasonGiven, type DraftOp, type DraftRefusal } from './draft.js';
import { isOffline } from './studio.js';

/**
 * "AI drafts the paper", step two of the Exam Studio (S4-WEB-09).
 *
 * The ink surface, because this is the model's place on the screen. It asks
 * for a draft (`POST /v1/exams/papers/{id}/generate`), shows every question
 * with where it came from, and then a named person decides: confirm commits
 * the draft through the general proposals route, reject needs a reason. Until
 * one of those, nothing here has touched the paper - the draft lives in this
 * component's state and in ai_proposal, never in the paper's rows.
 *
 * Every state the handoff asks of a screen is drawn here: the add-on off,
 * no permission, offline, working, refused, empty (nothing drafted yet) and
 * the draft itself.
 */
type Phase =
  | { kind: 'idle' }
  | { kind: 'working' }
  | { kind: 'draft'; draft: PaperDraft }
  | { kind: 'done'; message: string };

const EASE = [0.22, 1, 0.36, 1] as const;

export function PaperDraftPanel({
  t,
  source,
  paper,
  bank,
  addonOn,
  capReached,
  canWrite,
  onCommitted,
}: {
  t: Strings;
  source: ExamsSource;
  paper: PaperDetail;
  bank: readonly BankItem[] | null;
  addonOn: boolean;
  capReached: boolean;
  canWrite: boolean;
  /** The paper changed under a confirm: read it again. */
  onCommitted: () => void;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [refusal, setRefusal] = useState<DraftRefusal | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonMissing, setReasonMissing] = useState(false);
  const [offline, setOffline] = useState(isOffline);
  const paperId = useRef(paper.id);

  useEffect(() => {
    const down = () => setOffline(true);
    const up = () => setOffline(false);
    window.addEventListener('offline', down);
    window.addEventListener('online', up);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', up);
    };
  }, []);

  // A draft belongs to one paper; moving to another starts clean.
  useEffect(() => {
    if (paperId.current === paper.id) return;
    paperId.current = paper.id;
    setPhase({ kind: 'idle' });
    setRefusal(null);
    setRejecting(false);
    setReason('');
  }, [paper.id]);

  const t2 = t.exams.draft;
  const locked = paper.items.filter((i) => i.locked);
  const { generate, confirmDraft, rejectDraft } = source;
  const connected = Boolean(generate && confirmDraft && rejectDraft);

  const fail = (error: unknown, op: DraftOp) => {
    const status = error instanceof ExamsError ? error.status : 0;
    const code = error instanceof ExamsWriteError ? error.code : '';
    setRefusal(draftRefusal(status, code, op));
  };

  const ask = async () => {
    if (!generate) return;
    if (offline) {
      setRefusal('offline');
      return;
    }
    setBusy(true);
    setRefusal(null);
    setRejecting(false);
    setPhase({ kind: 'working' });
    try {
      setPhase({ kind: 'draft', draft: await generate(paper.id) });
    } catch (error: unknown) {
      setPhase({ kind: 'idle' });
      fail(error, 'generate');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (draft: PaperDraft) => {
    if (!confirmDraft) return;
    if (offline) {
      setRefusal('offline');
      return;
    }
    setBusy(true);
    setRefusal(null);
    try {
      await confirmDraft(draft.proposalId);
      setPhase({ kind: 'done', message: t2.confirmed });
      onCommitted();
    } catch (error: unknown) {
      fail(error, 'confirm');
    } finally {
      setBusy(false);
    }
  };

  const reject = async (draft: PaperDraft) => {
    if (!rejectDraft) return;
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
      await rejectDraft(draft.proposalId, reason.trim());
      setPhase({ kind: 'done', message: t2.rejected });
      setRejecting(false);
      setReason('');
    } catch (error: unknown) {
      fail(error, 'reject');
    } finally {
      setBusy(false);
    }
  };

  // The add-on being off is a state of the school, not an error.
  const off = !addonOn || refusal === 'addonOff';
  // The school's month is spent (the flag in /me, S4-API-11): the same sentence as the gateway's refusal, no request made.
  const capped = !off && capReached;

  return (
    <Card surface="ink" className="flex flex-col gap-[var(--ais-space-base)]" data-part="ai-draft" data-state={capped ? 'cap-reached' : stateOf(off, canWrite, offline, phase, refusal)}>
      <SectionLabel onInk>{t.exams.aiTitle}</SectionLabel>

      {off ? (
        <div data-part="addon-off" className="flex flex-col gap-1">
          <strong className="text-body text-ink-foreground">{t2.addonOffTitle}</strong>
          <p className="m-0 text-body text-ink-foreground" role="status">
            {t2.refusals.addonOff}
          </p>
        </div>
      ) : capped ? (
        <p className="m-0 text-body text-ink-foreground" role="status" data-part="cap-reached">
          {t2.refusals.capReached}
        </p>
      ) : !connected ? null : (
        <>
          <p className="m-0 text-body text-ink-foreground">{t2.lead}</p>
          <Blueprint t={t} paper={paper} />

          {!canWrite ? (
            <p className="m-0 text-meta text-ink-muted" data-part="no-permission">
              {t2.noPermission}
            </p>
          ) : offline ? (
            <p className="m-0 text-meta text-ink-muted" data-part="offline">
              {t2.offline}
            </p>
          ) : null}

          {refusal ? (
            <p
              role="alert"
              className="m-0 rounded-inner border border-[var(--ais-color-border-on-ink)] px-3 py-2 text-body text-ink-foreground"
              data-part="draft-refusal"
              data-refusal={refusal}
            >
              {t2.refusals[refusal]}
            </p>
          ) : null}

          {phase.kind === 'working' ? (
            <div className="flex flex-col gap-2" data-part="draft-loading" role="status" aria-label={t2.working}>
              <Skeleton width="60%" height={14} />
              <Skeleton width="95%" height={12} />
              <Skeleton width="85%" height={12} />
              <Skeleton width="90%" height={12} />
              <p className="m-0 text-meta text-ink-muted">{t2.working}</p>
            </div>
          ) : null}

          {phase.kind === 'done' ? (
            <p className="m-0 text-body text-ink-foreground" role="status" data-part="draft-done">
              {phase.message}
            </p>
          ) : null}

          <AnimatePresence initial={false}>
            {phase.kind === 'draft' ? (
              <motion.div
                key={phase.draft.proposalId}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2, ease: EASE }}
                className="flex flex-col gap-[var(--ais-space-base)]"
                data-part="draft-review"
              >
                <DraftReview t={t} draft={phase.draft} bank={bank} locked={locked.length} />

                {rejecting ? (
                  <form
                    className="flex flex-col gap-2"
                    data-part="reject-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void reject(phase.draft);
                    }}
                  >
                    <label className="text-body font-semibold text-ink-foreground" htmlFor="draft-reject-reason">
                      {t2.rejectTitle}
                    </label>
                    <Textarea
                      id="draft-reject-reason"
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
                      <p role="alert" className="m-0 text-meta text-ink-foreground" data-part="reason-required">
                        {t2.reasonRequired}
                      </p>
                    ) : null}
                    <span className="flex flex-wrap gap-2">
                      <Button type="submit" variant="onInk" size="sm" disabled={busy} data-action="reject-send">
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
                  </form>
                ) : canWrite ? (
                  <span className="flex flex-wrap gap-2" data-part="decide">
                    <Button variant="onInk" size="sm" disabled={busy || offline} onClick={() => void confirm(phase.draft)} data-action="confirm-draft">
                      <Check aria-hidden="true" />
                      {t2.confirm}
                    </Button>
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRejecting(true)} data-action="reject-draft">
                      <X aria-hidden="true" />
                      {t2.reject}
                    </Button>
                  </span>
                ) : null}
              </motion.div>
            ) : null}
          </AnimatePresence>

          {canWrite && phase.kind !== 'working' && phase.kind !== 'draft' ? (
            <span>
              <Button variant="onInk" size="sm" disabled={busy || offline} onClick={() => void ask()} data-action="generate">
                <Sparkles aria-hidden="true" />
                {phase.kind === 'done' || refusal === 'stale' || refusal === 'expired' ? t2.requestAgain : t2.request}
              </Button>
            </span>
          ) : null}

          {/* A stale or expired draft is still there to turn down, with its reason. */}
          {phase.kind === 'draft' && canWrite && (refusal === 'stale' || refusal === 'expired') ? (
            <span>
              <Button variant="onInk" size="sm" disabled={busy || offline} onClick={() => void ask()} data-action="generate">
                <Sparkles aria-hidden="true" />
                {t2.requestAgain}
              </Button>
            </span>
          ) : null}
        </>
      )}
    </Card>
  );
}

function stateOf(
  off: boolean,
  canWrite: boolean,
  offline: boolean,
  phase: Phase,
  refusal: DraftRefusal | null,
): string {
  if (off) return 'addon-off';
  if (!canWrite) return 'no-permission';
  if (phase.kind === 'working') return 'loading';
  if (refusal) return 'error';
  if (offline) return 'offline';
  return phase.kind === 'idle' ? 'empty' : phase.kind;
}

/** The blueprint the model fills inside: marks, difficulty and chapters. The teacher's frame, read-only here. */
function Blueprint({ t, paper }: { t: Strings; paper: PaperDetail }) {
  const chapters = Object.entries(paper.chapterWeightage ?? {});
  return (
    <dl className="m-0 flex flex-col gap-1 text-meta text-ink-muted" data-part="draft-blueprint">
      <dd className="m-0">{t.exams.draft.frame(paper.totalMarks, paper.durationMinutes)}</dd>
      <dd className="m-0">{t.exams.draft.mix(paper.easyPct, paper.mediumPct, paper.hardPct)}</dd>
      <dd className="m-0">
        {t.exams.draft.chapters}:{' '}
        {chapters.length > 0 ? chapters.map(([name, pct]) => `${name} ${pct}%`).join(' · ') : t.exams.draft.noChapters}
      </dd>
    </dl>
  );
}

/** The draft, question by question, with where each came from and what the call cost. */
function DraftReview({
  t,
  draft,
  bank,
  locked,
}: {
  t: Strings;
  draft: PaperDraft;
  bank: readonly BankItem[] | null;
  locked: number;
}) {
  const t2 = t.exams.draft;
  const match = draft.blueprintMatch;
  return (
    <section className="flex flex-col gap-[var(--ais-space-tight)]" aria-label={t2.reviewTitle} data-part="draft-items">
      <h3 className="m-0 text-body font-bold text-ink-foreground">{t2.reviewTitle}</h3>
      <p className="m-0 text-meta text-ink-muted" data-part="draft-summary">
        {t2.summary(draft.fromBank, draft.generated)} · {t2.match(match.overallPct, match.chapterWorstGapPct)}
      </p>
      <p className="m-0 text-meta text-ink-muted" data-part="draft-usage">
        {t2.usage(draft.model, costLabel(draft.costUsd), draft.inputTokens, draft.outputTokens)}
      </p>
      {draft.retiredSkipped > 0 ? (
        <p className="m-0 text-meta text-ink-muted">{t2.skipped(draft.retiredSkipped)}</p>
      ) : null}
      {locked > 0 ? (
        <p className="m-0 flex items-center gap-1.5 text-meta text-ink-muted" data-part="draft-locked">
          <Lock aria-hidden="true" className="size-3.5" />
          {t2.lockedStay(locked)}
        </p>
      ) : null}

      <ol className="m-0 flex list-none flex-col gap-[var(--ais-space-tight)] p-0">
        {draft.items.map((item, index) => {
          const written = item.source === 'generated';
          const text = item.prompt ?? bank?.find((b) => b.id === item.bankItemId)?.prompt ?? t2.bankText;
          return (
            <li
              key={`${item.bankItemId ?? 'new'}-${index}`}
              className="flex flex-col gap-1 rounded-inner border border-[var(--ais-color-border-on-ink)] px-3 py-2"
              data-draft-item={index + 1}
              data-source={item.source}
            >
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="text-meta font-bold tabular-nums text-ink-foreground">{index + 1}.</span>
                <Badge tone={written ? 'pending' : 'paid'} data-part="source">
                  {written ? t2.aiWritten : t2.fromBank}
                </Badge>
                {item.chapter ? <Badge>{item.chapter}</Badge> : null}
                <Badge>{t.exams.difficulty[item.difficulty as 'easy' | 'medium' | 'hard'] ?? item.difficulty}</Badge>
                <span className="ml-auto text-meta tabular-nums text-ink-muted">{item.marks}</span>
              </span>
              <p className="m-0 text-body text-ink-foreground">{text}</p>
              {item.options && item.options.length > 0 ? (
                <ul className="m-0 list-disc pl-5 text-meta text-ink-muted">
                  {item.options.map((option) => (
                    <li key={option}>{option}</li>
                  ))}
                </ul>
              ) : null}
              {written && item.answerKey ? (
                <p className="m-0 text-meta text-ink-muted">
                  {t2.answerKey}: {item.answerKey}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>

      {draft.evidence.length > 0 ? (
        <details className="text-meta text-ink-muted" data-part="draft-evidence">
          <summary className="cursor-pointer">{t2.evidence}</summary>
          <ul className="m-0 mt-1 list-disc pl-5">
            {draft.evidence.map((e, index) => (
              <li key={`${e.signal}-${index}`}>{e.detail}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
