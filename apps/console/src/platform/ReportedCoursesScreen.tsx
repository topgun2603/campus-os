import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Ban, BookX, CheckCircle2, Flag, Library, ShieldCheck } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  CardTitle,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Label,
  StatCard,
  StatRow,
  Textarea,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { ReportedCoursesStrings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import { DECISION_MIN, ModerationError } from './moderation.source.js';
import type { MarketReport, MarketReportDetail, ModerationSource, ReportStatus } from './moderation.source.js';

/**
 * Reported courses (S4-WEB-17, ADR-0020), on the market_moderation cell.
 *
 * A learner or parent reports a course; the course stays on sale until the
 * platform decides. The reviewer opens a report to read it beside the course,
 * the other reports on it and its review history, and then dismisses it,
 * takes the course off sale, or suspends the creator. Every decision needs a
 * reason, because it is written into each audit trail it touches; the two
 * that stop sales also need a ticked confirmation, because a learner cannot
 * buy the course again until someone relists it. A 409 is a report decided
 * under the reviewer, and the list is refreshed rather than the action retried.
 */
export interface ReportedCoursesScreenProps {
  source: ModerationSource;
}

const TABS: readonly ReportStatus[] = ['open', 'actioned', 'dismissed'];
type Action = 'dismiss' | 'delist' | 'suspend';
type Counts = Partial<Record<ReportStatus, number>> & { courses?: number };

const day = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : '');

