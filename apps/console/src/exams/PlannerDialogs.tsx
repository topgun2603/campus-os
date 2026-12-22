import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { Button, Checkbox, Input, Label, Select } from '../ui/index.js';
import { DatePicker } from '../ui/date-picker.js';
import { FormDialog } from '../ui/form-dialog.js';
import { Skeleton } from '../ui/skeleton.js';
import { GoLink } from '../lib/go.js';
import { plannerEn } from '../i18n/exam-planner.strings.js';
import type { PlannerKind, PlannerStrings } from '../i18n/exam-planner.strings.js';
import { useCampusChoice } from '../inventory/InventoryDialogs.js';
import {
  changesOf,
  clashDays,
  classesOf,
  draftOf,
  kindOfTerm,
  termForKind,
  removable,
  rowStatus,
  showDay,

  whole,
} from './planner.js';
import type { RowDraft } from './planner.js';
import { PlannerError } from './planner.source.js';
import type {
  DateSheet,
  DateSheetRow,
  ExamKind,
  ExamPlanClass,
  NewExamPlan,
  PlannerSource,
  PlannerStructure,
} from './planner.source.js';

/**
 * The planner's forms (S4-WEB-102): each one a dialog over the page with a
 * header, a body that scrolls inside and a fixed footer where the API's own
 * refusal is said, the layout the package dialogs of the platform screens use.
 */

export function failure(t: PlannerStrings, error: unknown): string {
  if (error instanceof PlannerError) {
    if (error.status === 0) return t.offlineWrite;
    if (error.said) return error.said;
  }
  return t.actionFailed;
}

/** One submit at a time, with the refusal kept for the footer. */
function useAction(t: PlannerStrings) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = (problem: string | null, call: () => Promise<void>) => {
    if (busy) return;
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    call()
      .catch((e: unknown) => {
        if (mounted.current) setError(failure(t, e));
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
  width = 600,
  error,
  actions,
  onClose,
  children,
}: {
  name: string;
  title: ReactNode;
  description?: ReactNode;
  width?: number;
  error: string | null;
  actions: ReactNode;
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

function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <p className="m-0 text-meta text-muted-foreground" data-part="hint">{hint}</p> : null}
    </div>
  );
}

const KINDS: readonly ExamKind[] = ['unit_test', 'periodic_test', 'quarterly', 'half_yearly', 'annual', 'pre_board', 'other'];

// ------------------------------------------------------------- new exam

