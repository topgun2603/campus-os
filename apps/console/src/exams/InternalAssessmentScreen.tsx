import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Input, Select } from '../ui/index.js';
import { GoLink, useGo } from '../lib/go.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { InternalStrings } from '../i18n/internal-assessment.strings.js';
import { useModules } from '../shell/modules-context.js';
import { useTenant, useYear, useYearChange } from '../shell/tenant-context.js';
import { isOffline, levelOf } from './studio.js';
import { showDay, yearChoices } from './planner.js';
import { AssessmentError } from './assessment.source.js';
import type { AssessmentClass, AssessmentStructure } from './assessment.source.js';
import { CellDialog, ConfirmAllDialog, PublishDialog, RecallDialog, failureOf } from './InternalDialogs.js';
import {
  baselineOf,
  cellKey,
  cellOf,
  countsOf,
  entriesOf,
  figureOf,
  inputsLine,
  isUnsaved,
  mergeDrafts,
  ruleOf,
  showStamp,
  toConfirm,
  typed,
} from './internal.js';
import type { InternalComponent, InternalRow, InternalSheet, InternalSource, SheetQuery } from './internal.source.js';

/**
 * Internal assessment, /exams/internal (S4-WEB-105): a section x subject x term
 * grid where attendance and homework marks arrive worked out from the registers,
 * the teacher confirms them or overrides one with a reason, types the manual
 * columns like mark entry, and publishes to parents. No HOD sits in between
 * (ADR-0034).
 *
 * What is offered follows the person's grant and never a role name:
 * `exams_grading` R reads, W or A writes and publishes. The API still decides
 * whether the sheet is `writable` for this person and refuses what the grant
 * does not reach; its own sentence is said in the dialog.
 */
export interface Failure {
  status: number;
  said: string;
}

export function internalStatus({
  t,
  structure,
  termCount,
  sectionCount,
  subjectCount,
  sheet,
  failure,
  offline,
  roles,
  onPlanner,
  onSchemes,
  onRetry,
}: {
  t: InternalStrings;
  structure: AssessmentStructure | null;
  termCount: number;
  sectionCount: number;
  subjectCount: number;
  sheet: InternalSheet | null;
  failure: Failure | null;
  offline: boolean;
  roles: readonly string[];
  onPlanner: () => void;
  onSchemes: () => void;
  onRetry: () => void;
}): ScreenStatus {
  if (failure !== null) {
    if (failure.status === 403) return { kind: 'noPermission', module: 'exams grading', roles: [...roles], onRefused: () => undefined };
    if (failure.status === 404) {
      return { kind: 'empty', what: failure.said || t.noScheme, action: t.openSchemes, onAction: onSchemes, note: t.noSchemeLead };
    }
    return {
      kind: 'error',
      what: offline || failure.status === 0 ? t.offline : t.failed,
      wrote: 'nothing',
      traceId: `web_${Date.now().toString(36)}`,
      onRetry,
    };
  }
  if (!structure) return { kind: 'loading' };
  if (termCount === 0) return { kind: 'empty', what: t.noTerms(structure.academicYear), action: t.backToPlanner, onAction: onPlanner, note: t.noTermsLead };
  if (sectionCount === 0) return { kind: 'empty', what: t.noSections, action: t.refresh, onAction: onRetry, note: t.noSectionsLead };
  if (subjectCount === 0) return { kind: 'empty', what: t.noSubjects, action: t.refresh, onAction: onRetry, note: t.noSubjectsLead };
  if (!sheet) return { kind: 'loading' };
  return { kind: 'ready' };
}

type DialogState =
  | { kind: 'cell'; row: InternalRow; component: InternalComponent }
  | { kind: 'confirmAll' }
  | { kind: 'publish' }
  | { kind: 'recall' };

