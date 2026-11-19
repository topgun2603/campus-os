import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, Select } from '../ui/index.js';
import { GoLink, useGo } from '../lib/go.js';
import { useStrings } from '../i18n/context.js';
import type { AssessmentSchemeStrings } from '../i18n/assessment-schemes.strings.js';
import { useModules } from '../shell/modules-context.js';
import { useTenant, useYear, useYearChange } from '../shell/tenant-context.js';
import { isOffline, levelOf } from './studio.js';
import { yearChoices } from './planner.js';
import { schemeOfClass, summaryOf } from './assessment.js';
import { AssessmentError } from './assessment.source.js';
import type { AssessmentClass, AssessmentSchemeView, AssessmentSource, AssessmentStructure } from './assessment.source.js';
import { CopyDialog, RemoveDialog, SchemeDialog } from './AssessmentDialogs.js';

/**
 * Assessment scheme settings, /settings/assessment (S4-WEB-104): how a term's
 * marks are put together for each class, edited in a dialog.
 *
 * What is offered follows the person's grant and never a role name:
 * `exams_grading` R reads the schemes, and only A (unscoped) edits, copies or
 * removes one. The API refuses what the grant does not reach, and its own
 * sentence is said in the dialog.
 */
export function assessmentStatus({
  t,
  structure,
  schemes,
  termCount,
  classCount,
  failure,
  offline,
  roles,
  onPlanner,
  onRetry,
}: {
  t: AssessmentSchemeStrings;
  structure: AssessmentStructure | null;
  schemes: readonly AssessmentSchemeView[] | null;
  termCount: number;
  classCount: number;
  failure: number | null;
  offline: boolean;
  roles: readonly string[];
  onPlanner: () => void;
  onRetry: () => void;
}): ScreenStatus {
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
  if (!structure) return { kind: 'loading' };
  if (termCount === 0) {
    return { kind: 'empty', what: t.noTerms(structure.academicYear), action: t.backToPlanner, onAction: onPlanner, note: t.noTermsLead };
  }
  if (classCount === 0) return { kind: 'empty', what: t.noClasses, action: t.refresh, onAction: onRetry, note: t.noClassesLead };
  if (!schemes) return { kind: 'loading' };
  return { kind: 'ready' };
}

type DialogState =
  | { kind: 'edit'; klass: AssessmentClass }
  | { kind: 'copy'; klass: AssessmentClass; scheme: AssessmentSchemeView }
  | { kind: 'remove'; klass: AssessmentClass; scheme: AssessmentSchemeView };

