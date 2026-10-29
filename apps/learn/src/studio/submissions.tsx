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
import { Input, Textarea } from '../ui/input.tsx';
import { Spinner, useOnline } from '../ui/motion.tsx';
import { Skeleton } from '../ui/skeleton.tsx';
import { getJson } from './client.ts';
import { submissionStrings } from './submission-strings.ts';
import { DataTable, type Column } from '../data/data-table.tsx';
import type { ListSpec } from '../data/list-state.ts';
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

export const INBOX_SPEC: ListSpec = {
  pageSizes: [10, 20, 50, 100],
  defaultPageSize: 20,
  defaultSort: null,
  sorts: { submittedAt: { asc: 'oldest', desc: 'newest' } },
  filters: ['states', 'source', 'from', 'to'],
  single: ['source', 'from', 'to'],
};

interface InboxPage {
  items: InboxItem[];
  total: number;
  page: number;
  pageSize: number;
  facets: { state: Record<'submitted' | 'needs_work' | 'passed', number>; source: Record<'school' | 'network', number> };
}

const shortDay = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'Asia/Kolkata' });
};

/**
 * The inbox as a table (S4-PUB-22): waiting work first unless sorted, filtered
 * by state, by where the learner came from and by the day it was handed in,
 * searched by assignment or learner, and paged by the server. A row opens the
 * work to review it.
 */
export function SubmissionsApp() {
  const t = submissionStrings();
  const open = (i: InboxItem) => window.location.assign(`/studio/submissions/${i.id}`);

  const columns: Column<InboxItem>[] = [
    {
      id: 'assignment',
      header: t.colAssignment,
      accessorFn: (i) => i.assignmentTitle,
      enableHiding: false,
      className: 'min-w-[220px]',
      cell: (c) => {
        const i = c.row.original;
        return (
          <span className="flex items-center gap-3">
            <span className="flex size-10 flex-none items-center justify-center rounded-[12px] bg-secondary text-secondary-foreground">
              <FileText className="size-[18px]" aria-hidden="true" />
            </span>
            <span className="grid min-w-0">
              <span className="truncate font-semibold">{i.assignmentTitle}</span>
              <span className="text-xs text-muted-foreground">
                {t.round(i.round)} · {t.files(i.fileCount)}
              </span>
            </span>
          </span>
        );
      },
    },
    { id: 'learner', header: t.colLearner, accessorFn: (i) => i.learner, cell: (c) => <span className="text-[15px]">{c.row.original.learner}</span> },
    {
      id: 'source',
      header: t.colSource,
      accessorFn: (i) => i.source,
      cell: (c) => (
        <Badge variant="outline" className="px-2 py-0.5 text-[12px] font-semibold">
          {c.row.original.source === 'network' ? t.network : t.school}
        </Badge>
      ),
    },
    {
      id: 'state',
      header: t.colState,
      accessorFn: (i) => i.state,
      cell: (c) => <Badge className={cn('px-2 py-0.5 text-[12px] font-bold', STATE_LOOK[c.row.original.state])}>{t.state[c.row.original.state]}</Badge>,
    },
    {
      id: 'submittedAt',
      header: t.colHandedIn,
      accessorFn: (i) => i.submittedAt,
      className: 'whitespace-nowrap',
      cell: (c) => <span className="tabular-nums text-muted-foreground">{shortDay(c.row.original.submittedAt)}</span>,
    },
    {
      id: 'reviewedAt',
      header: t.colReviewed,
      accessorFn: (i) => i.reviewedAt,
      hiddenByDefault: true,
      className: 'whitespace-nowrap',
      cell: (c) => <span className="tabular-nums text-muted-foreground">{c.row.original.reviewedAt ? shortDay(c.row.original.reviewedAt) : '–'}</span>,
    },
    {
      id: 'open',
      header: '',
      enableHiding: false,
      className: 'w-[1%] text-right',
      cell: (c) => (
        <Button asChild size="sm" variant={c.row.original.state === 'submitted' ? 'outline' : 'ghost'} onClick={(e) => e.stopPropagation()}>
          <a href={`/studio/submissions/${c.row.original.id}`}>{c.row.original.state === 'submitted' ? t.open : t.view}</a>
        </Button>
      ),
    },
  ];

  return (
    <div data-view="submissions">
      <header className="mb-6 sm:mb-8">
        <h1 className="text-balance text-[28px] font-extrabold leading-tight tracking-tight sm:text-[34px]">{t.title}</h1>
        <p className="mt-2 max-w-2xl text-pretty text-muted-foreground sm:text-[17px]">{t.body}</p>
      </header>
      <DataTable<InboxItem, InboxPage>
        id="studio-submissions"
        url="/api/studio/submissions"
        label={t.title}
        spec={INBOX_SPEC}
        columns={columns}
        rowId={(i) => i.id}
        onRow={open}
        searchPlaceholder={t.search}
        dates
        facets={[
          {
            name: 'states',
            title: t.colState,
            options: (['submitted', 'needs_work', 'passed'] as const).map((k) => ({ value: k, label: t.state[k] ?? k })),
            counts: (p) => p.facets.state,
          },
          {
            name: 'source',
            title: t.colSource,
            options: [
              { value: 'school', label: t.school },
              { value: 'network', label: t.network },
            ],
            counts: (p) => p.facets.source,
          },
        ]}
        above={(p) => <InboxTiles t={t} page={p} />}
        empty={{ title: t.emptyTitle, body: t.emptyWaiting }}
        signInHref="/sign-in?as=teacher&next=%2Fstudio%2Fsubmissions"
        card={(i) => (
          <div className="grid gap-1.5">
            <div className="flex items-start justify-between gap-3">
              <p className="font-semibold leading-snug">{i.assignmentTitle}</p>
              <Badge className={cn('px-2 py-0 text-[12px] font-bold', STATE_LOOK[i.state])}>{t.state[i.state]}</Badge>
            </div>
            <p className="text-[13px] text-muted-foreground">
              {i.learner} · {i.source === 'network' ? t.network : t.school} · {t.round(i.round)}
            </p>
            <p className="text-[13px] text-muted-foreground">{i.reviewedAt ? t.reviewedAt(i.reviewedAt) : t.handedIn(i.submittedAt)}</p>
          </div>
        )}
      />
    </div>
  );
}

