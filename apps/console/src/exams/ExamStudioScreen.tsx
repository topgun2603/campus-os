import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, CalendarPlus, PenLine, Plus, ScanLine, Send, ShieldCheck, Undo2 } from 'lucide-react';
import { Screen, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, Select } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { GoLink } from '../lib/go.js';
import { useTenant } from '../shell/tenant-context.js';
import { useModules } from '../shell/modules-context.js';
import { useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import {
  ExamsError,
  ExamsWriteError,
  LOCK_AND_SWAP_ITEM,
  type AcademicYearView,
  type BankItem,
  type ExamDetail,
  type ExamSummary,
  type ExamsSource,
  type MarkSheet,
  type PaperDetail,
} from './exams.source.js';
import {
  EMPTY_BLUEPRINT,
  STEP_COUNT,
  addCandidates,
  blueprintBody,
  blueprintMatch,
  canSet,
  canSign,
  defaultPaper,
  editable,
  isOffline,
  levelOf,
  marksEntered,
  marksStatusLabel,
  paperStatus,
  statusLabel,
  typeLabel,
  signOffGate,
  stepAt,
  studioStatus,
  swapCandidates,
  tagItems,
  type BlueprintDraft,
  type PaperFilter,
  type TaggedItem,
} from './studio.js';
import {
  MixCard,
  OutputsCard,
  PanelSkeleton,
  PaperItems,
  Rows,
  StepRail,
  StudioSkeleton,
  type StepRow,
} from './StudioParts.js';
import { BlueprintForm } from './BlueprintForm.js';
import { PaperDraftPanel } from './PaperDraftPanel.js';
import { claudeAddonOn, claudeCapReached } from './draft.js';
import {
  BankPickerDialog,
  ReturnDialog,
  ScheduleExamDialog,
  SignOffDialog,
  TypeQuestionDialog,
} from './StudioDialogs.js';

/**
 * AI Exam Studio, /exams/studio: the handoff's "5-step wizard, difficulty mix,
 * outputs" for the school admin and "review + regenerate, HOD sign-off gate"
 * for the teacher - one screen, because what differs between them is which
 * controls the API will accept, and that is read from the grant rather than
 * from a role name.
 *
 * The five steps are the prototype's: set the blueprint, the AI drafts, the
 * teacher reviews (lock, swap), the HOD approves and seals, and the marks
 * come back. Two of them are honest about what is not built. Step two draws
 * the model's place on the ink surface with its button refused - generation
 * is S4-AI-04, and it will propose into ai_proposal, never write here - and
 * fills the paper by the two paths a person has today: the bank, and typing.
 * Lock and swap are drawn on every question and connected when the source
 * offers them, as the API source does since S3-API-14: the lock is the
 * exam_paper_item.locked column and the swap is in place, one write.
 */
type Asking = 'schedule' | 'add' | 'type' | 'swap' | 'sign-off' | 'return' | null;

export function ExamStudioScreen({
  source,
  initialPaperId,
}: {
  source: ExamsSource;
  /** A paper to open on arrival - a link from the sign-off queue. */
  initialPaperId?: string | undefined;
}) {
  const t = useStrings();
  const { user } = useTenant();
  const modulesContext = useModules();
  const level = levelOf(modulesContext);
  const addonOn = claudeAddonOn(modulesContext);
  const capReached = claudeCapReached(modulesContext);
  const setter = canSet(level);
  const signer = canSign(level);

  const [exams, setExams] = useState<ExamSummary[] | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);

  const [examId, setExamId] = useState('');
  const [exam, setExam] = useState<ExamDetail | null>(null);
  /**
   * null: not chosen yet, so the exam's first live paper is opened when it
   * arrives. '': a new paper, being set. Otherwise the paper's id.
   */
  const [paperId, setPaperId] = useState<string | null>(initialPaperId ?? null);
  const [paper, setPaper] = useState<PaperDetail | null>(null);
  const [paperFailure, setPaperFailure] = useState<number | null>(null);
  const [bank, setBank] = useState<BankItem[] | null>(null);
  const [sheet, setSheet] = useState<MarkSheet | null>(null);
  const [academic, setAcademic] = useState<AcademicYearView | null>(null);

  const [step, setStep] = useState(1);
  const [filter, setFilter] = useState<PaperFilter>('all');
  const [draft, setDraft] = useState<BlueprintDraft>(EMPTY_BLUEPRINT);
  const [asking, setAsking] = useState<Asking>(null);
  const [swapping, setSwapping] = useState<TaggedItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  // ------------------------------------------------------------- reads

  const loadExams = useCallback(() => {
    setFailure(null);
    setExams(null);
    source
      .exams()
      .then((list) => {
        setExams(list);
        setLoadedAt(new Date());
        setExamId((current) => (current && list.some((e) => e.id === current) ? current : (list[0]?.id ?? '')));
      })
      .catch((error: unknown) => {
        setFailure(error instanceof ExamsError ? error.status : 0);
        setOffline(isOffline());
      });
  }, [source]);

  useEffect(loadExams, [loadExams]);

  // The exam a linked paper belongs to wins over the newest one.
  useEffect(() => {
    if (paper && paper.examId !== examId && exams?.some((e) => e.id === paper.examId)) setExamId(paper.examId);
  }, [paper, examId, exams]);

  const examToken = useRef(0);
  const loadExam = useCallback(() => {
    if (!examId) return;
    const mine = ++examToken.current;
    setExam(null);
    source
      .exam(examId)
      .then((detail) => {
        if (mine !== examToken.current) return;
        setExam(detail);
        /*
         * A paper already chosen stays chosen. Choosing another exam clears
         * the choice (onExam), so a paper here is one somebody picked, just
         * set, or arrived with in the link - even before its exam is selected.
         */
        setPaperId((current) => (current !== null ? current : (defaultPaper(detail.papers)?.id ?? '')));
      })
      .catch((error: unknown) => {
        if (mine !== examToken.current) return;
        // The list said this exam is ours; a failure here is drawn by the paper panel.
        setExam(null);
        setPaperFailure(error instanceof ExamsError ? error.status : 0);
      });
  }, [source, examId]);

  useEffect(loadExam, [loadExam]);

  const paperToken = useRef(0);
  const loadPaper = useCallback(() => {
    if (!paperId) {
      setPaper(null);
      setPaperFailure(null);
      return;
    }
    const mine = ++paperToken.current;
    setPaper(null);
    setPaperFailure(null);
    setSheet(null);
    source
      .paper(paperId)
      .then((detail) => {
        if (mine !== paperToken.current) return;
        setPaper(detail);
        // Tags are the bank's. A bank the caller cannot read leaves them blank;
        // it does not take the paper down with it.
        source
          .bank(detail.subjectId)
          .then((rows) => {
            if (mine === paperToken.current) setBank(rows);
          })
          .catch(() => {
            if (mine === paperToken.current) setBank([]);
          });
      })
      .catch((error: unknown) => {
        if (mine !== paperToken.current) return;
        setPaperFailure(error instanceof ExamsError ? error.status : 0);
        setOffline(isOffline());
      });
  }, [source, paperId]);

  useEffect(loadPaper, [loadPaper]);

  // Classes and subjects: for scheduling, and for a new paper's subject.
  const needsAcademic = asking === 'schedule' || paperId === '';
  useEffect(() => {
    if (!needsAcademic || academic) return;
    source
      .academic()
      .then(setAcademic)
      .catch(() => setAcademic({ academicYear: '', branches: [], classes: [], subjects: [], terms: [], years: [] }));
  }, [needsAcademic, academic, source]);

  // The mark sheet exists once a paper is sealed; step five reads it.
  useEffect(() => {
    if (step !== 5 || !paper || paper.status !== 'signed_off' || sheet) return;
    source
      .markSheet(paper.id)
      .then(setSheet)
      .catch(() => undefined);
  }, [step, paper, sheet, source]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const down = () => setOffline(true);
    const back = () => {
      setOffline(false);
      if (failure !== null) loadExams();
    };
    window.addEventListener('offline', down);
    window.addEventListener('online', back);
    return () => {
      window.removeEventListener('offline', down);
      window.removeEventListener('online', back);
    };
  }, [failure, loadExams]);

  // ------------------------------------------------------------ writes

  /**
   * One write at a time, and its refusal said where it happened.
   *
   * Offline, nothing is attempted: the studio is not one of the screens that
   * queue on the device (attendance, homework, chat), and a paper edited from
   * a stale copy is exactly the conflict the seal exists to prevent.
   */
  const write = useCallback(
    async <T,>(op: () => Promise<T>, then: (result: T) => void): Promise<void> => {
      if (offline) {
        setRefusal(t.exams.offlineWrite);
        return;
      }
      setBusy(true);
      setRefusal(null);
      try {
        then(await op());
      } catch (error: unknown) {
        const status = error instanceof ExamsError ? error.status : 0;
        setRefusal(
          error instanceof ExamsWriteError && error.said
            ? t.exams.refused(error.said)
            : status === 0
              ? t.exams.offlineWrite
              : status === 403
                ? t.exams.refusedPermission
                : t.exams.refusedPlain,
        );
      } finally {
        setBusy(false);
      }
    },
    [offline, t],
  );

  const close = () => {
    setAsking(null);
    setSwapping(null);
    setRefusal(null);
  };

  const tagged = useMemo(() => tagItems(paper?.items ?? [], bank), [paper, bank]);
  const gate = paper ? signOffGate(paper, tagged) : null;
  const canEdit = Boolean(paper && setter && editable(paper));
  const subjects = useMemo(
    () =>
      exam && academic
        ? academic.subjects.filter((s) => s.active && s.branchId === exam.branchId && s.classIds.includes(exam.classId))
        : null,
    [exam, academic],
  );

  // One subject taught in the class is the only answer to "which subject"; asking is a click for nothing.
  useEffect(() => {
    const only = subjects?.length === 1 ? subjects[0] : undefined;
    if (only && draft.subjectId === '') setDraft((d) => ({ ...d, subjectId: only.id }));
  }, [subjects, draft.subjectId]);

  const status: ScreenStatus = studioStatus({
    t,
    exams,
    failure,
    offline,
    roles: user.roles,
    setter,
    onRetry: loadExams,
    onSchedule: () => setAsking('schedule'),
  });

  const key = stepAt(step);

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="exam-studio">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <span className="min-w-0">
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{t.exams.title}</h1>
          <p className="m-0 mt-1 text-body text-muted-foreground">{t.exams.lead}</p>
        </span>
        {setter && exams && exams.length > 0 ? (
          <Button variant="secondary" size="sm" onClick={() => setAsking('schedule')} data-action="schedule">
            <CalendarPlus aria-hidden="true" />
            {t.exams.schedule}
          </Button>
        ) : null}
      </header>

      <Screen
        status={status}
        {...(offline && exams && loadedAt ? { offline: { since: loadedAt } } : {})}
        skeleton={<StudioSkeleton />}
      >
        {exams ? (
          <>
            <ExamBar
              t={t}
              exams={exams}
              examId={examId}
              exam={exam}
              paperId={paperId}
              setter={setter}
              onExam={(id) => {
                setExamId(id);
                setPaperId(null);
                setPaper(null);
                setStep(1);
                setRefusal(null);
              }}
              onPaper={(id) => {
                setPaperId(id);
                setStep(id === '' ? 1 : 2);
                setFilter('all');
                setRefusal(null);
                if (id === '') setDraft(EMPTY_BLUEPRINT);
              }}
            />

            <StepRail step={step} t={t} onStep={setStep} />

            <div className="grid items-start gap-[var(--cos-space-base)] xl:grid-cols-[minmax(0,1fr)_minmax(280px,320px)]">
              <Card className="flex min-w-0 flex-col gap-[var(--cos-space-base)]" data-panel="step" data-current-step={key}>
                <header className="flex flex-wrap items-center gap-2.5">
                  <h2 className="m-0 text-card-title font-bold tracking-card-title">{t.exams.steps[key].title}</h2>
                  <Badge tone="selected" data-part="step-count">
                    {t.exams.stepOf(step, STEP_COUNT)}
                  </Badge>
                </header>
                <p className="m-0 text-body text-muted-foreground">{t.exams.steps[key].blurb}</p>

                <AnimatePresence mode="wait" initial={false}>
                  {/*
                    A slide, never a fade from nothing: a resting state of
                    opacity 0 is a step whose rows exist and cannot be seen,
                    which a headless capture of this screen showed exactly
                    (the same lesson StateFrame records).
                  */}
                  <motion.div
                    key={`${key}-${paperId ?? 'none'}`}
                    initial={{ y: 4 }}
                    animate={{ y: 0 }}
                    exit={{ y: -4 }}
                    transition={{ duration: 0.16 }}
                    className="flex flex-col gap-[var(--cos-space-base)]"
                  >
                    {paperId === '' || (paperId === null && exam && exam.papers.length === 0) ? (
                      key === 'blueprint' && exam && setter ? (
                        <BlueprintForm
                          exam={exam}
                          subjects={subjects}
                          papers={exam.papers}
                          draft={draft}
                          busy={busy}
                          error={refusal}
                          t={t}
                          onChange={setDraft}
                          onSubmit={() =>
                            void write(
                              () => source.createPaper(exam.id, blueprintBody(draft)),
                              (created) => {
                                setPaperId(created.id);
                                setStep(2);
                                loadExam();
                              },
                            )
                          }
                        />
                      ) : (
                        <NoPaper t={t} setter={setter} onBlueprint={() => setStep(1)} />
                      )
                    ) : (
                      <Screen
                        status={paperStatus({
                          t,
                          paper,
                          failure: paperFailure,
                          offline,
                          roles: user.roles,
                          onRetry: () => {
                            setPaperFailure(null);
                            if (!exam) loadExam();
                            loadPaper();
                          },
                        })}
                        skeleton={<PanelSkeleton />}
                      >
                        {paper && exam ? (
                          <StepBody
                            stepKey={key}
                            t={t}
                            exam={exam}
                            paper={paper}
                            tagged={tagged}
                            sheet={sheet}
                            canEdit={canEdit}
                            setter={setter}
                            signer={signer}
                            busy={busy}
                            source={source}
                            bank={bank}
                            addonOn={addonOn}
                            capReached={capReached}
                            // Read the paper again in place: the panel stays up to say it was confirmed.
                            onCommitted={() => {
                              source
                                .paper(paper.id)
                                .then(setPaper)
                                .catch(() => loadPaper());
                            }}
                            onAsk={setAsking}
                            onSubmit={() =>
                              void write(
                                () => source.submit(paper.id),
                                () => {
                                  loadPaper();
                                  loadExam();
                                },
                              )
                            }
                          />
                        ) : null}
                      </Screen>
                    )}
                  </motion.div>
                </AnimatePresence>

                {refusal && asking === null && paperId !== '' ? (
                  <p className="m-0 text-meta text-destructive" role="alert" data-part="refusal">
                    {refusal}
                  </p>
                ) : null}

                <nav className="flex flex-wrap gap-2" aria-label={t.exams.stepsLabel}>
                  <Button variant="secondary" disabled={step === 1} onClick={() => setStep(step - 1)} data-action="back">
                    <ArrowLeft aria-hidden="true" />
                    {t.exams.back}
                  </Button>
                  {step < STEP_COUNT ? (
                    <Button onClick={() => setStep(step + 1)} data-action="next">
                      {t.exams.next}
                      <ArrowRight aria-hidden="true" />
                    </Button>
                  ) : null}
                </nav>

                {step >= 2 && paper && exam ? (
                  <PaperItems
                    paper={paper}
                    className={exam.className}
                    items={tagged}
                    filter={filter}
                    onFilter={setFilter}
                    t={t}
                    unconnected={
                      canEdit && (!source.lock || !source.swap) ? t.exams.lockSwapUnconnected(LOCK_AND_SWAP_ITEM) : null
                    }
                    controls={{
                      editable: canEdit,
                      signer: signer && paper.status !== 'signed_off',
                      busy,
                      lockable: Boolean(source.lock),
                      swappable: Boolean(source.swap),
                      onLock: (item) => {
                        const lock = source.lock;
                        if (!lock) return;
                        void write(() => lock(paper.id, item.item.id, !item.item.locked), setPaper);
                      },
                      onSwap: (item) => {
                        if (!source.swap || item.item.locked) return;
                        setSwapping(item);
                        setAsking('swap');
                      },
                      onRemove: (item) => void write(() => source.removeItem(paper.id, item.item.id), setPaper),
                      onApprove: (item) => {
                        const row = item.bank;
                        if (!row) return;
                        void write(
                          () => source.approveBankItem(row.id),
                          (approved) => setBank((rows) => (rows ?? []).map((r) => (r.id === approved.id ? approved : r))),
                        );
                      },
                    }}
                    footer={<RegenerateFoot t={t} locked={tagged.filter((i) => i.item.locked).length} />}
                  />
                ) : null}
              </Card>

              <aside className="flex flex-col gap-[var(--cos-space-base)]" aria-label={t.exams.mixTitle}>
                <MixCard
                  paper={paper && paperId ? paper : null}
                  items={tagged}
                  target={{
                    easyPct: Number(draft.easyPct) || 0,
                    mediumPct: Number(draft.mediumPct) || 0,
                    hardPct: Number(draft.hardPct) || 0,
                  }}
                  t={t}
                />
                <OutputsCard
                  sets={
                    paper && exam
                      ? [...new Set(exam.papers.filter((p) => p.subjectId === paper.subjectId).map((p) => p.setLabel))].sort()
                      : []
                  }
                  t={t}
                />
              </aside>
            </div>
          </>
        ) : null}
      </Screen>

      {asking === 'schedule' ? (
        <ScheduleExamDialog
          academic={academic}
          busy={busy}
          error={refusal}
          onClose={close}
          onSave={(body) =>
            void write(
              () => source.scheduleExam(body),
              (created) => {
                close();
                setExamId(created.id);
                setPaperId('');
                setStep(1);
                loadExams();
              },
            )
          }
        />
      ) : null}

      {asking === 'add' && paper ? (
        <BankPickerDialog
          mode="add"
          candidates={addCandidates(bank ?? [], tagged)}
          busy={busy}
          error={refusal}
          onClose={close}
          onPick={(item) =>
            void write(
              () => source.addItem(paper.id, { bankItemId: item.id }),
              (next) => {
                setPaper(next);
                close();
              },
            )
          }
        />
      ) : null}

      {asking === 'swap' && paper && swapping && source.swap ? (
        <BankPickerDialog
          mode="swap"
          replacing={swapping}
          candidates={swapCandidates(swapping, bank ?? [], tagged)}
          busy={busy}
          error={refusal}
          onClose={close}
          onPick={(item) => {
            const swap = source.swap;
            if (!swap) return;
            void write(
              () => swap(paper.id, swapping.item.id, item.id),
              (next) => {
                setPaper(next);
                close();
              },
            );
          }}
        />
      ) : null}

      {asking === 'type' && paper ? (
        <TypeQuestionDialog
          busy={busy}
          error={refusal}
          onClose={close}
          onSave={(q) =>
            void write(
              () => source.addItem(paper.id, q),
              (next) => {
                setPaper(next);
                close();
              },
            )
          }
        />
      ) : null}

      {asking === 'sign-off' && paper && gate ? (
        <SignOffDialog
          defaultDate={exam?.startsOn ?? ''}
          gate={gate}
          busy={busy}
          error={refusal}
          onClose={close}
          onSave={(sealedUntil) =>
            void write(
              () => source.signOff(paper.id, sealedUntil),
              () => {
                close();
                loadPaper();
                loadExam();
              },
            )
          }
        />
      ) : null}

      {asking === 'return' && paper ? (
        <ReturnDialog
          busy={busy}
          error={refusal}
          onClose={close}
          onSave={(reason) =>
            void write(
              () => source.returnPaper(paper.id, reason),
              () => {
                close();
                loadPaper();
                loadExam();
              },
            )
          }
        />
      ) : null}

    </div>
  );
}

