'use client';

/**
 * One doubt and its replies (S4-PUB-21), in a dialog: the question with its
 * maths drawn, every reply oldest first - the teacher's marked, the answer
 * picked out - and a reply box at the foot. The same view for a learner in
 * the player and for the creator in the studio; only the address differs.
 *
 * A reply carries a key made when it is first sent and kept until it lands,
 * so a retry after a dropped connection is the same reply, not a second.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleCheckBig, Flag, GraduationCap, Send } from 'lucide-react';
import { useRef, useState } from 'react';
import { postJson } from '../auth/client.ts';
import { fetchPage } from '../data/use-list.ts';
import { LessonText } from '../learning/lesson-text.tsx';
import { cn } from '../lib/cn.ts';
import { monogram } from '../market.ts';
import { Button } from '../ui/button.tsx';
import { Dialog } from '../ui/dialog.tsx';
import { Alert } from '../ui/form.tsx';
import { Textarea } from '../ui/input.tsx';
import { Spinner } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { MAX_DOUBT_BODY, REPORT_REASONS, type DoubtComment, type DoubtThread } from './model.ts';
import type { DoubtStrings } from './strings.ts';

const newKey = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function ThreadDialog({
  endpoint,
  s,
  asTeacher = false,
  canReport = false,
  onClose,
  onChanged,
}: {
  /** This site's address for the doubt: /api/learning/purchases/{p}/doubts/{id}, or /api/studio/doubts/{id}. */
  endpoint: string;
  s: DoubtStrings;
  asTeacher?: boolean;
  canReport?: boolean;
  onClose: () => void;
  /** After a write: the list behind the dialog refetches. */
  onChanged?: () => void;
}) {
  const qc = useQueryClient();
  const key = ['doubt-thread', endpoint];
  const q = useQuery<{ thread: DoubtThread }>({
    queryKey: key,
    queryFn: ({ signal }) => fetchPage<{ thread: DoubtThread }>(endpoint, new URLSearchParams(), signal),
    staleTime: 10_000,
  });
  const thread = q.data?.thread;
  const [text, setText] = useState('');
  const replyKey = useRef<string | null>(null);
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'busy'; what: string } | { kind: 'note'; tone: 'error' | 'success'; text: string }>({ kind: 'idle' });
  const closed = thread?.status === 'hidden';

  const landed = (t: DoubtThread) => {
    qc.setQueryData(key, { thread: t });
    onChanged?.();
  };
  const failure = (e: string) => (e === 'offline' ? s.offline : s.failed);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    replyKey.current ??= newKey();
    setState({ kind: 'busy', what: 'send' });
    const out = await postJson<{ thread: DoubtThread }>(`${endpoint}/comments`, { body, idempotencyKey: replyKey.current });
    if (!out.ok) return setState({ kind: 'note', tone: 'error', text: failure(out.error) });
    replyKey.current = null;
    setText('');
    setState({ kind: 'idle' });
    landed(out.data.thread);
  };

  const mark = async (commentId: string | null) => {
    setState({ kind: 'busy', what: commentId ?? 'unmark' });
    const out = await postJson<{ thread: DoubtThread }>(`${endpoint}/answer`, { commentId });
    if (!out.ok) return setState({ kind: 'note', tone: 'error', text: failure(out.error) });
    setState({ kind: 'idle' });
    landed(out.data.thread);
  };

  const report = async (reason: string, commentId?: string) => {
    setState({ kind: 'busy', what: `report-${commentId ?? 'doubt'}` });
    const out = await postJson(`${endpoint}/reports`, { reason, ...(commentId ? { commentId } : {}) });
    if (!out.ok && out.error !== ('reported' as string)) return setState({ kind: 'note', tone: 'error', text: failure(out.error) });
    setState({ kind: 'note', tone: 'success', text: out.ok ? s.reported : s.alreadyReported });
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={thread ? thread.title : <Skeleton className="h-6 w-64" />}
      description={
        thread ? (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span>{s.asked(thread.mine ? s.you : thread.authorName, s.when(thread.createdAt))}</span>
            {thread.courseTitle ? <span className="font-semibold text-foreground/80">· {thread.courseTitle}</span> : null}
            {thread.lessonTitle ? <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-bold text-secondary-foreground">{s.about(thread.lessonTitle)}</span> : null}
          </span>
        ) : undefined
      }
      closeLabel={s.close}
      className="sm:max-w-2xl"
      footer={
        thread && !closed ? (
          <div className="grid w-full gap-2">
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              maxLength={MAX_DOUBT_BODY}
              placeholder={s.replyPlaceholder}
              aria-label={s.reply}
              className="min-h-20 resize-y bg-card"
              data-field="reply"
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs tabular-nums text-muted-foreground">
                {text.length}/{MAX_DOUBT_BODY}
              </span>
              <Button onClick={() => void send()} disabled={!text.trim() || state.kind === 'busy'} data-action="send-reply">
                {state.kind === 'busy' && state.what === 'send' ? <Spinner className="[&_svg]:size-4" /> : <Send aria-hidden="true" />}
                {s.send}
              </Button>
            </div>
          </div>
        ) : undefined
      }
    >
      {!thread ? (
        q.isError ? (
          <Alert tone="error">{s.failed}</Alert>
        ) : (
          <div className="grid gap-3 py-2" aria-busy="true">
            <span className="sr-only">{s.loading}</span>
            <Skeleton className="h-4" width="95%" />
            <Skeleton className="h-4" width="80%" />
            <Skeleton className="mt-4 h-24 w-full rounded-[18px]" />
          </div>
        )
      ) : (
        <div className="grid gap-5 pb-2">
          {closed ? <Alert tone="offline">{thread.mine ? s.hiddenOwn : s.closedNote}</Alert> : null}
          <LessonText body={thread.body} images={{}} className="text-[15px] leading-relaxed" />
          {canReport && !thread.mine && !closed ? <ReportMenu s={s} busy={state.kind === 'busy'} onReport={(r) => void report(r)} /> : null}

          <section aria-label={s.reply} className="grid gap-3 border-t pt-4">
            <p className="text-sm font-bold">{s.comments(thread.comments.length)}</p>
            {thread.comments.length === 0 ? <p className="rounded-[16px] bg-muted px-4 py-3 text-sm text-muted-foreground">{asTeacher ? s.noRepliesTeacher : s.noReplies}</p> : null}
            {thread.comments.map((c) => (
              <Reply
                key={c.id}
                c={c}
                s={s}
                asTeacher={asTeacher}
                mayMark={thread.mayMarkAnswer && !closed}
                busy={state.kind === 'busy'}
                onMark={() => void mark(c.isAnswer ? null : c.id)}
                onReport={canReport && !c.mine ? (r) => void report(r, c.id) : undefined}
              />
            ))}
          </section>
          {state.kind === 'note' ? <Alert tone={state.tone}>{state.text}</Alert> : null}
        </div>
      )}
    </Dialog>
  );
}

