import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type MutableRefObject } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  Coffee,
  Gauge,
  Layers,
  Plus,
  Sparkles,
  Trash2,
  UserX,
  Users,
} from 'lucide-react';
import { Screen, Skeleton, type ScreenStatus } from '../components/index.js';
import { Badge, Button, Card, CardDescription, CardTitle, Checkbox, Field, Input, StatCard, StatRow, Select } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import { FormDialog } from '../ui/form-dialog.js';
import { useTenant } from '../shell/tenant-context.js';
import { useLanguage, useStrings } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { dayName } from './timetable.js';
import { TimetableError, type Period, type TimetableProposal } from './timetable.source.js';
import { atLeast, isOffline, useLevel } from './TimetableScreen.js';
import { ease, failureText } from './shared.js';
import {
  buildDay,
  classSummary,
  classWeek,
  colourOf,
  dayEnds,
  endsPastMidnight,
  plan,
  specOf,
  subjectBalance,
  suggestSubjects,
  type DayRow,
  type DaySpec,
  type PlanCell,
  type PlanSection,
  type PlanSectionCell,
} from './creator.js';
import { DayRefused } from './creator.source.js';
import type { CreatorSource, Curriculum, SectionCellEdit, TeacherCaps, TeacherLoadList } from './creator.source.js';

/**
 * /timetable/create: the timetable creator (owner, 2026-11-03, S4-WEB-51).
 *
 * "The no of periods, no of breaks everything should be dynamic and the time
 * also dynamic, teacher also assigned dynamically with capped amount of hrs
 * that also be changed, then free time also allowed."
 *
 * Five steps over the API's own rules: the day (S4-API-53), periods a week per
 * class (S4-API-52), who teaches what and how much (S4-API-50), a proposal
 * from the solver (S3-API-01), and a human who publishes it. Reading needs
 * student_records R; every save and the publish need roles_audit W, and the
 * API stays the boundary.
 */
type Step = 'day' | 'curriculum' | 'teachers' | 'generate' | 'review';
const STEPS: readonly Step[] = ['day', 'curriculum', 'teachers', 'generate', 'review'];
const STEP_ICON = { day: Clock, curriculum: BookOpen, teachers: Users, generate: Sparkles, review: CheckCircle2 } as const;

const FALLBACK_DAY: DaySpec = {
  start: '08:30',
  periods: 8,
  periodMinutes: 40,
  breaks: [
    { after: 2, minutes: 15, name: 'Short break' },
    { after: 5, minutes: 30, name: 'Lunch' },
  ],
};

interface Loaded {
  day: Period[];
  curriculum: Curriculum;
  sections: PlanSection[];
  teachers: TeacherLoadList;
  offDays: number[] | null;
}

export function CreatorScreen({
  source,
  onBack,
  onPublished,
  campus,
}: {
  source: CreatorSource;
  onBack: (branchId: string) => void;
  onPublished: (branchId: string) => void;
  /** The campus the person was looking at. Otherwise the one they are working in, or the first. */
  campus?: string | undefined;
}) {
  const t = useStrings();
  const c = t.timetableCreator;
  const locale = useLanguage()?.locale ?? 'en';
  const tenant = useTenant();
  const mayWrite = atLeast(useLevel('roles_audit'), 'W');
  const [branchId, setBranchId] = useState(() => {
    const asked = tenant.branches.find((b) => b.id === campus)?.id;
    return asked ?? tenant.branch?.id ?? tenant.branches[0]?.id ?? '';
  });
  const academicYear = tenant.term?.academicYear ?? '';
  const scope = useMemo(() => ({ branchId, academicYear }), [branchId, academicYear]);

  const [data, setData] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const [offline, setOffline] = useState(isOffline);
  const [step, setStep] = useState<Step>('day');
  const [proposal, setProposal] = useState<TimetableProposal | null>(null);

  const load = useCallback(() => {
    if (!branchId || !academicYear) return;
    setFailure(null);
    // Another campus is another timetable: nothing of the last one stays on screen.
    setData(null);
    setStep('day');
    setProposal(null);
    void Promise.all([
      source.day(scope),
      source.curriculum(scope),
      source.sections(scope),
      source.teachers(scope),
      source.offDays(branchId),
    ])
      .then(([day, curriculum, sections, teachers, offDays]) => setData({ day, curriculum, sections, teachers, offDays }))
      .catch((error: unknown) => {
        setFailure(error instanceof TimetableError ? error.status : 0);
        setOffline(isOffline());
      });
  }, [source, scope, branchId, academicYear]);
  useEffect(load, [load]);

  const status: ScreenStatus =
    failure === 403
      ? { kind: 'noPermission', module: c.module, roles: [...tenant.user.roles], onRefused: () => undefined }
      : failure !== null
        ? { kind: 'error', what: offline || failure === 0 ? c.offline : c.failed, wrote: 'nothing', traceId: `web_${Date.now().toString(36)}`, onRetry: load }
        : !branchId || !academicYear
          ? { kind: 'empty', what: c.noClasses, action: c.back, onAction: () => onBack(branchId) }
          : data === null
            ? { kind: 'loading' }
            : { kind: 'ready' };

  const days = useMemo(() => [1, 2, 3, 4, 5, 6, 7].filter((d) => !(data?.offDays ?? [7]).includes(d)), [data?.offDays]);
  const teachingPerDay = data?.day.filter((p) => p.kind === 'teaching').length ?? 0;
  const weekSlots = teachingPerDay * days.length;
  const write = mayWrite && !offline;
  const index = STEPS.indexOf(step);
  // Leaving the first step saves the day typed there; a day it cannot save keeps you on it.
  const saveDay = useRef<(() => Promise<boolean>) | null>(null);
  const [moving, setMoving] = useState(false);
  const goTo = async (to: Step) => {
    if (moving) return;
    setMoving(true);
    const left = step !== 'day' || !saveDay.current || (await saveDay.current());
    setMoving(false);
    if (left) setStep(to);
  };

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-screen="timetable-creator">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button type="button" className="mb-1 inline-flex items-center gap-1 text-meta font-semibold text-primary" onClick={() => onBack(branchId)} data-action="back">
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            {c.back}
          </button>
          <h1 className="m-0 text-page-title font-extrabold tracking-page-title">{c.title}</h1>
          <p className="m-0 mt-1 max-w-[78ch] text-body text-muted-foreground">{c.lead}</p>
        </div>
        {tenant.branches.length > 1 ? (
          <label className="flex flex-col gap-1 text-meta font-semibold" htmlFor="creator-campus">
            {c.campus}
            <Select
              id="creator-campus"
              label={c.campus}
              data={{ 'data-part': 'creator-campus' }}
              value={branchId}
              onChange={setBranchId}
              options={tenant.branches.map((b) => ({ value: b.id, label: b.name }))}
            />
          </label>
        ) : null}
      </header>

      <Screen status={status} skeleton={<CreatorSkeleton />}>
        {data ? (
          <div className="flex flex-col gap-[var(--cos-space-base)]">
            {!mayWrite ? (
              <p className="m-0 rounded-inner border border-border bg-[var(--cos-state-loading-bg)] px-3 py-2 text-body text-muted-foreground" data-part="read-only">
                {c.readOnly}
              </p>
            ) : null}
            <Stepper step={step} onStep={(s) => void goTo(s)} t={t} hasProposal={proposal !== null} />
            <AnimatePresence mode="wait">
              <motion.div
                key={step}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease }}
              >
                {step === 'day' ? (
                  <DayStep
                    t={t}
                    periods={data.day}
                    days={days}
                    locale={locale}
                    write={write}
                    saveOnLeaving={saveDay}
                    onSave={async (rows, dropLessons) => {
                      const day = await source.setDay(scope, rows, dropLessons);
                      setData((d) => (d ? { ...d, day } : d));
                    }}
                  />
                ) : step === 'curriculum' ? (
                  <CurriculumStep
                    t={t}
                    curriculum={data.curriculum}
                    weekSlots={weekSlots}
                    write={write}
                    onSave={async (classId, cells, applyToAllSections) => {
                      const curriculum = await source.setClass(scope, classId, cells, applyToAllSections);
                      setData((d) => (d ? { ...d, curriculum } : d));
                    }}
                    onSaveSection={async (sectionId, cells) => {
                      const curriculum = await source.setSection(scope, sectionId, cells);
                      setData((d) => (d ? { ...d, curriculum } : d));
                    }}
                  />
                ) : step === 'teachers' ? (
                  <TeachersStep
                    t={t}
                    data={data}
                    weekSlots={weekSlots}
                    write={write}
                    onSave={async (staffId, caps) => {
                      const saved = await source.setTeacher(scope, staffId, caps);
                      setData((d) =>
                        d ? { ...d, teachers: { ...d.teachers, items: d.teachers.items.map((x) => (x.staffId === staffId ? saved : x)) } } : d,
                      );
                    }}
                  />
                ) : step === 'generate' ? (
                  <GenerateStep
                    t={t}
                    data={data}
                    weekSlots={weekSlots}
                    write={write}
                    onSolve={async (lessons) => {
                      const made = await source.solve(scope, days, lessons);
                      setProposal(made);
                      setStep('review');
                    }}
                  />
                ) : (
                  <ReviewStep
                    t={t}
                    data={data}
                    days={days}
                    locale={locale}
                    proposal={proposal}
                    write={write}
                    onPublish={async () => {
                      if (!proposal) return;
                      await source.commit(proposal.id);
                      onPublished(branchId);
                    }}
                    onDiscard={async () => {
                      if (!proposal) return;
                      await source.discard(proposal.id);
                      setProposal(null);
                      setStep('generate');
                    }}
                  />
                )}
              </motion.div>
            </AnimatePresence>
            <nav className="flex items-center justify-between gap-3" data-part="step-nav">
              <Button variant="secondary" disabled={index === 0} onClick={() => setStep(STEPS[index - 1] ?? 'day')} data-action="previous">
                <ArrowLeft aria-hidden="true" />
                {c.previous}
              </Button>
              <span className="text-meta text-muted-foreground">{c.stepOf(index + 1, STEPS.length)}</span>
              {index < STEPS.indexOf('generate') ? (
                <Button disabled={moving} onClick={() => void goTo(STEPS[index + 1] ?? 'review')} data-action="next">
                  {c.next}
                  <ArrowRight aria-hidden="true" />
                </Button>
              ) : (
                <span className="w-[88px]" />
              )}
            </nav>
          </div>
        ) : null}
      </Screen>
    </div>
  );
}

