'use client';

/**
 * The three lists on the profile that are built one entry at a time: jobs,
 * degrees, and teacher training with eligibility tests (S4-API-58). Each
 * shows its entries as cards and edits one in place; nothing is sent until
 * the profile's single Save button, so cancelling an editor costs nothing.
 *
 * A teacher may work in several schools at once, so the jobs are a timeline,
 * newest first, and the years of experience are counted from them with a
 * month filled by two jobs counted once - the same sum the API makes.
 */
import { Briefcase, GraduationCap, Plus, ScrollText } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import type { EducationEntry, EducationLevel, ExperienceEntry, JobType, Role, StudyMode, TrainingEntry, TrainingKind } from '../careers-api.ts';
import { BOARDS, EDUCATION_LEVELS, JOB_TYPES, ROLES, STUDY_MODES, TRAINING_KINDS, TRAINING_NEEDS_NAME, durationText, experienceMonths, experienceProblem, jobMonths, monthRangeText, monthText, thisMonth } from '../careers-api.ts';
import { BOARD_LABEL, EDUCATION_LABEL, ROLE_LABEL, STUDY_MODE_LABEL, TRAINING_NAME, TYPE_LABEL } from '../labels.ts';
import { cn } from '../lib/cn.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Input } from '../ui/input.tsx';
import { AnimatePresence, ListEntry } from '../ui/motion.tsx';
import { MonthInput } from '../ui/month-input.tsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.tsx';
import { TagInput } from '../ui/tag-input.tsx';
import { EditorCard, EntryActions, EntryFlag, Field, Segmented, SwitchRow, ToggleChip, flagRing } from './profile-parts.tsx';

/** The entry the API refused, and why. */
export type Flag = { index: number; text: string } | null;

type Editing = number | 'new' | null;

/** Tells the profile whether an editor is open, so Save can ask for it to be finished first. */
function useReportOpen(editing: Editing, onEditing: (open: boolean) => void) {
  useEffect(() => {
    onEditing(editing !== null);
    return () => onEditing(false);
  }, [editing, onEditing]);
}

const YEAR_RE = /^\d{4}$/;
const parseYear = (s: string): number | null | 'bad' => {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t);
  return YEAR_RE.test(t) && n >= 1950 && n <= 2100 ? n : 'bad';
};

const select = 'h-11 w-full min-w-0';

// ------------------------------------------------------------------ shared

/** What a list shows before its first entry: why it matters, and the buttons that start it. */
function Empty({ icon, title, body, children }: { icon: 'job' | 'degree' | 'training'; title: string; body: string; children: ReactNode }) {
  const Icon = icon === 'job' ? Briefcase : icon === 'degree' ? GraduationCap : ScrollText;
  return (
    <div className="rounded-card border border-dashed px-5 py-8 text-center">
      <span className="mx-auto grid size-12 place-items-center rounded-full bg-accent text-primary">
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <p className="mt-3 font-bold">{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-muted-foreground">{body}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>
    </div>
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick}>
      <Plus aria-hidden="true" /> {children}
    </Button>
  );
}

// -------------------------------------------------------------- experience

type JobDraft = Omit<ExperienceEntry, 'from'> & { from: string | null };

const blankJob = (): JobDraft => ({ school: '', city: '', title: '', role: null, type: 'full_time', boards: [], subjects: [], classes: '', from: null, to: null, current: false });

/** Current job first, then the most recently ended: the order a school reads a career. */
export const newestFirst = (list: ExperienceEntry[]): ExperienceEntry[] =>
  [...list].sort((a, b) => Number(b.current) - Number(a.current) || (b.to ?? '9999-99').localeCompare(a.to ?? '9999-99') || b.from.localeCompare(a.from));

/**
 * A job that was current when another becomes current has ended: the month the
 * new one began, or this month where the new one began earlier.
 */
export function endedBy(old: ExperienceEntry, by: Pick<ExperienceEntry, 'from'>, now: Date): ExperienceEntry {
  const to = by.from > old.from ? by.from : thisMonth(now) >= old.from ? thisMonth(now) : old.from;
  return { ...old, current: false, to };
}

