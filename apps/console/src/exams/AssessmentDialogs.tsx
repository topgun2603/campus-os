import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Button, Checkbox, Input, Label, Select } from '../ui/index.js';
import { FormDialog } from '../ui/form-dialog.js';
import type { AssessmentSchemeStrings } from '../i18n/assessment-schemes.strings.js';
import {
  COMPONENT_KINDS,
  EXAM_KINDS,
  blankComponent,
  draftOf,
  moved,
  problemOf,
  schemeOfClass,
  toInput,
  totalOf,
} from './assessment.js';
import type { ComponentDraft } from './assessment.js';
import { AssessmentError } from './assessment.source.js';
import type {
  AssessmentClass,
  AssessmentPreset,
  AssessmentSchemeView,
  AssessmentSource,
  AssessmentSubject,
  AcademicTerm,
} from './assessment.source.js';

/**
 * The scheme settings' three forms (S4-WEB-104): edit a class's scheme, copy it
 * to other classes, and remove it. Each opens over the page with a header, a
 * body that scrolls inside and a fixed footer where the API's own refusal is
 * said.
 */

export function failureOf(t: AssessmentSchemeStrings, error: unknown): string {
  if (error instanceof AssessmentError) {
    if (error.status === 0) return t.dialog.offlineWrite;
    if (error.said) return error.said;
    if (error.status === 409) return t.dialog.locked;
  }
  return t.dialog.actionFailed;
}

