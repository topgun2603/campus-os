import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Checkbox, Input, Select } from '../ui/index.js';
import { GoLink, useGo } from '../lib/go.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { MarkEntryStrings } from '../i18n/mark-entry.strings.js';
import { useModules } from '../shell/modules-context.js';
import { useTenant } from '../shell/tenant-context.js';
import { isOffline, levelOf } from './studio.js';
import { PublishDialog, RecallDialog, failureOf } from './MarkDialogs.js';
import { changedRows, countsOf, draftOf, entriesOf, showStamp, typed } from './marks.js';
import type { MarkDraft } from './marks.js';
import { MarkError } from './marks.source.js';
import type { DateSheet, MarkRow, MarkSheet, MarkSource, SectionChoice } from './marks.source.js';

/**
 * Mark entry, /exams/marks (S4-WEB-103): a grid per paper and section, in the
 * API's roll order, saved in batches, and published by the teacher who entered
 * it (ADR-0034: no HOD sign-off, no approver queue).
 *
 * What is offered follows the person's grant and never a role name:
 * `exams_grading` R reads, W or A writes and publishes. The API still decides
 * which rows are `writable` and refuses a publish the person may not make; its
 * own sentence is said in the dialog.
 */

const GRID = 'grid grid-cols-[8rem_minmax(10rem,1.4fr)_9rem_6rem_minmax(8rem,1fr)_8rem] items-center gap-3';

