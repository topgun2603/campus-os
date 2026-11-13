import { useEffect, useId, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { Button, Input, Select, Textarea } from '../ui/index.js';
import type { Strings } from '../i18n/strings.js';
import { paise } from '../library/library.js';
import { CampusField, FieldRow, Frame, useCampusChoice, useForm } from './InventoryDialogs.js';
import { draftTotalPaise, draftsOf, knownTerms, linesInput, moveRow } from './kits.js';
import type { LineDraft, LineProblem } from './kits.js';
import type { ItemView } from './inventory.source.js';
import type { KitClass, KitKind, KitSource, KitStructure, KitView } from './kits.source.js';

/**
 * The Kits tab's forms (S4-WEB-80), each a dialog over the page with the API's
 * refusal in its footer - the frame the rest of the inventory screen uses.
 */
export type KitDialogState =
  | { kind: 'new' }
  | { kind: 'edit'; kit: KitView }
  | { kind: 'lines'; kit: KitView }
  | { kind: 'copy'; kit: KitView };

export interface KitDialogProps {
  t: Strings;
  source: KitSource;
  items: readonly ItemView[];
  kits: readonly KitView[];
  year: string;
  years: readonly string[];
  structure: KitStructure | null;
  structureDenied: boolean;
  branchId: string | undefined;
  onClose: () => void;
  /** Said, closed (or the next dialog opened), and the kits read again. */
  onDone: (message: string, next?: KitDialogState) => void;
}

export function KitDialog({ dialog, ...props }: KitDialogProps & { dialog: KitDialogState | null }) {
  if (!dialog) return null;
  switch (dialog.kind) {
    case 'new':
      return <NewKitDialog {...props} />;
    case 'edit':
      return <EditKitDialog {...props} kit={dialog.kit} />;
    case 'lines':
      return <LinesDialog {...props} kit={dialog.kit} />;
    case 'copy':
      return <CopyKitDialog {...props} kit={dialog.kit} />;
  }
}

function lineProblem(t: Strings, p: LineProblem): string {
  return t.kits.problems[p.kind](p.row);
}

// ------------------------------------------------------------------- new

function NewKitDialog({ t, source, kits, year, structure, structureDenied, onClose, onDone }: KitDialogProps) {
  const c = t.kits.newDialog;
  const ids = useId();
  const { fixed, branches } = useCampusChoice();
  const { busy, error, run } = useForm(t, (m) => m);
  const [branchId, setBranchId] = useState(fixed);
  const [forKind, setForKind] = useState<KitKind>(structureDenied ? 'staff' : 'class');
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [designation, setDesignation] = useState('');
  const [designations, setDesignations] = useState<string[]>([]);
  const [termId, setTermId] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    let live = true;
    // The school's designations are a convenience: without the staff register the field is typed.
    source
      .designations()
      .then((d) => {
        if (live) setDesignations(d);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [source]);

  const classes: KitClass[] = (structure?.classes ?? []).filter((k) => !branchId || k.branchId === branchId);
  const klass = classes.find((k) => k.id === classId);
  const terms = knownTerms(kits, branchId, year);

  const submit = () => {
    const problem = !branchId
      ? t.kits.problems.campus
      : forKind === 'class' && !classId
        ? t.kits.problems.klass
        : forKind === 'staff' && designation.trim() === ''
          ? t.kits.problems.designation
          : name.trim() === ''
            ? t.kits.problems.name
            : null;
    run(problem, async () => {
      const kit = await source.create({
        branchId,
        name: name.trim(),
        academicYear: year,
        forKind,
        ...(forKind === 'class' ? { classId, ...(sectionId ? { sectionId } : {}) } : { designation: designation.trim() }),
        ...(termId ? { termId } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      onDone(c.added(kit.name), { kind: 'lines', kit });
      return '';
    });
  };

  const kinds: { key: KitKind; label: string; disabled: boolean }[] = [
    { key: 'class', label: c.forClass, disabled: structureDenied },
    { key: 'staff', label: c.forStaff, disabled: false },
  ];

  return (
    <Frame name="new-kit" title={c.title} description={c.lead} saveLabel={c.save} t={t} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      {!fixed ? (
        <CampusField
          t={t}
          value={branchId}
          onChange={(v) => {
            setBranchId(v);
            setClassId('');
            setSectionId('');
            setTermId('');
          }}
          branches={branches}
          id={`${ids}-campus`}
        />
      ) : null}
      <div className="flex flex-col gap-1.5">
        <span className="text-body font-medium text-[var(--cos-color-text-secondary)]">{c.forLabel}</span>
        <div className="flex flex-wrap gap-2" role="group" aria-label={c.forLabel} data-part="kit-for">
          {kinds.map((k) => (
            <Button
              key={k.key}
              type="button"
              size="sm"
              variant={forKind === k.key ? 'default' : 'secondary'}
              aria-pressed={forKind === k.key}
              disabled={k.disabled || busy}
              data-action={`for-${k.key}`}
              onClick={() => setForKind(k.key)}
            >
              {k.label}
            </Button>
          ))}
        </div>
        {structureDenied ? <span className="text-meta text-muted-foreground">{t.kits.structureDenied}</span> : null}
      </div>
      {forKind === 'class' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldRow label={c.klass} hint={structure && classes.length === 0 ? c.noClasses(year) : undefined} htmlFor={`${ids}-class`}>
            <Select
              id={`${ids}-class`}
              label={c.klass}
              value={classId}
              onChange={(v) => {
                setClassId(v);
                setSectionId('');
              }}
              options={classes.map((k) => ({ value: k.id, label: k.name }))}
              placeholder={c.pickClass}
              data={{ 'data-field': 'class' }}
            />
          </FieldRow>
          <FieldRow label={c.section} htmlFor={`${ids}-section`}>
            <Select
              id={`${ids}-section`}
              label={c.section}
              value={sectionId}
              onChange={setSectionId}
              options={(klass?.sections ?? []).map((s) => ({ value: s.id, label: s.name }))}
              placeholder={c.wholeClassOption}
              clearable
              disabled={!klass}
              data={{ 'data-field': 'section' }}
            />
          </FieldRow>
        </div>
      ) : (
        <FieldRow label={c.designation} hint={c.designationHint} htmlFor={`${ids}-designation`}>
          <Input
            id={`${ids}-designation`}
            value={designation}
            maxLength={80}
            autoComplete="off"
            list={`${ids}-designations`}
            data-field="designation"
            onChange={(e) => setDesignation(e.target.value)}
          />
          <datalist id={`${ids}-designations`}>
            {designations.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </FieldRow>
      )}
      <TermField t={t} id={`${ids}-term`} value={termId} onChange={setTermId} terms={terms} />
      <FieldRow label={c.name} htmlFor={`${ids}-name`}>
        <Input id={`${ids}-name`} value={name} maxLength={120} autoComplete="off" placeholder={c.namePlaceholder} data-field="name" onChange={(e) => setName(e.target.value)} />
      </FieldRow>
      <FieldRow label={c.note} htmlFor={`${ids}-note`}>
        <Textarea id={`${ids}-note`} value={note} maxLength={500} data-field="note" onChange={(e) => setNote(e.target.value)} />
      </FieldRow>
    </Frame>
  );
}

function TermField({
  t,
  id,
  value,
  onChange,
  terms,
}: {
  t: Strings;
  id: string;
  value: string;
  onChange: (v: string) => void;
  terms: readonly { id: string; name: string }[];
}) {
  const c = t.kits.newDialog;
  return (
    <FieldRow label={c.term} hint={c.termHint} htmlFor={id}>
      <Select
        id={id}
        label={c.term}
        value={value}
        onChange={onChange}
        options={terms.map((x) => ({ value: x.id, label: x.name }))}
        placeholder={t.kits.wholeYear}
        clearable
        disabled={terms.length === 0}
        data={{ 'data-field': 'term' }}
      />
    </FieldRow>
  );
}

// ------------------------------------------------------------------ edit

function EditKitDialog({ t, source, kits, onClose, onDone, kit }: KitDialogProps & { kit: KitView }) {
  const c = t.kits.editDialog;
  const ids = useId();
  const { busy, error, run } = useForm(t, (m) => m);
  const [name, setName] = useState(kit.name);
  const [termId, setTermId] = useState(kit.termId ?? '');
  const [note, setNote] = useState(kit.note ?? '');
  const [active, setActive] = useState(kit.active);
  const terms = knownTerms(kits, kit.branchId, kit.academicYear);

  const submit = () => {
    const problem = name.trim() === '' ? t.kits.problems.name : null;
    run(problem, async () => {
      const patch = {
        ...(name.trim() !== kit.name ? { name: name.trim() } : {}),
        ...((termId || null) !== kit.termId ? { termId: termId || null } : {}),
        ...((note.trim() || null) !== kit.note ? { note: note.trim() || null } : {}),
        ...(active !== kit.active ? { active } : {}),
      };
      const saved = await source.update(kit.id, patch);
      onDone(c.saved(saved.name));
      return '';
    });
  };

  return (
    <Frame name="edit-kit" title={c.title} description={c.lead(kit.name)} saveLabel={t.inventory.itemDialog.save} t={t} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <FieldRow label={t.kits.newDialog.name} htmlFor={`${ids}-name`}>
        <Input id={`${ids}-name`} value={name} maxLength={120} autoComplete="off" data-field="name" onChange={(e) => setName(e.target.value)} />
      </FieldRow>
      <TermField t={t} id={`${ids}-term`} value={termId} onChange={setTermId} terms={terms} />
      <FieldRow label={t.kits.newDialog.note} htmlFor={`${ids}-note`}>
        <Textarea id={`${ids}-note`} value={note} maxLength={500} data-field="note" onChange={(e) => setNote(e.target.value)} />
      </FieldRow>
      <FieldRow label={c.status} htmlFor={`${ids}-active`}>
        <Select
          id={`${ids}-active`}
          label={c.status}
          value={active ? 'yes' : 'no'}
          onChange={(v) => setActive(v === 'yes')}
          options={[
            { value: 'yes', label: t.kits.active },
            { value: 'no', label: t.kits.off },
          ]}
          data={{ 'data-field': 'active' }}
        />
      </FieldRow>
    </Frame>
  );
}

// ----------------------------------------------------------------- lines

let lineSeq = 0;
const blankLine = (): LineDraft => ({ key: `new-${++lineSeq}`, itemId: '', qty: '1', charged: false, price: '' });

function LinesDialog({ t, source, items, onClose, onDone, kit }: KitDialogProps & { kit: KitView }) {
  const c = t.kits.linesDialog;
  const ids = useId();
  const { busy, error, run } = useForm(t, (m) => m);
  const [rows, setRows] = useState<LineDraft[]>(() => (kit.lines.length > 0 ? draftsOf(kit.lines) : [blankLine()]));
  const onList = useMemo(() => new Set(kit.lines.map((l) => l.itemId)), [kit]);
  // Stock items of the kit's own campus: the API refuses any other. An item out of use stays if it is already on the kit.
  const choices = items.filter((i) => i.branchId === kit.branchId && (i.active || onList.has(i.id)));
  const total = draftTotalPaise(rows);

  const set = (index: number, patch: Partial<LineDraft>) =>
    setRows((r) => r.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const submit = () => {
    const result = linesInput(rows);
    run('problem' in result ? lineProblem(t, result.problem) : null, async () => {
      if ('problem' in result) return '';
      const saved = await source.setLines(kit.id, result.lines);
      onDone(c.saved(saved.name));
      return '';
    });
  };

  return (
    <Frame name="kit-lines" title={c.title(kit.name)} description={c.lead} saveLabel={c.save} t={t} busy={busy} error={error} onClose={onClose} onSubmit={submit} width={820}>
      {choices.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="no-stock-items">
          {c.noItems}
        </p>
      ) : null}
      <ol className="m-0 flex list-none flex-col gap-3 p-0" data-part="line-rows">
        {rows.map((row, i) => (
          <li
            key={row.key}
            className="grid items-end gap-2 rounded-inner border border-border p-3 sm:grid-cols-[minmax(0,2fr)_5rem_8rem_7rem_auto]"
            data-line-row={i + 1}
          >
            <FieldRow label={c.item} htmlFor={`${ids}-item-${row.key}`}>
              <Select
                id={`${ids}-item-${row.key}`}
                label={c.item}
                value={row.itemId}
                onChange={(v) => set(i, { itemId: v })}
                options={choices.map((x) => ({ value: x.id, label: `${x.name} (${x.unit})` }))}
                placeholder={c.pickItem}
                data={{ 'data-field': 'line-item' }}
              />
            </FieldRow>
            <FieldRow label={c.qty} htmlFor={`${ids}-qty-${row.key}`}>
              <Input id={`${ids}-qty-${row.key}`} value={row.qty} inputMode="numeric" autoComplete="off" data-field="line-qty" onChange={(e) => set(i, { qty: e.target.value })} />
            </FieldRow>
            <FieldRow label={c.charge} htmlFor={`${ids}-charge-${row.key}`}>
              <Select
                id={`${ids}-charge-${row.key}`}
                label={c.charge}
                value={row.charged ? 'charged' : 'free'}
                onChange={(v) => set(i, { charged: v === 'charged', ...(v === 'free' ? { price: '' } : {}) })}
                options={[
                  { value: 'free', label: c.free },
                  { value: 'charged', label: c.charged },
                ]}
                data={{ 'data-field': 'line-charge' }}
              />
            </FieldRow>
            <FieldRow label={c.price} htmlFor={`${ids}-price-${row.key}`}>
              <Input
                id={`${ids}-price-${row.key}`}
                value={row.price}
                inputMode="decimal"
                autoComplete="off"
                disabled={!row.charged}
                data-field="line-price"
                onChange={(e) => set(i, { price: e.target.value })}
              />
            </FieldRow>
            <div className="flex gap-1 pb-0.5">
              <Button type="button" size="icon" variant="ghost" aria-label={c.up} disabled={i === 0} data-action="line-up" onClick={() => setRows((r) => moveRow(r, i, -1))}>
                <ArrowUp className="size-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={c.down}
                disabled={i === rows.length - 1}
                data-action="line-down"
                onClick={() => setRows((r) => moveRow(r, i, 1))}
              >
                <ArrowDown className="size-4" aria-hidden="true" />
              </Button>
              <Button type="button" size="icon" variant="ghost" aria-label={c.remove} data-action="line-remove" onClick={() => setRows((r) => r.filter((_, j) => j !== i))}>
                <X className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={() => setRows((r) => [...r, blankLine()])} data-action="line-add">
          {c.addLine}
        </Button>
        <span className="text-body font-semibold tabular-nums" data-part="lines-total">
          {total !== null ? c.total(paise(total)) : ''}
        </span>
      </div>
    </Frame>
  );
}

// ------------------------------------------------------------------ copy

function CopyKitDialog({ t, source, year, years, onClose, onDone, kit }: KitDialogProps & { kit: KitView }) {
  const c = t.kits.copyDialog;
  const ids = useId();
  const { busy, error, run } = useForm(t, (m) => m);
  const [toYear, setToYear] = useState(() => years.find((y) => y > kit.academicYear) ?? year);
  const [classId, setClassId] = useState('');
  const [name, setName] = useState('');
  const [classes, setClasses] = useState<KitClass[]>([]);

  useEffect(() => {
    if (kit.forKind !== 'class') return undefined;
    let live = true;
    setClassId('');
    source
      .structure(toYear, kit.branchId)
      .then((s) => {
        if (live) setClasses(s.classes.filter((k) => k.branchId === kit.branchId));
      })
      .catch(() => {
        if (live) setClasses([]);
      });
    return () => {
      live = false;
    };
  }, [source, toYear, kit]);

  const submit = () => {
    run(toYear ? null : t.kits.problems.year, async () => {
      const copy = await source.copy(kit.id, {
        academicYear: toYear,
        ...(classId ? { classId } : {}),
        ...(name.trim() ? { name: name.trim() } : {}),
      });
      onDone(c.copied(copy.name, copy.academicYear));
      return '';
    });
  };

  return (
    <Frame name="copy-kit" title={c.title(kit.name)} description={c.lead} saveLabel={c.save} t={t} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldRow label={c.toYear} htmlFor={`${ids}-year`}>
          <Select
            id={`${ids}-year`}
            label={c.toYear}
            value={toYear}
            onChange={setToYear}
            options={years.map((y) => ({ value: y, label: y }))}
            data={{ 'data-field': 'copy-year' }}
          />
        </FieldRow>
        {kit.forKind === 'class' ? (
          <FieldRow label={c.toClass} htmlFor={`${ids}-class`}>
            <Select
              id={`${ids}-class`}
              label={c.toClass}
              value={classId}
              onChange={setClassId}
              options={classes.map((k) => ({ value: k.id, label: k.name }))}
              placeholder={c.sameName}
              clearable
              data={{ 'data-field': 'copy-class' }}
            />
          </FieldRow>
        ) : null}
      </div>
      <FieldRow label={c.newName} hint={c.newNameHint} htmlFor={`${ids}-name`}>
        <Input id={`${ids}-name`} value={name} maxLength={120} autoComplete="off" placeholder={kit.name} data-field="copy-name" onChange={(e) => setName(e.target.value)} />
      </FieldRow>
    </Frame>
  );
}