/** One call at a time, with its refusal kept for the footer. */
function useCall(t: AssessmentSchemeStrings) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = (call: () => Promise<void>, onRefused?: (e: unknown) => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    call()
      .catch((e: unknown) => {
        if (!mounted.current) return;
        setError(failureOf(t, e));
        onRefused?.(e);
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  return { busy, error, setError, run };
}

function Frame({
  name,
  title,
  description,
  error,
  note,
  actions,
  width = 520,
  onClose,
  children,
}: {
  name: string;
  title: ReactNode;
  description: ReactNode;
  error: string | null;
  note?: string | null;
  actions: ReactNode;
  width?: number;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <FormDialog
      open
      onClose={onClose}
      name={name}
      title={title}
      description={description}
      width={width}
      footer={
        <>
          <span className="min-w-0 flex-1" role="alert" aria-live="polite">
            {error ? (
              <p className="m-0 text-meta font-medium text-destructive" data-part="dialog-error">
                {error}
              </p>
            ) : note ? (
              <p className="m-0 text-meta text-muted-foreground" data-part="dialog-note">
                {note}
              </p>
            ) : null}
          </span>
          <span className="flex flex-wrap gap-2">{actions}</span>
        </>
      }
    >
      {children}
    </FormDialog>
  );
}

// ------------------------------------------------------------ the editor

const sameRows = (a: readonly ComponentDraft[], b: readonly ComponentDraft[]) =>
  JSON.stringify(a.map(({ key: _k, ...rest }) => rest)) === JSON.stringify(b.map(({ key: _k, ...rest }) => rest));

export function SchemeDialog({
  t,
  source,
  klass,
  term,
  subjects,
  schemes,
  canEdit,
  offline,
  hasOthers,
  onSaved,
  onCopy,
  onRemove,
  onClose,
}: {
  t: AssessmentSchemeStrings;
  source: AssessmentSource;
  klass: AssessmentClass;
  term: AcademicTerm;
  /** The subjects the class takes, for the override picker. */
  subjects: readonly AssessmentSubject[];
  /** Every scheme of the term, so a subject's own can be found. */
  schemes: readonly AssessmentSchemeView[];
  canEdit: boolean;
  offline: boolean;
  hasOthers: boolean;
  onSaved: () => void;
  onCopy: (scheme: AssessmentSchemeView) => void;
  onRemove: (scheme: AssessmentSchemeView) => void;
  onClose: () => void;
}) {
  const c = t.dialog;
  const [subjectId, setSubjectId] = useState<string>('');
  const [saved, setSaved] = useState<AssessmentSchemeView | null>(() => schemeOfClass(schemes, klass.id, null));
  const [rows, setRows] = useState<ComponentDraft[]>(() => (saved?.components ?? []).map(draftOf));
  const [presets, setPresets] = useState<AssessmentPreset[]>([]);
  const [presetKey, setPresetKey] = useState('');
  const [locked, setLocked] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, error, setError, run } = useCall(t);

  // The ready-made schemes. Failing to load them only means the menu is empty.
  useEffect(() => {
    let live = true;
    source
      .presets()
      .then((list) => {
        if (live) setPresets(list);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [source]);

  const baseline = useMemo(() => (saved?.components ?? []).map(draftOf), [saved]);
  const dirty = !sameRows(rows, baseline);
  const editable = canEdit && !offline && !locked;
  const total = totalOf(rows);

  const chooseSubject = (id: string) => {
    const next = schemeOfClass(schemes, klass.id, id === '' ? null : id);
    setSubjectId(id);
    setSaved(next);
    setRows((next?.components ?? []).map(draftOf));
    setError(null);
    setNotice(null);
    setLocked(false);
  };

  const touch = (change: (all: ComponentDraft[]) => ComponentDraft[]) => {
    setNotice(null);
    setError(null);
    setRows(change);
  };
  const patch = (i: number, change: Partial<ComponentDraft>) =>
    touch((all) => all.map((r, at) => (at === i ? { ...r, ...change } : r)));

  const loadPreset = (key: string) => {
    const preset = presets.find((p) => p.key === key);
    setPresetKey('');
    if (!preset) return;
    touch(() => preset.components.map(draftOf));
    setNotice(c.presetLoaded(preset.name));
  };

  const save = () => {
    const problem = problemOf(rows);
    if (problem) {
      const n = (problem.row ?? 0) + 1;
      setError(
        problem.problem === 'noRows'
          ? c.problems.noRows
          : problem.problem === 'label'
            ? c.problems.label(n)
            : problem.problem === 'max'
              ? c.problems.max(n)
              : problem.problem === 'bestCount'
                ? c.problems.bestCount(n)
                : c.problems.bands(n),
      );
      return;
    }
    run(
      async () => {
        const result = await source.save({
          classId: klass.id,
          termId: term.id,
          ...(subjectId ? { subjectId } : {}),
          components: rows.map(toInput),
        });
        setSaved(result);
        setRows(result.components.map(draftOf));
        setNotice(c.saved);
        onSaved();
      },
      (e) => {
        if (e instanceof AssessmentError && e.status === 409) setLocked(true);
      },
    );
  };

  const subjectOptions = [
    { value: 'all', label: c.allSubjects },
    ...subjects.map((s) => ({ value: s.id, label: s.name })),
  ];

  return (
    <Frame
      name="assessment-scheme"
      title={c.title(klass.name, term.name)}
      description={canEdit ? c.lead : c.readOnlyLead}
      error={error}
      note={locked ? c.locked : null}
      width={820}
      onClose={onClose}
      actions={
        <>
          {canEdit && saved ? (
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={busy || offline || dirty || !hasOthers}
                onClick={() => onCopy(saved)}
                data-action="scheme-copy"
              >
                {c.copy}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busy || offline || dirty}
                onClick={() => onRemove(saved)}
                data-action="scheme-remove"
              >
                {c.removeScheme}
              </Button>
            </>
          ) : null}
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose} data-action="scheme-close">
            {canEdit ? c.cancel : c.close}
          </Button>
          {canEdit ? (
            <Button type="button" disabled={busy || !editable || !dirty} onClick={save} data-action="scheme-save">
              {busy ? c.saving : c.save}
            </Button>
          ) : null}
        </>
      }
    >
      {subjects.length > 0 ? (
        <div className="flex flex-col gap-1" data-part="subject-override">
          <Select
            label={c.subject}
            value={subjectId || 'all'}
            onChange={(v) => chooseSubject(v === 'all' ? '' : v)}
            options={subjectOptions}
            disabled={busy || dirty}
            className="w-72"
            data={{ 'data-field': 'scheme-subject' }}
          />
          <p className="m-0 text-meta text-muted-foreground">{c.subjectNote}</p>
        </div>
      ) : null}

      {editable ? (
        <div className="flex flex-wrap items-end gap-3" data-part="preset-menu">
          <Select
            label={c.preset}
            value={presetKey}
            onChange={loadPreset}
            options={presets.map((p) => ({ value: p.key, label: p.name }))}
            placeholder={c.presetPlaceholder}
            disabled={presets.length === 0 || busy}
            className="w-80"
            data={{ 'data-field': 'scheme-preset' }}
          />
        </div>
      ) : null}
      {notice ? (
        <p className="m-0 text-meta text-muted-foreground" role="status" data-part="preset-notice">
          {notice}
        </p>
      ) : null}

      <div className="flex flex-col gap-3" data-part="components" aria-label={c.components}>
        {rows.length === 0 ? (
          <p className="m-0 text-body text-muted-foreground" data-part="no-components">
            {c.noComponents}
          </p>
        ) : null}
        
          {rows.map((r, i) => (
            <motion.div
              key={r.key}
              layout
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16 }}
              className="flex flex-col gap-3 rounded-card border border-border bg-card p-3"
              data-component={i}
              data-kind={r.kind}
            >
              <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_6rem_auto] items-end gap-2">
                <span className="flex flex-col gap-1">
                  <Label htmlFor={`cmp-label-${r.key}`}>{c.label}</Label>
                  <Input
                    id={`cmp-label-${r.key}`}
                    value={r.label}
                    disabled={!editable}
                    placeholder={c.labelPlaceholder}
                    maxLength={60}
                    onChange={(e) => patch(i, { label: e.target.value })}
                    data-field="label"
                  />
                </span>
                <Select
                  label={c.kind}
                  value={r.kind}
                  onChange={(v) => patch(i, { kind: v as ComponentDraft['kind'] })}
                  options={COMPONENT_KINDS.map((k) => ({ value: k, label: c.kinds[k] }))}
                  disabled={!editable}
                  data={{ 'data-field': 'kind' }}
                />
                <span className="flex flex-col gap-1">
                  <Label htmlFor={`cmp-max-${r.key}`}>{c.maxMarks}</Label>
                  <Input
                    id={`cmp-max-${r.key}`}
                    inputMode="decimal"
                    value={r.maxMarks}
                    disabled={!editable}
                    onChange={(e) => {
                      if (/^\d{0,4}(\.\d{0,2})?$/.test(e.target.value)) patch(i, { maxMarks: e.target.value });
                    }}
                    data-field="maxMarks"
                  />
                </span>
                {editable ? (
                  <span className="flex gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={i === 0}
                      aria-label={c.moveUp(i + 1)}
                      onClick={() => touch((all) => moved(all, i, -1))}
                      data-action="move-up"
                    >
                      <ArrowUp aria-hidden="true" className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={i === rows.length - 1}
                      aria-label={c.moveDown(i + 1)}
                      onClick={() => touch((all) => moved(all, i, 1))}
                      data-action="move-down"
                    >
                      <ArrowDown aria-hidden="true" className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={c.removeRow(i + 1)}
                      onClick={() => touch((all) => all.filter((_, at) => at !== i))}
                      data-action="remove-row"
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                    </Button>
                  </span>
                ) : (
                  <span />
                )}
              </div>
              <KindFields t={t} row={r} editable={editable} onChange={(change) => patch(i, change)} />
            </motion.div>
          ))}
        
        {editable ? (
          <span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => touch((all) => [...all, blankComponent()])}
              data-action="add-component"
            >
              <Plus aria-hidden="true" className="size-4" />
              {c.addComponent}
            </Button>
          </span>
        ) : null}
        <p className="m-0 text-body font-semibold" data-part="scheme-total" aria-live="polite">
          {c.total(total)}
        </p>
      </div>
    </Frame>
  );
}