export function markStatus({
  t,
  hasExam,
  dateSheet,
  papers,
  sheet,
  failure,
  offline,
  roles,
  onPlanner,
  onRetry,
}: {
  t: MarkEntryStrings;
  hasExam: boolean;
  dateSheet: DateSheet | null;
  papers: number;
  sheet: MarkSheet | null;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onPlanner: () => void;
  onRetry: () => void;
}): ScreenStatus {
  if (!hasExam) return { kind: 'empty', what: t.noExam, action: t.backToPlanner, onAction: onPlanner };
  if (failure !== null) {
    if (failure === 403) return { kind: 'noPermission', module: 'exams grading', roles: [...roles], onRefused: () => undefined };
    return {
      kind: 'error',
      what: offline || failure === 0 ? t.offline : t.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!dateSheet) return { kind: 'loading' };
  if (papers === 0) return { kind: 'empty', what: t.noPapers, action: t.backToPlanner, onAction: onPlanner, note: t.noPapersLead };
  if (!sheet) return { kind: 'loading' };
  return { kind: 'ready' };
}

export function MarkEntryScreen({
  source,
  examId,
  initialPaperId,
  initialSectionId,
}: {
  source: MarkSource;
  examId: string | undefined;
  initialPaperId?: string | undefined;
  initialSectionId?: string | undefined;
}) {
  const t = useStrings().markEntry;
  const locale = useLanguage()?.locale ?? 'en';
  const { user } = useTenant();
  const modules = useModules();
  const go = useGo();
  const level = levelOf(modules);
  // No modules context is a test or a context that failed to load: everything shows, as the router's gate does.
  const canWrite = level === undefined || level === 'W' || level === 'A';

  const [dateSheet, setDateSheet] = useState<DateSheet | null>(null);
  const [sections, setSections] = useState<SectionChoice[]>([]);
  const [paperId, setPaperId] = useState(initialPaperId ?? '');
  const [sectionId, setSectionId] = useState(initialSectionId || 'all');
  const [sheet, setSheet] = useState<MarkSheet | null>(null);
  const [drafts, setDrafts] = useState<Record<string, MarkDraft>>({});
  const [refused, setRefused] = useState<Record<string, 'over' | 'format'>>({});
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<'publish' | 'recall' | null>(null);
  const token = useRef(0);
  // The section list has its own: reading a paper's sheet starts while the
  // sections are still on their way, and must not make them look stale
  // (owner, 2026-11-17: the filter held only All sections).
  const sectionsToken = useRef(0);
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sync = () => setOffline(isOffline());
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  const adopt = useCallback((next: MarkSheet) => {
    setSheet(next);
    setDrafts(Object.fromEntries(next.rows.map((r) => [r.studentId, draftOf(r)])));
    setRefused({});
  }, []);

  const papers = useMemo(() => (dateSheet?.rows ?? []).filter((r) => r.status === 'signed_off'), [dateSheet]);

  // The exam's date sheet and the class's sections.
  const readExam = useCallback(() => {
    if (!examId) return;
    const mine = ++token.current;
    setFailure(null);
    setDateSheet(null);
    setSheet(null);
    source
      .dateSheet(examId)
      .then((ds) => {
        if (mine !== token.current) return;
        setDateSheet(ds);
        const open = ds.rows.filter((r) => r.status === 'signed_off');
        setPaperId((current) => (open.some((r) => r.paperId === current) ? current : (open[0]?.paperId ?? '')));
        const asked = ++sectionsToken.current;
        source
          .sections(ds.classId)
          .then((list) => {
            if (asked === sectionsToken.current) setSections(list);
          })
          .catch(() => undefined);
      })
      .catch((e: unknown) => {
        if (mine !== token.current) return;
        setFailure(e instanceof MarkError ? e.status : 0);
        setOffline(isOffline());
      });
  }, [source, examId]);
  useEffect(readExam, [readExam]);

  // The chosen paper's sheet.
  const readSheet = useCallback(() => {
    if (!paperId || !dateSheet) return;
    const mine = ++token.current;
    setFailure(null);
    setSheet(null);
    source
      .sheet(paperId)
      .then((next) => {
        if (mine !== token.current) return;
        adopt(next);
        setLoadedAt(new Date());
      })
      .catch((e: unknown) => {
        if (mine !== token.current) return;
        setFailure(e instanceof MarkError ? e.status : 0);
        setOffline(isOffline());
      });
  }, [source, paperId, dateSheet, adopt]);
  useEffect(readSheet, [readSheet]);

  const retry = () => (dateSheet ? readSheet() : readExam());

  const rows = sheet?.rows ?? [];
  const shown = useMemo(() => (sectionId === 'all' ? rows : rows.filter((r) => r.sectionId === sectionId)), [rows, sectionId]);
  const changed = useMemo(() => changedRows(rows, drafts), [rows, drafts]);
  const counts = useMemo(() => countsOf(rows), [rows]);
  const isPublished = sheet?.status === 'published';
  const editable = canWrite && !offline && !!sheet?.open && !isPublished;
  const total = sheet?.totalMarks ?? 0;

  const status = markStatus({
    t,
    hasExam: !!examId,
    dateSheet,
    papers: papers.length,
    sheet,
    failure,
    offline,
    roles: user.roles,
    onPlanner: () => go('/exams/planner'),
    onRetry: retry,
  });

  const setDraft = (studentId: string, change: Partial<MarkDraft>) => {
    setNotice(null);
    setProblem(null);
    setDrafts((all) => ({ ...all, [studentId]: { ...(all[studentId] as MarkDraft), ...change } }));
  };

  const onMarks = (row: MarkRow, text: string) => {
    const next = typed(text, total);
    if (!next.ok) {
      setRefused((all) => ({ ...all, [row.studentId]: next.reason }));
      return;
    }
    setRefused((all) => {
      const { [row.studentId]: _gone, ...rest } = all;
      return rest;
    });
    setDraft(row.studentId, { marks: next.text });
  };

  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const boxes = [...(grid.current?.querySelectorAll<HTMLInputElement>('input[data-field="marks"]:not(:disabled)') ?? [])];
    boxes[boxes.indexOf(event.currentTarget) + 1]?.focus();
  };

  const save = async () => {
    if (!sheet || saving) return;
    const { entries, incomplete } = entriesOf(rows, drafts);
    if (incomplete.length > 0) return setProblem(t.incomplete);
    if (entries.length === 0) return setProblem(t.nothingToSave);
    setSaving(true);
    setProblem(null);
    try {
      adopt(await source.save(sheet.paperId, entries));
      setNotice(t.saved(entries.length));
    } catch (e) {
      setProblem(failureOf(t, e));
      setOffline(isOffline());
    } finally {
      setSaving(false);
    }
  };

  const publish = async () => {
    if (!sheet) return;
    adopt(await source.release(sheet.paperId));
    setDialog(null);
    setNotice(t.publishDialog.done);
  };

  const recall = async (reason: string) => {
    if (!sheet) return;
    adopt(await source.recall(sheet.paperId, reason));
    setDialog(null);
    setNotice(t.published.recalled);
  };

  const options = useMemo(
    () =>
      (dateSheet?.rows ?? []).map((r) => {
        const open = r.status === 'signed_off';
        return {
          value: r.paperId,
          label: open ? r.subjectName : `${r.subjectName} (${t.notPublishedYet})`,
          ...(open ? {} : { disabled: true }),
        };
      }),
    [dateSheet, t],
  );

  const ready = status.kind === 'ready';

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="mark-entry">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.title}</h1>
          <p className="m-0 mt-1 max-w-[80ch] text-body text-muted-foreground" data-part="mark-context">
            {dateSheet ? t.forClass(dateSheet.examName, dateSheet.className) : t.lead}
          </p>
        </span>
        <GoLink
          to="/exams/planner"
          className="inline-flex h-9 items-center rounded-chip border border-border-strong bg-card px-4 text-body font-medium"
          data-action="back-to-planner"
        >
          {t.backToPlanner}
        </GoLink>
      </header>

      {dateSheet && papers.length > 0 ? (
        <div className="flex flex-wrap items-end gap-[var(--cos-space-tight)]" data-part="filters">
          <Select
            label={t.subject}
            value={paperId}
            onChange={(v) => {
              setNotice(null);
              setPaperId(v);
            }}
            options={options}
            disabled={changed.length > 0}
            className="w-64"
            data={{ 'data-filter': 'mark-paper' }}
          />
          <Select
            label={t.section}
            value={sectionId}
            onChange={setSectionId}
            options={[{ value: 'all', label: t.allSections }, ...sections.map((s) => ({ value: s.id, label: s.name }))]}
            className="w-48"
            data={{ 'data-filter': 'mark-section' }}
          />
          {changed.length > 0 ? (
            <span className="text-meta text-muted-foreground" data-part="subject-locked">
              {t.subjectLocked}
            </span>
          ) : null}
        </div>
      ) : null}

      {offline && sheet ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="offline-writes">
          {t.offlineWrites}
        </p>
      ) : null}

      <AnimatePresence initial={false}>
        {sheet && isPublished ? (
          <motion.div
            key="published"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-muted px-4 py-3"
            data-part="published-banner"
          >
            <span className="min-w-0">
              <p className="m-0 text-body font-semibold">
                {sheet.signedOffBy
                  ? t.published.banner(sheet.signedOffBy, showStamp(sheet.publishedAt, locale))
                  : t.published.bannerNoWho(showStamp(sheet.publishedAt, locale))}
              </p>
              <p className="m-0 text-meta text-muted-foreground">{t.published.readOnly}</p>
            </span>
            {canWrite ? (
              <Button size="sm" variant="secondary" disabled={offline} onClick={() => setDialog('recall')} data-action="recall-marks">
                {t.published.recall}
              </Button>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {ready && sheet ? (
        <div className="flex flex-wrap items-center justify-between gap-3" data-part="sheet-bar">
          <span className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
            <Badge tone={isPublished ? 'paid' : 'pending'} data-part="sheet-status">
              {t.statuses[sheet.status]}
            </Badge>
            <span>{t.outOf(total)}</span>
            {changed.length > 0 ? <span data-part="unsaved-count">{t.unsavedCount(changed.length)}</span> : null}
            {!canWrite ? <span data-part="reader-note">{t.readerNote}</span> : null}
          </span>
          {canWrite && !isPublished ? (
            <span className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={offline || saving}
                onClick={() => setDialog('publish')}
                data-action="publish-marks"
              >
                {t.publish}
              </Button>
              <Button size="sm" disabled={offline || saving || changed.length === 0 || !sheet.open} onClick={save} data-action="save-marks">
                {saving ? t.saving : t.save}
              </Button>
            </span>
          ) : null}
        </div>
      ) : null}
      <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="mark-notice">
        {problem ? <span className="text-destructive" data-part="mark-problem">{problem}</span> : notice}
      </p>

      <Screen
        status={status}
        {...(offline && sheet && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<MarkSkeleton />}
      >
        <div ref={grid} className="flex flex-col gap-1" data-part="mark-grid" role="table" aria-label={t.title}>
          <div className={`${GRID} px-3 text-meta font-semibold text-muted-foreground`} role="row">
            <span role="columnheader">{t.columns.roll}</span>
            <span role="columnheader">{t.columns.student}</span>
            <span role="columnheader">{t.columns.marks}</span>
            <span role="columnheader">{t.columns.absent}</span>
            <span role="columnheader">{t.columns.remark}</span>
            <span role="columnheader">{t.columns.result}</span>
          </div>
          {shown.length === 0 ? (
            <p className="m-0 p-3 text-body text-muted-foreground" data-part="no-rows">
              {t.noRows}
            </p>
          ) : (
            shown.map((row) => (
              <GridRow
                key={row.studentId}
                t={t}
                row={row}
                draft={drafts[row.studentId] ?? draftOf(row)}
                unsaved={changed.some((c) => c.studentId === row.studentId)}
                refusal={refused[row.studentId]}
                total={total}
                editable={editable && row.writable}
                onMarks={(text) => onMarks(row, text)}
                onAbsent={(absent) => {
                  setRefused(({ [row.studentId]: _gone, ...rest }) => rest);
                  setDraft(row.studentId, absent ? { absent: true, marks: '' } : { absent: false });
                }}
                onRemark={(remark) => setDraft(row.studentId, { remark })}
                onEnter={onEnter}
              />
            ))
          )}
        </div>
      </Screen>

      {dialog === 'publish' && sheet ? (
        <PublishDialog t={t} counts={counts} unsaved={changed.length > 0} onPublish={publish} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === 'recall' ? <RecallDialog t={t} onRecall={recall} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

/** Grey rows the real ones replace, in the grid's own columns so nothing moves when the marks land. */
function MarkSkeleton() {
  return (
    <div className="flex flex-col gap-1" data-part="mark-skeleton">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className={`${GRID} rounded-chip border border-border bg-card px-3 py-2`}>
          <Skeleton width="70%" height={14} />
          <Skeleton width="60%" height={14} />
          <Skeleton width="100%" height={36} />
          <Skeleton width={20} height={20} />
          <Skeleton width="100%" height={36} />
          <Skeleton width="50%" height={20} />
        </div>
      ))}
    </div>
  );
}

function GridRow({
  t,
  row,
  draft,
  unsaved,
  refusal,
  total,
  editable,
  onMarks,
  onAbsent,
  onRemark,
  onEnter,
}: {
  t: MarkEntryStrings;
  row: MarkRow;
  draft: MarkDraft;
  unsaved: boolean;
  refusal: 'over' | 'format' | undefined;
  total: number;
  editable: boolean;
  onMarks: (text: string) => void;
  onAbsent: (absent: boolean) => void;
  onRemark: (text: string) => void;
  onEnter: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const result = row.absent ? (
    <Badge tone="skipped">{t.absentChip}</Badge>
  ) : row.passed === null ? null : (
    <Badge tone={row.passed ? 'paid' : 'highRisk'}>
      {[row.grade, row.passed ? t.passed : t.failedPaper].filter(Boolean).join(' · ')}
    </Badge>
  );
  return (
    <div
      className={`${GRID} rounded-chip border bg-card px-3 py-2 ${unsaved ? 'border-[var(--cos-pill-pending-ink)]' : 'border-border'}`}
      role="row"
      data-student={row.studentId}
      data-unsaved={unsaved ? 'true' : 'false'}
      data-writable={row.writable ? 'true' : 'false'}
    >
      <span className="text-meta text-muted-foreground" role="cell">
        {row.admissionNo}
      </span>
      <span className="min-w-0 text-body font-semibold" role="cell">
        {row.studentName}
        {unsaved ? (
          <Badge tone="pending" className="ml-2" data-part="unsaved-chip">
            {t.unsaved}
          </Badge>
        ) : null}
        {!row.writable ? <span className="ml-2 text-meta font-normal text-muted-foreground">{t.readOnlyRow}</span> : null}
      </span>
      <span className="flex flex-col gap-0.5" role="cell">
        <Input
          inputMode="decimal"
          autoComplete="off"
          value={draft.marks}
          disabled={!editable || draft.absent}
          aria-label={t.marksLabel(row.studentName)}
          aria-invalid={refusal ? true : undefined}
          placeholder={t.outOf(total)}
          onChange={(e) => onMarks(e.target.value)}
          onKeyDown={onEnter}
          data-field="marks"
        />
        {refusal ? (
          <span className="text-meta text-destructive" role="alert" data-part="mark-refused">
            {refusal === 'over' ? t.overMax(total) : t.notNumber}
          </span>
        ) : null}
      </span>
      <span role="cell">
        <Checkbox
          checked={draft.absent}
          disabled={!editable}
          aria-label={t.absentLabel(row.studentName)}
          onCheckedChange={(c) => onAbsent(c === true)}
          data-field="absent"
        />
      </span>
      <span role="cell">
        <Input
          value={draft.remark}
          disabled={!editable}
          aria-label={t.remarkLabel(row.studentName)}
          placeholder={t.remarkPlaceholder}
          maxLength={200}
          onChange={(e) => onRemark(e.target.value)}
          data-field="remark"
        />
      </span>
      <span role="cell" data-part="result">
        {result}
      </span>
    </div>
  );
}
