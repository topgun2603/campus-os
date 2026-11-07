import { Loader2, Plus, X } from 'lucide-react';
import { Button, Field, Input, Select } from '../ui/index.js';
import { cn } from '../lib/cn.js';
import type { Strings } from '../i18n/strings.js';
import type { AcademicSubject } from '../settings/academic.source.js';
import type { ExamSummary, PaperSummary } from './exams.source.js';
import { QUESTION_TYPES, blueprintProblems, type BlueprintDraft } from './studio.js';

const MIX_FIELDS = [
  ['easy', 'easyPct'],
  ['medium', 'mediumPct'],
  ['hard', 'hardPct'],
] as const;

/**
 * Step one with no paper yet: the blueprint, typed.
 *
 * "Teacher fixes the frame; the model only fills inside it." Every field here
 * is a column on exam_paper (0033), and the arithmetic the database refuses -
 * a mix that does not reach 100, a weightage that does not, no question types
 * at all - is said at the field, before the press, so nobody meets it as a
 * 422. The draft is held by the screen rather than here, so the mix card
 * beside the form can draw the blueprint while it is being typed.
 */
export function BlueprintForm({
  exam,
  subjects,
  papers,
  draft,
  busy,
  error,
  t,
  onChange,
  onSubmit,
}: {
  exam: ExamSummary;
  /** Subjects taught in the exam's class at its campus. Null while they load. */
  subjects: readonly AcademicSubject[] | null;
  papers: readonly PaperSummary[];
  draft: BlueprintDraft;
  busy: boolean;
  error: string | null;
  t: Strings;
  onChange: (draft: BlueprintDraft) => void;
  onSubmit: () => void;
}) {
  const problems = blueprintProblems(draft);
  const set = (patch: Partial<BlueprintDraft>) => onChange({ ...draft, ...patch });
  const mixTotal = [draft.easyPct, draft.mediumPct, draft.hardPct].reduce((a, v) => a + (Number(v) || 0), 0);
  const chapterTotal = draft.chapters.reduce((a, c) => a + (Number(c.pct) || 0), 0);
  // A set that already has a live draft is refused by the API (409); say so here.
  const taken = papers.some(
    (p) => p.subjectId === draft.subjectId && p.setLabel === draft.setLabel && !['signed_off', 'withdrawn'].includes(p.status),
  );

  return (
    <form
      className="flex flex-col gap-[var(--cos-space-base)]"
      data-part="blueprint-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (problems.length || busy || taken) return;
        onSubmit();
      }}
    >
      <p className="m-0 text-meta text-muted-foreground">{t.exams.blueprintFor(exam.name, exam.className)}</p>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Field label={t.exams.subject} hint={subjects && subjects.length === 0 ? t.exams.noSubjects : undefined}>
          <Select
            label={t.exams.subject}
            value={draft.subjectId}
            onChange={(subjectId) => set({ subjectId })}
            placeholder={subjects ? t.exams.pickSubject : t.exams.loadingSubjects}
            disabled={!subjects || subjects.length === 0}
            options={(subjects ?? []).map((s) => ({ value: s.id, label: s.name, hint: s.code }))}
          />
        </Field>
        <Field label={t.exams.setLabel} hint={t.exams.setHint}>
          <Select
            label={t.exams.setLabel}
            value={draft.setLabel}
            onChange={(setLabel) => set({ setLabel })}
            options={['A', 'B', 'C', 'D'].map((s) => ({ value: s, label: t.exams.set(s) }))}
          />
        </Field>
      </div>
      {taken ? <p className="m-0 text-meta text-destructive">{t.exams.setTaken(draft.setLabel)}</p> : null}

      <div className="grid grid-cols-2 gap-3">
        <Field label={t.exams.totalMarks}>
          <Input inputMode="numeric" value={draft.totalMarks} onChange={(e) => set({ totalMarks: e.target.value })} name="total-marks" />
        </Field>
        <Field label={t.exams.duration}>
          <Input inputMode="numeric" value={draft.durationMinutes} onChange={(e) => set({ durationMinutes: e.target.value })} name="duration" />
        </Field>
      </div>

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1.5 text-body font-medium text-[var(--cos-color-text-secondary)]">{t.exams.mixLegend}</legend>
        <div className="grid grid-cols-3 gap-3">
          {MIX_FIELDS.map(([band, key]) => (
            <Field key={key} label={t.exams.difficulty[band]}>
              <Input inputMode="numeric" value={draft[key]} onChange={(e) => set({ [key]: e.target.value })} name={key} />
            </Field>
          ))}
        </div>
        <p className={cn('m-0 text-meta', mixTotal === 100 ? 'text-muted-foreground' : 'text-destructive')} data-part="mix-total">
          {t.exams.mixTotal(mixTotal)}
        </p>
      </fieldset>

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1.5 text-body font-medium text-[var(--cos-color-text-secondary)]">{t.exams.weightageLegend}</legend>
        {draft.chapters.length === 0 ? <p className="m-0 text-meta text-muted-foreground">{t.exams.weightageNone}</p> : null}
        {draft.chapters.map((c, index) => (
          <div key={index} className="flex items-center gap-2" data-chapter-row={index}>
            <Input
              aria-label={t.exams.chapter}
              placeholder={t.exams.chapterPlaceholder}
              value={c.name}
              onChange={(e) => set({ chapters: draft.chapters.map((x, j) => (j === index ? { ...x, name: e.target.value } : x)) })}
              className="flex-1"
            />
            <Input
              aria-label={t.exams.percent}
              inputMode="numeric"
              value={c.pct}
              onChange={(e) => set({ chapters: draft.chapters.map((x, j) => (j === index ? { ...x, pct: e.target.value } : x)) })}
              className="w-20"
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label={t.exams.removeChapter}
              onClick={() => set({ chapters: draft.chapters.filter((_, j) => j !== index) })}
            >
              <X />
            </Button>
          </div>
        ))}
        <span className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => set({ chapters: [...draft.chapters, { name: '', pct: '' }] })}>
            <Plus aria-hidden="true" />
            {t.exams.addChapter}
          </Button>
          {draft.chapters.length ? (
            <span className={cn('text-meta', chapterTotal === 100 ? 'text-muted-foreground' : 'text-destructive')}>
              {t.exams.mixTotal(chapterTotal)}
            </span>
          ) : null}
        </span>
      </fieldset>

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1.5 text-body font-medium text-[var(--cos-color-text-secondary)]">{t.exams.typesLegend}</legend>
        <div className="flex flex-wrap gap-2">
          {QUESTION_TYPES.map((type) => {
            const on = draft.questionTypes.includes(type);
            return (
              <Button
                key={type}
                size="sm"
                variant={on ? 'default' : 'secondary'}
                aria-pressed={on}
                data-type={type}
                onClick={() =>
                  set({
                    questionTypes: on ? draft.questionTypes.filter((x) => x !== type) : [...draft.questionTypes, type],
                  })
                }
              >
                {t.exams.types[type]}
              </Button>
            );
          })}
        </div>
      </fieldset>

      {problems.length ? (
        <ul className="m-0 flex list-disc flex-col gap-0.5 pl-5 text-meta text-muted-foreground" data-part="problems">
          {problems.map((p) => (
            <li key={p}>{t.exams.problems[p]}</li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p className="m-0 text-meta text-destructive" role="alert" data-part="refusal">
          {error}
        </p>
      ) : null}

      <span>
        <Button type="submit" disabled={problems.length > 0 || busy || taken} data-action="create-paper">
          {busy ? <Loader2 className="animate-spin" /> : null}
          {t.exams.createPaper}
        </Button>
      </span>
    </form>
  );
}
