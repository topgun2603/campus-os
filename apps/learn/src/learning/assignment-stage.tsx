'use client';

/**
 * An assignment in the course player (S4-PUB-16): the brief, where this
 * learner is, a form to hand in words and files, and every round with the
 * teacher's feedback. Before review a hand-in replaces the round; after
 * "needs work" it is the next round; after "passed" the lesson is done.
 */
import { CircleCheck, Clock3, FileText, Paperclip, RotateCcw, Send, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { csrfToken } from '../auth/client.ts';
import { cn } from '../lib/cn.ts';
import { sendForm } from '../studio/upload.ts';
import { Button } from '../ui/button.tsx';
import { Spinner } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import type { LearnerAssignment } from './assignment-model.ts';
import { HANDED_IN_ACCEPT, handedInType, MAX_HANDED_IN_BYTES, MAX_HANDED_IN_FILES, readLearnerAssignment } from './assignment-model.ts';
import type { LoadError } from './client.ts';
import { getJson } from './client.ts';
import { LessonText } from './lesson-text.tsx';
import type { LearnStrings } from './strings.ts';

type Load = { state: 'loading' } | { state: 'ready'; a: LearnerAssignment } | { state: 'empty' } | { state: 'failed'; error: LoadError };
type Sending = { kind: 'idle' } | { kind: 'sending'; pct: number } | { kind: 'problem'; message: string };

const newKey = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `h${Date.now()}${Math.random().toString(36).slice(2)}`;

const stateLook: Record<string, string> = {
  not_started: 'border-border bg-card',
  submitted: 'border-highlight bg-highlight/40',
  needs_work: 'border-cta/60 bg-cta/15',
  passed: 'border-primary/30 bg-secondary',
};

export function AssignmentStage({
  s,
  purchaseId,
  lessonId,
  onPassed,
  Failure,
}: {
  s: LearnStrings;
  purchaseId: string;
  lessonId: string;
  onPassed: () => void;
  Failure: (props: { error: LoadError; onRetry: () => void }) => React.ReactNode;
}) {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [words, setWords] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState<Sending>({ kind: 'idle' });
  const key = useRef(newKey());
  const picker = useRef<HTMLInputElement>(null);
  // The parent hands a new function each render; the fetch must not follow it.
  const passed = useRef(onPassed);
  passed.current = onPassed;

  const fetchIt = useCallback(() => {
    setLoad({ state: 'loading' });
    void getJson<LearnerAssignment>(`/api/learning/purchases/${purchaseId}/lessons/${lessonId}/assignment`).then((r) => {
      if (r.ok) {
        setLoad({ state: 'ready', a: readLearnerAssignment(r.data) });
        if (r.data.state === 'passed') passed.current();
      } else setLoad(r.error === 'notFound' ? { state: 'empty' } : { state: 'failed', error: r.error });
    });
  }, [purchaseId, lessonId]);

  useEffect(() => fetchIt(), [fetchIt]);

  const add = (picked: FileList | null) => {
    if (!picked) return;
    const next = [...files];
    for (const f of Array.from(picked)) {
      if (!handedInType(f)) return setSending({ kind: 'problem', message: s.assignmentFileType });
      if (f.size === 0 || f.size > MAX_HANDED_IN_BYTES) return setSending({ kind: 'problem', message: s.assignmentFileSize });
      next.push(f);
    }
    if (next.length > MAX_HANDED_IN_FILES) return setSending({ kind: 'problem', message: s.assignmentTooMany });
    setSending({ kind: 'idle' });
    setFiles(next);
  };

  const handIn = async () => {
    if (!words.trim() && files.length === 0) return setSending({ kind: 'problem', message: s.assignmentEmptyHandIn });
    const token = await csrfToken();
    if (!token) return setSending({ kind: 'problem', message: s.assignmentOffline });
    const form = new FormData();
    if (words.trim()) form.append('body', words.trim());
    form.append('idempotencyKey', key.current);
    for (const f of files) form.append('files', f, f.name);
    setSending({ kind: 'sending', pct: 0 });
    const end = await sendForm(`/api/learning/purchases/${purchaseId}/lessons/${lessonId}/assignment/submissions`, form, token, (pct) =>
      setSending({ kind: 'sending', pct }),
    ).done;
    if (end.end === 'offline') return setSending({ kind: 'problem', message: s.assignmentOffline });
    if (end.end !== 'sent') return setSending({ kind: 'problem', message: s.assignmentFailed });
    key.current = newKey();
    setWords('');
    setFiles([]);
    setSending({ kind: 'idle' });
    setLoad({ state: 'ready', a: readLearnerAssignment(end.body) });
  };

  if (load.state === 'failed') return <>{Failure({ error: load.error, onRetry: fetchIt })}</>;
  const a = load.state === 'ready' ? load.a : null;
  const canHandIn = a ? a.state !== 'passed' : false;
  const busy = sending.kind === 'sending';
  return (
    <div data-state={load.state === 'ready' ? `assignment-${a?.state}` : load.state} className="bg-muted/40 px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto grid max-w-[760px] gap-5">
        {load.state === 'loading' ? (
          <div aria-busy="true" className="grid gap-4">
            <span className="sr-only">{s.playerLoading}</span>
            <Skeleton className="h-[200px] w-full rounded-card" />
            <Skeleton className="h-[220px] w-full rounded-card" />
          </div>
        ) : !a ? (
          <p className="rounded-card border bg-card px-6 py-12 text-center text-muted-foreground" data-state="empty">
            {s.assignmentEmpty}
          </p>
        ) : (
          <>
            <article className="rounded-card border bg-card px-5 py-7 shadow-soft sm:px-8">
              <LessonText body={a.brief} images={a.images} />
              {a.suggestedDays ? (
                <p className="mt-5 flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                  <Clock3 className="size-4" aria-hidden="true" />
                  {s.assignmentSuggested(a.suggestedDays)}
                </p>
              ) : null}
            </article>

            <p className={cn('flex items-center gap-2 rounded-card border-2 px-5 py-3.5 font-bold', stateLook[a.state])} data-part="state">
              {a.state === 'passed' ? <CircleCheck className="size-5 text-primary" aria-hidden="true" /> : a.state === 'needs_work' ? <RotateCcw className="size-5" aria-hidden="true" /> : null}
              {a.state === 'passed' ? s.assignmentPassed : s.assignmentState[a.state]}
            </p>

            {canHandIn ? (
              <section aria-labelledby="hand-in-h" className="rounded-card border bg-card p-5 shadow-soft sm:p-6" data-part="hand-in">
                <h2 id="hand-in-h" className="text-lg font-extrabold tracking-tight">
                  {a.state === 'submitted' ? s.assignmentReplace : s.assignmentYourWork}
                </h2>
                {a.state === 'submitted' ? <p className="mt-1 text-[13px] text-muted-foreground">{s.assignmentWaitingNote}</p> : null}
                {a.acceptsText ? (
                  <textarea
                    value={words}
                    onChange={(e) => setWords(e.target.value)}
                    placeholder={s.assignmentWordsPlaceholder}
                    rows={6}
                    maxLength={20000}
                    disabled={busy}
                    aria-label={s.assignmentYourWork}
                    className="mt-4 w-full resize-y rounded-[16px] border-2 bg-card px-4 py-3 text-[15px] leading-relaxed outline-none focus:border-primary"
                  />
                ) : null}
                {a.acceptsFiles ? (
                  <div className="mt-4">
                    {files.length ? (
                      <ul className="mb-3 grid gap-2">
                        {files.map((f, i) => (
                          <li key={`${f.name}-${i}`} className="flex items-center gap-3 rounded-[14px] border px-3 py-2">
                            <FileText className="size-4 flex-none text-primary" aria-hidden="true" />
                            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{f.name}</span>
                            <button
                              type="button"
                              aria-label={s.assignmentRemoveFile}
                              disabled={busy}
                              onClick={() => setFiles(files.filter((_, n) => n !== i))}
                              className="rounded-full p-1 text-foreground/60 hover:bg-accent"
                            >
                              <X className="size-4" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <Button type="button" variant="outline" size="sm" disabled={busy || files.length >= MAX_HANDED_IN_FILES} onClick={() => picker.current?.click()}>
                      <Paperclip aria-hidden="true" />
                      {s.assignmentAddFiles}
                    </Button>
                    <p className="mt-1.5 text-[12px] text-muted-foreground">{s.assignmentFilesHint}</p>
                    <input
                      ref={picker}
                      type="file"
                      multiple
                      accept={HANDED_IN_ACCEPT}
                      className="sr-only"
                      tabIndex={-1}
                      aria-label={s.assignmentAddFiles}
                      onChange={(e) => {
                        add(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </div>
                ) : null}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                  <p role="status" className={cn('text-sm', sending.kind === 'problem' ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
                    {sending.kind === 'problem' ? sending.message : sending.kind === 'sending' ? s.assignmentSending(sending.pct) : ''}
                  </p>
                  <Button onClick={() => void handIn()} disabled={busy}>
                    {busy ? <Spinner className="[&_svg]:size-4" /> : <Send aria-hidden="true" />}
                    {a.state === 'needs_work' ? s.assignmentHandInAgain : s.assignmentHandIn}
                  </Button>
                </div>
              </section>
            ) : null}

            {a.rounds.length ? (
              <section aria-labelledby="rounds-h" className="grid gap-3" data-part="rounds">
                <h2 id="rounds-h" className="text-sm font-bold uppercase tracking-[0.1em] text-muted-foreground">
                  {s.assignmentHistory}
                </h2>
                {a.rounds.map((r) => (
                  <article key={r.id} data-round={r.round} className={cn('rounded-card border-2 bg-card p-5', stateLook[r.state])}>
                    <p className="flex flex-wrap items-center justify-between gap-2 font-bold">
                      {s.assignmentRound(r.round)}
                      <span className="text-sm">{s.assignmentState[r.state]}</span>
                    </p>
                    {r.body ? <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed">{r.body}</p> : null}
                    {r.files.length ? (
                      <ul className="mt-2 flex flex-wrap gap-2">
                        {r.files.map((f) => (
                          <li key={f.id}>
                            <a href={f.url} download={f.name} className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-[13px] font-semibold hover:border-primary/40">
                              <FileText className="size-3.5" aria-hidden="true" />
                              {f.name}
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {r.feedback || r.scorePct !== null ? (
                      <div className="mt-3 rounded-[14px] bg-card px-4 py-3">
                        <p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">{s.assignmentFeedback}</p>
                        {r.scorePct !== null ? <p className="mt-1 font-bold text-primary">{s.assignmentScore(r.scorePct)}</p> : null}
                        {r.feedback ? <p className="mt-1 whitespace-pre-line text-[15px] leading-relaxed">{r.feedback}</p> : null}
                      </div>
                    ) : null}
                  </article>
                ))}
              </section>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
