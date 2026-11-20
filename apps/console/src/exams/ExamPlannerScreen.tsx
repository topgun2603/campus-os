import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronDown, Sparkles } from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, Select } from '../ui/index.js';
import { GoLink } from '../lib/go.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { PlannerStrings } from '../i18n/exam-planner.strings.js';
import { useModules } from '../shell/modules-context.js';
import { useTenant, useYear, useYearChange } from '../shell/tenant-context.js';
import { isOffline, levelOf } from './studio.js';
import { progressLine, showDay, yearChoices } from './planner.js';
import { DateSheetDialog, NewExamDialog, TermsDialog } from './PlannerDialogs.js';
import { PlannerError } from './planner.source.js';
import type { ExamPlanClass, ExamPlanView, PlannerSource, PlannerStructure } from './planner.source.js';

/**
 * The exam planner, /exams/planner (S4-WEB-102): an exam planned once for many
 * classes, and each class's date sheet opened in a dialog. The AI Exam Studio
 * stays at /exams/studio, one link away.
 *
 * What is offered follows the person's grants and never a role name:
 * `exams_grading` R reads, W changes a date sheet, A plans a new exam, and
 * `roles_audit` W adds the campus's terms. The API refuses what the grant does
 * not reach, and its own sentence is said in the dialog.
 */
export type PlannerLevel = 'R' | 'W' | 'A' | null | undefined;