export function AssessmentSchemesScreen({ source }: { source: AssessmentSource }) {
  const t = useStrings().assessmentSchemes;
  const { user, branch } = useTenant();
  const modules = useModules();
  const go = useGo();
  const level = levelOf(modules);
  // No modules context is a test or a context that failed to load: everything shows, as the router's gate does.
  // The API wants A on an unscoped grant to change a scheme; R reads.
  const canEdit = level === undefined || level === 'A';
  const branchId = branch?.id;

  const [year, setYear] = useYear();
  const [termId, setTermId] = useState('');
  const [structure, setStructure] = useState<AssessmentStructure | null>(null);
  const [schemes, setSchemes] = useState<AssessmentSchemeView[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const token = useRef(0);
  // The term was that year's; from here or from the header, another year has its own.
  useYearChange(year, () => {
    setNotice(null);
    setTermId('');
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

  const terms = useMemo(
    () => (structure?.terms ?? []).filter((x) => !branchId || x.branchId === branchId).sort((a, b) => a.ordinal - b.ordinal),
    [structure, branchId],
  );
  const classes = useMemo(
    () =>
      (structure?.classes ?? [])
        .filter((c) => !branchId || c.branchId === branchId)
        .sort((a, b) => a.ordinal - b.ordinal),
    [structure, branchId],
  );
  const term = terms.find((x) => x.id === termId) ?? null;

  const fail = (mine: number) => (e: unknown) => {
    if (mine !== token.current) return;
    setFailure(e instanceof AssessmentError ? e.status : 0);
    setOffline(isOffline());
  };

  // The year's shape: terms, classes and subjects.
  const readStructure = useCallback(() => {
    const mine = ++token.current;
    setFailure(null);
    setSchemes(null);
    source
      .structure(year || undefined, branchId)
      .then((s) => {
        if (mine !== token.current) return;
        setStructure(s);
        if (year === '') setYear(s.academicYear);
        const own = s.terms.filter((x) => !branchId || x.branchId === branchId).sort((a, b) => a.ordinal - b.ordinal);
        setTermId((current) => (own.some((x) => x.id === current) ? current : (own[0]?.id ?? '')));
      })
      .catch(fail(mine));
  }, [source, year, branchId]);
  useEffect(readStructure, [readStructure]);

  // The chosen term's schemes, every class together.
  const readSchemes = useCallback(
    (quiet: boolean) => {
      if (!termId) return;
      const mine = ++token.current;
      if (!quiet) {
        setFailure(null);
        setSchemes(null);
      }
      source
        .schemes({ termId })
        .then((list) => {
          if (mine === token.current) setSchemes(list);
        })
        .catch(fail(mine));
    },
    [source, termId],
  );
  useEffect(() => readSchemes(false), [readSchemes]);

  const years = useMemo(() => yearChoices(structure?.years ?? [], year), [structure, year]);
  const retry = () => (structure && termId ? readSchemes(false) : readStructure());

  const status = assessmentStatus({
    t,
    structure,
    schemes,
    termCount: terms.length,
    classCount: classes.length,
    failure,
    offline,
    roles: user.roles,
    onPlanner: () => go('/exams/planner'),
    onRetry: retry,
  });

  const done = (message: string) => {
    setNotice(message);
    setDialog(null);
    readSchemes(true);
  };

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="assessment-schemes">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.title}</h1>
          <p className="m-0 mt-1 max-w-[80ch] text-body text-muted-foreground">{t.lead}</p>
        </span>
        <span className="flex flex-wrap gap-2">
          <GoLink
            to="/exams/internal"
            className="inline-flex h-9 items-center rounded-chip border border-border-strong bg-card px-4 text-body font-medium"
            data-action="open-internal"
          >
            {t.internalLink}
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

      {structure ? (
        <div className="flex flex-wrap items-end gap-[var(--cos-space-tight)]" data-part="filters">
          <Select
            label={t.year}
            value={year}
            onChange={(y) => {
              if (y && y !== year) setYear(y);
            }}
            options={years.map((y) => ({ value: y, label: y }))}
            className="w-40"
            data={{ 'data-filter': 'scheme-year' }}
          />
          <Select
            label={t.term}
            value={termId}
            onChange={(v) => {
              setNotice(null);
              setTermId(v);
            }}
            options={terms.map((x) => ({ value: x.id, label: x.name }))}
            disabled={terms.length === 0}
            className="w-48"
            data={{ 'data-filter': 'scheme-term' }}
          />
        </div>
      ) : null}

      {offline && schemes ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="offline-writes">
          {t.offlineWrites}
        </p>
      ) : null}
      {!canEdit && schemes ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="reader-note">
          {t.readerNote}
        </p>
      ) : null}
      <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="scheme-notice">
        {notice}
      </p>

      <Screen status={status} skeleton={<SchemeSkeleton />}>
        <Card className="flex flex-col gap-2" data-part="scheme-list">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {classes.map((k) => {
              const scheme = schemeOfClass(schemes ?? [], k.id, null);
              const overrides = (schemes ?? []).filter((s) => s.classId === k.id && s.subjectId !== null).length;
              return (
                <motion.li
                  key={k.id}
                  layout
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18 }}
                  className="flex items-stretch gap-2"
                  data-class={k.id}
                >
                  <button
                    type="button"
                    onClick={() => setDialog({ kind: 'edit', klass: k })}
                    aria-label={t.openScheme(k.name)}
                    data-action="open-scheme"
                    className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-chip border border-border bg-card px-3 py-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="text-body font-semibold">{k.name}</span>
                    <span className="flex min-w-0 flex-wrap items-center gap-2 text-meta text-muted-foreground" data-part="scheme-summary">
                      {scheme ? (
                        <>
                          <Badge tone="paid">{t.totalOf(scheme.totalMarks)}</Badge>
                          <span className="min-w-0">{summaryOf(scheme)}</span>
                        </>
                      ) : (
                        <Badge tone="skipped" data-part="no-scheme">
                          {t.noScheme}
                        </Badge>
                      )}
                      {overrides > 0 ? <span data-part="override-count">{t.subjectOverrides(overrides)}</span> : null}
                    </span>
                  </button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="self-center"
                    onClick={() => setDialog({ kind: 'edit', klass: k })}
                    data-action="edit-scheme"
                  >
                    {canEdit ? (scheme ? t.edit : t.setUp) : t.view}
                  </Button>
                </motion.li>
              );
            })}
          </ul>
        </Card>
      </Screen>

      {dialog?.kind === 'edit' && term && structure ? (
        <SchemeDialog
          t={t}
          source={source}
          klass={dialog.klass}
          term={term}
          subjects={structure.subjects.filter((s) => s.classIds.includes(dialog.klass.id))}
          schemes={schemes ?? []}
          canEdit={canEdit}
          offline={offline}
          hasOthers={classes.length > 1}
          onSaved={() => readSchemes(true)}
          onCopy={(scheme) => setDialog({ kind: 'copy', klass: dialog.klass, scheme })}
          onRemove={(scheme) => setDialog({ kind: 'remove', klass: dialog.klass, scheme })}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === 'copy' ? (
        <CopyDialog
          t={t}
          source={source}
          scheme={dialog.scheme}
          classes={classes.filter((k) => k.id !== dialog.klass.id)}
          onDone={(n) => done(t.copyDialog.done(n))}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === 'remove' ? (
        <RemoveDialog
          t={t}
          source={source}
          scheme={dialog.scheme}
          onDone={() => done(t.removeDialog.done)}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}

/** Grey rows the real ones replace, so nothing moves when the schemes land. */
function SchemeSkeleton() {
  return (
    <div className="flex flex-col gap-2 rounded-card border border-border bg-card p-4" data-part="scheme-skeleton">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} width="100%" height={40} />
      ))}
    </div>
  );
}
