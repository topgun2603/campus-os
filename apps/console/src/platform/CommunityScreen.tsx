import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EyeOff, Flag, MessageSquareReply, Star } from 'lucide-react';
import { DataTable, Screen, Skeleton, type Column, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  StatCard,
  StatRow,
  Textarea,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { CommunityModerationStrings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { cn } from '../lib/cn.js';
import { CommunityError, REASON_MIN } from './community.source.js';
import type {
  CommunitySource,
  DoubtReport,
  DoubtReportPage,
  PlatformReview,
  ReportStatus,
  ReviewPage,
  ReviewSort,
  ReviewStatus,
} from './community.source.js';

/**
 * Reviews and doubts, moderated by the platform (S4-WEB-23).
 *
 * Two lists, both the server's to page, filter and order: the reports learners
 * raise on a doubt or a reply, each dismissed or acted on by hiding what was
 * reported; and every review, hidden with a reason or shown again. Every
 * decision asks for a reason, because the creator and the audit trail both
 * read it. A 404 or 409 is a row someone else decided first: the list is
 * refreshed rather than the decision retried.
 */
export interface CommunityScreenProps {
  source: CommunitySource;
}

type Section = 'reports' | 'reviews';
const SECTIONS: readonly Section[] = ['reports', 'reviews'];
const PAGE_SIZES = [10, 20, 50] as const;

type Decision =
  | { kind: 'dismiss' | 'hideDoubt' | 'hideReply'; report: DoubtReport }
  | { kind: 'hideReview'; review: PlatformReview };

type Outcome = 'dismissed' | 'hidden' | 'shown' | 'stale';

/** A day as people write it here: 24 Oct 2026. */
const day = (iso: string): string => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

/** Words typed into a search, sent once the typing stops. */
function useSettled(value: string, ms = 300): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

const failureOf = (error: unknown): number => (error instanceof CommunityError ? error.status : 0);

export function CommunityScreen({ source }: CommunityScreenProps) {
  const t = useStrings().community;
  const { user } = useTenant();
  const [section, setSection] = useState<Section>('reports');
  const [message, setMessage] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [refused, setRefused] = useState(false);
  const refuse = useCallback(() => setRefused(true), []);
  // Bumped after a decision, so the lists and the headline numbers read again.
  const [round, setRound] = useState(0);

  const finish = (outcome: Outcome) => {
    setDecision(null);
    setMessage(outcome === 'stale' ? t.stale : t.done[outcome]);
    setRound((n) => n + 1);
  };

  const showReview = async (review: PlatformReview) => {
    if (isOffline()) return setMessage(t.offlineAction);
    try {
      await source.showReview(review.id);
      finish('shown');
    } catch (error) {
      const status = failureOf(error);
      if (status === 404 || status === 409) finish('stale');
      else setMessage(status === 0 ? t.offlineAction : t.decideFailed);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="community-moderation">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{t.title}</h1>
        <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{t.lead}</p>
      </header>

      {refused ? null : <Headline source={source} t={t} round={round} onRefused={refuse} />}

      <div role="tablist" aria-label={t.sectionLabel} className="flex flex-wrap gap-2">
        {SECTIONS.map((x) => (
          <Button
            key={x}
            role="tab"
            aria-selected={section === x}
            variant={section === x ? 'default' : 'secondary'}
            size="sm"
            data-section={x}
            onClick={() => {
              setMessage(null);
              setSection(x);
            }}
          >
            {x === 'reports' ? <Flag className="size-4" aria-hidden="true" /> : <Star className="size-4" aria-hidden="true" />}
            {t.sections[x]}
          </Button>
        ))}
      </div>

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="community-message">
          {message}
        </p>
      ) : null}

      {section === 'reports' ? (
        <ReportsList
          key="reports"
          source={source}
          t={t}
          round={round}
          roles={user.roles}
          onDecide={(kind, report) => {
            setMessage(null);
            setDecision({ kind, report });
          }}
        />
      ) : (
        <ReviewsList
          key="reviews"
          source={source}
          t={t}
          round={round}
          roles={user.roles}
          onHide={(review) => {
            setMessage(null);
            setDecision({ kind: 'hideReview', review });
          }}
          onShow={(review) => void showReview(review)}
        />
      )}

      <ReasonDialog decision={decision} source={source} t={t} onCancel={() => setDecision(null)} onDone={finish} />
    </div>
  );
}

/** The four headline numbers, each its own read; one that fails reads "Unavailable". */
function Headline({ source, t, round, onRefused }: { source: CommunitySource; t: CommunityModerationStrings; round: number; onRefused: () => void }) {
  const [n, setN] = useState<{ open?: number; visible?: number; hidden?: number; waiting?: number }>({});
  useEffect(() => {
    let alive = true;
    const one = { page: 1, pageSize: 1 };
    const total = <T extends { total: number }>(p: Promise<T>) =>
      p.then(
        (x) => x.total,
        (error: unknown) => {
          if (failureOf(error) === 403 && alive) onRefused();
          return undefined;
        },
      );
    void Promise.all([
      total(source.reports({ ...one, status: 'open' })),
      total(source.reviews({ ...one, status: 'visible', stars: [], sort: 'newest' })),
      total(source.reviews({ ...one, status: 'hidden', stars: [], sort: 'newest' })),
      total(source.reviews({ ...one, status: 'visible', stars: [], replied: false, sort: 'newest' })),
    ]).then(([open, visible, hidden, waiting]) => {
      if (!alive) return;
      const next: typeof n = {};
      if (open !== undefined) next.open = open;
      if (visible !== undefined) next.visible = visible;
      if (hidden !== undefined) next.hidden = hidden;
      if (waiting !== undefined) next.waiting = waiting;
      setN(next);
    });
    return () => {
      alive = false;
    };
  }, [source, round, onRefused]);
  const count = (x: number | undefined) => (x === undefined ? null : String(x));
  return (
    <StatRow>
      <StatCard label={t.stats.open} value={count(n.open)} icon={<Flag />} tint="rose" />
      <StatCard label={t.stats.visible} value={count(n.visible)} icon={<Star />} tint="amber" />
      <StatCard label={t.stats.waiting} value={count(n.waiting)} icon={<MessageSquareReply />} tint="blue" />
      <StatCard label={t.stats.hidden} value={count(n.hidden)} icon={<EyeOff />} tint="purple" />
    </StatRow>
  );
}

/** One chip of a filter row; the count is the server's facet where it has one. */
function Chip({ on, onClick, children, data }: { on: boolean; onClick: () => void; children: React.ReactNode; data?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      data-chip={data}
      onClick={onClick}
      className={cn(
        'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-pill border px-3 text-meta font-semibold tabular-nums',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        on
          ? 'border-transparent bg-[var(--cos-pill-selected-bg)] text-[var(--cos-pill-selected-ink)]'
          : 'border-border bg-card text-[var(--cos-color-text-secondary)] hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      <span className="text-label font-bold uppercase tracking-label text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <Input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={label}
      aria-label={label}
      className="max-w-md"
      data-field="search"
    />
  );
}

function TableSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-hidden="true">
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} width="100%" height={56} />
      ))}
    </div>
  );
}

