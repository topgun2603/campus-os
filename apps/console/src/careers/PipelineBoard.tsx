import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Download, FileX, MoveRight, UserRound } from 'lucide-react';
import { useTenant } from '../shell/tenant-context.js';
import { Screen, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  DateTimeInput,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Field,
  Skeleton,
  Textarea,
} from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import { StudentPhoto } from '../students/StudentPhoto.js';
import {
  applicantPhotoUrl,
  CareersError,
  COLUMNS,
  groupApplicants,
  isFinal,
  moveTargets,
  type Applicant,
  type CareersSource,
  type Column,
  type MoveStatus,
  type Posting,
} from './careers.source.js';
import { dayText, explain, saveFile, whenText } from './careers.format.js';

/** One colour a column, from the tint tokens by name. Literal classes, so Tailwind finds them. */
const LANE: Record<Column | 'withdrawn', { head: string; count: string }> = {
  applied: { head: 'bg-[var(--cos-tint-blue-bg)] text-[var(--cos-tint-blue-ink)]', count: 'bg-[var(--cos-tint-blue-solid)]' },
  shortlisted: { head: 'bg-[var(--cos-tint-purple-bg)] text-[var(--cos-tint-purple-ink)]', count: 'bg-[var(--cos-tint-purple-solid)]' },
  interview: { head: 'bg-[var(--cos-tint-amber-bg)] text-[var(--cos-tint-amber-ink)]', count: 'bg-[var(--cos-tint-amber-solid)]' },
  offer: { head: 'bg-[var(--cos-tint-teal-bg)] text-[var(--cos-tint-teal-ink)]', count: 'bg-[var(--cos-tint-teal-solid)]' },
  hired: { head: 'bg-[var(--cos-tint-green-bg)] text-[var(--cos-tint-green-ink)]', count: 'bg-[var(--cos-tint-green-solid)]' },
  rejected: { head: 'bg-[var(--cos-tint-rose-bg)] text-[var(--cos-tint-rose-ink)]', count: 'bg-[var(--cos-tint-rose-solid)]' },
  withdrawn: { head: 'bg-muted text-muted-foreground', count: 'bg-muted-foreground' },
};

/**
 * A posting's applicants as a pipeline: six columns, plus a seventh, read-only
 * lane for those who withdrew (only the candidate does that). Moving is an
 * explicit control on the card, not a drag.
 */
