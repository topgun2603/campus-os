import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Briefcase, Flag, MapPin, Users } from 'lucide-react';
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
  FilterPills,
  Label,
  SearchBox,
  StatCard,
  StatRow,
  Textarea,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import type { CareersOversightStrings } from '../i18n/careers-oversight.strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { isOffline } from '../lms/LibraryPanel.js';
import {
  NOTE_MAX,
  NOTE_MIN,
  OversightError,
  POSTING_SCOPES,
  REPORT_SCOPES,
  TAKE_DOWN_MAX,
  TAKE_DOWN_MIN,
} from './careers-oversight.source.js';
import type {
  CloseOutcome,
  OversightPosting,
  OversightReport,
  OversightSource,
  PostingScope,
  ReportScope,
} from './careers-oversight.source.js';

/**
 * Careers oversight (S4-PLT-04), on the careers_moderation cell (its own since S4-API-54).
 *
 * Two views of the careers network: every live posting across schools, with
 * its school and how many people applied; and the reports candidates have sent
 * about a posting. With level A a posting is taken down for a reason - final,
 * and read by the school's careers staff, so no candidate is named - and a
 * report is closed with a note. Below A the screen only reads. A report never
 * shows who sent it, because the API never says. The API decides every rule; a
 * 409 shows its own words.
 */
export interface CareersOversightScreenProps {
  source: OversightSource;
}

type View = 'postings' | 'reports';
const MODULE = 'careers_moderation';
const day = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : '');
const rupees = (n: number): string => `₹${n.toLocaleString('en-IN')}`;

/** What a refused action says: the API's own words when it gave them. */
function explain(t: CareersOversightStrings, error: unknown): string {
  if (error instanceof OversightError) {
    if (error.status === 0) return t.offlineAction;
    if (error.said && [400, 403, 404, 409, 422].includes(error.status)) return `${t.refused} ${error.said}`;
    if (error.status === 409) return t.conflict;
  }
  return t.actionFailed;
}

interface Page<T> {
  items: T[];
  total: number;
  next: string | null;
}