/** A list's status: the five states, with a filtered-to-nothing list told apart from an empty one. */
function statusOf(
  failure: number | null,
  loaded: boolean,
  total: number,
  filtered: boolean,
  emptyWhat: string,
  t: CommunityModerationStrings,
  roles: readonly string[],
  retry: () => void,
): ScreenStatus {
  if (failure === 403) return { kind: 'noPermission', module: t.module, roles: [...roles], onRefused: () => undefined };
  if (failure !== null)
    return { kind: 'error', what: failure === 0 || isOffline() ? t.offline : t.failed, wrote: 'nothing', traceId: `community-${failure}`, onRetry: retry };
  if (!loaded) return { kind: 'loading' };
  if (total === 0) return { kind: 'empty', what: filtered ? t.emptyFiltered : emptyWhat, action: t.emptyAction };
  return { kind: 'ready' };
}

/** Reads a page whenever what is asked changes, and drops an answer a newer ask has overtaken. */
function usePage<Q, P>(read: (query: Q) => Promise<P>, query: Q, round: number) {
  const [page, setPage] = useState<P | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const token = useRef(0);
  const key = JSON.stringify(query);
  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    read(query)
      .then((p) => mine === token.current && setPage(p))
      .catch((error: unknown) => mine === token.current && setFailure(failureOf(error)));
    // `key` stands for the query, which is a fresh object every render.
  }, [read, key]);
  useEffect(load, [load, round]);
  return { page, failure, load };
}