export function PipelineBoard({
  source,
  posting,
  canWrite,
  offline,
  onBack,
  onEdit,
}: {
  source: CareersSource;
  posting: Posting;
  canWrite: boolean;
  offline: boolean;
  onBack: () => void;
  onEdit: () => void;
}) {
  const c = useStrings().careers;
  const b = c.board;
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const [list, setList] = useState<Applicant[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [done, setDone] = useState('');
  const token = useRef(0);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setList(null);
    source.applicants(posting.id).then(
      (next) => {
        if (mine === token.current) setList(next);
      },
      (error: unknown) => {
        if (mine === token.current) setFailure(error instanceof CareersError ? error.status : 0);
      },
    );
  }, [source, posting.id]);
  useEffect(load, [load]);

  const replace = (next: Applicant) => setList((before) => (before ? before.map((a) => (a.id === next.id ? next : a)) : before));

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: c.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: b.loadFailed, wrote: 'nothing', traceId: `careers-applicants-${failure}`, onRetry: load }
        : list === null
          ? { kind: 'loading' }
          : list.length === 0
            ? { kind: 'empty', what: b.none, action: b.retry, onAction: load }
            : { kind: 'ready' };

  const lanes = list ? groupApplicants(list) : null;
  const shown: (Column | 'withdrawn')[] = lanes ? [...COLUMNS, ...(lanes.withdrawn.length > 0 ? (['withdrawn'] as const) : [])] : [...COLUMNS];
  const current = list?.find((a) => a.id === open) ?? null;

  return (
    <div className="flex min-w-0 flex-col gap-4" data-part="board">
      <header className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" data-action="back" onClick={onBack}>
          <ArrowLeft aria-hidden="true" /> {c.back}
        </Button>
        <span className="flex min-w-0 flex-1 flex-col">
          <h2 className="cos-type-page-title m-0 truncate">{b.title(posting.title)}</h2>
          <p className="m-0 text-meta text-muted-foreground">{b.lead}</p>
        </span>
        <Badge tone={posting.takenDown ? 'highRisk' : posting.status === 'published' ? 'paid' : posting.status === 'draft' ? 'pending' : 'skipped'}>
          {posting.takenDown ? c.takenDown.badge : c.status[posting.status]}
        </Badge>
        {canWrite && posting.status !== 'closed' ? (
          <Button variant="outline" size="sm" data-action="edit-posting" disabled={offline} onClick={onEdit}>
            {c.actions.edit}
          </Button>
        ) : null}
      </header>

      {posting.takenDown ? (
        <p role="status" data-part="taken-down" className="m-0 rounded-[14px] border border-destructive/40 p-3 text-meta">
          <span className="block font-semibold text-destructive">{c.takenDown.byCampusOs}</span>
          {c.takenDown.reasonIs}: {posting.takenDown.reason}
        </p>
      ) : null}

      {done ? (
        <p role="status" data-part="moved" className="m-0 rounded-[14px] border border-[var(--cos-tint-green-solid)] p-3 font-semibold text-foreground">
          {done}
        </p>
      ) : null}

      <Screen
        status={status}
        skeleton={
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-6" aria-hidden="true" data-skeleton="careers-board">
            {COLUMNS.map((k) => (
              <Card key={k} className="flex flex-col gap-3">
                <Skeleton style={{ width: '60%', height: 20 }} />
                <Skeleton style={{ height: 88, borderRadius: 14 }} />
                <Skeleton style={{ height: 88, borderRadius: 14 }} />
              </Card>
            ))}
          </div>
        }
      >
        {lanes ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-6" data-part="lanes">
            {shown.map((lane) => (
              <section key={lane} data-lane={lane} className="flex min-w-0 flex-col gap-2 rounded-[20px] border border-border bg-card p-2">
                <header className={`flex items-center justify-between rounded-[14px] px-3 py-2 ${LANE[lane].head}`}>
                  <h3 className="m-0 text-body font-bold">{b.columns[lane]}</h3>
                  <span
                    className={`min-w-6 rounded-full px-2 py-0.5 text-center text-meta font-bold tabular-nums text-white ${LANE[lane].count}`}
                    data-part="lane-count"
                  >
                    {lanes[lane].length}
                  </span>
                </header>
                {lane === 'withdrawn' ? <p className="m-0 px-1 text-meta text-muted-foreground">{b.withdrawnNote}</p> : null}
                {lanes[lane].length === 0 ? (
                  <p className="m-0 px-1 py-3 text-center text-meta text-muted-foreground">{b.columnEmpty}</p>
                ) : (
                  lanes[lane].map((a) => (
                    <ApplicantCard key={a.id} a={a} canWrite={canWrite} offline={offline} locale={locale} onOpen={() => setOpen(a.id)} />
                  ))
                )}
              </section>
            ))}
          </div>
        ) : null}
      </Screen>

      {current ? (
        <ApplicantDialog
          key={current.id}
          source={source}
          summary={current}
          canWrite={canWrite}
          offline={offline}
          onClose={() => setOpen(null)}
          onSeen={replace}
          onMoved={(next) => {
            replace(next);
            setOpen(null);
            setDone(c.moveForm.done(next.fullName || b.profile, c.statuses[next.status]));
          }}
        />
      ) : null}
    </div>
  );
}

function ApplicantCard({
  a,
  canWrite,
  offline,
  locale,
  onOpen,
}: {
  a: Applicant;
  canWrite: boolean;
  offline: boolean;
  locale: string;
  onOpen: () => void;
}) {
  const c = useStrings().careers;
  const b = c.board;
  const movable = canWrite && !isFinal(a.status);
  return (
    <article
      data-applicant={a.id}
      data-status={a.status}
      className="flex min-w-0 flex-col gap-2 rounded-[14px] border border-border bg-card p-3 shadow-card"
    >
      <span className="flex min-w-0 items-center gap-2">
        <StudentPhoto name={a.fullName || '?'} url={applicantPhotoUrl(a)} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold text-foreground">{a.fullName || b.profile}</span>
          <span className="truncate text-meta text-muted-foreground">{a.headline || a.city}</span>
        </span>
      </span>
      <span className="text-meta text-muted-foreground">
        {[a.city, b.years(a.experienceYears)].filter(Boolean).join(' · ')}
      </span>
      <span className="text-meta text-muted-foreground">{b.applied(dayText(a.submittedAt, locale))}</span>
      {a.interviewAt ? <span className="text-meta font-semibold text-foreground">{b.interviewOn(whenText(a.interviewAt, locale))}</span> : null}
      <Badge tone={a.status === 'hired' ? 'paid' : a.status === 'not_selected' ? 'highRisk' : a.status === 'withdrawn' ? 'skipped' : 'selected'} className="w-fit">
        {c.statuses[a.status]}
      </Badge>
      {isFinal(a.status) ? (
        <span data-part="no-move" className="text-meta text-muted-foreground">
          {a.status === 'hired' ? b.hiredNote : b.withdrawnCard}
        </span>
      ) : null}
      <span className="flex flex-wrap gap-2">
        <Button variant="secondary" size="xs" data-action="open" onClick={onOpen}>
          <UserRound aria-hidden="true" /> {b.profile}
        </Button>
        {movable ? (
          <Button variant="outline" size="xs" data-action="move" disabled={offline} onClick={onOpen}>
            <MoveRight aria-hidden="true" /> {b.move}
          </Button>
        ) : null}
      </span>
    </article>
  );
}