function InboxTiles({ t, page }: { t: ReturnType<typeof submissionStrings>; page: InboxPage | undefined }) {
  const tiles: [LucideIcon, string, number | null, string][] = [
    [Inbox, t.state['submitted'] ?? '', page ? page.facets.state.submitted : null, 'bg-highlight text-highlight-foreground'],
    [RotateCcw, t.state['needs_work'] ?? '', page ? page.facets.state.needs_work : null, 'bg-cta/20 text-foreground'],
    [Check, t.state['passed'] ?? '', page ? page.facets.state.passed : null, 'bg-secondary text-secondary-foreground'],
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-3" data-part="tiles">
      {tiles.map(([Icon, label, n, tone]) => (
        <div key={label} className="flex items-center gap-4 rounded-card border bg-card p-5 shadow-soft">
          <span className={cn('grid size-12 flex-none place-items-center rounded-[16px] [&_svg]:size-6', tone)} aria-hidden="true">
            <Icon />
          </span>
          <div>
            <p className="text-sm font-semibold text-muted-foreground">{label}</p>
            <p className="text-2xl font-extrabold tabular-nums tracking-tight">{n === null ? '–' : n.toLocaleString('en-IN')}</p>
          </div>
        </div>
      ))}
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
                <Textarea
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  placeholder={t.feedbackPlaceholder}
                  rows={5}
                  maxLength={5000}
                  className={cn('resize-y', tried && needsWords && 'border-destructive')}
                />
                {tried && needsWords ? <span className="text-[13px] font-semibold text-destructive">{t.feedbackRequired}</span> : null}
              </label>
              <label className="grid max-w-[160px] gap-1.5">
                <span className="text-sm font-bold">{t.score}</span>
                <Input type="number" inputMode="numeric" min={0} max={100} value={score} onChange={(e) => setScore(e.target.value)} />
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
