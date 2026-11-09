import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Download, FileX, MoveRight, UserRound } from 'lucide-react';
import { useTenant } from '../shell/tenant-context.js';
import { Screen, type ScreenStatus } from '../components/index.js';
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardTitle,
  Checkbox,
  DateTimeInput,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Skeleton,
  Textarea,
} from '../ui/index.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { CareersStrings } from '../i18n/careers.strings.js';
import { StudentPhoto } from '../students/StudentPhoto.js';
import {
  applicantPhotoUrl,
  CareersError,
  COLUMNS,
  groupApplicants,
  isFinal,
  moveTargets,
  type Applicant,
  type ApplicantFit,
  type ApplicantPage,
  type CareersSource,
  type Column,
  type MoveResult,
  type MoveStatus,
  type Posting,
} from './careers.source.js';
import {
  activeCount,
  blankFilter,
  bulkSummary,
  clearedFilter,
  fitBand,
  fitWords,
  lackingTraining,
  type ApplicantFilter,
} from './careers.filter.js';
import { ApplicantFilters } from './ApplicantFilters.js';
import { ageFrom, dayText, explain, monthRange, monthText, newestFirst, rupeesText, saveFile, tenure, whenText } from './careers.format.js';

/** How long the filters rest before the API is asked again. */
const FILTER_PAUSE = 300;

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
  const [page, setPage] = useState<ApplicantPage | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [done, setDone] = useState('');
  // What the bar shows, and what was last asked for: the second follows the first after a pause.
  const [filter, setFilter] = useState<ApplicantFilter>(blankFilter);
  const [applied, setApplied] = useState<ApplicantFilter>(filter);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState(false);
  const [interviewAt, setInterviewAt] = useState('');
  const [tried, setTried] = useState(false);
  const [moving, setMoving] = useState(false);
  const [result, setResult] = useState<{ moved: string; skipped: string[] } | null>(null);
  const [bulkProblem, setBulkProblem] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportProblem, setExportProblem] = useState('');
  const token = useRef(0);

  useEffect(() => {
    if (filter === applied) return undefined;
    const timer = setTimeout(() => setApplied(filter), FILTER_PAUSE);
    return () => clearTimeout(timer);
  }, [filter, applied]);

  const load = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    // The page already on screen stays while a new filter is asked for: the bar must not vanish under the typing.
    setLoading(true);
    source.applicants(posting.id, applied).then(
      (next) => {
        if (mine !== token.current) return;
        setPage(next);
        setLoading(false);
      },
      (error: unknown) => {
        if (mine !== token.current) return;
        setPage(null);
        setLoading(false);
        setFailure(error instanceof CareersError ? error.status : 0);
      },
    );
  }, [source, posting.id, applied]);
  useEffect(load, [load]);

  const list = page?.items ?? null;
  const replace = (next: Applicant) =>
    setPage((before) => (before ? { ...before, items: before.items.map((a) => (a.id === next.id ? { ...a, ...next } : a)) } : before));

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: c.module, roles: [...user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: b.loadFailed, wrote: 'nothing', traceId: `careers-applicants-${failure}`, onRetry: load }
        : page === null
          ? { kind: 'loading' }
          : page.total === 0
            ? { kind: 'empty', what: b.none, action: b.retry, onAction: load }
            : { kind: 'ready' };

  const lanes = list ? groupApplicants(list) : null;
  const shown: (Column | 'withdrawn')[] = lanes ? [...COLUMNS, ...(lanes.withdrawn.length > 0 ? (['withdrawn'] as const) : [])] : [...COLUMNS];
  const current = list?.find((a) => a.id === open) ?? null;
  const canMove = (a: Applicant) => canWrite && !isFinal(a.status);
  // Only people still on the page and still movable stay selected.
  const picked = (list ?? []).filter((a) => selected.has(a.id) && canMove(a));
  const filtered = activeCount(applied) > 0;

  const toggle = (ids: string[], on: boolean) =>
    setSelected((before) => {
      const next = new Set(before);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const moveSelected = (target: MoveStatus) => {
    setTried(true);
    setBulkProblem('');
    if (target === 'interview' && !interviewAt) return;
    setMoving(true);
    setResult(null);
    const ids = picked.map((a) => a.id);
    const names = new Map((list ?? []).map((a) => [a.id, a.fullName || b.profile]));
    const run = async (): Promise<MoveResult> => {
      const all: MoveResult = { moved: [], skipped: [] };
      // The API takes up to 100 at a time.
      for (let i = 0; i < ids.length; i += 100) {
        const part = await source.moveMany(posting.id, {
          ids: ids.slice(i, i + 100),
          status: target,
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(target === 'interview' ? { interviewAt: `${interviewAt}:00+05:30` } : {}),
        });
        all.moved.push(...part.moved);
        all.skipped.push(...part.skipped);
      }
      return all;
    };
    run()
      .then(
        (res) => {
          res.moved.forEach(replace);
          toggle(res.moved.map((a) => a.id), false);
          setResult(bulkSummary(c, target, res, (id) => names.get(id) ?? b.profile));
          setNote('');
          setInterviewAt('');
          setAsking(false);
          setTried(false);
          // The counts beside the filters moved with them.
          load();
        },
        (error: unknown) => {
          setBulkProblem(explain(c, error));
          load();
        },
      )
      .finally(() => setMoving(false));
  };

  const exportList = () => {
    setExporting(true);
    setExportProblem('');
    source
      .exportCsv(posting.id, applied)
      .then(
        (file) => saveFile(file.blob, file.fileName),
        (error: unknown) => setExportProblem(error instanceof CareersError && error.status === 0 ? c.offlineWrite : c.pipeline.export.failed),
      )
      .finally(() => setExporting(false));
  };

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
        {canWrite && page && page.total > 0 ? (
          <Button variant="outline" size="sm" data-action="export" disabled={exporting || offline} onClick={exportList}>
            <Download aria-hidden="true" /> {exporting ? c.pipeline.export.exporting : c.pipeline.export.label}
          </Button>
        ) : null}
      </header>

      {posting.takenDown ? (
        <p role="status" data-part="taken-down" className="m-0 rounded-[14px] border border-destructive/40 p-3 text-meta">
          <span className="block font-semibold text-destructive">{c.takenDown.byCampusOs}</span>
          {c.takenDown.reasonIs}: {posting.takenDown.reason}
        </p>
      ) : null}

      {exportProblem ? (
        <p role="alert" data-part="export-problem" className="m-0 rounded-[14px] border border-destructive/40 p-3 font-semibold text-destructive">
          {exportProblem}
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
        {lanes && page ? (
          <div className="flex flex-col gap-3">
            <ApplicantFilters filter={filter} onChange={setFilter} facets={page.facets} matching={page.matching} total={page.total} busy={loading} />

            {result ? (
              <div role="status" data-part="bulk-result" className="flex flex-col gap-1 rounded-[14px] border border-[var(--cos-tint-green-solid)] p-3">
                <span className="flex items-start justify-between gap-3">
                  <span className="font-semibold text-foreground" data-part="bulk-moved">{result.moved}</span>
                  <Button variant="ghost" size="xs" data-action="dismiss-result" onClick={() => setResult(null)}>
                    {c.pipeline.bulk.dismiss}
                  </Button>
                </span>
                {result.skipped.length > 0 ? (
                  <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-meta text-muted-foreground" data-part="bulk-skipped">
                    {result.skipped.map((line, i) => (
                      <li key={`${i}-${line}`} className={i === 0 ? 'font-semibold text-foreground' : ''}>{line}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {page.matching === 0 ? (
              <div data-part="no-match" className="flex flex-col items-center gap-3 rounded-[20px] border border-dashed border-border p-8 text-center">
                <p className="m-0 text-muted-foreground">{c.pipeline.noMatch}</p>
                {filtered ? (
                  <Button variant="secondary" size="sm" data-action="clear-filters-empty" onClick={() => setFilter(clearedFilter(filter))}>
                    {c.pipeline.clearFilters}
                  </Button>
                ) : null}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-6" data-part="lanes" aria-busy={loading}>
                {shown.map((lane) => {
                  const movable = lanes[lane].filter(canMove);
                  const ticked = movable.filter((a) => selected.has(a.id)).length;
                  return (
                    <section key={lane} data-lane={lane} className="flex min-w-0 flex-col gap-2 rounded-[20px] border border-border bg-card p-2">
                      <header className={`flex items-center justify-between gap-2 rounded-[14px] px-3 py-2 ${LANE[lane].head}`}>
                        <span className="flex min-w-0 items-center gap-2">
                          {movable.length > 0 ? (
                            <Checkbox
                              data-action="select-lane"
                              aria-label={c.pipeline.select.lane(b.columns[lane])}
                              checked={ticked === movable.length ? true : ticked > 0 ? 'indeterminate' : false}
                              disabled={offline}
                              onCheckedChange={(on) => toggle(movable.map((a) => a.id), on === true)}
                            />
                          ) : null}
                          <h3 className="m-0 text-body font-bold">{b.columns[lane]}</h3>
                        </span>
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
                          <ApplicantCard
                            key={a.id}
                            a={a}
                            canWrite={canWrite}
                            offline={offline}
                            locale={locale}
                            required={posting.requiredTraining}
                            selected={selected.has(a.id)}
                            onSelect={(on) => toggle([a.id], on)}
                            onOpen={() => setOpen(a.id)}
                          />
                        ))
                      )}
                    </section>
                  );
                })}
              </div>
            )}

            <AnimatePresence initial={false}>
              {canWrite && picked.length > 0 ? (
                <motion.div
                  key="bulk"
                  role="region"
                  aria-label={c.pipeline.bulk.label}
                  data-part="bulk-bar"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="sticky bottom-3 z-30 flex flex-col gap-2 rounded-[20px] border border-border bg-popover p-3 text-popover-foreground shadow-modal"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold" data-part="bulk-count">{c.pipeline.bulk.selected(picked.length)}</span>
                    <Button variant="ghost" size="xs" data-action="clear-selection" onClick={() => setSelected(new Set())}>
                      {c.pipeline.bulk.clear}
                    </Button>
                    <Input
                      className="min-w-[200px] flex-1 sm:max-w-sm"
                      value={note}
                      maxLength={500}
                      placeholder={c.pipeline.bulk.note}
                      aria-label={c.pipeline.bulk.note}
                      data-field="bulk-note"
                      onChange={(e) => setNote(e.target.value)}
                    />
                    <Button size="sm" data-action="bulk-shortlisted" disabled={moving || offline} onClick={() => moveSelected('shortlisted')}>
                      {c.pipeline.bulk.shortlist}
                    </Button>
                    <Button variant="outline" size="sm" data-action="bulk-interview" disabled={moving || offline} onClick={() => setAsking(!asking)}>
                      {c.pipeline.bulk.interview}
                    </Button>
                    <Button variant="destructive" size="sm" data-action="bulk-not_selected" disabled={moving || offline} onClick={() => moveSelected('not_selected')}>
                      {c.pipeline.bulk.notSelected}
                    </Button>
                  </div>
                  {asking ? (
                    <div className="flex flex-wrap items-end gap-2" data-part="bulk-interview-form">
                      <span className="flex flex-col gap-1">
                        <span className="text-meta font-semibold text-muted-foreground">{c.pipeline.bulk.interviewAt}</span>
                        <DateTimeInput value={interviewAt} onChange={setInterviewAt} locale={locale} data-field="bulk-interviewAt" />
                      </span>
                      <Button size="sm" data-action="bulk-confirm-interview" disabled={moving || offline} onClick={() => moveSelected('interview')}>
                        {moving ? c.pipeline.bulk.moving : c.pipeline.bulk.confirmInterview}
                      </Button>
                      <Button variant="ghost" size="sm" data-action="bulk-cancel-interview" onClick={() => setAsking(false)}>
                        {c.pipeline.bulk.cancel}
                      </Button>
                      {tried && !interviewAt ? <span role="alert" data-error="bulk-interviewAt" className="text-meta font-semibold text-destructive">{c.pipeline.bulk.interviewNeeded}</span> : null}
                    </div>
                  ) : null}
                  {bulkProblem ? (
                    <p role="alert" data-part="bulk-problem" className="m-0 font-semibold text-destructive">{bulkProblem}</p>
                  ) : null}
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        ) : null}
      </Screen>

      {current ? (
        <ApplicantDialog
          key={current.id}
          source={source}
          summary={current}
          required={posting.requiredTraining}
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

/** A small label: a training held, a language, a skill. */
function Chip({ children }: { children: ReactNode }) {
  return <span className="rounded-full bg-muted px-2 py-0.5 text-meta font-semibold text-muted-foreground">{children}</span>;
}

/** The name of a training or test; a kind this console does not know yet is shown as the API sent it. */
const kindText = (p: CareersStrings['person'], kind: string): string => (p.trainingKinds as Record<string, string>)[kind] ?? kind;

const FIT_TONE = {
  good: 'bg-[var(--cos-tint-green-bg)] text-[var(--cos-tint-green-ink)]',
  fair: 'bg-[var(--cos-tint-amber-bg)] text-[var(--cos-tint-amber-ink)]',
  low: 'bg-[var(--cos-tint-rose-bg)] text-[var(--cos-tint-rose-ink)]',
} as const;

/**
 * The fit score as a pill. The number is always there, so the colour is never
 * the only signal; what is met and what is missing come in words on hover or
 * focus, and to a screen reader as the pill's own name.
 */
function FitBadge({ fit, lacking }: { fit: ApplicantFit; lacking: readonly string[] }) {
  const c = useStrings().careers;
  const words = fitWords(c, fit, lacking);
  const band = fitBand(fit.score);
  return (
    <span className="group/fit relative ml-auto shrink-0" data-part="fit" data-band={band}>
      <button
        type="button"
        aria-label={[c.pipeline.fit.score(fit.score), words.meets, words.missing].filter(Boolean).join('. ')}
        className={`rounded-full px-2 py-0.5 text-meta font-bold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${FIT_TONE[band]}`}
      >
        <span aria-hidden="true">{fit.score}</span>
      </button>
      <span
        aria-hidden="true"
        data-part="fit-words"
        className="pointer-events-none absolute right-0 top-full z-20 mt-1 hidden w-56 flex-col gap-0.5 rounded-inner border border-border bg-popover p-2 text-meta text-popover-foreground shadow-modal group-focus-within/fit:flex group-hover/fit:flex"
      >
        {words.meets ? <span>{words.meets}</span> : null}
        {words.missing ? <span className="font-semibold">{words.missing}</span> : null}
      </span>
    </span>
  );
}

/** The fit in words, for the profile: the score, then what is met and what is missing. */
function FitDetail({ fit, lacking }: { fit: ApplicantFit; lacking: readonly string[] }) {
  const c = useStrings().careers;
  const words = fitWords(c, fit, lacking);
  return (
    <div className="flex flex-col gap-1 rounded-[14px] bg-muted/60 p-3" data-part="fit-detail" data-band={fitBand(fit.score)}>
      <span className="text-meta font-semibold text-muted-foreground">{c.pipeline.fit.title}</span>
      <span className="text-body font-semibold text-foreground">{c.pipeline.fit.score(fit.score)}</span>
      {words.meets ? <span className="text-body text-foreground">{words.meets}</span> : null}
      {words.missing ? <span className="text-body font-semibold text-foreground">{words.missing}</span> : null}
    </div>
  );
}

function ApplicantCard({
  a,
  canWrite,
  offline,
  locale,
  required,
  selected,
  onSelect,
  onOpen,
}: {
  a: Applicant;
  canWrite: boolean;
  offline: boolean;
  locale: string;
  required: readonly string[] | undefined;
  selected: boolean;
  onSelect: (on: boolean) => void;
  onOpen: () => void;
}) {
  const c = useStrings().careers;
  const b = c.board;
  const movable = canWrite && !isFinal(a.status);
  const now = [a.currentTitle, a.currentSchool].filter(Boolean).join(' · ');
  return (
    <article
      data-applicant={a.id}
      data-status={a.status}
      data-selected={selected ? 'true' : undefined}
      className="flex min-w-0 flex-col gap-2 rounded-[14px] border border-border bg-card p-3 shadow-card data-[selected=true]:border-primary"
    >
      <span className="flex min-w-0 items-center gap-2">
        {movable ? (
          <Checkbox
            data-action="select"
            aria-label={c.pipeline.select.card(a.fullName || b.profile)}
            checked={selected}
            disabled={offline}
            onCheckedChange={(on) => onSelect(on === true)}
          />
        ) : null}
        <StudentPhoto name={a.fullName || '?'} url={applicantPhotoUrl(a)} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold text-foreground">{a.fullName || b.profile}</span>
          <span className="truncate text-meta text-muted-foreground">{a.headline || a.city}</span>
        </span>
        {a.fit ? <FitBadge fit={a.fit} lacking={lackingTraining(required, a)} /> : null}
      </span>
      {now ? <span data-part="current" className="truncate text-meta text-foreground">{now}</span> : null}
      {a.trainingKinds.length > 0 ? (
        <span data-part="training-chips" className="flex flex-wrap gap-1">
          {a.trainingKinds.slice(0, 4).map((k) => (
            <Chip key={k}>{kindText(c.person, k)}</Chip>
          ))}
          {a.trainingKinds.length > 4 ? <Chip>+{a.trainingKinds.length - 4}</Chip> : null}
        </span>
      ) : null}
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
  required,
  canWrite,
  offline,
  onClose,
  onSeen,
  onMoved,
}: {
  source: CareersSource;
  summary: Applicant;
  required: readonly string[] | undefined;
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

  const age = ageFrom(a.dateOfBirth);
  // An application sent before the structured profile has only the qualifications text.
  const legacy = a.education.length === 0 && a.training.length === 0;
  const currentJob = [a.currentTitle, a.currentSchool].filter(Boolean).join(' · ');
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
            {summary.fit ? <FitDetail fit={summary.fit} lacking={lackingTraining(required, a)} /> : null}
            <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {row(p.contact, [detail.email ?? '', detail.phone ?? ''].filter(Boolean))}
              {detail.gender || age !== null
                ? row(p.gender, [detail.gender ? ((p.genders as Record<string, string>)[detail.gender] ?? detail.gender) : '', age !== null ? p.ageYears(age) : ''].filter(Boolean))
                : null}
              {currentJob ? row(p.currentJob, currentJob) : null}
              {row(p.headline, detail.headline)}
              {row(p.city, detail.city)}
              {row(p.experience, c.board.years(detail.experienceYears))}
              {row(p.subjects, detail.subjects)}
              {row(p.boards, detail.boards.map((x) => x.toUpperCase()))}
              {legacy ? row(p.qualifications, detail.qualifications) : null}
              {row(p.expected, detail.expectedMonthly === null ? '' : rupeesText(detail.expectedMonthly))}
              {detail.currentMonthly !== null ? row(p.currentPay, rupeesText(detail.currentMonthly)) : null}
              {row(p.notice, p.noticeDays(detail.noticeDays))}
            </dl>
            {detail.experience.length > 0 ? (
              <div className="flex flex-col gap-1.5" data-part="experience">
                <span className="text-meta font-semibold text-muted-foreground">{p.experienceHistory}</span>
                <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {newestFirst(detail.experience).map((e, i) => {
                    const span = tenure(e);
                    return (
                      <li key={`${e.school}-${e.from}-${i}`} className="flex flex-col rounded-[10px] bg-muted/60 px-3 py-1.5" data-job={e.current ? 'current' : 'past'}>
                        <span className="text-body font-semibold">{e.title} <span className="font-normal text-muted-foreground">· {[e.school, e.city].filter(Boolean).join(', ')}</span></span>
                        <span className="text-meta text-muted-foreground">
                          {monthRange(e, locale, p.present)} · {p.duration(span.years, span.months)} · {(c.types as Record<string, string>)[e.type] ?? e.type}
                        </span>
                        {e.boards.length > 0 || e.subjects.length > 0 || e.classes ? (
                          <span className="text-meta text-muted-foreground">
                            {[e.boards.map((x) => x.toUpperCase()).join(', '), e.subjects.join(', '), e.classes ? p.classes(e.classes) : ''].filter(Boolean).join(' · ')}
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              </div>
            ) : null}
            {detail.education.length > 0 ? (
              <div className="flex flex-col gap-1.5" data-part="education">
                <span className="text-meta font-semibold text-muted-foreground">{p.educationTitle}</span>
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {detail.education.map((e, i) => (
                    <li key={`${e.level}-${e.degree}-${i}`} className="flex flex-col rounded-[10px] bg-muted/60 px-3 py-1.5">
                      <span className="text-body font-semibold">{[e.degree || p.levels[e.level], e.specialisation].filter(Boolean).join(', ')}</span>
                      <span className="text-meta text-muted-foreground">
                        {[
                          [e.institution, e.university].filter(Boolean).join(', '),
                          e.pursuing ? p.pursuing : e.year ? String(e.year) : '',
                          e.mode ? p.modes[e.mode] : '',
                          e.score ? p.score(e.score) : '',
                        ].filter(Boolean).join(' · ')}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {detail.training.length > 0 ? (
              <div className="flex flex-col gap-1.5" data-part="training">
                <span className="text-meta font-semibold text-muted-foreground">{p.trainingTitle}</span>
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {detail.training.map((t, i) => (
                    <li key={`${t.kind}-${t.name}-${i}`} className="flex flex-col rounded-[10px] bg-muted/60 px-3 py-1.5">
                      <span className="text-body font-semibold">{t.name || kindText(p, t.kind)}</span>
                      <span className="text-meta text-muted-foreground">
                        {[
                          t.institution,
                          t.pursuing ? p.pursuing : t.year ? String(t.year) : '',
                          t.score ? p.score(t.score) : '',
                          t.validUntil ? p.validUntil(monthText(t.validUntil, locale)) : '',
                        ].filter(Boolean).join(' · ')}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {detail.languages.length > 0 ? (
              <div className="flex flex-col gap-1.5" data-part="languages">
                <span className="text-meta font-semibold text-muted-foreground">{p.languages}</span>
                <span className="flex flex-wrap gap-1.5">{detail.languages.map((x) => <Chip key={x}>{x}</Chip>)}</span>
              </div>
            ) : null}
            {detail.skills.length > 0 ? (
              <div className="flex flex-col gap-1.5" data-part="skills">
                <span className="text-meta font-semibold text-muted-foreground">{p.skills}</span>
                <span className="flex flex-wrap gap-1.5">{detail.skills.map((x) => <Chip key={x}>{x}</Chip>)}</span>
              </div>
            ) : null}
            {detail.preferredCities.length > 0 || detail.willingToRelocate ? (
              <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2" data-part="preferences">
                {detail.preferredCities.length > 0 ? row(p.preferredCities, detail.preferredCities) : null}
                {row(p.relocate, detail.willingToRelocate ? p.relocateYes : p.relocateNo)}
              </dl>
            ) : null}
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