export function NewExamDialog({
  t,
  locale,
  source,
  structure,
  year,
  termId: termFromPage,
  branchId: branchFromPage,
  onClose,
  onDone,
}: {
  t: PlannerStrings;
  locale: string;
  source: PlannerSource;
  structure: PlannerStructure;
  year: string;
  termId: string;
  branchId: string | undefined;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const c = t.newDialog;
  const ids = useId();
  const { fixed, branches } = useCampusChoice();
  const { busy, error, run } = useAction(t);
  const [branchId, setBranchId] = useState(branchFromPage ?? fixed);
  const [kind, setKind] = useState<ExamKind>('half_yearly');
  const labels = useMemo(() => [plannerEn.kinds, t.kinds] as const, [t]);
  const autoName = (k: ExamKind) => c.autoName(t.kinds[k as PlannerKind], year);
  // The name follows the type until the person types their own.
  const [name, setName] = useState(() => autoName('half_yearly'));
  const [termId, setTermId] = useState(
    () =>
      termFromPage ||
      termForKind('half_yearly' as PlannerKind, structure.terms.filter((x) => !branchFromPage || x.branchId === branchFromPage), labels)?.id ||
      '',
  );
  // Once the person picks a term themselves, the type stops choosing it.
  const [termChosen, setTermChosen] = useState(termFromPage !== '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [totalMarks, setTotalMarks] = useState('');
  const [duration, setDuration] = useState('');
  const [passMarks, setPassMarks] = useState('');

  const classes = useMemo(() => classesOf(structure.classes, branchId || undefined), [structure, branchId]);
  const terms = structure.terms.filter((x) => !branchId || x.branchId === branchId);
  const allPicked = classes.length > 0 && classes.every((k) => picked.has(k.id));
  const term = terms.find((x) => x.id === termId);
  const termKind = term ? kindOfTerm<PlannerKind>(term.name, labels) : null;
  const mismatch = term && termKind && termKind !== kind ? c.mismatch(t.kinds[kind as PlannerKind], term.name) : null;

  const changeKind = (next: ExamKind) => {
    if (name === autoName(kind)) setName(autoName(next));
    setKind(next);
    if (!termChosen) setTermId(termForKind(next as PlannerKind, terms, labels)?.id ?? '');
  };

  const toggle = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const submit = () => {
    const optional = [totalMarks, duration, passMarks].map((v) => v.trim());
    const problem = !branchId
      ? t.problems.campus
      : name.trim() === ''
        ? t.problems.name
        : !from || !to
          ? t.problems.window
          : to < from
            ? t.problems.order
            : picked.size === 0
              ? t.problems.classes
              : optional[0] && whole(optional[0]) === null
                ? t.problems.number
                : optional[1] && whole(optional[1]) === null
                  ? t.problems.number
                  : optional[2] && !/^\d+$/.test(optional[2])
                    ? t.problems.number
                    : null;
    run(problem, async () => {
      const body: NewExamPlan = {
        name: name.trim(),
        kind,
        academicYear: year,
        branchId,
        startsOn: from,
        endsOn: to,
        classIds: classes.filter((k) => picked.has(k.id)).map((k) => k.id),
        ...(termId ? { termId } : {}),
        ...(optional[0] ? { totalMarks: Number(optional[0]) } : {}),
        ...(optional[1] ? { durationMinutes: Number(optional[1]) } : {}),
        ...(optional[2] ? { passMarks: Number(optional[2]) } : {}),
      };
      const plan = await source.createPlan(body);
      onDone(c.created(plan.name));
    });
  };

  return (
    <Frame
      name="new-exam"
      title={c.title}
      description={c.lead}
      error={error}
      onClose={onClose}
      actions={
        <>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose} data-action="dialog-cancel">
            {t.sheet.cancel}
          </Button>
          <Button type="submit" form={`${ids}-form`} disabled={busy} data-action="dialog-save">
            {busy ? t.sheet.saving : c.save}
          </Button>
        </>
      }
    >
      <form
        id={`${ids}-form`}
        className="flex flex-col gap-4"
        data-form="new-exam"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {!fixed && !branchFromPage ? (
          <Field label={t.campus} htmlFor={`${ids}-campus`}>
            <Select
              id={`${ids}-campus`}
              label={t.problems.campus}
              value={branchId}
              onChange={(v) => {
                setBranchId(v);
                setPicked(new Set());
                setTermChosen(false);
                setTermId(termForKind(kind as PlannerKind, structure.terms.filter((x) => x.branchId === v), labels)?.id ?? '');
              }}
              options={branches.map((b) => ({ value: b.id, label: b.name }))}
              data={{ 'data-field': 'campus' }}
            />
          </Field>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={c.kind} htmlFor={`${ids}-kind`} hint={c.kindHint}>
            <Select
              id={`${ids}-kind`}
              label={c.kind}
              value={kind}
              onChange={(v) => changeKind(v as ExamKind)}
              options={KINDS.map((k) => ({ value: k, label: t.kinds[k as PlannerKind] }))}
              data={{ 'data-field': 'kind' }}
            />
          </Field>
          <Field label={c.term} htmlFor={`${ids}-term`} hint={c.termHint}>
            <Select
              id={`${ids}-term`}
              label={c.term}
              value={termId}
              onChange={(v) => {
                setTermId(v);
                setTermChosen(true);
              }}
              options={terms.map((x) => ({ value: x.id, label: x.name }))}
              placeholder={t.wholeYear}
              clearable
              disabled={terms.length === 0}
              data={{ 'data-field': 'term' }}
            />
          </Field>
        </div>
        {mismatch ? (
          <p
            className="m-0 rounded-inner border border-[var(--cos-color-semantic-warning)] px-3 py-2 text-meta text-[var(--cos-color-semantic-warning)]"
            role="status"
            data-part="kind-term-mismatch"
          >
            {mismatch}
          </p>
        ) : null}
        <Field label={c.name} htmlFor={`${ids}-name`}>
          <Input
            id={`${ids}-name`}
            value={name}
            maxLength={120}
            autoComplete="off"
            placeholder={c.namePlaceholder}
            data-field="name"
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={c.from} htmlFor={`${ids}-from`}>
            <DatePicker id={`${ids}-from`} label={c.from} value={from} onChange={setFrom} placeholder={c.pickDay} locale={locale} />
          </Field>
          <Field label={c.to} htmlFor={`${ids}-to`}>
            <DatePicker id={`${ids}-to`} label={c.to} value={to} onChange={setTo} placeholder={c.pickDay} locale={locale} {...(from ? { min: from } : {})} />
          </Field>
        </div>
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" data-part="class-picker">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <legend className="p-0 text-body font-medium text-[var(--cos-color-text-secondary)]">{c.classes}</legend>
            {classes.length > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                data-action="select-all"
                onClick={() => setPicked(allPicked ? new Set() : new Set(classes.map((k) => k.id)))}
              >
                {allPicked ? c.clearAll : c.selectAll}
              </Button>
            ) : null}
          </div>
          {classes.length === 0 ? (
            <p className="m-0 text-meta text-muted-foreground">{c.noClassesFound(year)}</p>
          ) : (
            <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3">
              {classes.map((k) => (
                <li key={k.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-chip border border-border px-3 py-2 text-body">
                    <Checkbox
                      checked={picked.has(k.id)}
                      onCheckedChange={(v) => toggle(k.id, v === true)}
                      data-class={k.id}
                      aria-label={k.name}
                    />
                    <span className="min-w-0 truncate">{k.name}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="p-0 text-body font-medium text-[var(--cos-color-text-secondary)]">{c.defaults}</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={c.totalMarks} htmlFor={`${ids}-total`}>
              <Input id={`${ids}-total`} inputMode="numeric" value={totalMarks} data-field="total-marks" onChange={(e) => setTotalMarks(e.target.value)} />
            </Field>
            <Field label={c.duration} htmlFor={`${ids}-duration`}>
              <Input id={`${ids}-duration`} inputMode="numeric" value={duration} data-field="duration" onChange={(e) => setDuration(e.target.value)} />
            </Field>
            <Field label={c.passMarks} htmlFor={`${ids}-pass`}>
              <Input id={`${ids}-pass`} inputMode="numeric" value={passMarks} data-field="pass-marks" onChange={(e) => setPassMarks(e.target.value)} />
            </Field>
          </div>
        </fieldset>
      </form>
    </Frame>
  );
}

// ---------------------------------------------------------------- terms

interface TermDraft {
  key: number;
  name: string;
  startsOn: string;
  endsOn: string;
}

export function TermsDialog({
  t,
  locale,
  source,
  year,
  branchId: branchFromPage,
  onClose,
  onDone,
}: {
  t: PlannerStrings;
  locale: string;
  source: PlannerSource;
  year: string;
  branchId: string | undefined;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const c = t.termsDialog;
  const ids = useId();
  const { fixed, branches } = useCampusChoice();
  const { busy, error, setError, run } = useAction(t);
  const [branchId, setBranchId] = useState(branchFromPage ?? fixed);
  const next = useRef(1);
  const [rows, setRows] = useState<TermDraft[]>([{ key: 0, name: '', startsOn: '', endsOn: '' }]);
  const patch = (key: number, change: Partial<TermDraft>) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));

  const submit = () => {
    const problem = !branchId
      ? t.problems.campus
      : rows.some((r) => r.name.trim() === '')
        ? t.problems.termName
        : rows.some((r) => r.startsOn && r.endsOn && r.endsOn < r.startsOn)
          ? t.problems.termDays
          : null;
    run(problem, async () => {
      // One at a time and in order: the API numbers terms as they arrive, and
      // a refusal stops the rest rather than leaving a gap in the sequence.
      let added = 0;
      try {
        for (const r of rows) {
          await source.addTerm({
            name: r.name.trim(),
            academicYear: year,
            branchId,
            ...(r.startsOn ? { startsOn: r.startsOn } : {}),
            ...(r.endsOn ? { endsOn: r.endsOn } : {}),
          });
          added += 1;
        }
      } catch (e) {
        // Those already added stay added: say so, and keep only the rest to retry.
        if (added > 0) {
          setRows((all) => all.slice(added));
          setError(`${c.added(added)} ${failure(t, e)}`);
          return;
        }
        throw e;
      }
      onDone(c.added(added));
    });
  };

  return (
    <Frame
      name="add-terms"
      title={c.title}
      description={c.lead}
      error={error}
      onClose={onClose}
      actions={
        <>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose} data-action="dialog-cancel">
            {t.sheet.cancel}
          </Button>
          <Button type="submit" form={`${ids}-form`} disabled={busy} data-action="dialog-save">
            {busy ? t.sheet.saving : c.save}
          </Button>
        </>
      }
    >
      <form
        id={`${ids}-form`}
        className="flex flex-col gap-4"
        data-form="add-terms"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {!fixed && !branchFromPage ? (
          <Field label={t.campus} htmlFor={`${ids}-campus`}>
            <Select
              id={`${ids}-campus`}
              label={t.problems.campus}
              value={branchId}
              onChange={setBranchId}
              options={branches.map((b) => ({ value: b.id, label: b.name }))}
              data={{ 'data-field': 'campus' }}
            />
          </Field>
        ) : null}
        {rows.map((r, i) => (
          <div key={r.key} className="grid items-end gap-3 sm:grid-cols-[1fr_9rem_9rem_auto]" data-term-row={i}>
            <Field label={c.name} htmlFor={`${ids}-n${r.key}`}>
              <Input
                id={`${ids}-n${r.key}`}
                value={r.name}
                maxLength={80}
                autoComplete="off"
                placeholder={c.namePlaceholder}
                data-field="term-name"
                onChange={(e) => patch(r.key, { name: e.target.value })}
              />
            </Field>
            <Field label={c.first} htmlFor={`${ids}-s${r.key}`}>
              <DatePicker id={`${ids}-s${r.key}`} label={c.first} value={r.startsOn} onChange={(v) => patch(r.key, { startsOn: v })} placeholder={t.newDialog.pickDay} clearLabel={t.sheet.clearDay} locale={locale} />
            </Field>
            <Field label={c.last} htmlFor={`${ids}-e${r.key}`}>
              <DatePicker id={`${ids}-e${r.key}`} label={c.last} value={r.endsOn} onChange={(v) => patch(r.key, { endsOn: v })} placeholder={t.newDialog.pickDay} clearLabel={t.sheet.clearDay} locale={locale} {...(r.startsOn ? { min: r.startsOn } : {})} />
            </Field>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={c.removeRow}
              disabled={rows.length === 1}
              data-action="remove-term-row"
              onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
        ))}
        <div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            data-action="add-term-row"
            onClick={() => setRows((all) => [...all, { key: next.current++, name: '', startsOn: '', endsOn: '' }])}
          >
            <Plus aria-hidden="true" />
            {c.addRow}
          </Button>
        </div>
      </form>
    </Frame>
  );
}

// ----------------------------------------------------------- date sheet

export function DateSheetDialog({
  t,
  locale,
  source,
  plan,
  klass,
  write,
  offline,
  onClose,
  onChanged,
}: {
  t: PlannerStrings;
  locale: string;
  source: PlannerSource;
  plan: { name: string };
  klass: ExamPlanClass;
  /** exams_grading W or better. Whether this person reaches this class is the API's to say. */
  write: boolean;
  offline: boolean;
  onClose: () => void;
  /** The sheet changed on the server: read the plans again. */
  onChanged: () => void;
}) {
  const c = t.sheet;
  const [sheet, setSheet] = useState<DateSheet | null>(null);
  const [loadFailure, setLoadFailure] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { busy, error, setError, run } = useAction(t);
  const token = useRef(0);

  const adopt = useCallback((next: DateSheet) => {
    setSheet(next);
    setDrafts(Object.fromEntries(next.rows.map((r) => [r.paperId, draftOf(r)])));
  }, []);

  const load = useCallback(() => {
    const mine = ++token.current;
    setLoadFailure(null);
    setSheet(null);
    source
      .dateSheet(klass.examId)
      .then((s) => {
        if (mine === token.current) adopt(s);
      })
      .catch((e: unknown) => {
        if (mine === token.current) setLoadFailure(e instanceof PlannerError ? e.status : 0);
      });
  }, [source, klass.examId, adopt]);
  useEffect(load, [load]);

  const mayWrite = write && !offline;
  const rows = sheet?.rows ?? [];
  const { changes, problem } = useMemo(() => changesOf(rows, drafts), [rows, drafts]);
  const dirty = changes.length > 0 || problem !== null;
  const clashes = sheet ? clashDays(sheet, drafts, dirty) : [];
  const live = rows.filter((r) => !drafts[r.paperId]?.drop);
  const publishable = rows.some((r) => r.status === 'draft' && r.source === 'marks_only');

  const patch = (id: string, change: Partial<RowDraft>) =>
    setDrafts((all) => ({ ...all, [id]: { ...(all[id] as RowDraft), ...change } }));

  const save = () => {
    const issue = problem
      ? problem.kind === 'number'
        ? c.badNumber(problem.subject)
        : c.passOverMax(problem.subject)
      : !dirty
        ? c.nothingChanged
        : null;
    run(issue, async () => {
      const next = await source.saveDateSheet(klass.examId, changes);
      adopt(next);
      setNotice(c.saved);
      onChanged();
    });
  };

  const publish = () =>
    run(null, async () => {
      const next = await source.publishDateSheet(klass.examId);
      adopt(next);
      setConfirming(false);
      setNotice(c.published);
      onChanged();
    });

  const closeButton = (
    <Button type="button" variant="ghost" disabled={busy} onClick={onClose} data-action="dialog-cancel">
      {c.close}
    </Button>
  );

  const actions = confirming ? (
    <>
      <Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirming(false)} data-action="publish-cancel">
        {c.confirmNo}
      </Button>
      <Button type="button" disabled={busy} onClick={publish} data-action="publish-confirm">
        {busy ? c.publishing : c.confirmYes}
      </Button>
    </>
  ) : (
    <>
      {closeButton}
      {mayWrite && sheet && publishable ? (
        <Button
          type="button"
          variant="secondary"
          disabled={busy || dirty}
          onClick={() => {
            setError(null);
            setConfirming(true);
          }}
          data-action="publish-sheet"
        >
          {c.publish}
        </Button>
      ) : null}
      {mayWrite && sheet ? (
        <Button type="button" disabled={busy || !dirty} onClick={save} data-action="save-sheet">
          {busy ? c.saving : c.save}
        </Button>
      ) : null}
    </>
  );

  return (
    <Frame
      name="date-sheet"
      title={c.title(klass.className, plan.name)}
      description={sheet ? c.lead(showDay(sheet.startsOn, locale), showDay(sheet.endsOn, locale)) : undefined}
      width={1040}
      error={error}
      actions={actions}
      onClose={onClose}
    >
      {loadFailure === 403 ? (
        <p className="m-0 text-body text-muted-foreground" data-state="no-permission">
          {c.noPermission}
        </p>
      ) : loadFailure !== null ? (
        <div className="flex flex-col items-start gap-3" data-state="error">
          <p className="m-0 text-body">{offline || loadFailure === 0 ? t.offline : c.loadFailed}</p>
          <Button size="sm" variant="secondary" onClick={load} data-action="retry-sheet">
            {c.retry}
          </Button>
        </div>
      ) : !sheet ? (
        <div className="flex flex-col gap-3" data-state="loading">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="grid grid-cols-[1.4fr_1fr_6rem_5rem_5rem_5rem_6rem] items-center gap-3">
              <Skeleton width="70%" height={16} />
              <Skeleton width="100%" height={36} />
              <Skeleton width="100%" height={36} />
              <Skeleton width="100%" height={36} />
              <Skeleton width="100%" height={36} />
              <Skeleton width="100%" height={36} />
              <Skeleton width="100%" height={20} />
            </div>
          ))}
        </div>
      ) : confirming ? (
        <div className="flex flex-col gap-2" data-part="publish-confirm">
          <h3 className="m-0 text-row-title font-semibold">{c.confirmTitle}</h3>
          <p className="m-0 max-w-[60ch] text-body text-muted-foreground">{c.confirmBody}</p>
        </div>
      ) : (
        <>
          <p className="m-0 min-h-[1.25rem] text-body text-muted-foreground" role="status" aria-live="polite" data-part="sheet-notice">
            {notice ?? (!write ? c.readOnly : null)}
          </p>
          {clashes.length > 0 ? (
            <p className="m-0 rounded-chip border border-border bg-muted px-3 py-2 text-body font-medium" role="alert" data-part="clash">
              {c.clash(clashes.map((d) => showDay(d, locale)).join(', '))}
            </p>
          ) : null}
          {live.length === 0 && rows.length === 0 ? (
            <p className="m-0 text-body text-muted-foreground" data-state="empty">
              {c.empty}
            </p>
          ) : (
            <SheetTable
              t={t}
              locale={locale}
              sheet={sheet}
              drafts={drafts}
              mayWrite={mayWrite}
              busy={busy}
              onPatch={patch}
            />
          )}
        </>
      )}
    </Frame>
  );
}

function SheetTable({
  t,
  locale,
  sheet,
  drafts,
  mayWrite,
  busy,
  onPatch,
}: {
  t: PlannerStrings;
  locale: string;
  sheet: DateSheet;
  drafts: Record<string, RowDraft>;
  mayWrite: boolean;
  busy: boolean;
  onPatch: (id: string, change: Partial<RowDraft>) => void;
}) {
  const c = t.sheet;
  const head = 'text-left text-meta font-semibold text-muted-foreground';
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] border-separate border-spacing-y-2" data-part="sheet-table">
        <thead>
          <tr>
            <th className={head}>{c.subject}</th>
            <th className={head}>{c.date}</th>
            <th className={head}>{c.time}</th>
            <th className={head}>{c.duration}</th>
            <th className={head}>{c.maxMarks}</th>
            <th className={head}>{c.passMarks}</th>
            <th className={head}>{c.status}</th>
            <th aria-hidden="true" />
          </tr>
        </thead>
        <tbody>
          {sheet.rows.map((row) => (
            <SheetRowView
              key={row.paperId}
              t={t}
              locale={locale}
              sheet={sheet}
              row={row}
              draft={drafts[row.paperId] ?? draftOf(row)}
              mayWrite={mayWrite}
              busy={busy}
              onPatch={(change) => onPatch(row.paperId, change)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SheetRowView({
  t,
  locale,
  sheet,
  row,
  draft,
  mayWrite,
  busy,
  onPatch,
}: {
  t: PlannerStrings;
  locale: string;
  sheet: DateSheet;
  row: DateSheetRow;
  draft: RowDraft;
  mayWrite: boolean;
  busy: boolean;
  onPatch: (change: Partial<RowDraft>) => void;
}) {
  const c = t.sheet;
  const ids = useId();
  const schedule = mayWrite && row.scheduleEditable && !draft.drop;
  const marks = mayWrite && row.marksEditable && !draft.drop;
  const status = rowStatus(row);
  const cell = 'align-middle';
  return (
    <tr data-paper={row.paperId} data-source={row.source} data-status={status} data-dropped={String(draft.drop)} className={draft.drop ? 'opacity-50' : undefined}>
      <td className={`${cell} pr-3`}>
        <span className="block text-body font-semibold">{row.subjectName}</span>
        {row.setLabel ? <span className="block text-meta text-muted-foreground">{row.setLabel}</span> : null}
        {row.optional && row.status === 'draft' ? (
          <span className="block text-meta text-muted-foreground" data-part="optional" title={c.optionalHint}>
            {draft.sitsOn ? c.optionalHeld : c.optionalNotHeld}
          </span>
        ) : null}
      </td>
      <td className={`${cell} pr-3`}>
        <DatePicker
          label={`${c.date}: ${row.subjectName}`}
          value={draft.sitsOn}
          onChange={(v) => onPatch({ sitsOn: v })}
          placeholder={c.pickDay}
          clearLabel={c.clearDay}
          min={sheet.startsOn}
          max={sheet.endsOn}
          locale={locale}
          disabled={!schedule || busy}
          className="w-40"
        />
      </td>
      <td className={`${cell} pr-3`}>
        <Input
          type="time"
          aria-label={`${c.time}: ${row.subjectName}`}
          value={draft.startsAt}
          disabled={!schedule || busy}
          data-field="starts-at"
          className="w-28"
          onChange={(e) => onPatch({ startsAt: e.target.value })}
        />
      </td>
      <td className={`${cell} pr-3`}>
        <Input
          id={`${ids}-d`}
          inputMode="numeric"
          aria-label={`${c.duration}: ${row.subjectName}`}
          value={draft.durationMinutes}
          disabled={!marks || busy}
          data-field="duration"
          className="w-20"
          onChange={(e) => onPatch({ durationMinutes: e.target.value })}
        />
      </td>
      <td className={`${cell} pr-3`}>
        <Input
          inputMode="numeric"
          aria-label={`${c.maxMarks}: ${row.subjectName}`}
          value={draft.totalMarks}
          disabled={!marks || busy}
          data-field="total-marks"
          className="w-20"
          onChange={(e) => onPatch({ totalMarks: e.target.value })}
        />
      </td>
      <td className={`${cell} pr-3`}>
        <Input
          inputMode="numeric"
          aria-label={`${c.passMarks}: ${row.subjectName}`}
          value={draft.passMarks}
          disabled={!schedule || busy}
          data-field="pass-marks"
          className="w-20"
          onChange={(e) => onPatch({ passMarks: e.target.value })}
        />
      </td>
      <td className={`${cell} pr-3`}>
        <span
          className="inline-flex whitespace-nowrap rounded-chip border border-border bg-muted px-2 py-0.5 text-meta font-medium"
          data-part="status-chip"
          data-chip={status}
        >
          {draft.drop ? c.dropped : t.statuses[status]}
        </span>
      </td>
      <td className={`${cell} text-right`}>
        <span className="flex flex-wrap justify-end gap-2">
          {row.source === 'studio' ? (
            <GoLink
              to={`/exams/studio?paper=${row.paperId}`}
              className="text-meta font-semibold text-primary underline-offset-2 hover:underline"
              data-action="open-in-studio"
            >
              {c.studioLink}
            </GoLink>
          ) : null}
          {mayWrite && removable(row) ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              aria-label={c.removeLabel(row.subjectName)}
              data-action="remove-subject"
              onClick={() => onPatch({ drop: !draft.drop })}
            >
              {c.remove}
            </Button>
          ) : null}
        </span>
      </td>
    </tr>
  );
}