function JobEditor({ initial, others, onCancel, onSave }: { initial: JobDraft; others: ExperienceEntry[]; onCancel: () => void; onSave: (e: ExperienceEntry) => void }) {
  const uid = useId();
  const [d, setD] = useState<JobDraft>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof JobDraft>(k: K, v: JobDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const otherCurrent = others.find((o) => o.current);

  const submit = () => {
    const e: Record<string, string> = {};
    if (!d.school.trim()) e['school'] = 'Add the school or organisation.';
    if (!d.title.trim()) e['title'] = 'Add your designation.';
    if (!d.from) e['from'] = 'Pick the month you joined.';
    if (!d.current && !d.to) e['to'] = 'Pick the month you left, or switch on "I currently work here".';
    if (d.from && Object.keys(e).length === 0) {
      const problem = experienceProblem([{ ...d, from: d.from, to: d.current ? null : d.to }]);
      if (problem) e[problem.message.includes('start in the future') ? 'from' : 'to'] = problem.message;
    }
    setErrors(e);
    if (Object.keys(e).length > 0 || !d.from) return;
    onSave({ ...d, from: d.from, school: d.school.trim(), city: d.city.trim(), title: d.title.trim(), classes: d.classes.trim(), to: d.current ? null : d.to });
  };

  return (
    <EditorCard title={initial.school ? 'Edit this job' : 'Add a job'} onCancel={onCancel} onSave={submit} saveLabel="Save job" problem={Object.values(errors)[0] ?? null}>
      <Field label="School or organisation" id={`${uid}-school`}>
        <Input id={`${uid}-school`} value={d.school} onChange={(e) => set('school', e.target.value)} maxLength={120} autoFocus aria-invalid={errors['school'] ? true : undefined} />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Designation" id={`${uid}-title`} hint="As the school called it, e.g. PGT Physics">
          <Input id={`${uid}-title`} value={d.title} onChange={(e) => set('title', e.target.value)} maxLength={80} aria-invalid={errors['title'] ? true : undefined} />
        </Field>
        <Field label="City" id={`${uid}-city`}>
          <Input id={`${uid}-city`} value={d.city} onChange={(e) => set('city', e.target.value)} maxLength={60} autoComplete="address-level2" />
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Nearest role" id={`${uid}-role`} optional hint="Helps schools find you on the job board">
          <Select value={d.role ?? '_none'} onValueChange={(v) => set('role', v === '_none' ? null : (v as Role))}>
            <SelectTrigger id={`${uid}-role`} className={select}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_none">Not on the list</SelectItem>
              {ROLES.map((r) => (
                <SelectItem key={r} value={r}>
                  {ROLE_LABEL[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Employment type">
          <Segmented<JobType> label="Employment type" value={d.type} options={JOB_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))} onChange={(v) => set('type', v ?? 'full_time')} />
        </Field>
      </div>
      <Field label="Boards you taught">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Boards you taught here">
          {BOARDS.map((b) => (
            <ToggleChip key={b} on={d.boards.includes(b)} onClick={() => set('boards', d.boards.includes(b) ? d.boards.filter((x) => x !== b) : [...d.boards, b])}>
              {BOARD_LABEL[b]}
            </ToggleChip>
          ))}
        </div>
      </Field>
      <Field label="Subjects" id={`${uid}-subjects`} hint="Type a subject and press Enter">
        <TagInput id={`${uid}-subjects`} label="subjects" value={d.subjects} onChange={(v) => set('subjects', v)} max={10} placeholder="Physics" />
      </Field>
      <Field label="Classes" id={`${uid}-classes`} optional>
        <Input id={`${uid}-classes`} value={d.classes} onChange={(e) => set('classes', e.target.value)} maxLength={60} placeholder="Classes 9–12" />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="From">
          <MonthInput label="From" value={d.from} onChange={(v) => set('from', v)} invalid={errors['from'] ? true : undefined} />
        </Field>
        <Field label="To">
          <MonthInput label="To" value={d.current ? null : d.to} onChange={(v) => set('to', v)} disabled={d.current} invalid={errors['to'] ? true : undefined} />
        </Field>
      </div>
      <SwitchRow
        id={`${uid}-current`}
        checked={d.current}
        onChange={(on) => setD((x) => ({ ...x, current: on, to: on ? null : x.to }))}
        title="I currently work here"
        hint={d.current && otherCurrent ? `${otherCurrent.school} will be marked as ended. Only one job can be current.` : 'A current job has no end month.'}
      />
    </EditorCard>
  );
}

function JobCard({ e, flag, onEdit, onRemove }: { e: ExperienceEntry; flag: string | null; onEdit: () => void; onRemove: () => void }) {
  const months = jobMonths(e);
  return (
    <div className={cn('rounded-card border bg-card p-4 shadow-soft sm:p-5', flagRing(flag !== null))}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-bold leading-snug">{e.title}</p>
            {e.current ? <Badge variant="cta">Current</Badge> : null}
          </div>
          <p className="mt-0.5 text-sm font-semibold text-foreground/80">
            {e.school}
            {e.city ? <span className="font-medium text-muted-foreground"> · {e.city}</span> : null}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {monthRangeText(e)} · {durationText(months)} · {TYPE_LABEL[e.type]}
          </p>
        </div>
        <EntryActions what={`${e.title} at ${e.school}`} onEdit={onEdit} onRemove={onRemove} />
      </div>
      {e.boards.length + e.subjects.length > 0 || e.classes ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {e.boards.map((b) => (
            <Badge key={b} variant="secondary">
              {BOARD_LABEL[b]}
            </Badge>
          ))}
          {e.subjects.map((s) => (
            <Badge key={s} variant="outline">
              {s}
            </Badge>
          ))}
          {e.classes ? <Badge variant="outline">{e.classes}</Badge> : null}
        </div>
      ) : null}
      <EntryFlag text={flag} />
    </div>
  );
}

export function ExperienceSection({ value, onChange, flag, onEditing }: { value: ExperienceEntry[]; onChange: (next: ExperienceEntry[]) => void; flag: Flag; onEditing: (open: boolean) => void }) {
  const [editing, setEditing] = useState<Editing>(null);
  useReportOpen(editing, onEditing);
  const [note, setNote] = useState<string | null>(null);
  const total = experienceMonths(value);

  const save = (entry: ExperienceEntry) => {
    const now = new Date();
    const rest = value.filter((_, i) => i !== editing);
    let message: string | null = null;
    const next = rest.map((o) => {
      if (!entry.current || !o.current) return o;
      const ended = endedBy(o, entry, now);
      message = `We marked ${o.school} as ended ${monthText(ended.to as string)}. Edit it if that is not right.`;
      return ended;
    });
    onChange(newestFirst([...next, entry]));
    setNote(message);
    setEditing(null);
  };

  return (
    <div>
      {value.length > 0 ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-control bg-accent px-4 py-3">
          <p className="text-sm font-semibold text-accent-foreground">
            Total experience <span className="display ml-1 text-lg font-semibold">{durationText(total)}</span>
          </p>
          <p className="text-xs text-accent-foreground/75">Counted from your jobs. A month in two schools counts once.</p>
        </div>
      ) : null}
      {editing === 'new' ? (
        <div className="mb-4">
          <JobEditor initial={blankJob()} others={value} onCancel={() => setEditing(null)} onSave={save} />
        </div>
      ) : null}
      {value.length === 0 && editing !== 'new' ? (
        <Empty icon="job" title="Freshers are welcome" body="No jobs yet? Leave this empty and schools will read the rest of your profile. If you have taught anywhere, even part time or as an intern, add it." >
          <AddButton onClick={() => setEditing('new')}>Add a job</AddButton>
        </Empty>
      ) : (
        <ol className="relative ml-3 border-l-2 border-primary/15 pl-6">
          <AnimatePresence initial={false}>
            {value.map((e, i) => (
              <ListEntry key={`${e.school}|${e.title}|${e.from}`} id={`entry-experience-${i}`} className="relative pb-4 last:pb-0">
                <span aria-hidden="true" className={cn('absolute -left-[33px] top-6 size-4 rounded-full border-4 border-card', e.current ? 'bg-cta' : 'bg-primary/40')} />
                {editing === i ? (
                  <JobEditor initial={e} others={value.filter((_, j) => j !== i)} onCancel={() => setEditing(null)} onSave={save} />
                ) : (
                  <JobCard
                    e={e}
                    flag={flag?.index === i ? flag.text : null}
                    onEdit={() => {
                      setNote(null);
                      setEditing(i);
                    }}
                    onRemove={() => onChange(value.filter((_, j) => j !== i))}
                  />
                )}
              </ListEntry>
            ))}
          </AnimatePresence>
        </ol>
      )}
      {note ? (
        <p role="status" className="mt-4 rounded-control bg-highlight px-4 py-3 text-sm font-medium text-highlight-foreground">
          {note}
        </p>
      ) : null}
      {value.length > 0 && editing === null ? (
        <div className="mt-4">
          <AddButton
            onClick={() => {
              setNote(null);
              setEditing('new');
            }}
          >
            Add a job
          </AddButton>
        </div>
      ) : null}
    </div>
  );
}

// --------------------------------------------------------------- education

type DegreeDraft = Omit<EducationEntry, 'year'> & { year: string };

const blankDegree = (): DegreeDraft => ({ level: 'bachelor', degree: '', specialisation: '', institution: '', university: '', year: '', pursuing: false, score: '', mode: 'regular' });

/** Still studying first, then the latest finished. */
const latestFirst = <T extends { pursuing: boolean; year: number | null }>(list: T[]): T[] =>
  [...list].sort((a, b) => Number(b.pursuing) - Number(a.pursuing) || (b.year ?? 0) - (a.year ?? 0));

function DegreeEditor({ initial, onCancel, onSave }: { initial: DegreeDraft; onCancel: () => void; onSave: (e: EducationEntry) => void }) {
  const uid = useId();
  const [d, setD] = useState<DegreeDraft>(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [badField, setBadField] = useState<string | null>(null);
  const set = <K extends keyof DegreeDraft>(k: K, v: DegreeDraft[K]) => setD((x) => ({ ...x, [k]: v }));

  const submit = () => {
    const year = d.pursuing ? null : parseYear(d.year);
    const fail = (field: string, text: string) => {
      setBadField(field);
      setProblem(text);
    };
    if (!d.degree.trim()) return fail('degree', 'Add the name of the degree or class, e.g. B.Sc. or Class 12.');
    if (!d.pursuing && (year === null || year === 'bad')) return fail('year', 'Add the four-digit year you completed it, or switch on "Still pursuing".');
    onSave({
      level: d.level,
      degree: d.degree.trim(),
      specialisation: d.specialisation.trim(),
      institution: d.institution.trim(),
      university: d.university.trim(),
      year: year === 'bad' ? null : year,
      pursuing: d.pursuing,
      score: d.score.trim(),
      mode: d.mode,
    });
  };

  return (
    <EditorCard title={initial.degree ? 'Edit this degree' : 'Add a degree'} onCancel={onCancel} onSave={submit} saveLabel="Save degree" problem={problem}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Level" id={`${uid}-level`}>
          <Select value={d.level} onValueChange={(v) => set('level', v as EducationLevel)}>
            <SelectTrigger id={`${uid}-level`} className={select}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EDUCATION_LEVELS.map((l) => (
                <SelectItem key={l} value={l}>
                  {EDUCATION_LABEL[l]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Degree" id={`${uid}-degree`} hint="B.Sc., M.A., Class 12">
          <Input id={`${uid}-degree`} value={d.degree} onChange={(e) => set('degree', e.target.value)} maxLength={80} autoFocus aria-invalid={badField === 'degree' ? true : undefined} />
        </Field>
      </div>
      <Field label="Specialisation" id={`${uid}-spec`} optional>
        <Input id={`${uid}-spec`} value={d.specialisation} onChange={(e) => set('specialisation', e.target.value)} maxLength={80} placeholder="Physics" />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="College or school" id={`${uid}-inst`}>
          <Input id={`${uid}-inst`} value={d.institution} onChange={(e) => set('institution', e.target.value)} maxLength={120} />
        </Field>
        <Field label="University or board" id={`${uid}-uni`}>
          <Input id={`${uid}-uni`} value={d.university} onChange={(e) => set('university', e.target.value)} maxLength={120} />
        </Field>
      </div>
      <SwitchRow id={`${uid}-pursuing`} checked={d.pursuing} onChange={(on) => setD((x) => ({ ...x, pursuing: on, year: on ? '' : x.year }))} title="Still pursuing" hint="No year of completion yet." />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Year completed" id={`${uid}-year`}>
          <Input id={`${uid}-year`} inputMode="numeric" value={d.year} onChange={(e) => set('year', e.target.value.replace(/\D/g, '').slice(0, 4))} disabled={d.pursuing} placeholder="2016" aria-invalid={badField === 'year' ? true : undefined} />
        </Field>
        <Field label="Score" id={`${uid}-score`} optional hint="78% or 8.2 CGPA, as on the marksheet">
          <Input id={`${uid}-score`} value={d.score} onChange={(e) => set('score', e.target.value)} maxLength={20} />
        </Field>
      </div>
      <Field label="How you studied">
        <Segmented<StudyMode> label="How you studied" value={d.mode} clearable options={STUDY_MODES.map((m) => ({ value: m, label: STUDY_MODE_LABEL[m] }))} onChange={(v) => set('mode', v)} />
      </Field>
    </EditorCard>
  );
}

function DegreeCard({ e, flag, onEdit, onRemove }: { e: EducationEntry; flag: string | null; onEdit: () => void; onRemove: () => void }) {
  const place = [e.institution, e.university].filter(Boolean).join(' · ');
  return (
    <div className={cn('rounded-card border bg-card p-4 shadow-soft sm:p-5', flagRing(flag !== null))}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-bold leading-snug">
              {e.degree}
              {e.specialisation ? <span className="font-semibold text-foreground/70"> ({e.specialisation})</span> : null}
            </p>
            {e.pursuing ? <Badge variant="highlight">Pursuing</Badge> : null}
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">{EDUCATION_LABEL[e.level]}</p>
          {place ? <p className="mt-0.5 text-sm font-semibold text-foreground/80">{place}</p> : null}
          <p className="mt-1 text-sm text-muted-foreground">{[e.year ? String(e.year) : null, e.score || null].filter(Boolean).join(' · ')}</p>
        </div>
        <EntryActions what={e.degree} onEdit={onEdit} onRemove={onRemove} />
      </div>
      {e.mode === 'distance' ? (
        <div className="mt-3">
          <Badge variant="outline">Distance</Badge>
        </div>
      ) : null}
      <EntryFlag text={flag} />
    </div>
  );
}

export function EducationSection({ value, onChange, flag, onEditing }: { value: EducationEntry[]; onChange: (next: EducationEntry[]) => void; flag: Flag; onEditing: (open: boolean) => void }) {
  const [editing, setEditing] = useState<Editing>(null);
  useReportOpen(editing, onEditing);
  const save = (entry: EducationEntry) => {
    onChange(latestFirst([...value.filter((_, i) => i !== editing), entry]));
    setEditing(null);
  };
  const draftOf = (e: EducationEntry): DegreeDraft => ({ ...e, year: e.year === null ? '' : String(e.year) });
  return (
    <div>
      {editing === 'new' ? (
        <div className="mb-4">
          <DegreeEditor initial={blankDegree()} onCancel={() => setEditing(null)} onSave={save} />
        </div>
      ) : null}
      {value.length === 0 && editing !== 'new' ? (
        <Empty icon="degree" title="Add your degrees" body="Start with your latest, then work back to Class 12. Schools shortlist on the highest one.">
          <AddButton onClick={() => setEditing('new')}>Add a degree</AddButton>
        </Empty>
      ) : (
        <ul className="space-y-3">
          <AnimatePresence initial={false}>
            {value.map((e, i) => (
              <ListEntry key={`${e.level}|${e.degree}|${e.year ?? 'p'}|${e.institution}`} id={`entry-education-${i}`}>
                {editing === i ? (
                  <DegreeEditor initial={draftOf(e)} onCancel={() => setEditing(null)} onSave={save} />
                ) : (
                  <DegreeCard e={e} flag={flag?.index === i ? flag.text : null} onEdit={() => setEditing(i)} onRemove={() => onChange(value.filter((_, j) => j !== i))} />
                )}
              </ListEntry>
            ))}
          </AnimatePresence>
        </ul>
      )}
      {value.length > 0 && editing === null ? (
        <div className="mt-4">
          <AddButton onClick={() => setEditing('new')}>Add a degree</AddButton>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- training

type TrainingDraft = Omit<TrainingEntry, 'year'> & { year: string };

const blankTraining = (kind: TrainingKind = 'bed'): TrainingDraft => ({ kind, name: '', institution: '', year: '', pursuing: false, score: '', validUntil: null });

/** The courses and tests most schools ask for, offered as one-tap starts. */
const QUICK_KINDS: TrainingKind[] = ['bed', 'deled', 'ctet_1', 'ctet_2', 'state_tet'];

function TrainingEditor({ initial, isNew, onCancel, onSave }: { initial: TrainingDraft; isNew: boolean; onCancel: () => void; onSave: (e: TrainingEntry) => void }) {
  const uid = useId();
  const [d, setD] = useState<TrainingDraft>(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [badField, setBadField] = useState<string | null>(null);
  const set = <K extends keyof TrainingDraft>(k: K, v: TrainingDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const needsName = TRAINING_NEEDS_NAME.includes(d.kind);

  const submit = () => {
    const year = d.pursuing ? null : parseYear(d.year);
    const fail = (field: string, text: string) => {
      setBadField(field);
      setProblem(text);
    };
    if (needsName && !d.name.trim()) return fail('name', d.kind === 'state_tet' ? 'Say which state and paper, e.g. MAHA TET Paper II.' : 'Say what this is.');
    if (year === 'bad') return fail('year', 'The year must be four digits, like 2019.');
    onSave({
      kind: d.kind,
      name: needsName ? d.name.trim() : '',
      institution: d.institution.trim(),
      year,
      pursuing: d.pursuing,
      score: d.score.trim(),
      validUntil: d.validUntil,
    });
  };

  const thisYear = new Date().getUTCFullYear();
  return (
    <EditorCard title={isNew ? 'Add training or a test' : 'Edit this entry'} onCancel={onCancel} onSave={submit} saveLabel="Save" problem={problem}>
      <Field label="What is it" id={`${uid}-kind`}>
        <Select value={d.kind} onValueChange={(v) => set('kind', v as TrainingKind)}>
          <SelectTrigger id={`${uid}-kind`} className={select}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TRAINING_KINDS.map((k) => (
              <SelectItem key={k} value={k}>
                {TRAINING_NAME[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {needsName ? (
        <Field label="Which one" id={`${uid}-name`} hint="State and paper for a TET">
          <Input id={`${uid}-name`} value={d.name} onChange={(e) => set('name', e.target.value)} maxLength={80} placeholder="e.g. MAHA TET Paper II" autoFocus aria-invalid={badField === 'name' ? true : undefined} />
        </Field>
      ) : null}
      <Field label="Institute" id={`${uid}-inst`} optional>
        <Input id={`${uid}-inst`} value={d.institution} onChange={(e) => set('institution', e.target.value)} maxLength={120} />
      </Field>
      <SwitchRow id={`${uid}-pursuing`} checked={d.pursuing} onChange={(on) => setD((x) => ({ ...x, pursuing: on, year: on ? '' : x.year }))} title="Still pursuing" hint="Or appearing for it soon. Schools see it is not yet complete." />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Year" id={`${uid}-year`} optional>
          <Input id={`${uid}-year`} inputMode="numeric" value={d.year} onChange={(e) => set('year', e.target.value.replace(/\D/g, '').slice(0, 4))} disabled={d.pursuing} placeholder="2019" aria-invalid={badField === 'year' ? true : undefined} />
        </Field>
        <Field label="Score" id={`${uid}-score`} optional hint="A score or percentile, as on the certificate">
          <Input id={`${uid}-score`} value={d.score} onChange={(e) => set('score', e.target.value)} maxLength={20} />
        </Field>
      </div>
      <Field label="Valid until" optional hint="For a certificate that lapses, like CTET or a state TET">
        <div className="flex items-center gap-2">
          <MonthInput label="Valid until" value={d.validUntil} onChange={(v) => set('validUntil', v)} minYear={thisYear - 5} maxYear={thisYear + 15} className="flex-1" />
          {d.validUntil ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => set('validUntil', null)}>
              Clear
            </Button>
          ) : null}
        </div>
      </Field>
    </EditorCard>
  );
}

function TrainingCard({ e, flag, onEdit, onRemove }: { e: TrainingEntry; flag: string | null; onEdit: () => void; onRemove: () => void }) {
  const name = e.name || TRAINING_NAME[e.kind];
  const meta = [e.institution || null, e.year ? String(e.year) : null, e.score || null].filter(Boolean).join(' · ');
  return (
    <div className={cn('rounded-card border bg-card p-4 shadow-soft sm:p-5', flagRing(flag !== null))}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-bold leading-snug">{name}</p>
            {e.pursuing ? <Badge variant="highlight">Pursuing</Badge> : null}
            {e.validUntil ? <Badge variant="outline">Valid until {monthText(e.validUntil)}</Badge> : null}
          </div>
          {meta ? <p className="mt-0.5 text-sm text-muted-foreground">{meta}</p> : null}
        </div>
        <EntryActions what={name} onEdit={onEdit} onRemove={onRemove} />
      </div>
      <EntryFlag text={flag} />
    </div>
  );
}

export function TrainingSection({ value, onChange, flag, onEditing }: { value: TrainingEntry[]; onChange: (next: TrainingEntry[]) => void; flag: Flag; onEditing: (open: boolean) => void }) {
  const [editing, setEditing] = useState<Editing>(null);
  useReportOpen(editing, onEditing);
  const [start, setStart] = useState<TrainingKind>('bed');
  const save = (entry: TrainingEntry) => {
    onChange(latestFirst([...value.filter((_, i) => i !== editing), entry]));
    setEditing(null);
  };
  const begin = (kind: TrainingKind) => {
    setStart(kind);
    setEditing('new');
  };
  const draftOf = (e: TrainingEntry): TrainingDraft => ({ ...e, year: e.year === null ? '' : String(e.year) });
  const quick = QUICK_KINDS.filter((k) => !value.some((v) => v.kind === k));
  return (
    <div>
      {editing === 'new' ? (
        <div className="mb-4">
          <TrainingEditor key={start} initial={blankTraining(start)} isNew onCancel={() => setEditing(null)} onSave={save} />
        </div>
      ) : null}
      {value.length === 0 && editing !== 'new' ? (
        <Empty icon="training" title="Add your training and tests" body="B.Ed., D.El.Ed., CTET or a state TET. Many schools filter on these before they read anything else.">
          {quick.map((k) => (
            <AddButton key={k} onClick={() => begin(k)}>
              {TRAINING_NAME[k]}
            </AddButton>
          ))}
        </Empty>
      ) : (
        <ul className="space-y-3">
          <AnimatePresence initial={false}>
            {value.map((e, i) => (
              <ListEntry key={`${e.kind}|${e.name}|${e.year ?? 'p'}`} id={`entry-training-${i}`}>
                {editing === i ? (
                  <TrainingEditor initial={draftOf(e)} isNew={false} onCancel={() => setEditing(null)} onSave={save} />
                ) : (
                  <TrainingCard e={e} flag={flag?.index === i ? flag.text : null} onEdit={() => setEditing(i)} onRemove={() => onChange(value.filter((_, j) => j !== i))} />
                )}
              </ListEntry>
            ))}
          </AnimatePresence>
        </ul>
      )}
      {value.length > 0 && editing === null ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {quick.map((k) => (
            <AddButton key={k} onClick={() => begin(k)}>
              {TRAINING_NAME[k]}
            </AddButton>
          ))}
          <AddButton onClick={() => begin('other')}>Something else</AddButton>
        </div>
      ) : null}
    </div>
  );
}