// -------------------------------------------------------------- the bar

/** Which exam, and which of its papers: the studio's two choices before any step. */
function ExamBar({
  t,
  exams,
  examId,
  exam,
  paperId,
  setter,
  onExam,
  onPaper,
}: {
  t: Strings;
  exams: readonly ExamSummary[];
  examId: string;
  exam: ExamDetail | null;
  paperId: string | null;
  setter: boolean;
  onExam: (id: string) => void;
  onPaper: (id: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3" data-part="exam-bar">
      <Select
        label={t.exams.exam}
        value={examId}
        onChange={onExam}
        className="w-72 max-w-full"
        options={exams.map((e) => ({
          value: e.id,
          label: `${e.className} · ${e.name}`,
          hint: t.exams.window(e.startsOn, e.endsOn),
        }))}
      />
      <div role="group" aria-label={t.exams.papersLabel} className="flex flex-wrap items-center gap-1.5">
        {(exam?.papers ?? []).map((p) => (
          <button
            key={p.id}
            type="button"
            data-paper={p.id}
            aria-pressed={p.id === paperId}
            onClick={() => onPaper(p.id)}
            className={cn(
              'inline-flex h-8 cursor-pointer items-center gap-2 rounded-pill border px-3 text-meta font-semibold',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
              p.id === paperId ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:border-primary',
            )}
          >
            {t.exams.paperChip(p.subjectName, p.setLabel, p.version)}
            <span
              className={cn(
                'rounded-pill px-1.5 text-label font-bold',
                p.id === paperId ? 'bg-card text-foreground' : 'bg-muted text-muted-foreground',
              )}
            >
              {statusLabel(t, p.status)}
            </span>
          </button>
        ))}
        {setter && exam ? (
          <Button size="sm" variant={paperId === '' ? 'default' : 'ghost'} onClick={() => onPaper('')} data-action="new-paper">
            <Plus aria-hidden="true" />
            {t.exams.newPaper}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function NoPaper({ t, setter, onBlueprint }: { t: Strings; setter: boolean; onBlueprint: () => void }) {
  return (
    <div className="flex flex-col items-start gap-2" data-part="no-paper">
      <p className="m-0 text-body text-muted-foreground">{setter ? t.exams.blueprintFirst : t.exams.noPaperReader}</p>
      {setter ? (
        <Button variant="secondary" size="sm" onClick={onBlueprint}>
          <ArrowLeft aria-hidden="true" />
          {t.exams.steps.blueprint.title}
        </Button>
      ) : null}
    </div>
  );
}

/** What lock means for a redraw. The redraw itself is step two's "Draft again", which a person confirms. */
function RegenerateFoot({ t, locked }: { t: Strings; locked: number }) {
  return (
    <footer className="flex flex-wrap items-center gap-3">
      <p className="m-0 min-w-52 flex-1 text-meta text-muted-foreground">
        {locked > 0 ? t.exams.lockedNote : t.exams.unlockedNote}
      </p>
    </footer>
  );
}

// ------------------------------------------------------------ the steps

function StepBody({
  stepKey,
  t,
  exam,
  paper,
  tagged,
  sheet,
  canEdit,
  setter,
  signer,
  busy,
  source,
  bank,
  addonOn,
  capReached,
  onCommitted,
  onAsk,
  onSubmit,
}: {
  stepKey: ReturnType<typeof stepAt>;
  t: Strings;
  exam: ExamDetail;
  paper: PaperDetail;
  tagged: readonly TaggedItem[];
  sheet: MarkSheet | null;
  canEdit: boolean;
  setter: boolean;
  signer: boolean;
  busy: boolean;
  source: ExamsSource;
  bank: BankItem[] | null;
  addonOn: boolean;
  capReached: boolean;
  onCommitted: () => void;
  onAsk: (asking: Asking) => void;
  onSubmit: () => void;
}) {
  const rows = stepRows(stepKey, { t, exam, paper, tagged, sheet });
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]">
      {paper.status !== 'draft' ? <SealNote t={t} paper={paper} /> : null}
      <Rows rows={rows} />

      {stepKey === 'draft' ? (
        <>
          <PaperDraftPanel
            t={t}
            source={source}
            paper={paper}
            bank={bank}
            addonOn={addonOn}
            capReached={capReached}
            canWrite={setter && paper.status === 'draft'}
            onCommitted={onCommitted}
          />
          {canEdit ? (
            <span className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => onAsk('add')} disabled={busy} data-action="add-from-bank">
                <Plus aria-hidden="true" />
                {t.exams.addFromBank}
              </Button>
              <Button variant="ghost" onClick={() => onAsk('type')} disabled={busy} data-action="type-question">
                <PenLine aria-hidden="true" />
                {t.exams.typeQuestion}
              </Button>
            </span>
          ) : null}
        </>
      ) : null}

      {stepKey === 'grade' && paper.status === 'signed_off' && setter ? (
        <span className="flex flex-wrap gap-2" data-part="grade-actions">
          <GoLink
            to={`/exams/scans?paper=${paper.id}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-chip border border-border-strong bg-card px-4 text-body font-medium"
            data-action="open-answer-sheets"
          >
            <ScanLine aria-hidden="true" className="size-4" />
            {t.sheets.studio.link}
          </GoLink>
        </span>
      ) : null}

      {stepKey === 'approve' ? (
        <span className="flex flex-wrap gap-2" data-part="approve-actions">
          {paper.status === 'draft' && setter ? (
            <Button onClick={onSubmit} disabled={busy} data-action="submit">
              <Send aria-hidden="true" />
              {t.exams.submit}
            </Button>
          ) : null}
          {paper.status === 'in_review' && signer ? (
            <>
              <Button onClick={() => onAsk('sign-off')} disabled={busy} data-action="sign-off">
                <ShieldCheck aria-hidden="true" />
                {t.exams.signOff}
              </Button>
              <Button variant="secondary" onClick={() => onAsk('return')} disabled={busy} data-action="return">
                <Undo2 aria-hidden="true" />
                {t.exams.returnPaper}
              </Button>
            </>
          ) : null}
          {paper.status === 'in_review' && !signer ? (
            <p className="m-0 text-meta text-muted-foreground">{t.exams.awaitingHod}</p>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

function SealNote({ t, paper }: { t: Strings; paper: PaperDetail }) {
  return (
    <p className="m-0 rounded-inner bg-muted px-3 py-2 text-meta text-foreground" data-part="seal-note">
      {paper.status === 'signed_off'
        ? t.exams.sealed(paper.signedOffBy ?? '', paper.sealedUntil ?? '')
        : paper.status === 'in_review'
          ? t.exams.inReview
          : t.exams.withdrawn}
    </p>
  );
}

/**
 * What each step knows about this paper, as the prototype's rows.
 *
 * Every number is the API's or arithmetic on it. Where the handoff's row
 * needs something that is not built - OCR, a model's draft - the row says so
 * and names the item, rather than printing the prototype's number.
 */
export function stepRows(
  stepKey: ReturnType<typeof stepAt>,
  {
    t,
    exam,
    paper,
    tagged,
    sheet,
  }: { t: Strings; exam: ExamDetail; paper: PaperDetail; tagged: readonly TaggedItem[]; sheet: MarkSheet | null },
): StepRow[] {
  const s = t.exams.rows;
  const count = (source: TaggedItem['source']) => tagged.filter((i) => i.source === source).length;
  const gate = signOffGate(paper, tagged);
  switch (stepKey) {
    case 'blueprint': {
      const chapters = Object.keys(paper.chapterWeightage ?? {});
      return [
        { k: s.classSubject, v: `${exam.className} · ${paper.subjectName}`, note: t.exams.setVersion(paper.setLabel, paper.version) },
        {
          k: s.chapters,
          v: chapters.length ? t.exams.chaptersWeighted(chapters.length) : t.exams.anyChapter,
          note: chapters.length ? chapters.join(', ') : s.chaptersFree,
        },
        {
          k: s.marksDuration,
          v: `${paper.totalMarks} · ${t.exams.minutes(paper.durationMinutes)}`,
          note: [exam.name, exam.termLabel].filter(Boolean).join(' · '),
        },
        { k: s.types, v: paper.questionTypes.map((q) => typeLabel(t, q)).join(' · '), note: s.typesNote },
      ];
    }
    case 'draft': {
      const match = blueprintMatch(paper, tagged);
      const model = count('ai_drafted');
      return [
        { k: s.fromBank, v: t.exams.items(count('bank')), note: s.fromBankNote },
        {
          k: s.fromModel,
          v: t.exams.items(model),
          note: model ? s.fromModelNote(gate.unconfirmed) : s.fromModelNone,
        },
        { k: s.typed, v: t.exams.items(count('teacher_written')), note: s.typedNote },
        {
          k: s.match,
          v: match === null ? '—' : `${match}%`,
          note: match === null ? s.matchNone : s.matchNote,
        },
      ];
    }
    case 'review':
      return [
        { k: s.locked, v: String(tagged.filter((i) => i.item.locked).length), note: s.lockedNote },
        { k: s.unconfirmed, v: String(gate.unconfirmed), note: s.unconfirmedNote, warn: gate.unconfirmed > 0 },
        { k: s.unapproved, v: String(gate.unapproved), note: s.unapprovedNote, warn: gate.unapproved > 0 },
        {
          k: s.marks,
          v: t.exams.marksOf(paper.itemMarks, paper.totalMarks),
          note: s.marksNote,
          warn: gate.marksGap !== 0,
        },
      ];
    case 'approve': {
      const sets = [...new Set(exam.papers.filter((p) => p.subjectId === paper.subjectId).map((p) => p.setLabel))].sort();
      return [
        {
          k: s.hod,
          v: statusLabel(t, paper.status),
          note: paper.signedOffBy ? s.hodSigned(paper.signedOffBy) : s.hodNote,
          warn: paper.status === 'in_review',
        },
        { k: s.sealed, v: paper.sealedUntil ?? '—', note: s.sealedNote },
        { k: s.sets, v: sets.join(' / '), note: s.setsNote },
        {
          k: s.ready,
          v: gate.clear ? s.readyYes : s.readyNo(gate.unconfirmed + gate.unapproved + (gate.marksGap ? 1 : 0)),
          note: s.readyNote,
          warn: !gate.clear && paper.status !== 'signed_off',
        },
      ];
    }
    case 'grade': {
      if (paper.status !== 'signed_off') {
        return [{ k: s.marksSheet, v: '—', note: s.marksAfterSeal }];
      }
      const entered = sheet ? marksEntered(sheet) : null;
      return [
        {
          k: s.marksSheet,
          v: paper.marksStatus ? marksStatusLabel(t, paper.marksStatus) : s.notStarted,
          note: entered ? s.entered(entered.entered, entered.of) : s.marksSheetNote,
        },
        { k: s.marksSigned, v: sheet?.signedOffBy ?? '—', note: s.marksSignedNote },
        { k: s.published, v: sheet?.publishedAt ? sheet.publishedAt.slice(0, 10) : s.notYet, note: s.publishedNote },
        { k: s.ocr, v: t.sheets.studio.value, note: t.sheets.studio.note },
      ];
    }
  }
}
