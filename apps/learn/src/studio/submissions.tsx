'use client';

/**
 * The studio's Submissions (S4-PUB-16): the inbox of handed-in work - their
 * school's learners and the network's, waiting first - and one piece of work
 * with its brief, words and files, reviewed as passed or needs work. A
 * network learner is their order's reference, nothing more (C6).
 */
import { ArrowLeft, Check, Download, FileText, Inbox, RotateCcw, Send, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { postJson } from '../auth/client.ts';
import type { InboxItem, SubmissionDetail } from '../learning/assignment-model.ts';
import { LessonText } from '../learning/lesson-text.tsx';
import { cn } from '../lib/cn.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Alert } from '../ui/form.tsx';
import { Spinner, useOnline } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { getJson } from './client.ts';
import { submissionStrings } from './submission-strings.ts';
import { studioStrings } from './strings.ts';
import type { StudioStateKind } from './views.tsx';
import { StudioState } from './views.tsx';

const STATE_LOOK: Record<string, string> = {
  submitted: 'border-transparent bg-highlight text-highlight-foreground',
  needs_work: 'border-cta/60 bg-cta/15 text-foreground',
  passed: 'border-transparent bg-primary text-primary-foreground',
};

function stateOf(error: string, online: boolean): StudioStateKind {
  if (!online || error === 'offline') return 'offline';
  if (error === 'forbidden') return 'learner';
  if (error === 'busy') return 'busy';
  return 'error';
}

const expired = () => window.location.assign(`/sign-in?as=teacher&reason=expired&next=${encodeURIComponent(location.pathname)}`);

// ------------------------------------------------------------------- inbox

export function SubmissionsApp() {
  const t = submissionStrings();
  const studio = studioStrings('en');
  const online = useOnline();
  const [tab, setTab] = useState<'waiting' | 'reviewed'>('waiting');
  const [load, setLoad] = useState<{ kind: 'loading' } | { kind: 'ok'; items: InboxItem[] } | { kind: 'state'; state: StudioStateKind }>({ kind: 'loading' });

  const fetchItems = useCallback(async (state: 'waiting' | 'reviewed') => {
    setLoad({ kind: 'loading' });
    const r = await getJson<{ items: InboxItem[] }>(`/api/studio/submissions?state=${state}`);
    if (r.ok) return setLoad({ kind: 'ok', items: r.data.items });
    if (r.error === 'expired') return expired();
    setLoad({ kind: 'state', state: stateOf(r.error, navigator.onLine) });
  }, []);

  useEffect(() => {
    void fetchItems(tab);
  }, [fetchItems, tab]);

  return (
    <div data-view="submissions">
      <header className="mb-6 sm:mb-8">
        <h1 className="text-balance text-[28px] font-extrabold leading-tight tracking-tight sm:text-[34px]">{t.title}</h1>
        <p className="mt-2 max-w-2xl text-pretty text-muted-foreground sm:text-[17px]">{t.body}</p>
      </header>
      <div role="tablist" aria-label={t.title} className="mb-5 flex gap-2">
        {(['waiting', 'reviewed'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            data-tab={k}
            onClick={() => setTab(k)}
            className={cn(
              'inline-flex h-10 items-center rounded-button border px-4 text-sm font-semibold',
              tab === k ? 'border-ink bg-ink text-white' : 'border-border bg-card text-muted-foreground hover:border-primary/40',
            )}
          >
            {k === 'waiting' ? t.waiting : t.reviewed}
          </button>
        ))}
      </div>
      {load.kind === 'loading' ? (
        <div aria-busy="true" data-state="loading" className="grid gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[92px] w-full rounded-card" />
          ))}
        </div>
      ) : load.kind === 'state' ? (
        <StudioState s={studio} kind={!online ? 'offline' : load.state} onRetry={() => void fetchItems(tab)} />
      ) : load.items.length === 0 ? (
        <div data-state="empty" className="flex flex-col items-center rounded-card border border-dashed bg-muted/50 px-6 py-12 text-center">
          <span className="mb-4 flex size-14 items-center justify-center rounded-[18px] bg-secondary text-secondary-foreground">
            <Inbox className="size-7" aria-hidden="true" />
          </span>
          <p className="max-w-sm text-pretty text-muted-foreground">{tab === 'waiting' ? t.emptyWaiting : t.emptyReviewed}</p>
        </div>
      ) : (
        <ul className="grid gap-3">
          {load.items.map((i) => (
            <li key={i.id} data-submission={i.id}>
              <a
                href={`/studio/submissions/${i.id}`}
                className="flex flex-wrap items-center gap-4 rounded-card border bg-card p-4 shadow-soft transition-colors hover:border-primary/40 sm:flex-nowrap sm:p-5"
              >
                <span className="flex size-11 flex-none items-center justify-center rounded-[14px] bg-secondary text-secondary-foreground">
                  <FileText className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-bold">
                    <span className="truncate">{i.assignmentTitle}</span>
                    <Badge className={cn('px-2 py-0 text-[12px] font-bold', STATE_LOOK[i.state])}>{t.state[i.state]}</Badge>
                  </p>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">
                    {i.learner} · {i.source === 'network' ? t.network : t.school} · {t.round(i.round)} · {t.files(i.fileCount)}
                  </p>
                  <p className="text-[13px] text-muted-foreground">{i.reviewedAt ? t.reviewedAt(i.reviewedAt) : t.handedIn(i.submittedAt)}</p>
                </div>
                <span className="text-sm font-bold text-primary">{t.open} →</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------- one review

type Sending = { kind: 'idle' } | { kind: 'sending' } | { kind: 'failed'; message: string };

export function SubmissionApp({ id }: { id: string }) {
  const t = submissionStrings();
  const studio = studioStrings('en');
  const online = useOnline();
  const [load, setLoad] = useState<{ kind: 'loading' } | { kind: 'ok'; s: SubmissionDetail } | { kind: 'state'; state: StudioStateKind | 'notFound' }>({ kind: 'loading' });
  const [decision, setDecision] = useState<'passed' | 'needs_work' | null>(null);
  const [feedback, setFeedback] = useState('');
  const [score, setScore] = useState('');
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState<Sending>({ kind: 'idle' });

  const fetchOne = useCallback(async () => {
    setLoad({ kind: 'loading' });
    const r = await getJson<{ submission: SubmissionDetail }>(`/api/studio/submissions/${id}`);
    if (r.ok) return setLoad({ kind: 'ok', s: r.data.submission });
    if (r.error === 'expired') return expired();
    setLoad({ kind: 'state', state: r.error === 'missing' ? 'notFound' : stateOf(r.error, navigator.onLine) });
  }, [id]);

  useEffect(() => {
    void fetchOne();
  }, [fetchOne]);

  if (load.kind === 'loading') {
    return (
      <div aria-busy="true" data-state="loading" className="grid gap-4">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-9" width="50%" />
        <Skeleton className="h-[200px] w-full rounded-card" />
        <Skeleton className="h-[220px] w-full rounded-card" />
      </div>
    );
  }
  if (load.kind === 'state') {
    return load.state === 'notFound' ? (
      <p data-state="notFound" className="rounded-card border border-dashed bg-muted/60 px-6 py-12 text-center font-bold">
        {t.notFound}
      </p>
    ) : (
      <StudioState s={studio} kind={!online ? 'offline' : load.state} onRetry={() => void fetchOne()} />
    );
  }

  const s = load.s;
  const waiting = s.state === 'submitted';
  const needsWords = decision === 'needs_work' && !feedback.trim();
  const send = async () => {
    setTried(true);
    if (!decision || needsWords) return;
    setSending({ kind: 'sending' });
    const n = Number(score);
    const r = await postJson<{ submission: SubmissionDetail }>(`/api/studio/submissions/${id}/review`, {
      decision,
      feedback: feedback.trim(),
      ...(score.trim() && Number.isInteger(n) && n >= 0 && n <= 100 ? { scorePct: n } : {}),
    });
    if (!r.ok) {
      if (r.error === 'expired') return expired();
      return setSending({ kind: 'failed', message: (r.error as string) === 'already' ? t.already : t.failed });
    }
    setSending({ kind: 'idle' });
    setLoad({ kind: 'ok', s: r.data.submission });
  };

  return (
    <div data-view="submission">
      <a href="/studio/submissions" className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t.back}
      </a>
      <header className="mb-6 mt-4">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-muted-foreground">
          {s.learner} · {s.source === 'network' ? t.network : t.school} · {t.round(s.round)}
          <Badge className={cn('px-2 py-0 text-[12px] font-bold', STATE_LOOK[s.state])}>{t.state[s.state]}</Badge>
        </p>
        <h1 className="mt-1 text-balance text-[26px] font-extrabold leading-tight tracking-tight sm:text-[32px]">{s.assignmentTitle}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t.handedIn(s.submittedAt)}</p>
      </header>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] xl:items-start">
        <div className="grid min-w-0 gap-5">
          <Card title={t.work} Icon={FileText}>
            {s.body ? <p className="whitespace-pre-line text-pretty text-[16px] leading-relaxed">{s.body}</p> : <p className="text-muted-foreground">{t.noWords}</p>}
            {s.files.length ? (
              <ul className="mt-4 grid gap-2">
                {s.files.map((f) => (
                  <li key={f.id} className="flex items-center gap-3 rounded-[14px] border px-3 py-2.5">
                    <FileText className="size-5 flex-none text-primary" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate font-semibold">{f.name}</span>
                    <span className="text-[13px] text-muted-foreground">{Math.max(1, Math.round(f.size / 1024))} KB</span>
                    <Button asChild size="sm" variant="outline">
                      <a href={f.url} download={f.name}>
                        <Download aria-hidden="true" />
                        {t.download}
                      </a>
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
          <Card title={t.brief} Icon={FileText} muted>
            <LessonText body={s.brief} images={{}} className="text-[15px]" />
          </Card>
        </div>

        <Card title={t.review} Icon={waiting ? Send : s.state === 'passed' ? Check : RotateCcw}>
          {waiting ? (
            <div className="grid gap-4" data-part="review-form">
              <div role="radiogroup" aria-label={t.review} className="grid gap-2 sm:grid-cols-2">
                {(['passed', 'needs_work'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={decision === d}
                    data-decision={d}
                    onClick={() => setDecision(d)}
                    className={cn(
                      'rounded-[16px] border-2 px-4 py-3 text-left',
                      decision === d ? (d === 'passed' ? 'border-primary bg-secondary' : 'border-cta bg-cta/15') : 'border-border bg-card hover:border-primary/40',
                    )}
                  >
                    <span className="block font-bold">{d === 'passed' ? t.passed : t.needsWork}</span>
                    <span className="block text-[13px] text-muted-foreground">{d === 'passed' ? t.passedHint : t.needsWorkHint}</span>
                  </button>
                ))}
              </div>
              <label className="grid gap-1.5">
                <span className="text-sm font-bold">{t.feedback}</span>
                <textarea
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  placeholder={t.feedbackPlaceholder}
                  rows={5}
                  maxLength={5000}
                  className={cn('resize-y rounded-[14px] border bg-card px-3.5 py-2.5 text-[15px] outline-none focus:border-primary', tried && needsWords && 'border-destructive')}
                />
                {tried && needsWords ? <span className="text-[13px] font-semibold text-destructive">{t.feedbackRequired}</span> : null}
              </label>
              <label className="grid max-w-[160px] gap-1.5">
                <span className="text-sm font-bold">{t.score}</span>
                <input type="number" min={0} max={100} value={score} onChange={(e) => setScore(e.target.value)} className="h-11 rounded-[14px] border bg-card px-3.5 text-[15px]" />
              </label>
              {sending.kind === 'failed' ? <Alert tone="error">{sending.message}</Alert> : null}
              <Button onClick={() => void send()} disabled={!decision || sending.kind === 'sending'}>
                {sending.kind === 'sending' ? <Spinner className="[&_svg]:size-4" /> : <Send aria-hidden="true" />}
                {sending.kind === 'sending' ? t.sending : t.send}
              </Button>
            </div>
          ) : (
            <div data-part="reviewed" className="grid gap-2">
              <p className="font-bold">
                {t.state[s.state]}
                {s.reviewedBy ? <span className="font-normal text-muted-foreground"> {t.by(s.reviewedBy)}</span> : null}
              </p>
              {s.scorePct !== null ? <p className="font-semibold text-primary">{t.scored(s.scorePct)}</p> : null}
              {s.feedback ? <p className="whitespace-pre-line rounded-[14px] bg-muted px-4 py-3 text-[15px] leading-relaxed">{s.feedback}</p> : null}
              {s.reviewedAt ? <p className="text-[13px] text-muted-foreground">{t.reviewedAt(s.reviewedAt)}</p> : null}
            </div>
          )}
        </Card>
      </div>
      {!online ? (
        <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-destructive" data-state="offline">
          <TriangleAlert className="size-4" aria-hidden="true" />
          {studio.offlineTitle}
        </p>
      ) : null}
    </div>
  );
}

function Card({ title, Icon, muted, children }: { title: string; Icon: LucideIcon; muted?: boolean; children: React.ReactNode }) {
  return (
    <section className={cn('min-w-0 rounded-card border p-5 shadow-soft sm:p-6', muted ? 'bg-muted/40' : 'bg-card')}>
      <h2 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-[0.1em] text-muted-foreground">
        <Icon className="size-4" aria-hidden="true" />
        {title}
      </h2>
      {children}
    </section>
  );
}