export function InternalAssessmentScreen({
  source,
  initialSection,
  initialSubject,
  initialTerm,
}: {
  source: InternalSource;
  initialSection?: string | undefined;
  initialSubject?: string | undefined;
  initialTerm?: string | undefined;
}) {
  const t = useStrings().internal;
  const locale = useLanguage()?.locale ?? 'en';
  const { user, branch } = useTenant();
  const modules = useModules();
  const go = useGo();
  const level = levelOf(modules);
  // No modules context is a test or a context that failed to load: everything shows, as the router's gate does.
  const canWrite = level === undefined || level === 'W' || level === 'A';
  const branchId = branch?.id;

  const [year, setYear] = useYear();
  const [termChoice, setTermChoice] = useState(initialTerm ?? '');
  const [classChoice, setClassChoice] = useState('');
  const [sectionChoice, setSectionChoice] = useState(initialSection ?? '');
  const [subjectChoice, setSubjectChoice] = useState(initialSubject ?? '');
  const [structure, setStructure] = useState<AssessmentStructure | null>(null);
  const [sheet, setSheet] = useState<InternalSheet | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState<Record<string, 'over' | 'format'>>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const token = useRef(0);
  const sheetRef = useRef<InternalSheet | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  // The term was that year's; from here or from the header, another year has its own.
  useYearChange(year, () => {
    setNotice(null);
    setTermChoice('');
    setStructure(null);
  });

  useEffect(() => {
    const sync = () => setOffline(isOffline());
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  // ---- what the pickers stand on, from what the person chose and what the year has

  const terms = useMemo(
    () => (structure?.terms ?? []).filter((x) => !branchId || x.branchId === branchId).sort((a, b) => a.ordinal - b.ordinal),
    [structure, branchId],
  );
  const classes = useMemo<AssessmentClass[]>(
    () =>
      (structure?.classes ?? [])
        .filter((c) => !branchId || c.branchId === branchId)
        .filter((c) => c.sections.length > 0)
        .sort((a, b) => a.ordinal - b.ordinal),
    [structure, branchId],
  );
  const term = terms.find((x) => x.id === termChoice) ?? terms[0] ?? null;
  const klass =
    classes.find((c) => c.id === classChoice) ??
    classes.find((c) => c.sections.some((s) => s.id === sectionChoice)) ??
    classes[0] ??
    null;
  const section = klass?.sections.find((s) => s.id === sectionChoice) ?? klass?.sections[0] ?? null;
  const subjects = useMemo(() => (structure?.subjects ?? []).filter((s) => !!klass && s.classIds.includes(klass.id)), [structure, klass]);
  const subject = subjects.find((s) => s.id === subjectChoice) ?? subjects[0] ?? null;

  const query: SheetQuery | null = section && subject && term ? { sectionId: section.id, subjectId: subject.id, termId: term.id } : null;
  const queryKey = query ? `${query.sectionId}|${query.subjectId}|${query.termId}` : '';

  const fail = (mine: number) => (e: unknown) => {
    if (mine !== token.current) return;
    setFailure(e instanceof AssessmentError ? { status: e.status, said: e.said } : { status: 0, said: '' });
    setOffline(isOffline());
  };

  const adopt = useCallback((next: InternalSheet, fresh: boolean) => {
    setDrafts((current) => mergeDrafts(fresh ? null : sheetRef.current, current, next));
    sheetRef.current = next;
    setSheet(next);
    setRefused({});
  }, []);

  // The year's shape: terms, classes with sections, subjects.
  const readStructure = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    source
      .structure(year || undefined, branchId)
      .then((s) => {
        if (mine !== token.current) return;
        setStructure(s);
        if (year === '') setYear(s.academicYear);
      })
      .catch(fail(mine));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, year, branchId]);
  useEffect(readStructure, [readStructure]);

  // The chosen sheet.
  const readSheet = useCallback(() => {
    if (!query) return;
    const mine = ++token.current;
    setFailure(null);
    setSheet(null);
    sheetRef.current = null;
    source
      .sheet(query)
      .then((next) => {
        if (mine !== token.current) return;
        adopt(next, true);
        setLoadedAt(new Date());
      })
      .catch(fail(mine));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, queryKey, adopt]);
  useEffect(readSheet, [readSheet]);

  const retry = () => (query && structure ? readSheet() : readStructure());

  const years = useMemo(() => yearChoices(structure?.years ?? [], year), [structure, year]);
  const base = useMemo(() => (sheet ? baselineOf(sheet) : {}), [sheet]);
  const changed = useMemo(() => (sheet ? entriesOf(sheet, drafts).length : 0), [sheet, drafts]);
  const counts = useMemo(() => countsOf(sheet?.rows ?? []), [sheet]);
  const pending = useMemo(() => (sheet ? toConfirm(sheet) : 0), [sheet]);
  const isPublished = sheet?.status === 'published';
  const editable = canWrite && !offline && !!sheet?.writable && !isPublished;

  const status = internalStatus({
    t,
    structure,
    termCount: terms.length,
    sectionCount: classes.length,
    subjectCount: subjects.length,
    sheet,
    failure,
    offline,
    roles: user.roles,
    onPlanner: () => go('/exams/planner'),
    onSchemes: () => go('/settings/assessment'),
    onRetry: retry,
  });
  const ready = status.kind === 'ready';

  const choose = (set: (v: string) => void) => (v: string) => {
    setNotice(null);
    setProblem(null);
    set(v);
  };

  const onManual = (row: InternalRow, component: InternalComponent, text: string) => {
    const key = cellKey(row.studentId, component.id);
    const next = typed(text, component.maxMarks);
    if (!next.ok) {
      setRefused((all) => ({ ...all, [key]: next.reason }));
      return;
    }
    setRefused(({ [key]: _gone, ...rest }) => rest);
    setNotice(null);
    setProblem(null);
    setDrafts((all) => ({ ...all, [key]: next.text }));
  };

  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const column = event.currentTarget.dataset['component'];
    const boxes = [...(grid.current?.querySelectorAll<HTMLInputElement>(`input[data-field="manual"][data-component="${column}"]:not(:disabled)`) ?? [])];
    boxes[boxes.indexOf(event.currentTarget) + 1]?.focus();
  };

  const save = async () => {
    if (!sheet || !query || saving) return;
    const entries = entriesOf(sheet, drafts);
    if (entries.length === 0) return setProblem(t.nothingToSave);
    setSaving(true);
    setProblem(null);
    try {
      adopt(await source.save(query, entries), false);
      setNotice(t.saved(entries.length));
    } catch (e) {
      setProblem(failureOf(t, e));
      setOffline(isOffline());
    } finally {
      setSaving(false);
    }
  };

  const applyCell = async (row: InternalRow, component: InternalComponent, entry: { action: 'confirm' | 'override' | 'clear'; value?: number; reason?: string }) => {
    if (!query) return;
    adopt(await source.save(query, [{ studentId: row.studentId, componentId: component.id, ...entry }]), false);
    setDialog(null);
    setNotice(t.cellDialog.done);
  };

  const confirmAll = async () => {
    if (!query) return;
    const n = pending;
    adopt(await source.confirmAll(query), false);
    setDialog(null);
    setNotice(t.confirmAllDialog.done(n));
  };

  const publish = async () => {
    if (!query) return;
    adopt(await source.publish(query), false);
    setDialog(null);
    setNotice(t.publishDialog.done);
  };

  const recall = async (reason: string) => {
    if (!query) return;
    adopt(await source.recall(query, reason), false);
    setDialog(null);
    setNotice(t.published.recalled);
  };

  const components = sheet?.components ?? [];
  const template = `7rem minmax(10rem,1.4fr) ${components.map(() => 'minmax(8.5rem,1fr)').join(' ')} 7rem`;

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="internal-assessment">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.title}</h1>
          <p className="m-0 mt-1 max-w-[80ch] text-body text-muted-foreground" data-part="internal-context">
            {sheet ? t.forSheet(sheet.sectionName, sheet.subjectName, sheet.termName) : t.lead}
          </p>
        </span>
        <span className="flex flex-wrap gap-2">
          <GoLink
            to="/settings/assessment"
            className="inline-flex h-9 items-center rounded-chip border border-border-strong bg-card px-4 text-body font-medium"
            data-action="open-schemes"
          >
            {t.schemesLink}
          </GoLink>
          <GoLink
            to="/exams/planner"
            className="inline-flex h-9 items-center rounded-chip border border-border-strong bg-card px-4 text-body font-medium"
            data-action="back-to-planner"
          >
            {t.backToPlanner}
          </GoLink>
        </span>
      </header>

      {structure && terms.length > 0 && classes.length > 0 ? (
        <div className="flex flex-wrap items-end gap-[var(--cos-space-tight)]" data-part="filters">
          <Select
            label={t.year}
            value={year}
            onChange={(y) => {
              if (y && y !== year) setYear(y);
            }}
            options={years.map((y) => ({ value: y, label: y }))}
            disabled={changed > 0}
            className="w-36"
            data={{ 'data-filter': 'internal-year' }}
          />
          <Select
            label={t.term}
            value={term?.id ?? ''}
            onChange={choose(setTermChoice)}
            options={terms.map((x) => ({ value: x.id, label: x.name }))}
            disabled={changed > 0}
            className="w-40"
            data={{ 'data-filter': 'internal-term' }}
          />
          <Select
            label={t.klass}
            value={klass?.id ?? ''}
            onChange={(v) => {
              setNotice(null);
              setProblem(null);
              setClassChoice(v);
              setSectionChoice('');
              setSubjectChoice('');
            }}
            options={classes.map((c) => ({ value: c.id, label: c.name }))}
            disabled={changed > 0}
            className="w-44"
            data={{ 'data-filter': 'internal-class' }}
          />
          <Select
            label={t.section}
            value={section?.id ?? ''}
            onChange={choose(setSectionChoice)}
            options={(klass?.sections ?? []).map((s) => ({ value: s.id, label: s.name }))}
            disabled={changed > 0}
            className="w-32"
            data={{ 'data-filter': 'internal-section' }}
          />
          <Select
            label={t.subject}
            value={subject?.id ?? ''}
            onChange={choose(setSubjectChoice)}
            options={subjects.map((s) => ({ value: s.id, label: s.name }))}
            disabled={changed > 0 || subjects.length === 0}
            className="w-52"
            data={{ 'data-filter': 'internal-subject' }}
          />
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
                {sheet.publishedBy
                  ? t.published.banner(sheet.publishedBy, showStamp(sheet.publishedAt, locale))
                  : t.published.bannerNoWho(showStamp(sheet.publishedAt, locale))}
              </p>
              <p className="m-0 text-meta text-muted-foreground">{t.published.readOnly}</p>
            </span>
            {canWrite && sheet.writable ? (
              <Button size="sm" variant="secondary" disabled={offline} onClick={() => setDialog({ kind: 'recall' })} data-action="recall-marks">
                {t.published.recall}
              </Button>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {ready && sheet ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3" data-part="sheet-bar">
            <span className="flex flex-wrap items-center gap-2 text-meta text-muted-foreground">
              <Badge tone={isPublished ? 'paid' : 'pending'} data-part="sheet-status">
                {t.statuses[sheet.status]}
              </Badge>
              {sheet.from && sheet.to ? (
                <span data-part="sheet-window">{t.window(showDay(sheet.from, locale), showDay(sheet.to, locale))}</span>
              ) : null}
              {changed > 0 ? <span data-part="unsaved-count">{t.unsavedCount(changed)}</span> : null}
              {!canWrite ? <span data-part="reader-note">{t.readerNote}</span> : null}
            </span>
            {canWrite && sheet.writable && !isPublished ? (
              <span className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={offline || saving || pending === 0}
                  onClick={() => setDialog({ kind: 'confirmAll' })}
                  data-action="confirm-all"
                >
                  {t.confirmAll}
                </Button>
                <Button size="sm" variant="secondary" disabled={offline || saving} onClick={() => setDialog({ kind: 'publish' })} data-action="publish-marks">
                  {t.publish}
                </Button>
                <Button size="sm" disabled={offline || saving || changed === 0} onClick={save} data-action="save-marks">
                  {saving ? t.saving : t.save}
                </Button>
              </span>
            ) : null}
          </div>
          {sheet.fromExams.length > 0 ? (
            <p className="m-0 text-meta text-muted-foreground" data-part="from-exams">
              {t.fromExams(sheet.fromExams.join(', '))}
            </p>
          ) : null}
          {sheet.status === 'entering' && sheet.reopenCount > 0 && sheet.reopenedBy ? (
            <p className="m-0 text-meta text-muted-foreground" data-part="reopened-note">
              {t.published.reopened(sheet.reopenedBy, sheet.reopenReason ?? '')}
            </p>
          ) : null}
        </>
      ) : null}
      <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="internal-notice">
        {problem ? <span className="text-destructive" data-part="internal-problem">{problem}</span> : notice}
      </p>

      <Screen
        status={status}
        {...(offline && sheet && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<InternalSkeleton />}
      >
        <div ref={grid} className="flex flex-col gap-1 overflow-x-auto" data-part="internal-grid" role="table" aria-label={t.title}>
          <div className="grid items-end gap-3 px-3 text-meta font-semibold text-muted-foreground" style={{ gridTemplateColumns: template }} role="row">
            <span role="columnheader">{t.columns.roll}</span>
            <span role="columnheader">{t.columns.student}</span>
            {components.map((c) => (
              <span key={c.id} role="columnheader" className="flex flex-col" data-column={c.id}>
                <span>{c.label}</span>
                <span className="font-normal">
                  {[t.outOf(c.maxMarks), c.kind === 'manual' ? '' : ruleOf(t, c)].filter(Boolean).join(' · ')}
                </span>
              </span>
            ))}
            <span role="columnheader">{t.columns.total}</span>
          </div>
          {(sheet?.rows ?? []).length === 0 ? (
            <p className="m-0 p-3 text-body text-muted-foreground" data-part="no-rows">
              {t.noRows}
            </p>
          ) : (
            (sheet?.rows ?? []).map((row) => (
              <GridRow
                key={row.studentId}
                t={t}
                row={row}
                components={components}
                template={template}
                drafts={drafts}
                base={base}
                refused={refused}
                editable={editable}
                onManual={(component, text) => onManual(row, component, text)}
                onOpen={(component) => setDialog({ kind: 'cell', row, component })}
                onEnter={onEnter}
              />
            ))
          )}
        </div>
      </Screen>

      {dialog?.kind === 'cell' ? (
        <CellDialog
          t={t}
          studentName={dialog.row.studentName}
          component={dialog.component}
          cell={cellOf(sheet?.rows.find((r) => r.studentId === dialog.row.studentId) ?? dialog.row, dialog.component.id)}
          canWrite={editable}
          onApply={(entry) => applyCell(dialog.row, dialog.component, entry as { action: 'confirm' | 'override' | 'clear'; value?: number; reason?: string })}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === 'confirmAll' ? <ConfirmAllDialog t={t} count={pending} onConfirm={confirmAll} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'publish' ? (
        <PublishDialog t={t} counts={counts} unsaved={changed > 0} onPublish={publish} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'recall' ? <RecallDialog t={t} onRecall={recall} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

/** Grey rows the real ones replace, so nothing moves when the sheet lands. */
function InternalSkeleton() {
  return (
    <div className="flex flex-col gap-1" data-part="internal-skeleton">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div
          key={i}
          className="grid items-center gap-3 rounded-chip border border-border bg-card px-3 py-2"
          style={{ gridTemplateColumns: '7rem minmax(10rem,1.4fr) repeat(3, minmax(8.5rem,1fr)) 7rem' }}
        >
          <Skeleton width="70%" height={14} />
          <Skeleton width="60%" height={14} />
          <Skeleton width="100%" height={36} />
          <Skeleton width="100%" height={36} />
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
  components,
  template,
  drafts,
  base,
  refused,
  editable,
  onManual,
  onOpen,
  onEnter,
}: {
  t: InternalStrings;
  row: InternalRow;
  components: readonly InternalComponent[];
  template: string;
  drafts: Readonly<Record<string, string>>;
  base: Readonly<Record<string, string>>;
  refused: Readonly<Record<string, 'over' | 'format'>>;
  editable: boolean;
  onManual: (component: InternalComponent, text: string) => void;
  onOpen: (component: InternalComponent) => void;
  onEnter: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const unsaved = components.some((c) => c.kind === 'manual' && isUnsaved(base, drafts, cellKey(row.studentId, c.id)));
  return (
    <div
      className={`grid items-start gap-3 rounded-chip border bg-card px-3 py-2 ${unsaved ? 'border-[var(--cos-pill-pending-ink)]' : 'border-border'}`}
      style={{ gridTemplateColumns: template }}
      role="row"
      data-student={row.studentId}
      data-unsaved={unsaved ? 'true' : 'false'}
      data-complete={row.complete ? 'true' : 'false'}
    >
      <span className="pt-2 text-meta text-muted-foreground" role="cell">
        {row.admissionNo}
      </span>
      <span className="min-w-0 pt-1.5 text-body font-semibold" role="cell">
        {row.studentName}
        {unsaved ? (
          <Badge tone="pending" className="ml-2" data-part="unsaved-chip">
            {t.unsaved}
          </Badge>
        ) : null}
      </span>
      {components.map((c) => {
        const cell = cellOf(row, c.id);
        if (c.kind === 'manual') {
          const key = cellKey(row.studentId, c.id);
          const refusal = refused[key];
          return (
            <span key={c.id} className="flex flex-col gap-0.5" role="cell" data-cell={c.id}>
              <Input
                inputMode="decimal"
                autoComplete="off"
                value={drafts[key] ?? base[key] ?? ''}
                disabled={!editable}
                aria-label={t.manualLabel(row.studentName, c.label)}
                aria-invalid={refusal ? true : undefined}
                placeholder={t.outOf(c.maxMarks)}
                onChange={(e) => onManual(c, e.target.value)}
                onKeyDown={onEnter}
                data-field="manual"
                data-component={c.id}
              />
              {refusal ? (
                <span className="text-meta text-destructive" role="alert" data-part="manual-refused">
                  {refusal === 'over' ? t.overMax(c.maxMarks) : t.notNumber}
                </span>
              ) : null}
            </span>
          );
        }
        return <CalculatedCell key={c.id} t={t} row={row} component={c} cell={cell} onOpen={() => onOpen(c)} />;
      })}
      <span className="flex flex-col gap-0.5 pt-1.5" role="cell" data-part="row-total">
        <span className="text-body font-semibold">{row.total}</span>
        {row.complete ? (
          <Badge tone="paid" data-part="row-complete">
            {t.complete}
          </Badge>
        ) : (
          <span className="text-meta text-muted-foreground" data-part="row-incomplete">
            {t.incomplete}
          </span>
        )}
      </span>
    </div>
  );
}

/**
 * A calculated cell: the kept mark, or the figure worked out now in a muted
 * "proposed" style. What it came from shows below on hover or focus, and is
 * always in the page for a screen reader.
 */
function CalculatedCell({
  t,
  row,
  component,
  cell,
  onOpen,
}: {
  t: InternalStrings;
  row: InternalRow;
  component: InternalComponent;
  cell: ReturnType<typeof cellOf>;
  onOpen: () => void;
}) {
  const figure = figureOf(cell);
  const line = inputsLine(t, cell);
  return (
    <span className="group relative flex flex-col gap-0.5" role="cell" data-cell={component.id}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={t.openCell(row.studentName, component.label)}
        data-action="open-cell"
        data-component={component.id}
        data-figure={figure.kind}
        className={`flex min-h-9 flex-wrap items-center gap-1.5 rounded-chip border px-3 py-1 text-left text-body hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          figure.kind === 'kept' ? 'border-border-strong bg-card font-semibold' : 'border-dashed border-border bg-card text-muted-foreground'
        }`}
        title={line || undefined}
      >
        {figure.kind === 'kept' ? (
          <>
            <span data-part="cell-value">{figure.value}</span>
            {figure.overridden ? (
              <Badge tone="skipped" data-part="cell-override">
                {t.overridden}
              </Badge>
            ) : null}
          </>
        ) : figure.kind === 'proposed' ? (
          <>
            <span className="italic" data-part="cell-proposed" title={t.proposedTitle}>
              {figure.value}
            </span>
            <span className="text-meta">{t.proposed}</span>
          </>
        ) : (
          <span className="text-meta" data-part="cell-cannot">
            {t.cannotCalculate}
          </span>
        )}
        {cell?.changedSince ? (
          <Badge tone="pending" title={t.changedSinceTitle} data-part="changed-since">
            {t.changedSince}
          </Badge>
        ) : null}
      </button>
      {line ? (
        <span
          className="text-meta text-muted-foreground opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
          data-part="cell-inputs"
        >
          {line}
        </span>
      ) : null}
      {cell?.source === 'override' && cell.reason ? (
        <span className="text-meta text-muted-foreground" data-part="cell-reason">
          {cell.reason}
        </span>
      ) : null}
    </span>
  );
}