export function plannerStatus({
  t,
  structure,
  plans,
  failure,
  offline,
  year,
  roles,
  canCreate,
  canTerms,
  onNew,
  onTerms,
  onRetry,
}: {
  t: PlannerStrings;
  structure: PlannerStructure | null;
  plans: readonly ExamPlanView[] | null;
  failure: number | null;
  offline: boolean;
  year: string;
  roles: readonly string[];
  canCreate: boolean;
  canTerms: boolean;
  onNew: () => void;
  onTerms: () => void;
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
  if (!structure || !plans) return { kind: 'loading' };
  if (plans.length === 0 && structure.terms.length === 0) {
    return canTerms
      ? { kind: 'empty', what: t.noTerms(year), action: t.addTerms, onAction: onTerms, note: t.noTermsLead }
      : { kind: 'empty', what: t.noTerms(year), action: t.refresh, onAction: onRetry, note: t.noTermsAsk };
  }
  if (plans.length === 0) {
    return canCreate
      ? { kind: 'empty', what: t.noPlans(year), action: t.newExam, onAction: onNew, note: t.noPlansLead }
      : { kind: 'empty', what: t.noPlans(year), action: t.refresh, onAction: onRetry, note: t.noPlansReader };
  }
  return { kind: 'ready' };
}

type DialogState =
  | { kind: 'new' }
  | { kind: 'terms' }
  | { kind: 'sheet'; plan: ExamPlanView; klass: ExamPlanClass };

export function ExamPlannerScreen({ source }: { source: PlannerSource }) {
  const t = useStrings().examPlanner;
  const locale = useLanguage()?.locale ?? 'en';
  const { user, branch } = useTenant();
  const modules = useModules();
  const level = levelOf(modules);
  // No modules context is a test or a context that failed to load: everything shows, as the router's gate does.
  // The date sheet is the planner's as much as the plan is: the API asks A across the campus for both,
  // so a teacher with W reads it and is offered nothing that would be refused.
  const canCreate = level === undefined || level === 'A';
  const canWrite = canCreate;
  const termsLevel = modules ? modules.modules.find((m) => m.key === 'roles_audit')?.level : undefined;
  const canTerms = !modules || termsLevel === 'W' || termsLevel === 'A';
  const branchId = branch?.id;

  const [year, setYear] = useYear();
  const [termId, setTermId] = useState('');
  const [structure, setStructure] = useState<PlannerStructure | null>(null);
  const [plans, setPlans] = useState<ExamPlanView[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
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

  const read = useCallback(
    (quiet: boolean) => {
      const mine = ++token.current;
      if (!quiet) {
        setFailure(null);
        setPlans(null);
      }
      const fail = (e: unknown) => {
        if (mine !== token.current) return;
        setFailure(e instanceof PlannerError ? e.status : 0);
        setOffline(isOffline());
      };
      source
        .structure(year || undefined, branchId)
        .then((s) => {
          if (mine !== token.current) return;
          setStructure(s);
          if (year === '') {
            // The API names the current year; the plans are read once it has.
            setYear(s.academicYear);
            return;
          }
          return source
            .plans({ academicYear: year, ...(termId ? { termId } : {}), ...(branchId ? { branchId } : {}) })
            .then((list) => {
              if (mine !== token.current) return;
              setPlans(list);
              setLoadedAt(new Date());
            });
        })
        .catch(fail);
    },
    [source, year, termId, branchId],
  );
  useEffect(() => read(false), [read]);

  const years = useMemo(() => yearChoices(structure?.years ?? [], year), [structure, year]);
  const terms = useMemo(
    () => (structure?.terms ?? []).filter((x) => !branchId || x.branchId === branchId).sort((a, b) => a.ordinal - b.ordinal),
    [structure, branchId],
  );
  const mayCreate = canCreate && !offline;
  const mayTerms = canTerms && !offline;

  const status = plannerStatus({
    t,
    structure,
    plans,
    failure,
    offline,
    year,
    roles: user.roles,
    canCreate: mayCreate,
    canTerms: mayTerms,
    onNew: () => setDialog({ kind: 'new' }),
    onTerms: () => setDialog({ kind: 'terms' }),
    onRetry: () => read(false),
  });

  const done = (message: string) => {
    setNotice(message);
    setDialog(null);
    read(true);
  };

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="exam-planner">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.title}</h1>
          <p className="m-0 mt-1 max-w-[80ch] text-body text-muted-foreground">{t.lead}</p>
        </span>
        <span className="flex flex-wrap gap-2">
          <GoLink
            to="/exams/studio"
            className="inline-flex h-9 items-center gap-1.5 rounded-chip border border-border-strong bg-card px-4 text-body font-medium"
            data-action="open-studio"
          >
            <Sparkles aria-hidden="true" className="size-4" />
            {t.studio}
          </GoLink>
          <GoLink
            to="/exams/internal"
            className="inline-flex h-9 items-center rounded-chip border border-border-strong bg-card px-4 text-body font-medium"
            data-action="open-internal"
          >
            {t.internalAssessment}
          </GoLink>
          <GoLink
            to="/settings/assessment"
            className="inline-flex h-9 items-center rounded-chip border border-border-strong bg-card px-4 text-body font-medium"
            data-action="open-assessment-schemes"
          >
            {t.assessmentSchemes}
          </GoLink>
          {canCreate && structure && plans ? (
            <Button size="sm" disabled={offline} onClick={() => setDialog({ kind: 'new' })} data-action="new-exam">
              {t.newExam}
            </Button>
          ) : null}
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
            data={{ 'data-filter': 'exam-year' }}
          />
          <Select
            label={t.term}
            value={termId}
            onChange={(v) => {
              setNotice(null);
              setTermId(v);
            }}
            options={terms.map((x) => ({ value: x.id, label: x.name }))}
            placeholder={t.allTerms}
            clearable
            disabled={terms.length === 0}
            className="w-48"
            data={{ 'data-filter': 'exam-term' }}
          />
          {canTerms && terms.length > 0 ? (
            <Button size="sm" variant="ghost" disabled={offline} onClick={() => setDialog({ kind: 'terms' })} data-action="add-terms">
              {t.addTerms}
            </Button>
          ) : null}
        </div>
      ) : null}

      {offline && plans ? (
        <p className="m-0 text-meta text-muted-foreground" data-part="offline-writes">
          {t.offlineWrites}
        </p>
      ) : null}
      <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="planner-notice">
        {notice}
      </p>

      <Screen
        status={status}
        {...(offline && plans && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<PlannerSkeleton />}
      >
        <div className="flex flex-col gap-4" data-part="plans">
          {(plans ?? []).map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              // One exam opens by itself; with more, each is closed until
              // asked for, so the page does not grow with every class.
              startOpen={(plans ?? []).length === 1}
              t={t}
              locale={locale}
              onOpen={(klass) => setDialog({ kind: 'sheet', plan, klass })}
            />
          ))}
        </div>
      </Screen>

      {dialog?.kind === 'new' && structure ? (
        <NewExamDialog
          t={t}
          locale={locale}
          source={source}
          structure={structure}
          year={year}
          termId={termId}
          branchId={branchId}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      ) : null}
      {dialog?.kind === 'terms' ? (
        <TermsDialog
          t={t}
          locale={locale}
          source={source}
          year={year}
          branchId={branchId}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      ) : null}
      {dialog?.kind === 'sheet' ? (
        <DateSheetDialog
          t={t}
          locale={locale}
          source={source}
          plan={dialog.plan}
          klass={dialog.klass}
          write={canWrite}
          offline={offline}
          onClose={() => setDialog(null)}
          onChanged={() => read(true)}
        />
      ) : null}
    </div>
  );
}

