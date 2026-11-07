import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Card, CardDescription, CardTitle, DatePicker, Field, Input, Select, Textarea } from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { useLanguage } from '../i18n/context.js';
import type { Branch } from '../shell/tenant-context.js';
import {
  ROLE_OPTIONS,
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