/** The fields that belong to one kind of component. */
function KindFields({
  t,
  row,
  editable,
  onChange,
}: {
  t: AssessmentSchemeStrings;
  row: ComponentDraft;
  editable: boolean;
  onChange: (change: Partial<ComponentDraft>) => void;
}) {
  const c = t.dialog;
  if (row.kind === 'manual') {
    return <p className="m-0 text-meta text-muted-foreground">{c.manualNote}</p>;
  }
  if (row.kind === 'exam') {
    return (
      <div className="flex flex-wrap items-end gap-3" data-part="exam-fields">
        <Select
          label={c.examKind}
          value={row.examKind}
          onChange={(v) => onChange({ examKind: v as ComponentDraft['examKind'], examPlanId: null })}
          options={EXAM_KINDS.map((k) => ({ value: k, label: c.examKinds[k] }))}
          disabled={!editable}
          className="w-48"
          data={{ 'data-field': 'examKind' }}
        />
        <Select
          label={c.combine}
          value={row.combine}
          onChange={(v) => onChange({ combine: v as ComponentDraft['combine'] })}
          options={[
            { value: 'average', label: c.combines.average },
            { value: 'best', label: c.combines.best },
          ]}
          disabled={!editable}
          className="w-56"
          data={{ 'data-field': 'combine' }}
        />
        {row.combine === 'best' ? (
          <span className="flex w-24 flex-col gap-1">
            <Label htmlFor={`cmp-best-${row.key}`}>{c.bestCount}</Label>
            <Input
              id={`cmp-best-${row.key}`}
              inputMode="numeric"
              value={row.bestCount}
              disabled={!editable}
              onChange={(e) => {
                if (/^\d{0,2}$/.test(e.target.value)) onChange({ bestCount: e.target.value });
              }}
              data-field="bestCount"
            />
          </span>
        ) : null}
      </div>
    );
  }
  if (row.kind === 'homework') {
    return (
      <div className="flex flex-wrap items-end gap-3" data-part="homework-fields">
        <Select
          label={c.homeworkRule}
          value={row.homeworkRule}
          onChange={(v) => onChange({ homeworkRule: v as ComponentDraft['homeworkRule'] })}
          options={[
            { value: 'completion', label: c.homeworkRules.completion },
            { value: 'average', label: c.homeworkRules.average },
          ]}
          disabled={!editable}
          className="w-64"
          data={{ 'data-field': 'homeworkRule' }}
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2" data-part="attendance-fields">
      <Select
        label={c.attendanceRule}
        value={row.attendanceRule}
        onChange={(v) => onChange({ attendanceRule: v as ComponentDraft['attendanceRule'] })}
        options={[
          { value: 'bands', label: c.attendanceRules.bands },
          { value: 'proportional', label: c.attendanceRules.proportional },
        ]}
        disabled={!editable}
        className="w-64"
        data={{ 'data-field': 'attendanceRule' }}
      />
      {row.attendanceRule === 'bands' ? (
        <div className="flex flex-col gap-2" data-part="bands">
          {row.bands.map((b, bi) => (
            <div key={bi} className="flex flex-wrap items-end gap-2" data-band={bi}>
              <span className="flex w-36 flex-col gap-1">
                <Label htmlFor={`band-pct-${row.key}-${bi}`}>{c.bandFrom}</Label>
                <Input
                  id={`band-pct-${row.key}-${bi}`}
                  inputMode="decimal"
                  value={b.minPct}
                  disabled={!editable}
                  onChange={(e) => {
                    if (/^\d{0,3}(\.\d{0,2})?$/.test(e.target.value))
                      onChange({ bands: row.bands.map((x, at) => (at === bi ? { ...x, minPct: e.target.value } : x)) });
                  }}
                  data-field="band-minPct"
                />
              </span>
              <span className="flex w-24 flex-col gap-1">
                <Label htmlFor={`band-marks-${row.key}-${bi}`}>{c.bandMarks}</Label>
                <Input
                  id={`band-marks-${row.key}-${bi}`}
                  inputMode="decimal"
                  value={b.marks}
                  disabled={!editable}
                  onChange={(e) => {
                    if (/^\d{0,4}(\.\d{0,2})?$/.test(e.target.value))
                      onChange({ bands: row.bands.map((x, at) => (at === bi ? { ...x, marks: e.target.value } : x)) });
                  }}
                  data-field="band-marks"
                />
              </span>
              {editable ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={c.removeBand}
                  onClick={() => onChange({ bands: row.bands.filter((_, at) => at !== bi) })}
                  data-action="remove-band"
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                </Button>
              ) : null}
            </div>
          ))}
          {editable ? (
            <span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onChange({ bands: [...row.bands, { minPct: '', marks: '' }] })}
                data-action="add-band"
              >
                <Plus aria-hidden="true" className="size-4" />
                {c.addBand}
              </Button>
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------ copy

export function CopyDialog({
  t,
  source,
  scheme,
  classes,
  onDone,
  onClose,
}: {
  t: AssessmentSchemeStrings;
  source: AssessmentSource;
  scheme: AssessmentSchemeView;
  /** The other classes of the campus and year. */
  classes: readonly AssessmentClass[];
  onDone: (copied: number) => void;
  onClose: () => void;
}) {
  const c = t.copyDialog;
  const [ticked, setTicked] = useState<string[]>([]);
  const { busy, error, setError, run } = useCall(t);
  const submit = () => {
    if (ticked.length === 0) return setError(c.none);
    run(async () => {
      const copies = await source.copy(scheme.id, ticked);
      onDone(copies.length || ticked.length);
    });
  };
  return (
    <Frame
      name="assessment-copy"
      title={c.title}
      description={c.lead(scheme.className)}
      error={error}
      onClose={onClose}
      actions={
        <>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose} data-action="copy-cancel">
            {c.cancel}
          </Button>
          <Button type="button" disabled={busy || classes.length === 0} onClick={submit} data-action="copy-confirm">
            {busy ? c.working : c.confirm}
          </Button>
        </>
      }
    >
      {classes.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground">{c.noOthers}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" data-part="copy-classes">
          {classes.map((k) => (
            <li key={k.id} className="flex items-center gap-2">
              <Checkbox
                id={`copy-${k.id}`}
                checked={ticked.includes(k.id)}
                onCheckedChange={(on) => {
                  setError(null);
                  setTicked((all) => (on === true ? [...all, k.id] : all.filter((x) => x !== k.id)));
                }}
                data-class={k.id}
              />
              <Label htmlFor={`copy-${k.id}`}>{k.name}</Label>
            </li>
          ))}
        </ul>
      )}
    </Frame>
  );
}

// ------------------------------------------------------------ remove

export function RemoveDialog({
  t,
  source,
  scheme,
  onDone,
  onClose,
}: {
  t: AssessmentSchemeStrings;
  source: AssessmentSource;
  scheme: AssessmentSchemeView;
  onDone: () => void;
  onClose: () => void;
}) {
  const c = t.removeDialog;
  const { busy, error, run } = useCall(t);
  return (
    <Frame
      name="assessment-remove"
      title={c.title}
      description={c.lead(scheme.className)}
      error={error}
      onClose={onClose}
      actions={
        <>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose} data-action="remove-cancel">
            {c.cancel}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await source.remove(scheme.id);
                onDone();
              })
            }
            data-action="remove-confirm"
          >
            {busy ? c.working : c.confirm}
          </Button>
        </>
      }
    >
      <p className="m-0 text-body">{scheme.components.map((x) => `${x.label} ${x.maxMarks}`).join(' + ')}</p>
    </Frame>
  );
}
