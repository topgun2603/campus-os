import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Card, CardDescription, CardTitle, DatePicker, Field, Input, Select, Textarea } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { useLanguage } from '../i18n/context.js';
import type { Branch } from '../shell/tenant-context.js';
import {
  CAMPUS_KIND_OPTIONS,
  MEDIUM_OPTIONS,
  PERK_OPTIONS,
  PUPILS_OPTIONS,
  ROLE_OPTIONS,
  TRAINING_OPTIONS,
  TYPE_OPTIONS,
  blankDraft,
  bodyFrom,
  draftFrom,
  validateDraft,
  type CareersSource,
  type DraftField,
  type Posting,
  type PostingDraft,
  type PostingRole,
  type JobType,
} from './careers.source.js';
import { explain } from './careers.format.js';
import { cn } from '../lib/cn.js';

/** Several of a list, each a toggle: a button that says whether it is on, never by colour alone. */
function ToggleChips({
  label,
  hint,
  field,
  options,
  value,
  words,
  onChange,
  error,
}: {
  label: string;
  hint?: string;
  field: string;
  options: readonly string[];
  value: readonly string[];
  words: (key: string) => string;
  onChange: (next: string[]) => void;
  error?: ReactNode;
}) {
  const flip = (key: string) => onChange(value.includes(key) ? value.filter((k) => k !== key) : [...value, key]);
  return (
    <div className="flex flex-col gap-1.5" role="group" aria-label={label} data-field={field}>
      <span className="text-body font-medium text-[var(--cos-color-text-secondary)]">{label}</span>
      <div className="flex flex-wrap gap-2">
        {options.map((key) => {
          const on = value.includes(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              data-option={key}
              onClick={() => flip(key)}
              className={cn(
                'cursor-pointer rounded-chip border px-3 py-1.5 text-body font-medium',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:border-primary/40',
              )}
            >
              {on ? '✓ ' : ''}
              {words(key)}
            </button>
          );
        })}
      </div>
      {hint ? <span className="text-meta text-muted-foreground">{hint}</span> : null}
      {error}
    </div>
  );
}

/**
 * The posting form: a new draft, or a change to one that is not closed.
 *
 * Checked here with the API's own limits before anything is sent. A posting's
 * campus is fixed once it exists, and a closed posting is reopened before it is
 * changed, so neither is offered.
 */