export function ReportedCoursesScreen({ source }: ReportedCoursesScreenProps) {
  const t = useStrings().reported;
  const { user } = useTenant();
  const [tab, setTab] = useState<ReportStatus>('open');
  const [reports, setReports] = useState<MarketReport[] | null>(null);
  const [counts, setCounts] = useState<Counts>({});
  const [failure, setFailure] = useState<number | null>(null);
  const [opened, setOpened] = useState<MarketReport | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const token = useRef(0);

  const load = useCallback(
    (which: ReportStatus) => {
      const mine = ++token.current;
      setFailure(null);
      setReports(null);
      source
        .queue(which)
        .then((rows) => {
          if (mine === token.current) setReports(rows);
        })
        .catch((error: unknown) => {
          if (mine === token.current) setFailure(error instanceof ModerationError ? error.status : 0);
        });
      // The headline numbers, each its own read; a failed one reads "Unavailable".
      void Promise.all(
        TABS.map((s) =>
          source.queue(s).then(
            (rows) => [s, rows] as const,
            () => [s, null] as const,
          ),
        ),
      ).then((all) => {
        if (mine !== token.current) return;
        const next: Counts = {};
        for (const [s, rows] of all) {
          if (!rows) continue;
          next[s] = rows.length;
          if (s === 'open') next.courses = new Set(rows.map((r) => r.entryId)).size;
        }
        setCounts(next);
      });
    },
    [source],
  );

  useEffect(() => load(tab), [load, tab]);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: t.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? t.offline : t.failed, wrote: 'nothing', traceId: `reports-${failure}`, onRetry: () => load(tab) }
        : reports === null
          ? { kind: 'loading' }
          : reports.length === 0
            ? tab === 'open'
              ? { kind: 'empty', what: t.emptyWhat[tab], action: t.emptyAction.open, onAction: () => setTab('dismissed') }
              : { kind: 'empty', what: t.emptyWhat[tab], action: t.emptyAction.other, onAction: () => setTab('open') }
            : { kind: 'ready' };

  const count = (n: number | undefined) => (n === undefined ? null : String(n));

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="reported-courses">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{t.title}</h1>
        <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{t.lead}</p>
      </header>

      {failure === 403 ? null : (
        <StatRow>
          <StatCard label={t.stats.open} value={count(counts.open)} icon={<Flag />} tint="rose" />
          <StatCard label={t.stats.courses} value={count(counts.courses)} icon={<Library />} tint="amber" />
          <StatCard label={t.stats.actioned} value={count(counts.actioned)} icon={<BookX />} tint="purple" />
          <StatCard label={t.stats.dismissed} value={count(counts.dismissed)} icon={<CheckCircle2 />} tint="green" />
        </StatRow>
      )}

      <div role="tablist" aria-label={t.filterLabel} className="flex flex-wrap gap-2" hidden={failure === 403}>
        {TABS.map((x) => (
          <Button
            key={x}
            role="tab"
            aria-selected={tab === x}
            variant={tab === x ? 'default' : 'secondary'}
            size="sm"
            data-tab={x}
            onClick={() => {
              setMessage(null);
              setTab(x);
            }}
          >
            {t.tabs[x]}
          </Button>
        ))}
      </div>

      {message ? (
        <p className="m-0 text-body text-foreground" role="status" data-part="reports-message">
          {message}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <ul className="m-0 grid list-none gap-[var(--cos-space-base)] p-0 [grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))]" aria-hidden="true">
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i}>
                <Card pad="default" className="flex flex-col gap-2">
                  <Skeleton width="70%" height={18} />
                  <Skeleton width="40%" height={14} />
                  <Skeleton width="90%" height={44} />
                  <Skeleton width="30%" height={14} />
                </Card>
              </li>
            ))}
          </ul>
        }
      >
        <ul className="m-0 grid list-none gap-[var(--cos-space-base)] p-0 [grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))]" aria-label={t.title}>
          {(reports ?? []).map((report, index) => (
            <motion.li
              key={report.id}
              layout
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: index * 0.02, ease: [0.22, 1, 0.36, 1] }}
              data-report={report.id}
            >
              <ReportCard
                report={report}
                t={t}
                onOpen={() => {
                  setMessage(null);
                  setOpened(report);
                }}
              />
            </motion.li>
          ))}
        </ul>
      </Screen>

      <Dialog open={opened !== null} onOpenChange={(o) => (o ? undefined : setOpened(null))}>
        <DialogContent className="max-w-xl">
          {opened ? (
            <ReportDetail
              report={opened}
              source={source}
              t={t}
              onDone={(said) => {
                setOpened(null);
                setMessage(said);
                load(tab);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const STATUS_TONE: Record<ReportStatus, 'pending' | 'highRisk' | 'paid'> = {
  open: 'pending',
  actioned: 'highRisk',
  dismissed: 'paid',
};

function ReportCard({ report, t, onOpen }: { report: MarketReport; t: ReportedCoursesStrings; onOpen: () => void }) {
  return (
    <Card pad="default" className="flex h-full min-w-0 flex-col gap-1.5" data-status={report.status}>
      <span className="flex items-start justify-between gap-2">
        <CardTitle className="line-clamp-2">{report.courseTitle}</CardTitle>
        <Badge tone={STATUS_TONE[report.status]} data-part="status">
          {t.tabs[report.status]}
        </Badge>
      </span>
      <span className="flex flex-wrap items-center gap-1.5 text-meta text-muted-foreground">
        {t.by(report.sellerName)}
        <Badge tone="read">{t.sellerKind[report.sellerKind]}</Badge>
      </span>
      <span>
        <Badge tone="highRisk" data-part="reason">
          <Flag className="size-3.5" aria-hidden="true" /> {t.reasons[report.reason]}
        </Badge>
      </span>
      {report.details ? (
        <blockquote className="m-0 line-clamp-3 rounded-chip border border-border bg-muted p-2.5 text-body" data-part="details">
          {report.details}
        </blockquote>
      ) : null}
      <span className="text-meta tabular-nums text-muted-foreground">{t.reported(day(report.createdAt))}</span>
      {report.decidedAt ? (
        <span className="text-meta tabular-nums text-muted-foreground">{t.decided(report.decidedBy ?? '', day(report.decidedAt))}</span>
      ) : null}
      {report.decisionNote ? (
        <blockquote className="m-0 rounded-chip border border-border bg-muted p-2.5 text-body" data-part="decision">
          <span className="block text-meta font-semibold text-muted-foreground">{t.decisionIs}</span>
          {report.decisionNote}
        </blockquote>
      ) : null}
      <span className="mt-auto flex justify-end pt-1">
        <Button size="sm" variant={report.status === 'open' ? 'default' : 'secondary'} onClick={onOpen} data-part="open">
          {t.open}
        </Button>
      </span>
    </Card>
  );
}

/** The report beside its course and review history, and - while open - the three decisions. */
function ReportDetail({
  report,
  source,
  t,
  onDone,
}: {
  report: MarketReport;
  source: ModerationSource;
  t: ReportedCoursesStrings;
  onDone: (said: string) => void;
}) {
  const [detail, setDetail] = useState<MarketReportDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [action, setAction] = useState<Action | null>(null);

  useEffect(() => {
    let alive = true;
    source
      .detail(report.id)
      .then((d) => alive && setDetail(d))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [report.id, source]);

  return (
    <div className="flex flex-col gap-3" data-part="report-detail">
      <DialogHeader>
        <DialogTitle>{t.detailTitle(report.courseTitle)}</DialogTitle>
        <DialogDescription>
          {t.by(report.sellerName)} · {t.sellerKind[report.sellerKind]}
        </DialogDescription>
      </DialogHeader>

      {failed ? (
        <p className="m-0 text-body text-destructive" role="alert" data-part="detail-failed">
          {t.detailFailed}
        </p>
      ) : detail === null ? (
        <div className="flex flex-col gap-2" aria-hidden="true">
          <Skeleton width="60%" height={16} />
          <Skeleton width="100%" height={56} />
          <Skeleton width="80%" height={16} />
        </div>
      ) : (
        <>
          <dl className="m-0 grid grid-cols-2 gap-2 rounded-section border border-border bg-muted/40 p-3 text-body">
            <span>
              <dt className="text-meta text-muted-foreground">{t.onShelf}</dt>
              <dd className="m-0 font-semibold" data-part="entry-status">
                {t.entryStatus[detail.entryStatus]}
              </dd>
            </span>
            <span>
              <dt className="text-meta text-muted-foreground">{t.reportsLabel}</dt>
              <dd className="m-0 font-semibold tabular-nums" data-part="on-course">
                {t.onCourse(detail.reportsOnCourse)}
              </dd>
            </span>
            {detail.sellerSuspended ? (
              <span className="col-span-2">
                <Badge tone="highRisk" data-part="suspended">
                  <Ban className="size-3.5" aria-hidden="true" /> {t.suspended}
                </Badge>
              </span>
            ) : null}
          </dl>

          <section className="flex flex-col gap-1.5">
            <span>
              <Badge tone="highRisk">
                <Flag className="size-3.5" aria-hidden="true" /> {t.reasons[detail.reason]}
              </Badge>
            </span>
            {detail.details ? (
              <blockquote className="m-0 rounded-chip border border-border bg-muted p-2.5 text-body">
                <span className="block text-meta font-semibold text-muted-foreground">{t.detailsIs}</span>
                {detail.details}
              </blockquote>
            ) : null}
            <span className="text-meta tabular-nums text-muted-foreground">{t.reported(day(detail.createdAt))}</span>
          </section>

          <section className="flex flex-col gap-1.5" data-part="history">
            <h2 className="cos-type-section-label m-0">{t.history}</h2>
            {detail.reviewHistory.length === 0 ? (
              <p className="m-0 text-meta text-muted-foreground">{t.historyEmpty}</p>
            ) : (
              <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
                {detail.reviewHistory.map((h) => (
                  <li key={h.id} className="rounded-chip border border-border bg-card p-2.5" data-revision={h.revision}>
                    <span className="flex items-center gap-2 text-body font-semibold">
                      <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
                      {t.revision(h.revision, h.decision)}
                    </span>
                    <span className="block text-meta tabular-nums text-muted-foreground">
                      {h.decidedAt ? t.decided(h.decidedBy ?? '', day(h.decidedAt)) : t.reported(day(h.submittedAt))}
                    </span>
                    {h.note ? <span className="block text-body">{h.note}</span> : null}
                  </li>
                ))}
              </ol>
            )}
          </section>

          {detail.status !== 'open' ? null : action ? (
            // The form replaces the buttons; it eases in, and Cancel brings them back at once.
            <motion.div
              key={action}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              <DecisionForm action={action} detail={detail} source={source} t={t} onCancel={() => setAction(null)} onDone={onDone} />
            </motion.div>
          ) : (
            <span className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setAction('dismiss')} data-part="dismiss">
                {t.dismiss}
              </Button>
              <Button variant="destructive" size="sm" onClick={() => setAction('delist')} data-part="delist">
                {t.delist}
              </Button>
              {detail.sellerSuspended ? null : (
                <Button variant="destructive" size="sm" onClick={() => setAction('suspend')} data-part="suspend">
                  {t.suspend}
                </Button>
              )}
            </span>
          )}
        </>
      )}
    </div>
  );
}

function DecisionForm({
  action,
  detail,
  source,
  t,
  onCancel,
  onDone,
}: {
  action: Action;
  detail: MarketReportDetail;
  source: ModerationSource;
  t: ReportedCoursesStrings;
  onCancel: () => void;
  onDone: (said: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const stops = action !== 'dismiss';

  const submit = async () => {
    const text = reason.trim();
    if (text.length < DECISION_MIN) return setRefused(t.reasonShort);
    if (stops && !sure) return setRefused(t.confirmNeeded);
    if (isOffline()) return setRefused(t.offlineAction);
    setBusy(true);
    setRefused(null);
    try {
      if (action === 'dismiss') {
        await source.dismiss(detail.id, text);
        onDone(t.done.dismissed);
      } else if (action === 'delist') {
        await source.delist(detail.id, text);
        onDone(t.done.delisted);
      } else {
        onDone(t.done.suspended(await source.suspend(detail.sellerTenantId, text)));
      }
    } catch (error) {
      if (error instanceof ModerationError && error.status === 409) onDone(t.stale);
      else if (error instanceof ModerationError && error.status === 0) setRefused(t.offlineAction);
      else if (error instanceof ModerationError && error.status === 400) setRefused(t.reasonShort);
      else setRefused(t.decideFailed);
    } finally {
      setBusy(false);
    }
  };

  const name = action === 'suspend' ? detail.sellerName : detail.courseTitle;
  return (
    <section className="flex flex-col gap-2 rounded-section border border-border bg-card p-4" data-form={action}>
      <h2 className="cos-type-section-label m-0">{t.actionTitle[action](name)}</h2>
      <p className="m-0 text-meta text-muted-foreground">{t.actionLead[action]}</p>
      <Label htmlFor={`decision-${detail.id}`}>{t.reasonLabel}</Label>
      <Textarea
        id={`decision-${detail.id}`}
        rows={3}
        value={reason}
        maxLength={1000}
        required
        aria-invalid={refused ? true : undefined}
        data-field="reason"
        onChange={(e) => setReason(e.target.value)}
      />
      {action === 'dismiss' ? null : (
        <span className="flex items-start gap-2">
          <Checkbox id={`sure-${detail.id}`} className="mt-0.5" checked={sure} onCheckedChange={(v) => setSure(v === true)} data-field="sure" />
          <Label htmlFor={`sure-${detail.id}`} className="text-body font-normal">
            {t.confirmLabel[action]}
          </Label>
        </span>
      )}
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {t.cancel}
        </Button>
        <Button size="sm" variant={stops ? 'destructive' : 'default'} disabled={busy} data-part="confirm" onClick={() => void submit()}>
          {busy ? t.working : t.confirm[action]}
        </Button>
      </span>
    </section>
  );
}