/** Grey cards the real ones replace, so nothing moves when the plans land. */
function PlannerSkeleton() {
  return (
    <div className="flex flex-col gap-4" data-part="planner-skeleton">
      {[0, 1].map((i) => (
        <div key={i} className="flex flex-col gap-3 rounded-card border border-border bg-card p-4">
          <Skeleton width="30%" height={18} />
          <Skeleton width="45%" height={12} />
          {[0, 1, 2].map((j) => (
            <Skeleton key={j} width="100%" height={36} />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * An exam as an accordion (S4-WEB-134; owner, 2026-11-20: "every exam in the
 * exam section should be an accordion; on open the Std should open, because
 * the page will grow"). The heading holds one button - name, window, term,
 * kind and how many classes - that opens and closes the class rows; the rows
 * are not in the page while it is closed.
 */
function PlanCard({
  plan,
  startOpen,
  t,
  locale,
  onOpen,
}: {
  plan: ExamPlanView;
  startOpen: boolean;
  t: PlannerStrings;
  locale: string;
  onOpen: (klass: ExamPlanClass) => void;
}) {
  const classes = plan.classes;
  const [open, setOpen] = useState(startOpen);
  const still = useReducedMotion();
  const panelId = `plan-classes-${plan.id}`;
  return (
    <motion.div layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
      <Card className="flex flex-col gap-3" data-plan={plan.id} data-open={open ? 'true' : 'false'}>
        <h2 className="m-0 text-section-title font-bold">
          <button
            type="button"
            onClick={() => setOpen((was) => !was)}
            aria-expanded={open}
            aria-controls={panelId}
            data-action="toggle-plan"
            className="-m-2 flex w-[calc(100%+1rem)] min-w-0 flex-wrap items-start justify-between gap-2 rounded-chip p-2 text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="min-w-0">
              <span className="block" data-part="plan-name">
                {plan.name}
              </span>
              <span className="block text-meta font-normal text-muted-foreground" data-part="plan-meta">
                {[t.window(showDay(plan.startsOn, locale), showDay(plan.endsOn, locale)), plan.termName ?? t.wholeYear].join(' · ')}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2 font-normal">
              <span className="text-meta text-muted-foreground" data-part="plan-count">
                {classes.length === 0 ? t.noClasses : t.classCount(classes.length)}
              </span>
              <Badge tone="skipped" data-part="plan-kind">
                {t.kinds[plan.kind]}
              </Badge>
              <motion.span
                aria-hidden="true"
                className="inline-flex"
                animate={{ rotate: open ? 180 : 0 }}
                transition={still ? { duration: 0 } : { duration: 0.18 }}
              >
                <ChevronDown className="size-5 text-muted-foreground" />
              </motion.span>
            </span>
          </button>
        </h2>
        <AnimatePresence initial={false}>
          {open ? (
            <motion.div
              key="classes"
              id={panelId}
              initial={still ? false : { height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={still ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={still ? { duration: 0 } : { duration: 0.2 }}
              className="overflow-hidden"
            >
              {classes.length === 0 ? (
                <p className="m-0 text-meta text-muted-foreground">{t.noClasses}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2 p-0" data-part="plan-classes">
                  {classes.map((c) => (
                    <li key={c.examId} className="flex items-stretch gap-2">
                      <button
                        type="button"
                        onClick={() => onOpen(c)}
                        aria-label={t.openSheet(c.className)}
                        data-action="open-sheet"
                        data-exam={c.examId}
                        className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-chip border border-border bg-card px-3 py-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="text-body font-semibold">{c.className}</span>
                        <span className="text-meta text-muted-foreground" data-part="class-progress">
                          {progressLine(t, c)}
                        </span>
                      </button>
                      <GoLink
                        to={`/exams/marks?exam=${encodeURIComponent(c.examId)}`}
                        aria-label={t.openMarks(c.className)}
                        data-action="open-marks"
                        data-exam={c.examId}
                        className="inline-flex shrink-0 items-center rounded-chip border border-border-strong bg-card px-4 text-body font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {t.marks}
                      </GoLink>
                    </li>
                  ))}
                </ul>
              )}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </Card>
    </motion.div>
  );
}