function Stepper({ step, onStep, t, hasProposal }: { step: Step; onStep: (s: Step) => void; t: Strings; hasProposal: boolean }) {
  const at = STEPS.indexOf(step);
  return (
    <ol className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-5" data-part="stepper">
      {STEPS.map((s, i) => {
        const Icon = STEP_ICON[s];
        const locked = s === 'review' && !hasProposal;
        return (
          <li key={s}>
            <button
              type="button"
              disabled={locked}
              onClick={() => onStep(s)}
              data-step={s}
              aria-current={s === step ? 'step' : undefined}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-card border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                s === step
                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                  : i < at
                    ? 'border-[var(--cos-pill-paid-ink)]/30 bg-[var(--cos-pill-paid-bg)] text-[var(--cos-pill-paid-ink)]'
                    : 'border-border bg-card text-foreground hover:border-primary/50',
              )}
            >
              <span
                className={cn(
                  'grid size-8 flex-none place-items-center rounded-full',
                  s === step ? 'bg-white/20' : i < at ? 'bg-white/70' : 'bg-muted',
                )}
              >
                {i < at ? <CheckCircle2 className="size-4" aria-hidden="true" /> : <Icon className="size-4" aria-hidden="true" />}
              </span>
              <span className="min-w-0">
                <span className="block text-[11px] font-semibold uppercase tracking-wide opacity-80">{i + 1}</span>
                <span className="block truncate text-meta font-semibold">{t.timetableCreator.steps[s]}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** A save button's life: idle, saving, saved, or the API's own sentence. */
function useSave(t: Strings) {
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState('');
  const run = async (work: () => Promise<void>) => {
    setState('saving');
    setError('');
    try {
      await work();
      setState('saved');
      return true;
    } catch (e) {
      setError(failureText(t, e, t.timetableCreator.failed));
      setState('idle');
      return false;
    }
  };
  const reset = () => {
    setState('idle');
    setError('');
  };
  return { state, error, run, reset };
}

/**
 * A number box a person can type in. Clearing it, or the 4 on the way to 45, is
 * left alone: the day changes only on a number in range, and the box is put
 * right when they leave it.
 */
function NumberBox({
  value,
  min,
  max,
  onValue,
  ...rest
}: Omit<ComponentProps<typeof Input>, 'value' | 'min' | 'max' | 'type' | 'onChange' | 'onBlur'> & {
  value: number;
  min: number;
  max: number;
  onValue: (n: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  return (
    <Input
      {...rest}
      type="number"
      min={min}
      max={max}
      value={text ?? String(value)}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const n = Math.round(Number(raw));
        if (raw.trim() !== '' && n >= min && n <= max) onValue(n);
      }}
      onBlur={() => {
        if (text !== null && text.trim() !== '') onValue(clamp(text, min, max));
        setText(null);
      }}
    />
  );
}

// ------------------------------------------------------------ step 1: the day

function DayStep({
  t,
  periods,
  days,
  locale,
  write,
  saveOnLeaving,
  onSave,
}: {
  t: Strings;
  periods: Period[];
  days: number[];
  locale: string;
  write: boolean;
  saveOnLeaving: MutableRefObject<(() => Promise<boolean>) | null>;
  onSave: (rows: DayRow[], dropLessons?: boolean) => Promise<void>;
}) {
  const c = t.timetableCreator;
  const [spec, setSpec] = useState<DaySpec>(() => specOf(periods, FALLBACK_DAY));
  const rows = buildDay(spec, c.periodName);
  const save = useSave(t);
  // How many lessons sit in periods this day would drop, once the API has said so.
  const [inTheWay, setInTheWay] = useState(0);
  // A campus with no day yet has only this form's suggestion, and moving on accepts it.
  const unsaved = useRef(periods.length === 0);
  const tooLong = endsPastMidnight(spec);
  const apply = (dropLessons: boolean) =>
    save.run(async () => {
      setInTheWay(0);
      try {
        await onSave(rows, dropLessons);
        unsaved.current = false;
      } catch (error) {
        if (error instanceof DayRefused && error.status === 409 && error.lessons > 0) setInTheWay(error.lessons);
        throw error;
      }
    });
  useEffect(() => {
    saveOnLeaving.current = async () => {
      if (!write || !unsaved.current) return true;
      return tooLong ? false : apply(false);
    };
  });
  const change = (next: Partial<DaySpec>) => {
    unsaved.current = true;
    setSpec((s) => ({ ...s, ...next }));
    setInTheWay(0);
    save.reset();
  };
  const breaks = rows.filter((r) => r.kind !== 'teaching').length;

  return (
    <div className="grid gap-[var(--cos-space-base)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Card pad="default" className="flex flex-col gap-4" data-panel="day-form">
        <div>
          <CardTitle>{c.dayTitle}</CardTitle>
          <CardDescription>{c.dayLead}</CardDescription>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label={c.startsAt}>
            <Input type="time" value={spec.start} onChange={(e) => change({ start: e.target.value || spec.start })} data-field="start" />
          </Field>
          <Field label={c.periods}>
            <NumberBox min={1} max={14} value={spec.periods} onValue={(periods) => change({ periods })} data-field="periods" />
          </Field>
          <Field label={c.periodMinutes}>
            <NumberBox min={10} max={120} step={5} value={spec.periodMinutes} onValue={(periodMinutes) => change({ periodMinutes })} data-field="period-minutes" />
          </Field>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-row-title font-semibold">{c.breaksTitle}</span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => change({ breaks: [...spec.breaks, { after: Math.min(spec.periods - 1, 3), minutes: 15, name: c.breakDefault }] })}
              data-action="add-break"
            >
              <Plus aria-hidden="true" />
              {c.addBreak}
            </Button>
          </div>
          {spec.breaks.map((b, i) => (
            <div key={i} className="grid grid-cols-[1fr_88px_88px_auto] items-end gap-2 rounded-inner border border-[#F59E0B]/30 bg-[#FFFBEB] p-2.5" data-break={i}>
              <Field label={c.breakName}>
                <Input value={b.name} onChange={(e) => change({ breaks: spec.breaks.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              </Field>
              <Field label={c.breakAfter}>
                <NumberBox min={1} max={Math.max(1, spec.periods - 1)} value={b.after} onValue={(after) => change({ breaks: spec.breaks.map((x, j) => (j === i ? { ...x, after } : x)) })} />
              </Field>
              <Field label={c.breakMinutes}>
                <NumberBox min={5} max={120} step={5} value={b.minutes} onValue={(minutes) => change({ breaks: spec.breaks.map((x, j) => (j === i ? { ...x, minutes } : x)) })} />
              </Field>
              <Button size="icon" variant="ghost" aria-label={c.removeBreak} onClick={() => change({ breaks: spec.breaks.filter((_, j) => j !== i) })}>
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          ))}
        </div>

        <p className="m-0 text-meta text-muted-foreground" data-part="working-days">
          {c.workingDays(days.map((d) => dayName(d, locale)).join(', '))}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={!write || tooLong || save.state === 'saving'} onClick={() => void apply(false)} data-action="apply-day">
            {save.state === 'saving' ? c.saving : c.applyDay}
          </Button>
          {save.state === 'saved' ? <Badge tone="paid">{c.dayApplied}</Badge> : null}
          {tooLong ? <span className="text-meta text-destructive" data-part="day-too-long">{c.dayTooLong}</span> : null}
          {save.error ? <span className="text-meta text-destructive" data-part="day-error">{save.error}</span> : null}
        </div>
        {inTheWay > 0 ? (
          <div className="flex flex-wrap items-center gap-3 rounded-inner border border-border p-3" data-part="drop-lessons">
            <p className="m-0 text-body">{c.dropLessons(inTheWay)}</p>
            <Button variant="secondary" disabled={!write || save.state === 'saving'} onClick={() => void apply(true)} data-action="drop-lessons">
              {c.dropLessonsAction(inTheWay)}
            </Button>
          </div>
        ) : null}
      </Card>

      <div className="flex flex-col gap-[var(--cos-space-base)]">
        <StatRow>
          <StatCard label={c.dayStats.teaching} value={String(spec.periods)} icon={<BookOpen />} tint="blue" />
          <StatCard label={c.dayStats.breaks} value={String(breaks)} icon={<Coffee />} tint="amber" />
          <StatCard label={c.dayStats.ends} value={dayEnds(rows)} icon={<CalendarClock />} tint="purple" />
          <StatCard label={c.dayStats.week} value={String(spec.periods * days.length)} note={c.weekSlots(spec.periods, days.length)} icon={<Layers />} tint="green" />
        </StatRow>
        <Card pad="default" className="flex flex-col gap-2" data-panel="day-preview">
          <CardTitle>{c.preview}</CardTitle>
          <ol className="m-0 flex list-none flex-col gap-1 p-0">
            {rows.map((r, i) => (
              <motion.li
                key={`${r.name}-${i}`}
                layout
                className={cn(
                  'flex items-center gap-3 rounded-inner px-3',
                  r.kind === 'teaching' ? 'bg-[#E0EDFF] text-[#1D4ED8]' : 'bg-[#FEF3C7] text-[#B45309]',
                )}
                style={{ minHeight: `${Math.min(64, Math.max(30, minutesOf(r)))}px` }}
                data-row={r.kind}
              >
                <span className="w-[92px] flex-none font-mono text-meta tabular-nums">
                  {r.startsAt}–{r.endsAt}
                </span>
                <span className="flex items-center gap-1.5 text-meta font-semibold">
                  {r.kind === 'teaching' ? <BookOpen className="size-3.5" aria-hidden="true" /> : <Coffee className="size-3.5" aria-hidden="true" />}
                  {r.name}
                </span>
                <span className="ml-auto text-meta opacity-80">{minutesOf(r)}′</span>
              </motion.li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}

const minutesOf = (r: DayRow) =>
  (Number(r.endsAt.slice(0, 2)) * 60 + Number(r.endsAt.slice(3)) - (Number(r.startsAt.slice(0, 2)) * 60 + Number(r.startsAt.slice(3))) + 24 * 60) % (24 * 60);
const clamp = (raw: string, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(raw) || lo)));

// ------------------------------------------------------ step 2: the curriculum

function CurriculumStep({
  t,
  curriculum,
  weekSlots,
  write,
  onSave,
  onSaveSection,
}: {
  t: Strings;
  curriculum: Curriculum;
  weekSlots: number;
  write: boolean;
  onSave: (classId: string, cells: { subjectId: string; periodsPerWeek: number | null }[], applyToAllSections: boolean) => Promise<void>;
  onSaveSection: (sectionId: string, cells: SectionCellEdit[]) => Promise<void>;
}) {
  const c = t.timetableCreator;
  const key = (classId: string, subjectId: string) => `${classId}:${subjectId}`;
  const saved = useMemo(
    () => new Map(curriculum.cells.map((x) => [key(x.classId, x.subjectId), x.periodsPerWeek])),
    [curriculum],
  );
  const [draft, setDraft] = useState<Map<string, number | null>>(() => new Map(saved));
  useEffect(() => setDraft(new Map(saved)), [saved]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  // A class save that would run over a section's own periods asks first (S4-WEB-108).
  const [ask, setAsk] = useState<{ classId: string; cells: { subjectId: string; periodsPerWeek: number | null }[] } | null>(null);
  const [sectionsFor, setSectionsFor] = useState<string | null>(null);
  const subjectIds = curriculum.subjects.map((s) => s.id);
  // Older answers carry no sections; every class then simply has none.
  const sectionList = curriculum.sections ?? [];
  const sectionCells = curriculum.sectionCells ?? [];
  const sectionClass = new Map(sectionList.map((x) => [x.id, x.classId]));
  const exceptionsOf = (classId: string, subjectIdsSaved?: readonly string[]) =>
    sectionCells.filter((x) => sectionClass.get(x.sectionId) === classId && (!subjectIdsSaved || subjectIdsSaved.includes(x.subjectId)));
  const save = async (classId: string, cells: { subjectId: string; periodsPerWeek: number | null }[], applyToAll: boolean) => {
    setAsk(null);
    setBusy(classId);
    setError('');
    try {
      await onSave(classId, cells, applyToAll);
    } catch (e) {
      setError(failureText(t, e, c.failed));
    } finally {
      setBusy('');
    }
  };
  const askClass = ask ? curriculum.classes.find((k) => k.id === ask.classId) : undefined;
  const sectionsClass = sectionsFor ? curriculum.classes.find((k) => k.id === sectionsFor) : undefined;

  /*
   * One class at a time (owner, 2026-11-16: "the page is not correctly
   * aligned"). Every subject as a column for every class made a 23-column
   * sheet of dashes that only worked by scrolling sideways, with the class
   * name and its total out of sight. The rail keeps every class's total in
   * view; the panel holds only the subjects the chosen class takes.
   */
  const [picked, setPicked] = useState(() => curriculum.classes[0]?.id ?? '');
  const current = curriculum.classes.find((k) => k.id === picked) ?? curriculum.classes[0];
  const [copying, setCopying] = useState(false);
  const [copyTo, setCopyTo] = useState<Set<string>>(new Set());
  // A class's week is its busiest section's, not the sum of every subject
  // the class has: stream sections each take only some of them (S4-WEB-138).
  const weekOf = (classId: string) =>
    classWeek(
      classId,
      curriculum.subjects.map((s) => ({ classId, subjectId: s.id, periodsPerWeek: draft.get(key(classId, s.id)) ?? null })),
      sectionList,
      sectionCells,
    );
  const totalOf = (classId: string) => weekOf(classId).total;
  const dirtyOf = (classId: string) =>
    curriculum.subjects.some((s) => (draft.get(key(classId, s.id)) ?? null) !== (saved.get(key(classId, s.id)) ?? null));
  const setCell = (classId: string, subjectId: string, value: number | null) =>
    setDraft((d) => new Map(d).set(key(classId, subjectId), value === null || value <= 0 ? null : Math.min(Math.round(value), 60)));
  const saveClass = (classId: string) => {
    const cells = curriculum.subjects
      .filter((s) => (draft.get(key(classId, s.id)) ?? null) !== (saved.get(key(classId, s.id)) ?? null))
      .map((s) => ({ subjectId: s.id, periodsPerWeek: draft.get(key(classId, s.id)) ?? null }));
    if (exceptionsOf(classId, cells.map((x) => x.subjectId)).length > 0) setAsk({ classId, cells });
    else void save(classId, cells, true);
  };
  // This class's periods onto the others: each target gets the subjects it
  // takes too, and keeps any section that has its own say on them.
  const copy = async (fromId: string, targets: readonly string[]) => {
    setCopying(false);
    setError('');
    try {
      for (const target of targets) {
        const cells = curriculum.subjects
          .filter((s) => saved.has(key(fromId, s.id)) && saved.has(key(target, s.id)))
          .map((s) => ({ subjectId: s.id, periodsPerWeek: draft.get(key(fromId, s.id)) ?? null }))
          .filter((x) => x.periodsPerWeek !== (saved.get(key(target, x.subjectId)) ?? null));
        if (cells.length === 0) continue;
        setBusy(target);
        await onSave(target, cells, exceptionsOf(target, cells.map((x) => x.subjectId)).length === 0);
      }
    } catch (e) {
      setError(failureText(t, e, c.failed));
    } finally {
      setBusy('');
    }
  };

  if (curriculum.classes.length === 0) {
    return (
      <Card pad="default" data-panel="curriculum">
        <p className="m-0 text-body text-muted-foreground">{c.noClasses}</p>
      </Card>
    );
  }

  return (
    <Card pad="default" className="flex flex-col gap-3" data-panel="curriculum">
      <div>
        <CardTitle>{c.curriculumTitle}</CardTitle>
        <CardDescription>{c.curriculumLead}</CardDescription>
      </div>
      {error ? <p className="m-0 text-meta text-destructive" data-part="curriculum-error">{error}</p> : null}
      <div className="grid gap-4 md:grid-cols-[230px_minmax(0,1fr)]" data-part="curriculum-layout">
        {/* Every class, with its week at a glance: the one to fix next is findable without scrolling. */}
        <nav aria-label={c.classesRail} className="flex max-h-[40vh] flex-col gap-1 overflow-y-auto pr-1 md:max-h-[70vh]" data-part="class-rail">
          {curriculum.classes.map((k) => {
            const total = totalOf(k.id);
            const over = weekSlots > 0 && total > weekSlots;
            const differ = new Set(exceptionsOf(k.id).map((x) => x.sectionId)).size;
            const chosen = current?.id === k.id;
            return (
              <button
                key={k.id}
                type="button"
                onClick={() => setPicked(k.id)}
                aria-current={chosen ? 'true' : undefined}
                className={cn(
                  'flex w-full flex-col gap-0.5 rounded-inner border px-3 py-2 text-left transition-colors',
                  chosen ? 'border-primary bg-accent' : 'border-transparent hover:bg-muted/60',
                  over && 'border-destructive/40 bg-[#FFF1F2]',
                )}
                data-class={k.id}
                data-action="pick-class"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-row-title font-semibold">{k.name}</span>
                  <span className={cn('shrink-0 text-meta font-semibold tabular-nums', over ? 'text-destructive' : 'text-muted-foreground')} data-part="class-total">
                    {weekSlots ? (over ? c.over(total, weekSlots) : c.fits(total, weekSlots)) : total}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-x-2 text-meta text-muted-foreground">
                  {c.sectionsOf(k.sections)}
                  {differ > 0 ? (
                    <span className="font-semibold text-[#B45309]" data-part="sections-differ">
                      {c.sectionsDiffer(differ)}
                    </span>
                  ) : null}
                  {dirtyOf(k.id) ? (
                    <span className="font-semibold text-primary" data-part="unsaved">
                      {c.unsavedClass}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </nav>

        {current ? (
          (() => {
            const k = current;
            const { total, busiest } = weekOf(k.id);
            const busiestName = busiest ? sectionList.find((x) => x.id === busiest)?.name : undefined;
            const over = weekSlots > 0 && total > weekSlots;
            const pct = weekSlots ? Math.min(100, Math.round((total / weekSlots) * 100)) : 0;
            const taken = curriculum.subjects.filter((s) => saved.has(key(k.id, s.id)));
            const notTaken = curriculum.subjects.filter((s) => !saved.has(key(k.id, s.id)));
            const hasSections = sectionList.some((x) => x.classId === k.id);
            return (
              <section className="flex min-w-0 flex-col gap-3 rounded-inner border border-border p-4" data-class={k.id} data-part="class-editor">
                <header className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="m-0 text-card-title font-bold">{k.name}</h3>
                    <span className={cn('text-body font-semibold tabular-nums', over ? 'text-destructive' : 'text-foreground')}>
                      {weekSlots ? (over ? c.over(total, weekSlots) : c.fits(total, weekSlots)) : total}
                    </span>
                  </div>
                  <span className="block h-2 overflow-hidden rounded-full bg-muted">
                    <motion.span
                      className={cn('block h-full rounded-full', over ? 'bg-destructive' : 'bg-[#22C55E]')}
                      animate={{ width: `${pct}%` }}
                      transition={{ duration: 0.3, ease }}
                    />
                  </span>
                  {busiestName ? (
                    <span className="text-meta text-muted-foreground" data-part="busiest-section">
                      {c.busiestSection(busiestName)}
                    </span>
                  ) : null}
                </header>

                {taken.length === 0 ? (
                  <p className="m-0 text-body text-muted-foreground" data-part="no-subjects">
                    {c.noSubjectsFor(k.name)}
                  </p>
                ) : (
                  <ul className="m-0 flex list-none flex-col divide-y divide-border p-0" data-part="class-subjects">
                    {taken.map((s) => {
                      const col = colourOf(subjectIds, s.id);
                      const value = draft.get(key(k.id, s.id)) ?? null;
                      return (
                        <li key={s.id} className="flex items-center gap-3 py-2">
                          <span className="inline-block w-16 shrink-0 rounded-chip px-2 py-0.5 text-center text-meta font-semibold" style={{ background: col.bg, color: col.ink }}>
                            {s.code}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-body">{s.name}</span>
                          <span className="flex shrink-0 items-center gap-1">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              disabled={!write || !value}
                              aria-label={c.fewerPeriods(s.name)}
                              onClick={() => setCell(k.id, s.id, (value ?? 0) - 1)}
                            >
                              −
                            </Button>
                            <input
                              type="number"
                              min={0}
                              max={60}
                              disabled={!write}
                              aria-label={`${k.name} ${s.name}`}
                              className="h-9 w-16 rounded-inner border border-border-strong bg-card text-center tabular-nums focus:border-primary focus:outline-none disabled:opacity-60"
                              value={value ?? ''}
                              onChange={(e) => setCell(k.id, s.id, e.target.value === '' ? null : Number(e.target.value))}
                              data-cell={key(k.id, s.id)}
                            />
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              disabled={!write || (value ?? 0) >= 60}
                              aria-label={c.morePeriods(s.name)}
                              onClick={() => setCell(k.id, s.id, (value ?? 0) + 1)}
                            >
                              +
                            </Button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Not offered here, and said where to change that (S4-WEB-84). */}
                {notTaken.length > 0 ? (
                  <div className="flex flex-col gap-1.5" data-part="not-taken">
                    <span className="text-meta text-muted-foreground">{c.notInClass(k.name)}</span>
                    <span className="flex flex-wrap gap-1.5">
                      {notTaken.map((s) => (
                        <span
                          key={s.id}
                          className="rounded-chip border border-dashed border-border px-2 py-0.5 text-meta text-muted-foreground"
                          title={c.notTaken(k.name, s.name)}
                          aria-label={c.notTaken(k.name, s.name)}
                          data-cell={key(k.id, s.id)}
                          data-not-taken=""
                        >
                          {s.code}
                        </span>
                      ))}
                    </span>
                  </div>
                ) : null}

                <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
                  {hasSections ? (
                    <Button size="sm" variant="secondary" disabled={busy !== ''} onClick={() => setSectionsFor(k.id)} data-action="sections">
                      {c.sectionsButton}
                    </Button>
                  ) : null}
                  {write && curriculum.classes.length > 1 && taken.length > 0 ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy !== '' || dirtyOf(k.id)}
                      title={dirtyOf(k.id) ? c.copySaveFirst : undefined}
                      onClick={() => {
                        setCopyTo(new Set());
                        setCopying(true);
                      }}
                      data-action="copy-class"
                    >
                      {c.copyTo}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant={dirtyOf(k.id) ? 'default' : 'secondary'}
                    disabled={!write || !dirtyOf(k.id) || busy !== ''}
                    onClick={() => saveClass(k.id)}
                    data-action="save-class"
                  >
                    {busy === k.id ? c.saving : c.saveClass}
                  </Button>
                </footer>
              </section>
            );
          })()
        ) : null}
      </div>
      {copying && current ? (
        <FormDialog
          open
          onClose={() => setCopying(false)}
          name="copy-class"
          width={480}
          title={c.copyTitle(current.name)}
          description={c.copyLead}
          footer={
            <>
              <Button variant="secondary" onClick={() => setCopying(false)} data-action="copy-cancel">
                {c.cancel}
              </Button>
              <Button disabled={copyTo.size === 0} onClick={() => void copy(current.id, [...copyTo])} data-action="copy-confirm">
                {c.copyConfirm(copyTo.size)}
              </Button>
            </>
          }
        >
          <ul className="m-0 flex list-none flex-col gap-1 p-0" data-part="copy-targets">
            {curriculum.classes
              .filter((x) => x.id !== current.id)
              .map((x) => (
                <li key={x.id}>
                  <label className="flex items-center gap-2 rounded-inner px-2 py-1.5 text-body hover:bg-muted/60">
                    <input
                      type="checkbox"
                      checked={copyTo.has(x.id)}
                      onChange={(e) =>
                        setCopyTo((now) => {
                          const next = new Set(now);
                          if (e.target.checked) next.add(x.id);
                          else next.delete(x.id);
                          return next;
                        })
                      }
                      data-copy-target={x.id}
                    />
                    <span className="flex-1">{x.name}</span>
                    <span className="text-meta tabular-nums text-muted-foreground">{weekSlots ? c.fits(totalOf(x.id), weekSlots) : totalOf(x.id)}</span>
                  </label>
                </li>
              ))}
          </ul>
        </FormDialog>
      ) : null}
      {ask && askClass ? (
        <FormDialog
          open
          onClose={() => setAsk(null)}
          name="apply-to-sections"
          width={480}
          title={c.askTitle(askClass.name)}
          description={c.askLead(new Set(exceptionsOf(ask.classId, ask.cells.map((x) => x.subjectId)).map((x) => x.sectionId)).size)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setAsk(null)} data-action="ask-cancel">
                {c.cancel}
              </Button>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => void save(ask.classId, ask.cells, false)} data-action="keep-own">
                  {c.keepOwn}
                </Button>
                <Button onClick={() => void save(ask.classId, ask.cells, true)} data-action="apply-all">
                  {c.applyToAll}
                </Button>
              </div>
            </>
          }
        >
          <span className="hidden" />
        </FormDialog>
      ) : null}
      {sectionsClass ? (
        <SectionsDialog
          t={t}
          klass={sectionsClass}
          sections={sectionList.filter((x) => x.classId === sectionsClass.id)}
          subjects={curriculum.subjects.filter((x) => saved.has(key(sectionsClass.id, x.id)))}
          classPeriods={new Map(curriculum.subjects.map((x) => [x.id, saved.get(key(sectionsClass.id, x.id)) ?? null]))}
          sectionCells={sectionCells}
          weekSlots={weekSlots}
          write={write}
          onSave={onSaveSection}
          onClose={() => setSectionsFor(null)}
        />
      ) : null}
    </Card>
  );
}

/** One section's subject: kept as the class has it, not taken, or given a count of its own. */
interface SectionDraft {
  taken: boolean;
  /** Null follows the class. */
  periods: number | null;
}

/**
 * A class's sections, one row each, one column per subject the class takes
 * (S4-WEB-108): untick what a section does not take, or give it periods of its
 * own; a blank box follows the class. Saving sends one call per section that
 * changed, with only the cells that changed.
 */
function SectionsDialog({
  t,
  klass,
  sections,
  subjects,
  classPeriods,
  sectionCells,
  weekSlots,
  write,
  onSave,
  onClose,
}: {
  t: Strings;
  klass: Curriculum['classes'][number];
  sections: Curriculum['sections'];
  subjects: Curriculum['subjects'];
  classPeriods: ReadonlyMap<string, number | null>;
  sectionCells: Curriculum['sectionCells'];
  weekSlots: number;
  write: boolean;
  onSave: (sectionId: string, cells: SectionCellEdit[]) => Promise<void>;
  onClose: () => void;
}) {
  const c = t.timetableCreator;
  const key = (sectionId: string, subjectId: string) => `${sectionId}:${subjectId}`;
  // What is stored: no row follows the class, so it is the same as a blank box.
  const stored = (sectionId: string, subjectId: string): SectionDraft => {
    const own = sectionCells.find((x) => x.sectionId === sectionId && x.subjectId === subjectId);
    return own ? { taken: own.taken, periods: own.taken ? own.periodsPerWeek : null } : { taken: true, periods: null };
  };
  // A count equal to the class's is the class's: the same thing, so it is not a change.
  const shape = (sectionId: string, subjectId: string, d: SectionDraft) =>
    !d.taken ? 'x' : d.periods === null || d.periods === (classPeriods.get(subjectId) ?? null) ? 'c' : String(d.periods);
  const [draft, setDraft] = useState<Map<string, SectionDraft>>(
    () => new Map(sections.flatMap((x) => subjects.map((y) => [key(x.id, y.id), stored(x.id, y.id)] as const))),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const get = (sectionId: string, subjectId: string) => draft.get(key(sectionId, subjectId)) ?? { taken: true, periods: null };
  const edit = (sectionId: string, subjectId: string, d: SectionDraft) => setDraft((m) => new Map(m).set(key(sectionId, subjectId), d));
  const differs = (sectionId: string, subjectId: string) => shape(sectionId, subjectId, get(sectionId, subjectId)) !== 'c';
  const changes = sections
    .map((x) => ({
      sectionId: x.id,
      cells: subjects
        .filter((y) => shape(x.id, y.id, get(x.id, y.id)) !== shape(x.id, y.id, stored(x.id, y.id)))
        .map((y): SectionCellEdit => {
          const d = get(x.id, y.id);
          return { subjectId: y.id, taken: d.taken, periodsPerWeek: d.taken ? d.periods : null };
        }),
    }))
    .filter((x) => x.cells.length > 0);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      for (const { sectionId, cells } of changes) await onSave(sectionId, cells);
      onClose();
    } catch (e) {
      setError(failureText(t, e, c.failed));
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open
      onClose={onClose}
      name="curriculum-sections"
      width={860}
      title={c.sectionsTitle(klass.name)}
      description={c.sectionsLead}
      footer={
        <>
          <span className="text-meta text-destructive" data-part="sections-error">
            {error}
          </span>
          <div className="flex flex-wrap gap-2">
            {write ? (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setDraft(new Map(sections.flatMap((x) => subjects.map((y) => [key(x.id, y.id), { taken: true, periods: null }] as const))))}
                data-action="sections-reset"
              >
                {c.sameAsClassAll}
              </Button>
            ) : null}
            <Button variant="secondary" disabled={busy} onClick={onClose} data-action="sections-close">
              {write ? c.cancel : c.closeDialog}
            </Button>
            {write ? (
              <Button disabled={busy || changes.length === 0} onClick={() => void submit()} data-action="sections-save">
                {busy ? c.saving : c.saveSections}
              </Button>
            ) : null}
          </div>
        </>
      }
    >
      <div className="overflow-x-auto rounded-inner border border-border">
        <table className="w-full min-w-[560px] border-collapse text-body" data-part="sections-grid">
          <thead>
            <tr className="bg-muted/60">
              <th className="sticky left-0 bg-muted p-2.5 text-left text-meta font-semibold">{c.sectionCol}</th>
              {subjects.map((y) => (
                <th key={y.id} className="p-2 text-center text-meta font-semibold" title={y.name}>
                  {y.code}
                </th>
              ))}
              <th className="p-2 text-left text-meta font-semibold">{c.total}</th>
            </tr>
          </thead>
          <tbody>
            {sections.map((x) => {
              const label = `${klass.name}-${x.name}`;
              const total = subjects.reduce((n, y) => {
                const d = get(x.id, y.id);
                return n + (d.taken ? (d.periods ?? classPeriods.get(y.id) ?? 0) : 0);
              }, 0);
              const over = weekSlots > 0 && total > weekSlots;
              return (
                <tr key={x.id} className={cn('border-t border-border', over && 'bg-[#FFF1F2]')} data-section={x.id}>
                  <th scope="row" className="sticky left-0 bg-card p-2.5 text-left text-row-title font-semibold">
                    {label}
                  </th>
                  {subjects.map((y) => {
                    const d = get(x.id, y.id);
                    const own = differs(x.id, y.id);
                    return (
                      <td key={y.id} className={cn('p-1.5', own && 'bg-[#FEF3C7]')} title={own ? c.differsFromClass : undefined} data-cell={key(x.id, y.id)} data-differs={own ? '' : undefined}>
                        <div className="flex items-center justify-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={d.taken}
                            disabled={!write || busy}
                            aria-label={c.takesLabel(label, y.name)}
                            onChange={(e) => edit(x.id, y.id, { taken: e.target.checked, periods: null })}
                            data-field="takes"
                          />
                          <input
                            type="number"
                            min={1}
                            max={60}
                            disabled={!write || busy || !d.taken}
                            aria-label={`${label} ${y.name}`}
                            placeholder={String(classPeriods.get(y.id) ?? '')}
                            className="h-9 w-14 rounded-inner border border-border-strong bg-card text-center tabular-nums focus:border-primary focus:outline-none disabled:opacity-60"
                            value={d.taken ? (d.periods ?? '') : ''}
                            onChange={(e) => {
                              const n = Math.round(Number(e.target.value));
                              edit(x.id, y.id, { taken: true, periods: e.target.value === '' || n <= 0 ? null : Math.min(n, 60) });
                            }}
                            data-field="periods"
                          />
                        </div>
                      </td>
                    );
                  })}
                  <td className="min-w-[110px] p-2">
                    <span className={cn('block text-meta font-semibold tabular-nums', over ? 'text-destructive' : 'text-foreground')} data-part="section-total">
                      {weekSlots ? (over ? c.over(total, weekSlots) : c.fits(total, weekSlots)) : total}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </FormDialog>
  );
}

// -------------------------------------------------------- step 3: the teachers

function planInputs(data: Loaded) {
  const cells: PlanCell[] = data.curriculum.cells;
  const sectionCells: PlanSectionCell[] = data.curriculum.sectionCells ?? [];
  const teachers = data.teachers.items.map((x) => ({ staffId: x.staffId, name: x.name, subjectIds: x.subjectIds, classIds: x.classIds, maxPerWeek: x.maxPerWeek }));
  return { cells, sectionCells, teachers };
}

/** One teacher's settings as typed: caps as text, so a half-typed box is not a number yet. */
interface TeacherDraft {
  subjectIds: string[];
  classIds: string[];
  week: string;
  day: string;
  run: string;
  /** Ticked by "Suggest subjects", not yet looked at. */
  suggested?: boolean;
}
type Teacher = TeacherLoadList['items'][number];
type Filter = 'all' | 'unset' | 'over';

const draftOf = (x: Teacher): TeacherDraft => ({
  subjectIds: x.subjectIds,
  classIds: x.classIds,
  week: x.maxPerWeek?.toString() ?? '',
  day: x.maxPerDay?.toString() ?? '',
  run: x.maxConsecutive?.toString() ?? '',
});
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
const sameDraft = (a: TeacherDraft, b: TeacherDraft) =>
  sameSet(a.subjectIds, b.subjectIds) && sameSet(a.classIds, b.classIds) && a.week === b.week && a.day === b.day && a.run === b.run;
const capNum = (s: string) => (s.trim() === '' ? null : Math.max(0, Math.round(Number(s))));

/*
 * Who teaches what, one teacher at a time (owner, 2026-11-16: "the Teachers
 * section is very long and not user friendly"). A card per teacher, each
 * repeating every subject, was 108 cards at a real school. Now a searchable
 * list - with what each teaches, their classes and their load - beside one
 * teacher's settings; the staffing check is a strip whose subjects filter
 * the list. Edits are drafts until saved, one teacher or all of them, so
 * "Suggest subjects" and "Same caps for many" can be looked at first.
 */
function TeachersStep({
  t,
  data,
  weekSlots,
  write,
  onSave,
}: {
  t: Strings;
  data: Loaded;
  weekSlots: number;
  write: boolean;
  onSave: (staffId: string, caps: TeacherCaps) => Promise<void>;
}) {
  const c = t.timetableCreator;
  const { cells, sectionCells, teachers } = planInputs(data);
  const planned = plan(data.sections, cells, teachers, weekSlots, sectionCells);
  const subjects = data.teachers.subjects;
  const subjectIds = subjects.map((s) => s.id);
  const classNames = new Map(data.teachers.classes.map((k) => [k.id, k.name]));
  const [everyone, setEveryone] = useState(false);
  // Teaching staff, and anyone already given a subject (a principal who takes a class).
  const teaching = data.teachers.items.filter((x) => x.category === 'teaching' || x.subjectIds.length > 0);
  const others = data.teachers.items.length - teaching.length;
  const pool = everyone ? data.teachers.items : teaching;

  const [drafts, setDrafts] = useState<Map<string, TeacherDraft>>(new Map());
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Map<string, string>>(new Map());
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [subjectFilter, setSubjectFilter] = useState<string | null>(null);
  const [picked, setPicked] = useState(() => teaching[0]?.staffId ?? data.teachers.items[0]?.staffId ?? '');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState({ week: '', day: '', run: '' });

  const byId = new Map(data.teachers.items.map((x) => [x.staffId, x]));
  const draft = (x: Teacher) => drafts.get(x.staffId) ?? draftOf(x);
  const dirty = (x: Teacher) => {
    const d = drafts.get(x.staffId);
    return d !== undefined && !sameDraft(d, draftOf(x));
  };
  const edit = (id: string, change: Partial<TeacherDraft>) => {
    const x = byId.get(id);
    if (!x) return;
    setDrafts((m) => new Map(m).set(id, { ...(m.get(id) ?? draftOf(x)), ...change, suggested: change.suggested ?? false }));
    setSavedIds((s) => {
      const n = new Set(s);
      n.delete(id);
      return n;
    });
  };
  const loadOf = (id: string) => planned.load.get(id) ?? 0;
  const capOf = (x: Teacher) => capNum(draft(x).week);
  const isOver = (x: Teacher) => {
    const cap = capOf(x);
    return cap !== null && loadOf(x.staffId) > cap;
  };

  const saveOne = async (id: string) => {
    const x = byId.get(id);
    if (!x) return;
    const d = draft(x);
    setSaving((s) => new Set(s).add(id));
    setErrors((e) => {
      const n = new Map(e);
      n.delete(id);
      return n;
    });
    try {
      await onSave(id, { subjectIds: d.subjectIds, classIds: d.classIds, maxPerWeek: capNum(d.week), maxPerDay: capNum(d.day), maxConsecutive: capNum(d.run) });
      setDrafts((m) => {
        const n = new Map(m);
        n.delete(id);
        return n;
      });
      setSavedIds((s) => new Set(s).add(id));
    } catch (e) {
      setErrors((m) => new Map(m).set(id, failureText(t, e, c.failed)));
    } finally {
      setSaving((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }
  };
  const changed = data.teachers.items.filter(dirty);
  const saveAll = async () => {
    for (const x of changed) await saveOne(x.staffId);
  };

  // Suggest subjects for teachers who have none, from what their designation names.
  const suggestions = pool
    .filter((x) => draft(x).subjectIds.length === 0)
    .map((x) => ({ id: x.staffId, subjectIds: suggestSubjects(x.designation, x.department ?? null, subjects) }))
    .filter((s) => s.subjectIds.length > 0);
  const suggest = () => {
    for (const s of suggestions) edit(s.id, { subjectIds: s.subjectIds, suggested: true });
  };

  const applyBulk = () => {
    const change: Partial<TeacherDraft> = {};
    if (bulk.week.trim() !== '') change.week = bulk.week;
    if (bulk.day.trim() !== '') change.day = bulk.day;
    if (bulk.run.trim() !== '') change.run = bulk.run;
    for (const id of selected) edit(id, change);
    setBulk({ week: '', day: '', run: '' });
    setSelected(new Set());
  };

  const q = query.trim().toLowerCase();
  const shown = pool.filter((x) => {
    const d = draft(x);
    if (q && ![x.name, x.designation ?? '', x.department ?? ''].some((v) => v.toLowerCase().includes(q))) return false;
    if (filter === 'unset' && d.subjectIds.length > 0) return false;
    if (filter === 'over' && !isOver(x)) return false;
    if (subjectFilter && !d.subjectIds.includes(subjectFilter)) return false;
    return true;
  });
  const current = byId.get(picked) ?? shown[0];
  const unsetCount = pool.filter((x) => draft(x).subjectIds.length === 0).length;
  const overCount = pool.filter(isOver).length;
  const subjectName = (id: string) => subjects.find((s) => s.id === id)?.name ?? '';

  // The staffing check, short subjects first. Short when the hours do not add
  // up, or when a class needs it and no teacher of it may take that class.
  const balances = subjects
    .map((s) => {
      const { need, supply, uncovered } = subjectBalance(data.sections, cells, teachers, s.id, weekSlots, sectionCells);
      return { s, need, supply, uncovered, short: supply < need || uncovered.length > 0 };
    })
    .filter((b) => b.need > 0)
    .sort((a, b) => Number(b.short) - Number(a.short));
  const shortCount = balances.filter((b) => b.short).length;
  const nobodySetUp = data.teachers.items.every((x) => x.subjectIds.length === 0);

  if (data.teachers.items.length === 0) {
    return (
      <Card pad="default" data-panel="teachers">
        <p className="m-0 text-body text-muted-foreground">{c.noTeachers}</p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]">
      <Card pad="default" className="flex flex-col gap-2" data-panel="balance">
        <div>
          <CardTitle>{c.balanceTitle}</CardTitle>
          <CardDescription>{c.balanceLead}</CardDescription>
        </div>
        {/*
          An even grid, short subjects first, and the classes a subject cannot
          reach said as ranges (owner, 2026-11-16: "looking awkward" - each
          chip sized to its own list made a ragged wall of red).
        */}
        {balances.length > 0 ? (
          <p className="m-0 flex flex-wrap items-center gap-2 text-body" data-part="balance-summary">
            <Badge tone={shortCount > 0 ? 'highRisk' : 'paid'}>{c.shortOf(shortCount, balances.length)}</Badge>
            {nobodySetUp ? <span className="text-meta text-muted-foreground" data-part="nobody-set-up">{c.nobodySetUp}</span> : null}
          </p>
        ) : null}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-2">
          {balances.map(({ s, need, supply, uncovered, short }) => {
            const col = colourOf(subjectIds, s.id);
            const on = subjectFilter === s.id;
            const reach = uncovered.length > 0 ? classSummary(uncovered, data.teachers.classes) : '';
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSubjectFilter(on ? null : s.id)}
                aria-pressed={on}
                title={c.filterBySubject(s.name)}
                className={cn(
                  'flex min-w-0 flex-col items-stretch gap-1 rounded-inner border px-3 py-2 text-left text-meta transition-shadow',
                  on && 'ring-2 ring-primary',
                  short && 'border-destructive/40',
                )}
                style={{ borderColor: short ? undefined : `${col.bar}55`, background: short ? '#FFF7F8' : col.bg }}
                data-balance={s.id}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate font-bold" style={{ color: short ? '#9F1239' : col.ink }}>{s.name}</span>
                  <Badge tone={short ? 'highRisk' : 'paid'}>{short ? c.short : c.enough}</Badge>
                </span>
                <span className="tabular-nums" style={{ color: short ? '#9F1239' : col.ink }}>{c.balance(need, supply)}</span>
                <span className="block h-1.5 overflow-hidden rounded-full bg-white/80">
                  <span className="block h-full rounded-full" style={{ width: `${need ? Math.min(100, Math.round((supply / need) * 100)) : 100}%`, background: short ? '#E11D48' : col.bar }} />
                </span>
                {reach ? (
                  <span className="truncate font-semibold text-destructive" title={c.uncovered(uncovered.map((id) => classNames.get(id) ?? id).join(', '))} data-part="uncovered">
                    {c.uncovered(reach)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </Card>

      <Card pad="default" className="flex flex-col gap-3" data-panel="teachers">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>{c.teachersTitle}</CardTitle>
            <CardDescription>{c.teachersLead}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {write && suggestions.length > 0 ? (
              <Button size="sm" variant="secondary" onClick={suggest} data-action="suggest-subjects">
                <Sparkles aria-hidden="true" />
                {c.suggestSubjects(suggestions.length)}
              </Button>
            ) : null}
            {others > 0 ? (
              <Button size="sm" variant="secondary" onClick={() => setEveryone((x) => !x)} data-action="toggle-staff">
                {everyone ? c.hideStaff : c.showStaff(others)}
              </Button>
            ) : null}
            {write && changed.length > 0 ? (
              <Button size="sm" disabled={saving.size > 0} onClick={() => void saveAll()} data-action="save-all-teachers">
                {saving.size > 0 ? c.saving : c.saveAllTeachers(changed.length)}
              </Button>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2" data-part="teacher-filters">
          <Input
            className="w-full sm:w-64"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={c.searchTeachers}
            aria-label={c.searchTeachers}
            data-field="teacher-search"
          />
          {(
            [
              ['all', c.filterAll(pool.length)],
              ['unset', c.filterUnset(unsetCount)],
              ['over', c.filterOver(overCount)],
            ] as const
          ).map(([key, label]) => (
            <Button key={key} size="sm" variant={filter === key ? 'default' : 'secondary'} onClick={() => setFilter(key)} data-filter={key}>
              {label}
            </Button>
          ))}
          {subjectFilter ? (
            <Button size="sm" variant="secondary" onClick={() => setSubjectFilter(null)} data-action="clear-subject-filter">
              {c.teachingSubject(subjectName(subjectFilter))} ×
            </Button>
          ) : null}
        </div>

        {write && selected.size > 0 ? (
          <div className="flex flex-wrap items-end gap-2 rounded-inner border border-primary/40 bg-accent p-3" data-part="bulk-caps">
            <span className="w-full text-meta font-semibold">{c.bulkTitle(selected.size)}</span>
            <Field label={c.perWeek}>
              <Input className="w-24" type="number" min={0} max={84} placeholder={c.keep} value={bulk.week} onChange={(e) => setBulk((b) => ({ ...b, week: e.target.value }))} data-field="bulk-week" />
            </Field>
            <Field label={c.perDay}>
              <Input className="w-24" type="number" min={1} max={12} placeholder={c.keep} value={bulk.day} onChange={(e) => setBulk((b) => ({ ...b, day: e.target.value }))} data-field="bulk-day" />
            </Field>
            <Field label={c.inARow}>
              <Input className="w-24" type="number" min={1} max={12} placeholder={c.keep} value={bulk.run} onChange={(e) => setBulk((b) => ({ ...b, run: e.target.value }))} data-field="bulk-run" />
            </Field>
            <Button size="sm" disabled={!bulk.week.trim() && !bulk.day.trim() && !bulk.run.trim()} onClick={applyBulk} data-action="apply-bulk">
              {c.applyBulk(selected.size)}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} data-action="clear-selection">
              {c.clearSelection}
            </Button>
          </div>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
          <ul className="m-0 flex max-h-[44vh] list-none flex-col gap-1 overflow-y-auto p-0 pr-1 lg:max-h-[70vh]" data-part="teacher-list">
            {shown.length === 0 ? <li className="px-2 py-3 text-meta text-muted-foreground">{c.noTeacherMatches}</li> : null}
            {shown.map((x) => {
              const d = draft(x);
              const load = loadOf(x.staffId);
              const cap = capNum(d.week);
              const over = cap !== null && load > cap;
              const chosen = current?.staffId === x.staffId;
              return (
                <li
                  key={x.staffId}
                  className={cn('flex items-start gap-2 rounded-inner border px-2.5 py-2', chosen ? 'border-primary bg-accent' : 'border-transparent hover:bg-muted/60')}
                  data-teacher={x.staffId}
                >
                  {write ? (
                    <Checkbox
                      className="mt-1"
                      checked={selected.has(x.staffId)}
                      onCheckedChange={(v) =>
                        setSelected((s) => {
                          const n = new Set(s);
                          if (v === true) n.add(x.staffId);
                          else n.delete(x.staffId);
                          return n;
                        })
                      }
                      aria-label={c.selectTeacher(x.name)}
                      data-select-teacher={x.staffId}
                    />
                  ) : null}
                  <button type="button" className="flex min-w-0 flex-1 flex-col gap-0.5 text-left" onClick={() => setPicked(x.staffId)} data-action="pick-teacher" aria-current={chosen ? 'true' : undefined}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-row-title font-semibold">{x.name}</span>
                      <span className={cn('shrink-0 text-meta font-semibold tabular-nums', over ? 'text-destructive' : 'text-muted-foreground')} data-part="load">
                        {c.load(load, cap)}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-1">
                      {d.subjectIds.length === 0 ? (
                        <span className="text-meta font-semibold text-[#B45309]" data-part="not-set-up">{c.notSetUp}</span>
                      ) : (
                        d.subjectIds.map((id) => {
                          const col = colourOf(subjectIds, id);
                          return (
                            <span key={id} className="rounded-chip px-1.5 py-px text-[11px] font-semibold" style={{ background: col.bg, color: col.ink }}>
                              {subjects.find((s) => s.id === id)?.code ?? ''}
                            </span>
                          );
                        })
                      )}
                      {d.suggested ? <Badge tone="pending">{c.suggested}</Badge> : null}
                      {dirty(x) ? <span className="text-[11px] font-semibold text-primary" data-part="unsaved">{c.unsavedClass}</span> : null}
                    </span>
                    <span className="truncate text-meta text-muted-foreground">
                      <span data-part="classes-summary">{d.classIds.length === 0 ? c.allClasses : classSummary(d.classIds, data.teachers.classes)}</span>
                      {x.designation ? ` · ${x.designation}` : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {current ? (
            <TeacherEditor
              key={current.staffId}
              t={t}
              teacher={current}
              draft={draft(current)}
              dirty={dirty(current)}
              subjects={subjects}
              classes={data.teachers.classes}
              subjectIds={subjectIds}
              planned={loadOf(current.staffId)}
              write={write}
              saving={saving.has(current.staffId)}
              saved={savedIds.has(current.staffId)}
              error={errors.get(current.staffId) ?? null}
              onEdit={(change) => edit(current.staffId, change)}
              onSave={() => void saveOne(current.staffId)}
            />
          ) : null}
        </div>
      </Card>
    </div>
  );
}

function TeacherEditor({
  t,
  teacher,
  draft,
  dirty,
  subjects,
  classes,
  subjectIds,
  planned,
  write,
  saving,
  saved,
  error,
  onEdit,
  onSave,
}: {
  t: Strings;
  teacher: Teacher;
  draft: TeacherDraft;
  dirty: boolean;
  subjects: TeacherLoadList['subjects'];
  classes: TeacherLoadList['classes'];
  subjectIds: string[];
  planned: number;
  write: boolean;
  saving: boolean;
  saved: boolean;
  error: string | null;
  onEdit: (change: Partial<TeacherDraft>) => void;
  onSave: () => void;
}) {
  const c = t.timetableCreator;
  const [picking, setPicking] = useState(false);
  const cap = capNum(draft.week);
  const pct = cap ? Math.min(100, Math.round((planned / cap) * 100)) : 0;
  const over = cap !== null && planned > cap;
  const initials = teacher.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-card border border-border bg-card p-4 shadow-sm" data-teacher={teacher.staffId} data-part="teacher-editor">
      <div className="flex items-center gap-3">
        <span className="grid size-10 flex-none place-items-center rounded-full bg-[#EDE9FE] text-meta font-bold text-[#6D28D9]">{initials}</span>
        <div className="min-w-0 flex-1">
          <span className="block truncate text-card-title font-bold">{teacher.name}</span>
          <span className="block text-meta text-muted-foreground">{[teacher.designation, teacher.department].filter(Boolean).join(' · ')}</span>
        </div>
        <span className={cn('text-meta font-semibold tabular-nums', over ? 'text-destructive' : 'text-muted-foreground')}>{c.load(planned, cap)}</span>
      </div>
      <span className="block h-2 overflow-hidden rounded-full bg-muted">
        <motion.span className={cn('block h-full rounded-full', over ? 'bg-destructive' : 'bg-[#8B5CF6]')} animate={{ width: `${cap ? pct : 0}%` }} transition={{ duration: 0.3, ease }} />
      </span>
      {draft.suggested ? (
        <p className="m-0 rounded-inner bg-[var(--cos-state-loading-bg)] px-3 py-2 text-meta" data-part="suggested-note">
          {c.suggestedNote}
        </p>
      ) : null}
      <div>
        <span className="block text-meta font-medium text-[var(--cos-color-text-secondary)]">{c.subjects}</span>
        <span className="mb-1.5 block text-meta text-muted-foreground" data-part="subjects-hint">{c.subjectsHint}</span>
        <div className="flex flex-wrap gap-1.5">
          {subjects.map((s) => {
            const on = draft.subjectIds.includes(s.id);
            const col = colourOf(subjectIds, s.id);
            return (
              <button
                key={s.id}
                type="button"
                disabled={!write}
                aria-pressed={on}
                onClick={() => onEdit({ subjectIds: on ? draft.subjectIds.filter((y) => y !== s.id) : [...draft.subjectIds, s.id] })}
                className="rounded-chip border px-2.5 py-1 text-meta font-semibold transition-colors disabled:opacity-60"
                style={on ? { background: col.bg, color: col.ink, borderColor: col.bar } : { background: 'transparent', color: '#64748B', borderColor: '#E2E8F0' }}
                data-subject={s.id}
              >
                {s.name}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <span className="block text-meta font-medium text-[var(--cos-color-text-secondary)]">{c.takesClasses}</span>
        <span className="mb-1.5 block text-meta text-muted-foreground" data-part="takes-classes-hint">{c.takesClassesHint}</span>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-meta font-semibold">{draft.classIds.length === 0 ? c.allClasses : classSummary(draft.classIds, classes)}</span>
          {write ? (
            <Button size="sm" variant="secondary" disabled={classes.length === 0} onClick={() => setPicking(true)} data-action="edit-classes">
              {c.classesButton}
            </Button>
          ) : null}
        </div>
        <ClassesDialog
          t={t}
          open={picking}
          teacherName={teacher.name}
          classes={classes}
          value={draft.classIds}
          onClose={() => setPicking(false)}
          onApply={(next) => {
            onEdit({ classIds: next });
            setPicking(false);
          }}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={c.perWeek} hint={c.perWeekHint}>
          <Input type="number" min={0} max={84} placeholder={c.noCap} value={draft.week} disabled={!write} onChange={(e) => onEdit({ week: e.target.value })} data-field="per-week" />
        </Field>
        <Field label={c.perDay} hint={c.perDayHint}>
          <Input type="number" min={1} max={12} placeholder={c.noCap} value={draft.day} disabled={!write} onChange={(e) => onEdit({ day: e.target.value })} data-field="per-day" />
        </Field>
        <Field label={c.inARow} hint={c.inARowHint}>
          <Input type="number" min={1} max={12} placeholder={c.noCap} value={draft.run} disabled={!write} onChange={(e) => onEdit({ run: e.target.value })} data-field="in-a-row" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={dirty ? 'default' : 'secondary'} disabled={!write || saving} onClick={onSave} data-action="save-teacher">
          {saving ? c.saving : c.saveTeacher}
        </Button>
        {saved && !dirty ? <Badge tone="paid">{c.saved}</Badge> : null}
        {error ? <span className="text-meta text-destructive">{error}</span> : null}
      </div>
    </section>
  );
}

/**
 * The classes one teacher takes (S4-WEB-85): a box per class in school order,
 * "Select all" and "Clear", and a shift-click that ticks or unticks everything
 * between two boxes. Nothing ticked means any class, and so does every class
 * ticked - that is stored as nothing, so a class added later is covered too.
 */
function ClassesDialog({
  t,
  open,
  teacherName,
  classes,
  value,
  onClose,
  onApply,
}: {
  t: Strings;
  open: boolean;
  teacherName: string;
  classes: TeacherLoadList['classes'];
  value: string[];
  onClose: () => void;
  onApply: (classIds: string[]) => void;
}) {
  const c = t.timetableCreator;
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      name="teacher-classes"
      width={480}
      title={c.classesTitle(teacherName)}
      description={c.classesLead}
    >
      <ClassesPicker t={t} classes={classes} value={value} onClose={onClose} onApply={onApply} />
    </FormDialog>
  );
}

function ClassesPicker({
  t,
  classes,
  value,
  onClose,
  onApply,
}: {
  t: Strings;
  classes: TeacherLoadList['classes'];
  value: string[];
  onClose: () => void;
  onApply: (classIds: string[]) => void;
}) {
  const c = t.timetableCreator;
  const [draft, setDraft] = useState<string[]>(value);
  const last = useRef<number | null>(null);
  const tick = (index: number, on: boolean, range: boolean) => {
    const from = range && last.current !== null ? Math.min(last.current, index) : index;
    const to = range && last.current !== null ? Math.max(last.current, index) : index;
    const ids = classes.slice(from, to + 1).map((k) => k.id);
    setDraft((d) => (on ? [...new Set([...d, ...ids])] : d.filter((x) => !ids.includes(x))));
    last.current = index;
  };
  const everyClass = draft.length === classes.length;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-meta text-muted-foreground" data-part="classes-hint">
          {draft.length === 0 || everyClass ? c.anyClass : c.classCount(draft.length)}
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => setDraft(classes.map((k) => k.id))} data-action="classes-all">
            {c.selectAll}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setDraft([])} data-action="classes-clear">
            {c.clear}
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        {classes.map((k, i) => (
          <label key={k.id} className="flex cursor-pointer items-center gap-2.5 rounded-inner border border-border px-3 py-2 text-body">
            <input
              type="checkbox"
              checked={draft.includes(k.id)}
              onChange={() => undefined}
              onClick={(e) => tick(i, e.currentTarget.checked, e.shiftKey)}
              data-class={k.id}
            />
            {k.name}
          </label>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} data-action="classes-cancel">
          {c.cancel}
        </Button>
        <Button onClick={() => onApply(everyClass ? [] : draft)} data-action="classes-apply">
          {c.applyClasses}
        </Button>
      </div>
    </>
  );
}

// ---------------------------------------------------------- step 4: generate

function GenerateStep({
  t,
  data,
  weekSlots,
  write,
  onSolve,
}: {
  t: Strings;
  data: Loaded;
  weekSlots: number;
  write: boolean;
  onSolve: (lessons: ReturnType<typeof plan>['lessons']) => Promise<void>;
}) {
  const c = t.timetableCreator;
  const { cells, sectionCells, teachers } = planInputs(data);
  const planned = plan(data.sections, cells, teachers, weekSlots, sectionCells);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const subjectName = (id: string) => data.curriculum.subjects.find((s) => s.id === id)?.name ?? '';
  const sectionLabel = (id: string) => data.sections.find((s) => s.id === id)?.label ?? '';
  const periods = planned.lessons.reduce((n, l) => n + l.periodsPerWeek, 0);
  const used = [...planned.load.values()].filter((n) => n > 0).length;

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]">
      <StatRow>
        <StatCard label={c.planStats.lessons} value={String(planned.lessons.length)} note={c.planStats.lessonsNote(planned.lessons.length)} icon={<BookOpen />} tint="blue" />
        <StatCard label={c.planStats.periods} value={String(periods)} icon={<Layers />} tint="teal" />
        <StatCard label={c.planStats.teachers} value={String(used)} icon={<Users />} tint="purple" />
        <StatCard label={c.planStats.unstaffed} value={String(planned.unstaffed.length)} icon={<UserX />} tint={planned.unstaffed.length ? 'rose' : 'green'} />
      </StatRow>
      <Card pad="default" className="flex flex-col gap-3" data-panel="generate">
        <div>
          <CardTitle>{c.generateTitle}</CardTitle>
          <CardDescription>{c.generateLead}</CardDescription>
        </div>
        {planned.unstaffed.length ? (
          <div className="flex flex-col gap-1.5 rounded-inner border border-[#F43F5E]/30 bg-[#FFF1F2] p-3" data-part="unstaffed">
            <span className="text-meta font-bold text-[#BE123C]">{c.unstaffedTitle}</span>
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {planned.unstaffed.slice(0, 24).map((l) => (
                <li key={`${l.sectionId}:${l.subjectId}`}>
                  <Badge tone="highRisk">{c.unstaffedRow(sectionLabel(l.sectionId), subjectName(l.subjectId), l.periodsPerWeek)}</Badge>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {planned.lessons.length === 0 ? <p className="m-0 text-body text-muted-foreground">{c.nothingToPlan}</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="lg"
            disabled={!write || busy || planned.lessons.length === 0}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await onSolve(planned.lessons);
              } catch (e) {
                const outcome = e instanceof TimetableError ? e.outcome : null;
                setError(outcome === 'infeasible' ? `${c.infeasible} ${failureText(t, e, '')}`.trim() : outcome === 'timeout' ? c.timeout : failureText(t, e, c.failed));
              } finally {
                setBusy(false);
              }
            }}
            data-action="generate"
          >
            <Sparkles aria-hidden="true" />
            {busy ? c.generating : c.generate}
          </Button>
          {busy ? (
            <span className="flex items-center gap-2 text-meta text-muted-foreground">
              <motion.span className="block size-3 rounded-full bg-primary" animate={{ scale: [1, 1.5, 1], opacity: [1, 0.4, 1] }} transition={{ duration: 0.9, repeat: Infinity }} />
              {c.generating}
            </span>
          ) : null}
        </div>
        {error ? <p className="m-0 rounded-inner bg-[#FFF1F2] px-3 py-2 text-meta text-destructive" data-part="solve-error">{error}</p> : null}
      </Card>
    </div>
  );
}

// ------------------------------------------------------------ step 5: review

function ReviewStep({
  t,
  data,
  days,
  locale,
  proposal,
  write,
  onPublish,
  onDiscard,
}: {
  t: Strings;
  data: Loaded;
  days: number[];
  locale: string;
  proposal: TimetableProposal | null;
  write: boolean;
  onPublish: () => Promise<void>;
  onDiscard: () => Promise<void>;
}) {
  const c = t.timetableCreator;
  const [view, setView] = useState<'class' | 'teacher'>('class');
  const sectionsWith = useMemo(() => data.sections.filter((s) => proposal?.entries.some((e) => e.sectionId === s.id)), [data.sections, proposal]);
  const teachersWith = useMemo(() => data.teachers.items.filter((x) => proposal?.entries.some((e) => e.teacherStaffId === x.staffId)), [data.teachers, proposal]);
  const [sectionId, setSectionId] = useState(() => sectionsWith[0]?.id ?? '');
  const [teacherId, setTeacherId] = useState(() => teachersWith[0]?.staffId ?? '');
  const save = useSave(t);
  if (!proposal) return null;

  const subjectIds = data.curriculum.subjects.map((s) => s.id);
  const subjectName = (id: string | null) => data.curriculum.subjects.find((s) => s.id === id)?.name ?? '';
  const teacherName = (id: string | null) => data.teachers.items.find((x) => x.staffId === id)?.name ?? '';
  const sectionLabel = (id: string) => data.sections.find((s) => s.id === id)?.label ?? '';
  const shown = proposal.entries.filter((e) => (view === 'class' ? e.sectionId === sectionId : e.teacherStaffId === teacherId));
  const at = new Map(shown.map((e) => [`${e.dayOfWeek}:${e.periodId}`, e]));
  const usedSubjects = data.curriculum.subjects.filter((s) => proposal.entries.some((e) => e.subjectId === s.id));
  const outcome = proposal.outcome === 'optimal' ? c.outcome.optimal : c.outcome.feasible;

  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]">
      <Card pad="default" className="flex flex-col gap-3" data-panel="review">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>{c.reviewTitle}</CardTitle>
            <CardDescription>{c.reviewLead}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={proposal.outcome === 'optimal' ? 'paid' : 'pending'}>
              <Gauge className="mr-1 inline size-3.5" aria-hidden="true" />
              {outcome}
            </Badge>
            <span className="text-meta text-muted-foreground">{c.solvedIn(proposal.solveMs)}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="inline-flex rounded-pill bg-muted p-1" role="tablist">
            {(['class', 'teacher'] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={cn('rounded-pill px-4 py-1.5 text-meta font-semibold', view === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground')}
                data-view={v}
              >
                {v === 'class' ? c.byClass : c.byTeacher}
              </button>
            ))}
          </div>
          {view === 'class' ? (
            <Field label={c.pickSection} className="min-w-[180px]">
              <Select
                label={c.pickSection}
                data={{ 'data-field': 'section' }}
                value={sectionId}
                onChange={setSectionId}
                options={sectionsWith.map((s) => ({ value: s.id, label: s.label }))}
              />
            </Field>
          ) : (
            <Field label={c.pickTeacher} className="min-w-[200px]">
              <Select
                label={c.pickTeacher}
                data={{ 'data-field': 'teacher' }}
                value={teacherId}
                onChange={setTeacherId}
                options={teachersWith.map((x) => ({ value: x.staffId, label: x.name }))}
              />
            </Field>
          )}
        </div>

        <div className="overflow-x-auto" data-part="week-scroll">
          <table className="w-full min-w-[720px] border-separate border-spacing-1.5 text-body" data-part="week">
            <thead>
              <tr>
                <th className="w-[110px]" />
                {days.map((d) => (
                  <th key={d} className="rounded-inner bg-muted/70 py-2 text-center text-meta font-bold" data-day={d}>
                    {dayName(d, locale)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.day.map((p) => (
                <tr key={p.id} data-period={p.id}>
                  <th scope="row" className="text-left align-middle">
                    <span className="block text-meta font-semibold">{p.name}</span>
                    <span className="block font-mono text-[11px] text-muted-foreground">{p.startsAt}–{p.endsAt}</span>
                  </th>
                  {p.kind !== 'teaching' ? (
                    <td colSpan={days.length} className="rounded-inner bg-[#FEF3C7] py-1.5 text-center text-meta font-semibold text-[#B45309]" data-part="band">
                      <Coffee className="mr-1 inline size-3.5" aria-hidden="true" />
                      {p.name || c.breakBand}
                    </td>
                  ) : (
                    days.map((d) => {
                      const e = at.get(`${d}:${p.id}`);
                      if (!e) {
                        return (
                          <td key={d} className="rounded-inner border border-dashed border-border text-center text-[11px] text-muted-foreground" data-cell={`${d}:${p.id}`}>
                            {c.free}
                          </td>
                        );
                      }
                      const col = colourOf(subjectIds, e.subjectId ?? null);
                      return (
                        <td key={d} className="p-0" data-cell={`${d}:${p.id}`}>
                          <motion.div
                            initial={{ opacity: 0, scale: 0.96 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ duration: 0.18, ease }}
                            className="flex h-full min-h-[52px] flex-col justify-center rounded-inner border-l-4 px-2 py-1.5"
                            style={{ background: col.bg, borderLeftColor: col.bar }}
                            data-entry={e.subjectId ?? ''}
                          >
                            <span className="block truncate text-meta font-bold" style={{ color: col.ink }}>
                              {subjectName(e.subjectId ?? null)}
                            </span>
                            <span className="block truncate text-[11px] text-[#334155]">
                              {view === 'class' ? (e.teacherStaffId ? teacherName(e.teacherStaffId) : c.gap) : sectionLabel(e.sectionId)}
                            </span>
                          </motion.div>
                        </td>
                      );
                    })
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" data-part="legend">
          <span className="mr-1 text-meta font-semibold text-muted-foreground">{c.legend}</span>
          {usedSubjects.map((s) => {
            const col = colourOf(subjectIds, s.id);
            return (
              <span key={s.id} className="inline-flex items-center gap-1.5 rounded-chip px-2 py-0.5 text-[11px] font-semibold" style={{ background: col.bg, color: col.ink }}>
                <span className="size-2 rounded-full" style={{ background: col.bar }} />
                {s.name}
              </span>
            );
          })}
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {save.error ? <span className="text-meta text-destructive">{save.error}</span> : null}
        <Button variant="secondary" disabled={!write || save.state === 'saving'} onClick={() => void save.run(onDiscard)} data-action="discard">
          {c.discard}
        </Button>
        <Button size="lg" disabled={!write || save.state === 'saving'} onClick={() => void save.run(onPublish)} data-action="publish">
          <CheckCircle2 aria-hidden="true" />
          {save.state === 'saving' ? c.publishing : c.publish}
        </Button>
      </div>
    </div>
  );
}

/** The stepper and two cards in grey, so nothing moves when the data lands. */
function CreatorSkeleton() {
  return (
    <div className="flex flex-col gap-[var(--cos-space-base)]" data-part="skeleton">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} height={56} />
        ))}
      </div>
      <div className="grid gap-[var(--cos-space-base)] lg:grid-cols-2">
        <Card pad="default" className="flex flex-col gap-3">
          <Skeleton width="40%" height={18} />
          <Skeleton height={40} />
          <Skeleton height={40} />
          <Skeleton height={64} />
        </Card>
        <Card pad="default" className="flex flex-col gap-2">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} height={34} />
          ))}
        </Card>
      </div>
    </div>
  );
}