const REPORT_STATUSES: readonly ReportStatus[] = ['open', 'actioned', 'dismissed', 'all'];
const REPORT_TONE: Record<DoubtReport['status'], 'pending' | 'paid' | 'skipped'> = { open: 'pending', actioned: 'paid', dismissed: 'skipped' };

function ReportsList({
  source,
  t,
  round,
  roles,
  onDecide,
}: {
  source: CommunitySource;
  t: CommunityModerationStrings;
  round: number;
  roles: readonly string[];
  onDecide: (kind: 'dismiss' | 'hideDoubt' | 'hideReply', report: DoubtReport) => void;
}) {
  const [status, setStatus] = useState<ReportStatus>('open');
  const [text, setText] = useState('');
  const q = useSettled(text);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  useEffect(() => setPage(1), [status, q, pageSize]);

  const read = useCallback((query: Parameters<CommunitySource['reports']>[0]) => source.reports(query), [source]);
  const { page: data, failure, load } = usePage<Parameters<CommunitySource['reports']>[0], DoubtReportPage>(read, { page, pageSize, q, status }, round);

  const columns = useMemo<Column<DoubtReport>[]>(
    () => [
      {
        id: 'reported',
        header: t.col.reported,
        cell: ({ row }) => {
          const r = row.original;
          return (
            <span className="flex min-w-[260px] max-w-[460px] flex-col gap-1 whitespace-normal">
              <span className="flex items-center gap-2">
                <Badge tone="read">{r.commentId ? t.kind.reply : t.kind.doubt}</Badge>
                <span className="truncate text-meta text-muted-foreground">{t.courseOf(r.courseTitle, r.sellerName)}</span>
              </span>
              <span className="line-clamp-3 text-body text-foreground" data-part="text">
                {r.text}
              </span>
            </span>
          );
        },
      },
      {
        id: 'reason',
        header: t.col.reason,
        cell: ({ row }) => (
          <span className="flex max-w-[240px] flex-col gap-1 whitespace-normal">
            <span>
              <Badge tone="highRisk">{t.reasons[row.original.reason] ?? row.original.reason}</Badge>
            </span>
            {row.original.details ? <span className="text-meta text-muted-foreground">{row.original.details}</span> : null}
          </span>
        ),
      },
      {
        id: 'when',
        header: t.col.when,
        cell: ({ row }) => <span className="whitespace-nowrap text-meta tabular-nums">{day(row.original.createdAt)}</span>,
      },
      {
        id: 'status',
        header: t.col.status,
        cell: ({ row }) => (
          <Badge tone={REPORT_TONE[row.original.status]} data-part="status">
            {t.reportStatus[row.original.status]}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: t.col.actions,
        cell: ({ row }) =>
          row.original.status === 'open' ? (
            <span className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" data-part="dismiss" onClick={() => onDecide('dismiss', row.original)}>
                {t.dismiss}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                data-part="hide"
                onClick={() => onDecide(row.original.commentId ? 'hideReply' : 'hideDoubt', row.original)}
              >
                <EyeOff className="size-4" aria-hidden="true" />
                {row.original.commentId ? t.hideReply : t.hideDoubt}
              </Button>
            </span>
          ) : null,
      },
    ],
    [t, onDecide],
  );

  const screen = statusOf(failure, data !== null, data?.total ?? 0, q !== '', t.emptyReports[status], t, roles, load);

  return (
    <section className="flex flex-col gap-[var(--cos-space-base)]" data-list="reports">
      {failure === 403 ? null : (
        <div className="flex flex-col gap-3 rounded-section border border-border bg-card p-4">
          <SearchBox value={text} onChange={setText} label={t.search} />
          <FilterRow label={t.reportStatusLabel}>
            {REPORT_STATUSES.map((s) => (
              <Chip key={s} on={status === s} onClick={() => setStatus(s)} data={`report-${s}`}>
                {t.reportStatus[s]}
              </Chip>
            ))}
          </FilterRow>
        </div>
      )}
      <Screen status={screen} skeleton={<TableSkeleton />}>
        {data ? (
          <DataTable
            label={t.sections.reports}
            columns={columns}
            data={data.items}
            rowTone={(r) => (r.status === 'open' ? 'open' : undefined)}
            pager={{ kind: 'pages', page: data.page, pageSize, total: data.total, onPage: setPage, onPageSize: setPageSize, sizes: PAGE_SIZES }}
          />
        ) : null}
      </Screen>
    </section>
  );
}

const REVIEW_STATUSES: readonly ReviewStatus[] = ['all', 'visible', 'hidden'];

/** The table's two orderable columns, mapped onto the API's four sorts. */
const sortOf = (sort: ReviewSort): { by: string; descending: boolean } =>
  sort === 'highest' || sort === 'lowest' ? { by: 'stars', descending: sort === 'highest' } : { by: 'written', descending: sort === 'newest' };
const sortFor = (by: string, descending: boolean): ReviewSort =>
  by === 'stars' ? (descending ? 'highest' : 'lowest') : descending ? 'newest' : 'oldest';

function Stars({ n }: { n: number }) {
  return (
    <span className="inline-flex items-center gap-0.5 whitespace-nowrap" aria-label={`${n} / 5`} data-part="stars">
      {Array.from({ length: 5 }, (_, i) => (
        <Star
          key={i}
          className={cn('size-4', i < n ? 'fill-[var(--cos-tint-amber-solid)] text-[var(--cos-tint-amber-solid)]' : 'text-[var(--cos-color-text-disabled)]')}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

function ReviewsList({
  source,
  t,
  round,
  roles,
  onHide,
  onShow,
}: {
  source: CommunitySource;
  t: CommunityModerationStrings;
  round: number;
  roles: readonly string[];
  onHide: (review: PlatformReview) => void;
  onShow: (review: PlatformReview) => void;
}) {
  const [status, setStatus] = useState<ReviewStatus>('all');
  const [stars, setStars] = useState<number[]>([]);
  const [replied, setReplied] = useState<boolean | undefined>(undefined);
  const [sort, setSort] = useState<ReviewSort>('newest');
  const [text, setText] = useState('');
  const q = useSettled(text);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  useEffect(() => setPage(1), [status, stars, replied, sort, q, pageSize]);

  const read = useCallback((query: Parameters<CommunitySource['reviews']>[0]) => source.reviews(query), [source]);
  const query = { page, pageSize, q, status, stars, sort, ...(replied === undefined ? {} : { replied }) };
  const { page: data, failure, load } = usePage<Parameters<CommunitySource['reviews']>[0], ReviewPage>(read, query, round);

  const columns = useMemo<Column<PlatformReview>[]>(
    () => [
      { id: 'stars', header: t.col.stars, cell: ({ row }) => <Stars n={row.original.stars} /> },
      {
        id: 'review',
        header: t.col.review,
        cell: ({ row }) => {
          const r = row.original;
          return (
            <span className="flex min-w-[260px] max-w-[460px] flex-col gap-1 whitespace-normal">
              <span className="text-meta font-semibold text-foreground">{r.reviewerName}</span>
              {r.body ? (
                <span className="line-clamp-3 text-body text-foreground" data-part="body">
                  {r.body}
                </span>
              ) : (
                <span className="text-meta italic text-muted-foreground">{t.noWords}</span>
              )}
              {r.reply ? (
                <span className="rounded-chip border-l-2 border-primary bg-muted px-2 py-1 text-meta text-muted-foreground" data-part="reply">
                  <span className="font-semibold">{t.reply(r.reply.sellerName)}: </span>
                  <span className="line-clamp-2">{r.reply.body}</span>
                </span>
              ) : null}
              {r.status === 'hidden' && r.hiddenReason ? (
                <span className="text-meta text-destructive" data-part="hidden-reason">
                  {t.hiddenBecause(r.hiddenReason, r.hiddenByLabel ?? '')}
                </span>
              ) : null}
            </span>
          );
        },
      },
      {
        id: 'course',
        header: t.col.course,
        cell: ({ row }) => (
          <span className="flex max-w-[240px] flex-col gap-0.5 whitespace-normal">
            <span className="text-body text-foreground">{row.original.courseTitle}</span>
            <span className="text-meta text-muted-foreground">{t.by(row.original.sellerName)}</span>
          </span>
        ),
      },
      { id: 'written', header: t.col.written, cell: ({ row }) => <span className="whitespace-nowrap text-meta tabular-nums">{day(row.original.createdAt)}</span> },
      {
        id: 'status',
        header: t.col.status,
        cell: ({ row }) => (
          <Badge tone={row.original.status === 'visible' ? 'paid' : 'highRisk'} data-part="status">
            {t.reviewStatus[row.original.status]}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: t.col.actions,
        cell: ({ row }) => (
          <span className="flex justify-end">
            {row.original.status === 'visible' ? (
              <Button variant="destructive" size="sm" data-part="hide" onClick={() => onHide(row.original)}>
                <EyeOff className="size-4" aria-hidden="true" />
                {t.hide}
              </Button>
            ) : (
              <Button variant="secondary" size="sm" data-part="show" onClick={() => onShow(row.original)}>
                {t.show}
              </Button>
            )}
          </span>
        ),
      },
    ],
    [t, onHide, onShow],
  );

  const filtered = q !== '' || stars.length > 0 || replied !== undefined || status !== 'all';
  const screen = statusOf(failure, data !== null, data?.total ?? 0, filtered, t.emptyReviews, t, roles, load);
  const facets = data?.facets;
  const toggleStar = (n: number) => setStars((was) => (was.includes(n) ? was.filter((x) => x !== n) : [...was, n].sort((a, b) => a - b)));
  const current = sortOf(sort);

  return (
    <section className="flex flex-col gap-[var(--cos-space-base)]" data-list="reviews">
      {failure === 403 ? null : (
        <div className="flex flex-col gap-3 rounded-section border border-border bg-card p-4">
          <SearchBox value={text} onChange={setText} label={t.search} />
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <FilterRow label={t.reviewStatusLabel}>
              {REVIEW_STATUSES.map((s) => (
                <Chip key={s} on={status === s} onClick={() => setStatus(s)} data={`review-${s}`}>
                  {t.reviewStatus[s]}
                </Chip>
              ))}
            </FilterRow>
            <FilterRow label={t.starsLabel}>
              {[5, 4, 3, 2, 1].map((n) => (
                <Chip key={n} on={stars.includes(n)} onClick={() => toggleStar(n)} data={`stars-${n}`}>
                  {t.stars(n)}
                  {facets ? <span className="opacity-70">{facets.stars[n - 1] ?? 0}</span> : null}
                </Chip>
              ))}
            </FilterRow>
            <FilterRow label={t.repliedLabel}>
              <Chip on={replied === undefined} onClick={() => setReplied(undefined)} data="replied-any">
                {t.replied.any}
              </Chip>
              <Chip on={replied === true} onClick={() => setReplied(true)} data="replied-yes">
                {t.replied.yes}
                {facets ? <span className="opacity-70">{facets.replied}</span> : null}
              </Chip>
              <Chip on={replied === false} onClick={() => setReplied(false)} data="replied-no">
                {t.replied.no}
                {facets ? <span className="opacity-70">{facets.unreplied}</span> : null}
              </Chip>
            </FilterRow>
          </div>
        </div>
      )}
      <Screen status={screen} skeleton={<TableSkeleton />}>
        {data ? (
          <DataTable
            label={t.sections.reviews}
            columns={columns}
            data={data.items}
            rowTone={(r) => (r.status === 'hidden' ? 'hidden' : undefined)}
            sort={{ by: current.by, descending: current.descending, sortable: ['stars', 'written'], onSort: (by, descending) => setSort(sortFor(by, descending)) }}
            pager={{ kind: 'pages', page: data.page, pageSize, total: data.total, onPage: setPage, onPageSize: setPageSize, sizes: PAGE_SIZES }}
          />
        ) : null}
      </Screen>
    </section>
  );
}

function ReasonDialog({
  decision,
  source,
  t,
  onCancel,
  onDone,
}: {
  decision: Decision | null;
  source: CommunitySource;
  t: CommunityModerationStrings;
  onCancel: () => void;
  onDone: (outcome: Outcome) => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => {
    setReason('');
    setRefused(null);
  }, [decision]);

  const copy = decision ? t.dialog[decision.kind] : null;
  const quoted = decision ? ('report' in decision ? decision.report.text : (decision.review.body ?? t.noWords)) : '';

  const submit = async () => {
    if (!decision) return;
    const text = reason.trim();
    if (text.length < REASON_MIN) return setRefused(t.reasonShort);
    if (isOffline()) return setRefused(t.offlineAction);
    setBusy(true);
    setRefused(null);
    try {
      if (decision.kind === 'hideReview') await source.hideReview(decision.review.id, text);
      else if (decision.kind === 'dismiss') await source.dismissReport(decision.report.id, text);
      else await source.hideReported(decision.report, text);
      onDone(decision.kind === 'dismiss' ? 'dismissed' : 'hidden');
    } catch (error) {
      const status = failureOf(error);
      if (status === 404 || status === 409) onDone('stale');
      else if (status === 0) setRefused(t.offlineAction);
      else if (status === 400) setRefused(t.reasonShort);
      else setRefused(t.decideFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={decision !== null} onOpenChange={(o) => (o ? undefined : onCancel())}>
      <DialogContent className="max-w-lg" data-dialog={decision?.kind}>
        {copy ? (
          <>
            <DialogHeader>
              <DialogTitle>{copy.title}</DialogTitle>
              <DialogDescription>{copy.lead}</DialogDescription>
            </DialogHeader>
            <blockquote className="m-0 line-clamp-4 rounded-chip border border-border bg-muted p-3 text-body">{quoted}</blockquote>
            <div className="flex flex-col gap-2">
              <Label htmlFor="community-reason">{t.reasonLabel}</Label>
              <Textarea
                id="community-reason"
                rows={3}
                value={reason}
                maxLength={500}
                required
                aria-invalid={refused ? true : undefined}
                data-field="reason"
                onChange={(e) => setReason(e.target.value)}
              />
              <span className="text-meta text-muted-foreground">{t.reasonHint}</span>
              {refused ? (
                <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
                  {refused}
                </p>
              ) : null}
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={onCancel}>
                {t.cancel}
              </Button>
              <Button variant={decision?.kind === 'dismiss' ? 'default' : 'destructive'} disabled={busy} data-part="confirm" onClick={() => void submit()}>
                {busy ? t.working : copy.confirm}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