function Reply({
  c,
  s,
  asTeacher,
  mayMark,
  busy,
  onMark,
  onReport,
}: {
  c: DoubtComment;
  s: DoubtStrings;
  asTeacher: boolean;
  mayMark: boolean;
  busy: boolean;
  onMark: () => void;
  onReport?: ((reason: string) => void) | undefined;
}) {
  const teacher = c.authorKind === 'creator';
  const me = c.mine || (asTeacher && teacher);
  return (
    <article
      data-comment={c.id}
      className={cn(
        'grid gap-2 rounded-[18px] border p-4',
        c.isAnswer ? 'border-primary/50 bg-secondary/60' : teacher ? 'border-primary/20 bg-accent/40' : 'bg-card',
      )}
    >
      <header className="flex flex-wrap items-center gap-2">
        <span
          className={cn('grid size-8 flex-none place-items-center rounded-full text-xs font-extrabold', teacher ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground')}
          aria-hidden="true"
        >
          {teacher ? <GraduationCap className="size-4" /> : monogram(c.authorName)}
        </span>
        <span className="text-sm font-bold">{me ? s.you : c.authorName}</span>
        {teacher ? <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground">{s.teacher}</span> : null}
        <span className="text-xs text-muted-foreground">{s.when(c.createdAt)}</span>
        {c.isAnswer ? (
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">
            <CheckCircle2 className="size-3.5" aria-hidden="true" /> {s.answerBadge}
          </span>
        ) : null}
      </header>
      <LessonText body={c.body} images={{}} className="text-[15px] leading-relaxed" />
      {mayMark || onReport ? (
        <div className="flex flex-wrap items-center gap-2">
          {mayMark ? (
            <Button size="sm" variant={c.isAnswer ? 'ghost' : 'outline'} onClick={onMark} disabled={busy} data-action="mark-answer">
              <CircleCheckBig aria-hidden="true" />
              {c.isAnswer ? s.unmarkAnswer : s.markAnswer}
            </Button>
          ) : null}
          {onReport ? <ReportMenu s={s} busy={busy} onReport={onReport} small /> : null}
        </div>
      ) : null}
    </article>
  );
}

function ReportMenu({ s, busy, onReport, small = false }: { s: DoubtStrings; busy: boolean; onReport: (reason: string) => void; small?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button size="sm" variant="ghost" className={cn('w-fit text-muted-foreground', small && 'ml-auto')} onClick={() => setOpen(true)} data-action="report">
        <Flag aria-hidden="true" />
        {s.report}
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={s.reportTitle}>
      {REPORT_REASONS.map((r) => (
        <button
          key={r}
          type="button"
          disabled={busy}
          onClick={() => {
            onReport(r);
            setOpen(false);
          }}
          className="rounded-full border px-2.5 py-1 text-xs font-semibold hover:border-destructive/40 hover:bg-destructive/5"
        >
          {s.reportReason[r]}
        </button>
      ))}
    </div>
  );
}