function ApplicantDialog({
  source,
  summary,
  canWrite,
  offline,
  onClose,
  onSeen,
  onMoved,
}: {
  source: CareersSource;
  summary: Applicant;
  canWrite: boolean;
  offline: boolean;
  onClose: () => void;
  onSeen: (a: Applicant) => void;
  onMoved: (a: Applicant) => void;
}) {
  const c = useStrings().careers;
  const p = c.person;
  const locale = useLanguage()?.locale ?? 'en';
  const [detail, setDetail] = useState<Applicant | null>(null);
  const [failed, setFailed] = useState(false);
  const [target, setTarget] = useState<MoveStatus | null>(null);
  const [note, setNote] = useState('');
  const [interviewAt, setInterviewAt] = useState('');
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [resumeProblem, setResumeProblem] = useState('');

  useEffect(() => {
    let live = true;
    // With write access this is also what marks a submitted application viewed.
    source.applicant(summary.id).then(
      (next) => {
        if (!live) return;
        setDetail(next);
        onSeen(next);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
    // Opened once per applicant; the board keys this dialog on the id.
  }, [source, summary.id]);

  const a = detail ?? summary;
  const targets = moveTargets(a.status);
  const movable = canWrite && targets.length > 0;
  const needsWhen = target === 'interview' && !interviewAt;

  const send = () => {
    setTried(true);
    setProblem('');
    if (!target || needsWhen) return;
    setSending(true);
    source
      .move(a.id, {
        status: target,
        note: note.trim() || null,
        ...(target === 'interview' ? { interviewAt: `${interviewAt}:00+05:30` } : {}),
      })
      .then(onMoved, (error: unknown) => setProblem(explain(c, error)))
      .finally(() => setSending(false));
  };

  const download = () => {
    setDownloading(true);
    setResumeProblem('');
    source
      .resume(a.id, a.resumeFileName ?? 'resume')
      .then(
        (file) => saveFile(file.blob, file.fileName),
        (error: unknown) => setResumeProblem(error instanceof CareersError && error.status === 0 ? c.offlineWrite : c.resume.failed),
      )
      .finally(() => setDownloading(false));
  };

  const row = (label: string, value: string | string[]) => {
    const text = Array.isArray(value) ? value.join(', ') : value;
    return (
      <div className="flex flex-col gap-0.5">
        <dt className="text-meta font-semibold text-muted-foreground">{label}</dt>
        <dd className="m-0 whitespace-pre-wrap text-body text-foreground">{text || p.none}</dd>
      </div>
    );
  };

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-2xl" data-part="applicant">
        <DialogHeader className="flex-row items-center gap-3">
          <StudentPhoto name={a.fullName || '?'} url={applicantPhotoUrl(a)} size="lg" />
          <span className="flex min-w-0 flex-col gap-1">
            <DialogTitle>{a.fullName || c.board.profile}</DialogTitle>
            <DialogDescription>{c.statuses[a.status]}</DialogDescription>
          </span>
        </DialogHeader>

        {failed ? (
          <p role="alert" data-part="profile-failed" className="m-0 text-destructive">{p.failed}</p>
        ) : detail === null ? (
          <p data-part="profile-loading" className="m-0 text-muted-foreground">{p.loading}</p>
        ) : (
          <div className="flex flex-col gap-4 pt-2" data-part="profile">
            <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {row(p.contact, [detail.email ?? '', detail.phone ?? ''].filter(Boolean))}
              {row(p.headline, detail.headline)}
              {row(p.city, detail.city)}
              {row(p.experience, c.board.years(detail.experienceYears))}
              {row(p.subjects, detail.subjects)}
              {row(p.boards, detail.boards.map((x) => x.toUpperCase()))}
              {row(p.qualifications, detail.qualifications)}
              {row(p.expected, detail.expectedMonthly === null ? '' : `₹${detail.expectedMonthly.toLocaleString('en-IN')}`)}
              {row(p.notice, p.noticeDays(detail.noticeDays))}
            </dl>
            {row(p.about, detail.about)}
            {row(p.coverNote, detail.coverNote)}
            {Object.keys(detail.answers).length > 0 ? (
              <div className="flex flex-col gap-1.5" data-part="answers">
                <span className="text-meta font-semibold text-muted-foreground">{p.answers}</span>
                {Object.entries(detail.answers).map(([question, answer]) => (
                  <p key={question} className="m-0 text-body"><span className="font-semibold">{question}</span>: {answer}</p>
                ))}
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5" data-part="resume">
              {detail.resumeFileName ? (
                <>
                  <span className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" size="sm" data-action="resume" disabled={downloading || offline} onClick={download}>
                      <Download aria-hidden="true" /> {downloading ? c.resume.downloading : c.resume.download}
                    </Button>
                    <span className="text-meta text-muted-foreground">{detail.resumeFileName}</span>
                  </span>
                  <span className="text-meta text-muted-foreground">{c.resume.note}</span>
                </>
              ) : (
                <span className="flex items-center gap-2 text-muted-foreground"><FileX className="size-4" aria-hidden="true" /> {c.resume.none}</span>
              )}
              {resumeProblem ? <span role="alert" data-part="resume-problem" className="text-meta font-semibold text-destructive">{resumeProblem}</span> : null}
            </div>

            <div className="flex flex-col gap-1.5" data-part="timeline">
              <span className="text-meta font-semibold text-muted-foreground">{p.timeline}</span>
              <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
                {detail.timeline.map((step, i) => (
                  <li key={`${step.status}-${step.at}-${i}`} className="flex flex-col rounded-[10px] bg-muted/60 px-3 py-1.5" data-step={step.status}>
                    <span className="text-body font-semibold">{c.statuses[step.status]} <span className="font-normal text-muted-foreground">· {whenText(step.at, locale)}</span></span>
                    {step.note ? <span className="text-meta text-muted-foreground">{step.note}</span> : null}
                  </li>
                ))}
              </ol>
            </div>

            {movable ? (
              <div className="flex flex-col gap-3 rounded-[14px] border border-border p-3" data-part="move-form">
                <CardTitle>{c.moveForm.title}</CardTitle>
                <div className="flex flex-col gap-1.5">
                  <span className="text-body font-medium text-[var(--cos-color-text-secondary)]">{c.moveForm.to}</span>
                  <span className="flex flex-wrap gap-1.5" role="group" aria-label={c.moveForm.to}>
                    {targets.map((s) => (
                      <button
                        key={s}
                        type="button"
                        data-move-to={s}
                        aria-pressed={target === s}
                        onClick={() => setTarget(s)}
                        className={
                          'rounded-full border px-3 py-1 text-meta font-semibold ' +
                          (target === s ? 'border-[#0A66FF] bg-[#0A66FF] text-white' : 'border-border bg-card text-muted-foreground hover:text-foreground')
                        }
                      >
                        {c.statuses[s]}
                      </button>
                    ))}
                  </span>
                  {tried && !target ? <span role="alert" data-error="target" className="text-meta font-semibold text-destructive">{c.moveForm.pick}</span> : null}
                </div>
                {target === 'interview' ? (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-body font-medium text-[var(--cos-color-text-secondary)]">{c.moveForm.interviewAt}</span>
                    <DateTimeInput value={interviewAt} onChange={setInterviewAt} locale={locale} data-field="interviewAt" />
                    {tried && needsWhen ? <span role="alert" data-error="interviewAt" className="text-meta font-semibold text-destructive">{c.moveForm.interviewNeeded}</span> : null}
                  </div>
                ) : null}
                <Field label={c.moveForm.note} hint={c.moveForm.noteHint}>
                  <Textarea value={note} maxLength={500} rows={3} data-field="note" onChange={(e) => setNote(e.target.value)} />
                </Field>
                {problem ? (
                  <p role="alert" data-part="problem" className="m-0 rounded-[14px] border border-destructive/40 p-3 font-semibold text-destructive">{problem}</p>
                ) : null}
                <div className="flex justify-end">
                  <Button data-action="send-move" disabled={sending || offline} onClick={send}>
                    {sending ? c.moveForm.sending : c.moveForm.send}
                  </Button>
                </div>
              </div>
            ) : (
              <CardDescription data-part="not-movable">
                {!canWrite ? c.readOnly : isFinal(a.status) ? (a.status === 'hired' ? c.board.hiredNote : c.board.withdrawnCard) : ''}
              </CardDescription>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