export function CareersOversightScreen({ source }: CareersOversightScreenProps) {
  const t = useStrings().careersOversight;
  const { user } = useTenant();
  const level = useModules()?.modules.find((m) => m.key === MODULE)?.level;
  // No module list at all (a test, a context that failed to load) reads as it did before: the API refuses what it must.
  const canAct = level === undefined || level === 'A';

  const [view, setView] = useState<View>('postings');
  const [postScope, setPostScope] = useState<PostingScope>('live');
  const [reportScope, setReportScope] = useState<ReportScope>('open');
  const [search, setSearch] = useState('');
  const [typed, setTyped] = useState('');
  const [postings, setPostings] = useState<Page<OversightPosting> | null>(null);
  const [reports, setReports] = useState<Page<OversightReport> | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [more, setMore] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [downing, setDowning] = useState<OversightPosting | null>(null);
  const [closing, setClosing] = useState<OversightReport | null>(null);
  const token = useRef(0);

  // The search goes to the API a moment after typing stops.
  useEffect(() => {
    const id = setTimeout(() => setSearch(typed), 250);
    return () => clearTimeout(id);
  }, [typed]);

  const load = useCallback(
    (cursor: string | null = null) => {
      const mine = ++token.current;
      setFailure(null);
      if (cursor) setMore(true);
      else if (view === 'postings') setPostings(null);
      else setReports(null);
      const fail = (error: unknown) => {
        if (mine !== token.current) return;
        setMore(false);
        setFailure(error instanceof OversightError ? error.status : 0);
      };
      if (view === 'postings') {
        source.postings({ status: postScope, q: search, cursor }).then((p) => {
          if (mine !== token.current) return;
          setMore(false);
          setPostings((before) => ({ items: cursor && before ? [...before.items, ...p.items] : p.items, total: p.total, next: p.nextCursor }));
        }, fail);
      } else {
        source.reports({ status: reportScope, cursor }).then((p) => {
          if (mine !== token.current) return;
          setMore(false);
          setReports((before) => ({ items: cursor && before ? [...before.items, ...p.items] : p.items, total: p.total, next: p.nextCursor }));
        }, fail);
      }
    },
    [source, view, postScope, reportScope, search],
  );

  useEffect(() => load(), [load]);

  const page = view === 'postings' ? postings : reports;
  const clearSearch = () => {
    setTyped('');
    setSearch('');
  };

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: t.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: failure === 0 || isOffline() ? t.offline : t.failed, wrote: 'nothing', traceId: `careers-oversight-${failure}`, onRetry: () => load() }
        : page === null
          ? { kind: 'loading' }
          : page.items.length === 0
            ? view === 'postings'
              ? search
                ? { kind: 'empty', what: t.emptySearch, action: t.emptyAction, onAction: clearSearch }
                : { kind: 'empty', what: t.emptyPostings[postScope], action: t.emptyAction, onAction: () => setPostScope(postScope === 'live' ? 'taken_down' : 'live') }
              : { kind: 'empty', what: t.emptyReports[reportScope], action: t.emptyAction, onAction: () => setReportScope(reportScope === 'open' ? 'dismissed' : 'open') }
            : { kind: 'ready' };

  const shown = postings?.items ?? [];
  const sum = (pick: (p: OversightPosting) => number) => shown.reduce((n, p) => n + pick(p), 0);
  const grid = 'm-0 grid list-none gap-[var(--cos-space-base)] p-0 [grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))]';

  return (
    <div className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-screen="careers-oversight">
      <header className="flex flex-col gap-1">
        <h1 className="cos-type-page-title m-0">{t.title}</h1>
        <p className="cos-type-body m-0 max-w-3xl text-muted-foreground">{t.lead}</p>
      </header>

      {failure === 403 ? null : (
        <>
          {!canAct ? (
            <p data-part="read-only" className="m-0 rounded-[14px] bg-muted/60 p-3 text-meta text-muted-foreground">
              {t.readOnly}
            </p>
          ) : null}

          {view === 'postings' ? (
            <StatRow>
              <StatCard label={t.stats.postings} value={postings ? String(postings.total) : null} icon={<Briefcase />} tint="amber" />
              <StatCard label={t.stats.applicants} value={postings ? sum((p) => p.applicants).toLocaleString('en-IN') : null} icon={<Users />} tint="blue" note={t.stats.applicantsNote} />
              <StatCard label={t.stats.openReports} value={postings ? String(sum((p) => p.openReports)) : null} icon={<Flag />} tint="rose" note={t.stats.openReportsNote} />
            </StatRow>
          ) : null}

          <div className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-3" data-part="toolbar">
            <div role="tablist" aria-label={t.viewLabel} className="flex flex-wrap gap-2">
              {(['postings', 'reports'] as const).map((v) => (
                <Button
                  key={v}
                  role="tab"
                  aria-selected={view === v}
                  variant={view === v ? 'default' : 'secondary'}
                  size="sm"
                  data-view={v}
                  onClick={() => {
                    setMessage(null);
                    setView(v);
                  }}
                >
                  {t.views[v]}
                </Button>
              ))}
            </div>
            {view === 'postings' ? (
              <div className="flex flex-wrap items-center gap-2">
                <SearchBox value={typed} label={t.search} onChange={setTyped} />
                <FilterPills
                  label={t.statusLabel}
                  value={postScope}
                  onChange={(k) => {
                    setMessage(null);
                    setPostScope(k);
                  }}
                  options={POSTING_SCOPES.map((k) => ({ key: k, label: t.postingFilters[k] }))}
                />
              </div>
            ) : (
              <FilterPills
                label={t.statusLabel}
                value={reportScope}
                onChange={(k) => {
                  setMessage(null);
                  setReportScope(k);
                }}
                options={REPORT_SCOPES.map((k) => ({ key: k, label: t.reportFilters[k] }))}
              />
            )}
          </div>
        </>
      )}

      {view === 'reports' && failure !== 403 ? <p className="m-0 text-meta text-muted-foreground" data-part="no-reporter">{t.reportsNote}</p> : null}

      {message ? (
        <p className="m-0 rounded-[14px] border border-[var(--cos-tint-green-solid)] p-3 font-semibold text-foreground" role="status" data-part="message">
          {message}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <ul className={grid} aria-hidden="true">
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
        {view === 'postings' ? (
          <ul className={grid} aria-label={t.views.postings}>
            {shown.map((posting, index) => (
              <motion.li
                key={posting.id}
                layout
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, delay: Math.min(index, 10) * 0.02, ease: [0.22, 1, 0.36, 1] }}
                data-posting={posting.id}
              >
                <PostingCard
                  posting={posting}
                  t={t}
                  canAct={canAct}
                  onTakeDown={() => {
                    setMessage(null);
                    setDowning(posting);
                  }}
                  onReports={() => {
                    setMessage(null);
                    setReportScope('open');
                    setView('reports');
                  }}
                />
              </motion.li>
            ))}
          </ul>
        ) : (
          <ul className={grid} aria-label={t.views.reports}>
            {(reports?.items ?? []).map((report, index) => (
              <motion.li
                key={report.id}
                layout
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, delay: Math.min(index, 10) * 0.02, ease: [0.22, 1, 0.36, 1] }}
                data-report={report.id}
              >
                <ReportCard
                  report={report}
                  t={t}
                  canAct={canAct}
                  onClose={() => {
                    setMessage(null);
                    setClosing(report);
                  }}
                />
              </motion.li>
            ))}
          </ul>
        )}
        {page ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2" data-part="paging">
            <span className="text-meta tabular-nums text-muted-foreground">{t.showing(page.items.length, page.total)}</span>
            {page.next ? (
              <Button variant="secondary" size="sm" disabled={more} data-action="more" onClick={() => load(page.next)}>
                {t.showMore}
              </Button>
            ) : null}
          </div>
        ) : null}
      </Screen>

      <Dialog open={downing !== null} onOpenChange={(o) => (o ? undefined : setDowning(null))}>
        <DialogContent className="max-w-xl">
          {downing ? (
            <TakeDownForm
              posting={downing}
              source={source}
              t={t}
              onCancel={() => setDowning(null)}
              onStale={() => load()}
              onDone={(said) => {
                setDowning(null);
                setMessage(said);
                load();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={closing !== null} onOpenChange={(o) => (o ? undefined : setClosing(null))}>
        <DialogContent className="max-w-xl">
          {closing ? (
            <CloseReportForm
              report={closing}
              source={source}
              t={t}
              onCancel={() => setClosing(null)}
              onStale={() => load()}
              onDone={(said) => {
                setClosing(null);
                setMessage(said);
                load();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const POSTING_TONE = { published: 'paid', closed: 'skipped', taken_down: 'highRisk' } as const;
const REPORT_TONE = { open: 'pending', actioned: 'highRisk', dismissed: 'paid' } as const;

function PostingCard({
  posting,
  t,
  canAct,
  onTakeDown,
  onReports,
}: {
  posting: OversightPosting;
  t: CareersOversightStrings;
  canAct: boolean;
  onTakeDown: () => void;
  onReports: () => void;
}) {
  const down = posting.takenDown;
  return (
    <Card pad="default" className="flex h-full min-w-0 flex-col gap-1.5" data-status={posting.status}>
      <span className="flex items-start justify-between gap-2">
        <CardTitle className="line-clamp-2">{posting.title}</CardTitle>
        <Badge tone={POSTING_TONE[posting.status]} data-part="status">
          {t.status[posting.status]}
        </Badge>
      </span>
      <span className="flex flex-wrap items-center gap-1.5 text-meta text-muted-foreground" data-part="school">
        <MapPin className="size-3.5" aria-hidden="true" />
        {posting.school.name}, {posting.school.city}
      </span>
      <span className="text-meta text-muted-foreground">
        {[t.roles[posting.role] ?? posting.role, posting.subject, t.types[posting.type]].filter(Boolean).join(' · ')}
      </span>
      <span className="text-body tabular-nums">{t.pay(rupees(posting.salary.minMonthly), rupees(posting.salary.maxMonthly))}</span>
      <span className="flex flex-wrap gap-1.5">
        <Badge tone="read" data-part="applicants">
          <Users className="size-3.5" aria-hidden="true" /> {t.applicants(posting.applicants)}
        </Badge>
        <Badge tone="read">{t.openings(posting.openings)}</Badge>
        {posting.openReports > 0 ? (
          <Badge tone="highRisk" data-part="open-reports">
            <Flag className="size-3.5" aria-hidden="true" /> {t.openReports(posting.openReports)}
          </Badge>
        ) : null}
        {posting.status === 'published' && !posting.onBoard ? (
          <Badge tone="pending" data-part="off-board">
            {t.notOnBoard}
          </Badge>
        ) : null}
      </span>
      <span className="text-meta tabular-nums text-muted-foreground">
        {t.posted(day(posting.postedAt))} · {posting.closesAt ? t.closes(day(posting.closesAt)) : t.noClosing}
      </span>
      {down ? (
        <blockquote className="m-0 rounded-chip border border-border bg-muted p-2.5 text-body" data-part="taken-down">
          <span className="block text-meta font-semibold text-muted-foreground">{t.takenDownBy(down.by, day(down.at))}</span>
          <span className="block text-meta text-muted-foreground">{t.reasonIs}</span>
          {down.reason}
        </blockquote>
      ) : null}
      <span className="mt-auto flex flex-wrap justify-end gap-2 pt-1">
        {posting.openReports > 0 ? (
          <Button size="sm" variant="secondary" data-action="reports" onClick={onReports}>
            {t.seeReports}
          </Button>
        ) : null}
        {canAct && !down ? (
          <Button size="sm" variant="destructive" data-action="take-down" onClick={onTakeDown}>
            {t.takeDown}
          </Button>
        ) : null}
      </span>
    </Card>
  );
}

function ReportCard({ report, t, canAct, onClose }: { report: OversightReport; t: CareersOversightStrings; canAct: boolean; onClose: () => void }) {
  return (
    <Card pad="default" className="flex h-full min-w-0 flex-col gap-1.5" data-status={report.status}>
      <span className="flex items-start justify-between gap-2">
        <CardTitle className="line-clamp-2">{t.about(report.posting.title)}</CardTitle>
        <Badge tone={REPORT_TONE[report.status]} data-part="status">
          {t.reportFilters[report.status]}
        </Badge>
      </span>
      <span className="flex flex-wrap items-center gap-1.5 text-meta text-muted-foreground">
        {t.atSchool(report.school.name)}
        <Badge tone={POSTING_TONE[report.posting.status]} data-part="posting-state">
          {t.postingState[report.posting.status]}
        </Badge>
      </span>
      <span>
        <Badge tone="highRisk" data-part="reason">
          <Flag className="size-3.5" aria-hidden="true" /> {t.reasons[report.reason]}
        </Badge>
      </span>
      {report.details ? (
        <blockquote className="m-0 line-clamp-4 rounded-chip border border-border bg-muted p-2.5 text-body" data-part="details">
          <span className="block text-meta font-semibold text-muted-foreground">{t.detailsIs}</span>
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
      {canAct && report.status === 'open' ? (
        <span className="mt-auto flex justify-end pt-1">
          <Button size="sm" data-action="close-report" onClick={onClose}>
            {t.closeReport}
          </Button>
        </span>
      ) : null}
    </Card>
  );
}

function TakeDownForm({
  posting,
  source,
  t,
  onCancel,
  onStale,
  onDone,
}: {
  posting: OversightPosting;
  source: OversightSource;
  t: CareersOversightStrings;
  onCancel: () => void;
  onStale: () => void;
  onDone: (said: string) => void;
}) {
  const f = t.takeDownForm;
  const [reason, setReason] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const submit = async () => {
    const text = reason.trim();
    if (text.length < TAKE_DOWN_MIN) return setRefused(f.reasonShort);
    if (text.length > TAKE_DOWN_MAX) return setRefused(f.reasonLong);
    if (!sure) return setRefused(f.sureNeeded);
    if (isOffline()) return setRefused(t.offlineAction);
    setBusy(true);
    setRefused(null);
    try {
      await source.takeDown(posting.id, text);
      onDone(f.done(posting.title));
    } catch (error) {
      setRefused(explain(t, error));
      if (error instanceof OversightError && error.status === 409) onStale();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-3" data-form="take-down">
      <DialogHeader>
        <DialogTitle>{f.title(posting.title)}</DialogTitle>
        <DialogDescription>
          {posting.school.name}, {posting.school.city}
        </DialogDescription>
      </DialogHeader>
      <p className="m-0 flex items-start gap-2 rounded-section border border-destructive/40 p-3 text-body" data-part="warning">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
        {f.warning}
      </p>
      <Label htmlFor={`take-down-${posting.id}`}>{f.reasonLabel}</Label>
      <Textarea
        id={`take-down-${posting.id}`}
        rows={4}
        value={reason}
        maxLength={TAKE_DOWN_MAX}
        required
        aria-invalid={refused ? true : undefined}
        data-field="reason"
        onChange={(e) => setReason(e.target.value)}
      />
      <p className="m-0 text-meta text-muted-foreground">{f.reasonHint}</p>
      <span className="flex items-start gap-2">
        <Checkbox id={`sure-${posting.id}`} className="mt-0.5" checked={sure} onCheckedChange={(v) => setSure(v === true)} data-field="sure" />
        <Label htmlFor={`sure-${posting.id}`} className="text-body font-normal">
          {f.sure}
        </Label>
      </span>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {f.cancel}
        </Button>
        <Button size="sm" variant="destructive" disabled={busy} data-part="confirm" onClick={() => void submit()}>
          {busy ? f.working : f.confirm}
        </Button>
      </span>
    </section>
  );
}

function CloseReportForm({
  report,
  source,
  t,
  onCancel,
  onStale,
  onDone,
}: {
  report: OversightReport;
  source: OversightSource;
  t: CareersOversightStrings;
  onCancel: () => void;
  onStale: () => void;
  onDone: (said: string) => void;
}) {
  const f = t.closeForm;
  const [outcome, setOutcome] = useState<CloseOutcome>('dismissed');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const submit = async () => {
    const text = note.trim();
    if (text.length < NOTE_MIN) return setRefused(f.noteShort);
    if (text.length > NOTE_MAX) return setRefused(f.noteLong);
    if (isOffline()) return setRefused(t.offlineAction);
    setBusy(true);
    setRefused(null);
    try {
      await source.closeReport(report.id, outcome, text);
      onDone(f.done[outcome]);
    } catch (error) {
      setRefused(explain(t, error));
      if (error instanceof OversightError && error.status === 409) onStale();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-3" data-form="close-report">
      <DialogHeader>
        <DialogTitle>{f.title}</DialogTitle>
        <DialogDescription>{f.lead}</DialogDescription>
      </DialogHeader>
      <span className="cos-type-section-label">{t.about(report.posting.title)} · {t.reasons[report.reason]}</span>
      <div role="group" aria-label={f.outcomeLabel} className="flex flex-wrap gap-2">
        {(['dismissed', 'actioned'] as const).map((o) => (
          <Button key={o} size="sm" variant={outcome === o ? 'default' : 'secondary'} aria-pressed={outcome === o} data-outcome={o} onClick={() => setOutcome(o)}>
            {f.outcomes[o]}
          </Button>
        ))}
      </div>
      <p className="m-0 text-meta text-muted-foreground">{f.outcomeHints[outcome]}</p>
      <Label htmlFor={`note-${report.id}`}>{f.noteLabel}</Label>
      <Textarea
        id={`note-${report.id}`}
        rows={3}
        value={note}
        maxLength={NOTE_MAX}
        required
        aria-invalid={refused ? true : undefined}
        data-field="note"
        onChange={(e) => setNote(e.target.value)}
      />
      <p className="m-0 text-meta text-muted-foreground">{f.noteHint}</p>
      {refused ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refused">
          {refused}
        </p>
      ) : null}
      <span className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {f.cancel}
        </Button>
        <Button size="sm" disabled={busy} data-part="confirm" onClick={() => void submit()}>
          {busy ? f.working : f.confirm}
        </Button>
      </span>
    </section>
  );
}