export function PostingForm({
  source,
  posting,
  branches,
  defaultBranch,
  offline,
  onSaved,
  onCancel,
}: {
  source: CareersSource;
  posting: Posting | null;
  branches: readonly Branch[];
  defaultBranch: string;
  offline: boolean;
  onSaved: (saved: Posting) => void;
  onCancel: () => void;
}) {
  const c = useStrings().careers;
  const f = c.form;
  const locale = useLanguage()?.locale ?? 'en';
  const [draft, setDraft] = useState<PostingDraft>(() => (posting ? draftFrom(posting) : blankDraft(defaultBranch)));
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');

  const bad = tried ? validateDraft(draft) : {};
  const locked = posting?.status === 'closed';
  const set = <K extends DraftField>(key: K, value: PostingDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const fail = (key: DraftField): ReactNode => {
    const code = bad[key];
    return code ? (
      <span role="alert" data-error={key} className="text-meta font-semibold text-destructive">
        {f.errors[code as keyof typeof f.errors]}
      </span>
    ) : null;
  };

  const submit = () => {
    setTried(true);
    setProblem('');
    if (locked || Object.keys(validateDraft(draft)).length > 0) return;
    setSaving(true);
    source
      .save(posting?.id ?? null, bodyFrom(draft, posting ?? undefined))
      .then(onSaved, (error: unknown) => setProblem(explain(c, error)))
      .finally(() => setSaving(false));
  };

  const text = (key: DraftField, label: string, extra: { hint?: string; inputMode?: 'numeric' } = {}) => (
    <Field label={label} {...(extra.hint ? { hint: extra.hint } : {})}>
      <Input
        value={String(draft[key])}
        data-field={key}
        aria-invalid={bad[key] ? true : undefined}
        {...(extra.inputMode ? { inputMode: extra.inputMode } : {})}
        onChange={(e) => set(key, e.target.value as never)}
      />
      {fail(key)}
    </Field>
  );
  const area = (key: DraftField, label: string, hint?: string) => (
    <Field label={label} {...(hint ? { hint } : {})}>
      <Textarea
        value={String(draft[key])}
        data-field={key}
        rows={4}
        aria-invalid={bad[key] ? true : undefined}
        onChange={(e) => set(key, e.target.value as never)}
      />
      {fail(key)}
    </Field>
  );

  return (
    <Card className="flex flex-col gap-4" data-part="posting-form">
      <header className="flex flex-col gap-0.5">
        <CardTitle>{posting ? f.titleEdit : f.titleNew}</CardTitle>
        <CardDescription>{posting ? (locked ? f.closedNote : f.campusFixed) : f.lead}</CardDescription>
      </header>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="md:col-span-2">{text('title', f.fields.title)}</div>

        <div className="flex flex-col gap-1.5">
          <Select
            label={f.fields.campus}
            value={draft.branchId}
            disabled={posting !== null}
            onChange={(v) => set('branchId', v)}
            options={branches.map((b) => ({ value: b.id, label: b.name }))}
          />
          {fail('branchId')}
        </div>
        <Select
          label={f.fields.role}
          value={draft.role}
          onChange={(v) => set('role', v as PostingRole)}
          options={ROLE_OPTIONS.map((r) => ({ value: r, label: c.roles[r] ?? r }))}
        />
        <Select
          label={f.fields.type}
          value={draft.type}
          onChange={(v) => set('type', v as JobType)}
          options={TYPE_OPTIONS.map((r) => ({ value: r, label: c.types[r] }))}
        />
        {text('subject', f.fields.subject)}
        {text('level', f.fields.level)}
        {text('openings', f.fields.openings, { inputMode: 'numeric' })}

        {text('salaryMin', f.fields.salaryMin, { hint: f.hints.salary, inputMode: 'numeric' })}
        {text('salaryMax', f.fields.salaryMax, { inputMode: 'numeric' })}
        {text('experienceMin', f.fields.experienceMin, { inputMode: 'numeric' })}
        {text('experienceMax', f.fields.experienceMax, { hint: f.hints.experienceMax, inputMode: 'numeric' })}

        <div className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-[var(--cos-color-text-secondary)]">{f.fields.closesOn}</span>
          <DatePicker
            label={f.fields.closesOn}
            placeholder={f.fields.closesOn}
            clearLabel={c.refresh}
            locale={locale}
            value={draft.closesOn}
            onChange={(v) => set('closesOn', v)}
          />
          <span className="text-meta text-muted-foreground">{f.hints.closesOn}</span>
        </div>
        <label className="flex items-center gap-2 self-end pb-2 text-body">
          <input
            type="checkbox"
            data-field="urgent"
            checked={draft.urgent}
            onChange={(e) => set('urgent', e.target.checked)}
            className="size-4"
          />
          {f.fields.urgent}
        </label>

        <div className="md:col-span-2">{area('summary', f.fields.summary)}</div>
        {text('perks', f.fields.perks, { hint: f.hints.perks })}
        {text('hours', f.fields.hours)}
        {text('startDate', f.fields.startDate)}
        <div className="md:col-span-2">{area('responsibilities', f.fields.responsibilities, f.hints.lines)}</div>
        {area('requirements', f.fields.requirements, f.hints.lines)}
        {area('benefits', f.fields.benefits, f.hints.lines)}
      </div>

      <section className="flex flex-col gap-4 border-t border-border pt-4" data-part="school-and-perks" aria-labelledby="posting-school">
        <header className="flex flex-col gap-0.5">
          <CardTitle id="posting-school">{f.schoolSection.title}</CardTitle>
          <CardDescription>{f.schoolSection.lead}</CardDescription>
        </header>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <ToggleChips
              label={f.fields.mediums}
              hint={f.hints.mediums}
              field="mediums"
              options={MEDIUM_OPTIONS}
              value={draft.mediums}
              words={(k) => c.school.mediums[k as keyof typeof c.school.mediums]}
              onChange={(v) => set('mediums', v)}
              error={fail('mediums')}
            />
          </div>
          <Select
            label={f.fields.campusKind}
            value={draft.campusKind}
            onChange={(v) => set('campusKind', v)}
            options={CAMPUS_KIND_OPTIONS.map((k) => ({ value: k, label: c.school.campusKinds[k] }))}
          />
          <Select
            label={f.fields.pupils}
            value={draft.pupils}
            onChange={(v) => set('pupils', v)}
            options={PUPILS_OPTIONS.map((k) => ({ value: k, label: c.school.pupils[k] }))}
          />
          <div className="md:col-span-2">
            <ToggleChips
              label={f.fields.requiredTraining}
              hint={f.hints.requiredTraining}
              field="requiredTraining"
              options={TRAINING_OPTIONS}
              value={draft.requiredTraining}
              words={(k) => c.person.trainingKinds[k as keyof typeof c.person.trainingKinds]}
              onChange={(v) => set('requiredTraining', v)}
            />
          </div>
          <div className="md:col-span-2">
            <ToggleChips
              label={f.fields.perkKeys}
              hint={f.hints.perkKeys}
              field="perkKeys"
              options={PERK_OPTIONS}
              value={draft.perkKeys}
              words={(k) => c.school.perks[k as keyof typeof c.school.perks]}
              onChange={(v) => set('perkKeys', v)}
            />
          </div>
        </div>
      </section>

      {tried && Object.keys(bad).length > 0 ? (
        <p role="alert" data-part="fix-these" className="m-0 font-semibold text-destructive">
          {f.fixThese}
        </p>
      ) : null}
      {problem ? (
        <p role="alert" data-part="problem" className="m-0 rounded-[14px] border border-destructive/40 p-3 font-semibold text-destructive">
          {problem}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" data-action="cancel" onClick={onCancel}>
          {f.cancel}
        </Button>
        {locked ? null : (
          <Button data-action="save" disabled={saving || offline} onClick={submit}>
            {saving ? f.saving : posting ? f.save : f.saveDraft}
          </Button>
        )}
      </div>
    </Card>
  );
}
