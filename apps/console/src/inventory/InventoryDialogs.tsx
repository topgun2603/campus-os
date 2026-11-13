import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, DatePicker, Input, Label, Select, Textarea } from '../ui/index.js';
import { FormDialog } from '../ui/form-dialog.js';
import { istDay } from '../ui/list-tools.js';
import { useLanguage } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { useTenant } from '../shell/tenant-context.js';
import { canIssue, freshKey, returnProblem, rupeesToPaise, wholeUnits } from './inventory.js';
import { InventoryError } from './inventory.source.js';
import type {
  HolderRef,
  InventorySource,
  IssueView,
  ItemKind,
  ItemView,
  Pupil,
  StaffPerson,
  SupplierView,
} from './inventory.source.js';

/**
 * The inventory screen's forms. Every one opens as a dialog over the page - a
 * header, a body that scrolls inside, a footer that stays put with the API's
 * refusal on the left and the actions on the right - and never as content
 * expanding under the table (owner, 2026-11-12).
 *
 * Each dialog is mounted only while it is open, so it starts fresh every time
 * and holds its own idempotency key: a double click is the same hand-over, not
 * two. The API's own sentence ("Only 3 Notebook left on this campus.") is shown
 * in the footer exactly as it says it.
 */
const SEARCH_DELAY_MS = 250;

/** What to say about a refused or failed write. The API's sentence wins; it names the mistake. */
export function writeFailure(t: Strings, error: unknown): string {
  if (error instanceof InventoryError) {
    if (error.status === 0) return t.inventory.offlineWrite;
    if (error.said) return error.said;
  }
  return t.inventory.actionFailed;
}

/** Which dialog is open, and for what. */
export type DialogState =
  | { kind: 'item'; item?: ItemView }
  | { kind: 'receive'; itemId?: string }
  | { kind: 'issue'; itemId?: string }
  | { kind: 'return'; issue: IssueView }
  | { kind: 'writeOff'; item: ItemView }
  | { kind: 'correct'; item: ItemView }
  | { kind: 'supplier'; supplier?: SupplierView };

export interface DialogProps {
  t: Strings;
  source: InventorySource;
  items: readonly ItemView[];
  suppliers: readonly SupplierView[];
  onClose: () => void;
  /** The change went through: say so, close, and read the numbers again. */
  onDone: (message: string) => void;
}

export function InventoryDialog({ dialog, ...props }: DialogProps & { dialog: DialogState | null }) {
  if (!dialog) return null;
  switch (dialog.kind) {
    case 'item':
      return <ItemDialog {...props} item={dialog.item} />;
    case 'receive':
      return <ReceiveDialog {...props} itemId={dialog.itemId} />;
    case 'issue':
      return <IssueDialog {...props} itemId={dialog.itemId} />;
    case 'return':
      return <ReturnDialog {...props} issue={dialog.issue} />;
    case 'writeOff':
      return <WriteOffDialog {...props} item={dialog.item} />;
    case 'correct':
      return <CorrectDialog {...props} item={dialog.item} />;
    case 'supplier':
      return <SupplierDialog {...props} supplier={dialog.supplier} />;
  }
}

// ----------------------------------------------------------------- frame

/**
 * The shared frame: the title, the form, and the footer. `submit` returns the
 * promise of the write, or a sentence when the form is not ready to send.
 */
export function useForm(t: Strings, onDone: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = (problem: string | null, call: () => Promise<string>) => {
    if (busy) return;
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    call()
      .then((message) => {
        if (mounted.current) onDone(message);
      })
      .catch((e: unknown) => {
        if (mounted.current) setError(writeFailure(t, e));
      })
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
  };
  return { busy, error, setError, run };
}

export function Frame({
  name,
  title,
  description,
  saveLabel,
  t,
  busy,
  error,
  onClose,
  onSubmit,
  width = 560,
  closeLabel,
  children,
}: {
  name: string;
  title: string;
  description: ReactNode;
  /** null for a dialog that only shows: no save, and Cancel reads as `closeLabel`. */
  saveLabel: string | null;
  closeLabel?: string | undefined;
  t: Strings;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: () => void;
  width?: number;
  children: ReactNode;
}) {
  const formId = useId();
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
          <span className="flex gap-2">
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose} data-action="dialog-cancel">
              {closeLabel ?? t.inventory.cancel}
            </Button>
            {saveLabel !== null ? (
              <Button type="submit" form={formId} disabled={busy} data-action="dialog-save">
                {busy ? t.inventory.saving : saveLabel}
              </Button>
            ) : null}
          </span>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-4"
        data-form={name}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {children}
      </form>
    </FormDialog>
  );
}

export function FieldRow({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string | undefined;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <span className="text-meta text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

/** The campus a new item or supplier belongs to: the shell's campus, or the school's only one, or a choice. */
export function useCampusChoice(): { fixed: string; branches: readonly { id: string; name: string }[] } {
  const { branch, branches } = useTenant();
  const fixed = branch?.id ?? (branches.length === 1 ? (branches[0]?.id ?? '') : '');
  return { fixed, branches };
}

export function CampusField({
  t,
  value,
  onChange,
  branches,
  id,
}: {
  t: Strings;
  value: string;
  onChange: (id: string) => void;
  branches: readonly { id: string; name: string }[];
  id: string;
}) {
  return (
    <FieldRow label={t.inventory.campus} htmlFor={id}>
      <Select
        id={id}
        label={t.inventory.campus}
        value={value}
        onChange={onChange}
        placeholder={t.inventory.pickCampus}
        options={branches.map((b) => ({ value: b.id, label: b.name }))}
        data={{ 'data-field': 'campus' }}
      />
    </FieldRow>
  );
}

const itemOptions = (items: readonly ItemView[]) =>
  items.map((i) => ({ value: i.id, label: `${i.name} (${i.onHand} ${i.unit})` }));

// ------------------------------------------------------------------ item

function ItemDialog({ t, source, onClose, onDone, item }: DialogProps & { item: ItemView | undefined }) {
  const c = t.inventory.itemDialog;
  const ids = useId();
  const { fixed, branches } = useCampusChoice();
  const { busy, error, run } = useForm(t, onDone);
  const [branchId, setBranchId] = useState(item?.branchId ?? fixed);
  const [name, setName] = useState(item?.name ?? '');
  const [category, setCategory] = useState(item?.category ?? '');
  const [unit, setUnit] = useState(item?.unit ?? 'piece');
  const [kind, setKind] = useState<ItemKind>(item?.kind ?? 'consumable');
  const [level, setLevel] = useState(String(item?.reorderLevel ?? 0));
  const [active, setActive] = useState(item?.active ?? true);

  const submit = () => {
    const reorderLevel = wholeUnits(level.trim() === '' ? '0' : level);
    const problem = !item && !branchId
      ? t.inventory.needs.campus
      : name.trim() === ''
        ? t.inventory.needs.name
        : Number.isNaN(reorderLevel)
          ? t.inventory.needs.level
          : null;
    run(problem, async () => {
      if (item) {
        await source.changeItem(item.id, {
          name: name.trim(),
          category: category.trim(),
          unit: unit.trim() || 'piece',
          reorderLevel,
          active,
        });
        return c.saved(name.trim());
      }
      await source.addItem({
        branchId,
        name: name.trim(),
        ...(category.trim() ? { category: category.trim() } : {}),
        unit: unit.trim() || 'piece',
        kind,
        reorderLevel,
      });
      return c.added(name.trim());
    });
  };

  return (
    <Frame
      name={item ? 'edit-item' : 'add-item'}
      title={item ? c.editTitle : c.addTitle}
      description={item ? c.editLead : c.addLead}
      saveLabel={c.save}
      t={t}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={submit}
    >
      {!item && !fixed ? <CampusField t={t} value={branchId} onChange={setBranchId} branches={branches} id={`${ids}-campus`} /> : null}
      <FieldRow label={c.name} htmlFor={`${ids}-name`}>
        <Input id={`${ids}-name`} value={name} maxLength={120} autoComplete="off" data-field="name" onChange={(e) => setName(e.target.value)} />
      </FieldRow>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldRow label={c.category} hint={c.categoryHint} htmlFor={`${ids}-category`}>
          <Input id={`${ids}-category`} value={category} maxLength={60} autoComplete="off" data-field="category" onChange={(e) => setCategory(e.target.value)} />
        </FieldRow>
        <FieldRow label={c.unit} hint={c.unitHint} htmlFor={`${ids}-unit`}>
          <Input id={`${ids}-unit`} value={unit} maxLength={30} autoComplete="off" data-field="unit" onChange={(e) => setUnit(e.target.value)} />
        </FieldRow>
      </div>
      <FieldRow label={c.kind} hint={item ? c.kindFixed : c.kindHint} htmlFor={`${ids}-kind`}>
        <Select
          id={`${ids}-kind`}
          label={c.kind}
          value={kind}
          disabled={Boolean(item)}
          onChange={(v) => setKind(v as ItemKind)}
          options={[
            { value: 'consumable', label: t.inventory.kinds.consumable },
            { value: 'returnable', label: t.inventory.kinds.returnable },
          ]}
          data={{ 'data-field': 'kind' }}
        />
      </FieldRow>
      <FieldRow label={c.reorderLevel} hint={c.reorderHint} htmlFor={`${ids}-level`}>
        <Input id={`${ids}-level`} value={level} inputMode="numeric" autoComplete="off" data-field="reorder-level" onChange={(e) => setLevel(e.target.value)} />
      </FieldRow>
      {item ? (
        <FieldRow label={t.inventory.stock.cols.status} htmlFor={`${ids}-active`}>
          <Select
            id={`${ids}-active`}
            label={t.inventory.stock.cols.status}
            value={active ? 'yes' : 'no'}
            onChange={(v) => setActive(v === 'yes')}
            options={[
              { value: 'yes', label: c.inUse },
              { value: 'no', label: t.inventory.stock.outOfUse },
            ]}
            data={{ 'data-field': 'active' }}
          />
        </FieldRow>
      ) : null}
    </Frame>
  );
}

// --------------------------------------------------------------- receive

function ReceiveDialog({ t, source, items, suppliers, onClose, onDone, itemId }: DialogProps & { itemId: string | undefined }) {
  const c = t.inventory.receiveDialog;
  const ids = useId();
  const locale = useLanguage()?.locale ?? 'en';
  const { busy, error, run } = useForm(t, onDone);
  const [key] = useState(freshKey);
  const [chosen, setChosen] = useState(itemId ?? '');
  const [qty, setQty] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [bill, setBill] = useState('');
  const [cost, setCost] = useState('');
  const [on, setOn] = useState(() => istDay(new Date().toISOString()));

  const item = items.find((i) => i.id === chosen);
  const mine = suppliers.filter((s) => s.active && item && s.branchId === item.branchId);

  const submit = () => {
    const units = wholeUnits(qty);
    const paise = rupeesToPaise(cost);
    const problem = !item
      ? t.inventory.needs.item
      : !(units >= 1)
        ? t.inventory.needs.qty
        : Number.isNaN(paise)
          ? t.inventory.needs.cost
          : null;
    run(problem, async () => {
      await source.receive({
        itemId: chosen,
        qty: units,
        ...(supplierId ? { supplierId } : {}),
        ...(bill.trim() ? { billRef: bill.trim() } : {}),
        ...(paise !== null ? { unitCostPaise: paise } : {}),
        ...(on ? { receivedOn: on } : {}),
        idempotencyKey: key,
      });
      return c.done(units, item?.name ?? '');
    });
  };

  return (
    <Frame name="receive-stock" title={c.title} description={c.lead} saveLabel={c.save} t={t} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <FieldRow label={c.item} htmlFor={`${ids}-item`}>
        <Select
          id={`${ids}-item`}
          label={c.item}
          value={chosen}
          onChange={(v) => {
            setChosen(v);
            setSupplierId('');
          }}
          options={itemOptions(items)}
          placeholder={c.item}
          data={{ 'data-field': 'item' }}
        />
      </FieldRow>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldRow label={c.qty} htmlFor={`${ids}-qty`}>
          <Input id={`${ids}-qty`} value={qty} inputMode="numeric" autoComplete="off" data-field="qty" onChange={(e) => setQty(e.target.value)} />
        </FieldRow>
        <FieldRow label={c.date} htmlFor={`${ids}-date`}>
          <DatePicker id={`${ids}-date`} label={c.date} value={on} onChange={setOn} placeholder={c.pickDate} locale={locale} />
        </FieldRow>
      </div>
      <FieldRow label={c.supplier} htmlFor={`${ids}-supplier`}>
        <Select
          id={`${ids}-supplier`}
          label={c.supplier}
          value={supplierId}
          onChange={setSupplierId}
          options={mine.map((s) => ({ value: s.id, label: s.name }))}
          placeholder={c.noSupplier}
          clearable
          data={{ 'data-field': 'supplier' }}
        />
      </FieldRow>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldRow label={c.billRef} htmlFor={`${ids}-bill`}>
          <Input id={`${ids}-bill`} value={bill} maxLength={60} autoComplete="off" data-field="bill-ref" onChange={(e) => setBill(e.target.value)} />
        </FieldRow>
        <FieldRow label={c.unitCost} hint={c.unitCostHint} htmlFor={`${ids}-cost`}>
          <Input id={`${ids}-cost`} value={cost} inputMode="decimal" autoComplete="off" data-field="unit-cost" onChange={(e) => setCost(e.target.value)} />
        </FieldRow>
      </div>
    </Frame>
  );
}

// ----------------------------------------------------------------- issue

type HolderKind = 'student' | 'staff' | 'room';

/** A pupil or a member of staff, in the one shape the picker shows. */
interface Candidate {
  id: string;
  name: string;
  ref: string;
  label: string;
}
const fromPupil = (p: Pupil): Candidate => ({ id: p.id, name: p.name, ref: p.admissionNo, label: p.label });
const fromStaff = (m: StaffPerson): Candidate => ({ id: m.id, name: m.name, ref: m.employeeNo, label: m.label });

function IssueDialog({ t, source, items, onClose, onDone, itemId }: DialogProps & { itemId: string | undefined }) {
  const c = t.inventory.issueDialog;
  const ids = useId();
  const locale = useLanguage()?.locale ?? 'en';
  const { busy, error, setError, run } = useForm(t, onDone);
  const [key] = useState(freshKey);
  const available = items.filter(canIssue);
  const [chosen, setChosen] = useState(itemId ?? '');
  const [qty, setQty] = useState('1');
  const [kind, setKind] = useState<HolderKind>('student');
  const [q, setQ] = useState('');
  const [room, setRoom] = useState('');
  const [found, setFound] = useState<Candidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [person, setPerson] = useState<Candidate | null>(null);
  const [due, setDue] = useState('');
  const [note, setNote] = useState('');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const item = items.find((i) => i.id === chosen);
  const returnable = item?.kind === 'returnable';

  const pick = (next: HolderKind) => {
    if (next === kind || busy) return;
    setKind(next);
    setQ('');
    setFound(null);
    setPerson(null);
    setError(null);
  };

  useEffect(() => {
    if (kind === 'room' || person || q.trim().length < 2) {
      setFound(null);
      return undefined;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      const search =
        kind === 'staff'
          ? source.staff(q.trim()).then((rows) => rows.map(fromStaff))
          : source.pupils(q.trim()).then((rows) => rows.map(fromPupil));
      search
        .then((rows) => {
          if (mounted.current) setFound(rows);
        })
        .catch((e: unknown) => {
          if (mounted.current) {
            setFound([]);
            setError(kind === 'staff' && e instanceof InventoryError && e.status === 403 ? c.staffDenied : writeFailure(t, e));
          }
        })
        .finally(() => {
          if (mounted.current) setSearching(false);
        });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [q, person, kind, source]);

  const submit = () => {
    const units = wholeUnits(qty);
    const holder: HolderRef | null =
      kind === 'room'
        ? room.trim()
          ? { kind: 'room', room: room.trim() }
          : null
        : person
          ? { kind, id: person.id }
          : null;
    const problem = !item
      ? t.inventory.needs.item
      : !(units >= 1)
        ? t.inventory.needs.qty
        : !holder
          ? t.inventory.needs.holder
          : returnable && !due
            ? t.inventory.needs.due
            : null;
    run(problem, async () => {
      await source.issue({
        itemId: chosen,
        qty: units,
        holder: holder as HolderRef,
        ...(returnable ? { dueOn: due } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        idempotencyKey: key,
      });
      return c.done(units, item?.name ?? '', kind === 'room' ? room.trim() : (person?.name ?? ''));
    });
  };

  const kinds: { key: HolderKind; label: string }[] = [
    { key: 'student', label: c.pupil },
    { key: 'staff', label: c.staff },
    { key: 'room', label: c.room },
  ];

  return (
    <Frame name="issue-stock" title={c.title} description={c.lead} saveLabel={c.save} t={t} busy={busy} error={error} onClose={onClose} onSubmit={submit} width={640}>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <FieldRow label={c.item} hint={item ? c.onShelf(item.onHand, item.unit) : undefined} htmlFor={`${ids}-item`}>
          <Select
            id={`${ids}-item`}
            label={c.item}
            value={chosen}
            onChange={(v) => {
              setChosen(v);
              setDue('');
            }}
            options={itemOptions(available)}
            placeholder={c.item}
            data={{ 'data-field': 'item' }}
          />
        </FieldRow>
        <FieldRow label={c.qty} htmlFor={`${ids}-qty`}>
          <Input id={`${ids}-qty`} value={qty} inputMode="numeric" autoComplete="off" data-field="qty" onChange={(e) => setQty(e.target.value)} />
        </FieldRow>
      </div>

      <div className="flex flex-col gap-1.5" data-holder-kind={kind}>
        <span className="text-body font-medium text-[var(--cos-color-text-secondary)]">{c.issueTo}</span>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={c.issueTo} data-part="holder-kind">
          {kinds.map((k) => (
            <Button
              key={k.key}
              type="button"
              size="sm"
              variant={kind === k.key ? 'default' : 'secondary'}
              aria-pressed={kind === k.key}
              data-action={`kind-${k.key}`}
              onClick={() => pick(k.key)}
            >
              {k.label}
            </Button>
          ))}
        </div>
        {kind === 'room' ? (
          <Input value={room} maxLength={80} autoComplete="off" placeholder={c.roomPlaceholder} aria-label={c.room} data-field="room" onChange={(e) => setRoom(e.target.value)} />
        ) : (
          <Input
            value={person ? person.name : q}
            placeholder={kind === 'staff' ? c.staffPlaceholder : c.pupilPlaceholder}
            aria-label={kind === 'staff' ? c.staff : c.pupil}
            autoComplete="off"
            readOnly={person !== null}
            data-field="holder"
            onChange={(e) => setQ(e.target.value)}
          />
        )}
        {person ? (
          <p className="m-0 text-meta text-muted-foreground" data-part="chosen">
            {person.ref}
            {person.label ? ` · ${person.label}` : ''}{' '}
            <button type="button" className="underline" onClick={() => setPerson(null)} data-action="change-holder">
              ×
            </button>
          </p>
        ) : kind === 'room' ? null : searching ? (
          <p className="m-0 text-meta text-muted-foreground">{c.searching}</p>
        ) : found ? (
          found.length === 0 ? (
            <p className="m-0 text-meta text-muted-foreground" data-part={kind === 'staff' ? 'no-staff' : 'no-pupils'}>
              {kind === 'staff' ? c.noStaff : c.noPupils}
            </p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-1 p-0" data-part={kind === 'staff' ? 'staff' : 'pupils'}>
              {found.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className="w-full rounded-inner border border-border bg-card px-3 py-2 text-left text-body"
                    {...(kind === 'staff' ? { 'data-staff': p.id } : { 'data-pupil': p.id })}
                    onClick={() => setPerson(p)}
                  >
                    {p.name}{' '}
                    <span className="text-meta text-muted-foreground">
                      {p.ref}
                      {p.label ? ` · ${p.label}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </div>

      {item ? (
        returnable ? (
          <FieldRow label={c.dueOn} hint={c.dueHintReturnable} htmlFor={`${ids}-due`}>
            <DatePicker id={`${ids}-due`} label={c.dueOn} value={due} onChange={setDue} placeholder={c.pickDate} min={istDay(new Date().toISOString())} locale={locale} />
          </FieldRow>
        ) : (
          <p className="m-0 text-meta text-muted-foreground" data-part="no-due">
            {c.dueHintConsumable}
          </p>
        )
      ) : null}

      <FieldRow label={c.note} htmlFor={`${ids}-note`}>
        <Input id={`${ids}-note`} value={note} maxLength={500} autoComplete="off" data-field="note" onChange={(e) => setNote(e.target.value)} />
      </FieldRow>
    </Frame>
  );
}

// ---------------------------------------------------------------- return

function ReturnDialog({ t, source, onClose, onDone, issue }: DialogProps & { issue: IssueView }) {
  const c = t.inventory.returnDialog;
  const ids = useId();
  const { busy, error, run } = useForm(t, onDone);
  const [key] = useState(freshKey);
  const [returned, setReturned] = useState(String(issue.outstandingQty));
  const [lost, setLost] = useState('0');
  const [damaged, setDamaged] = useState('0');
  const [reason, setReason] = useState('');

  const parts = { returned: wholeUnits(returned), lost: wholeUnits(lost), damaged: wholeUnits(damaged) };
  const holder = issue.holder.name;

  const submit = () => {
    const found = returnProblem(parts, issue.outstandingQty, reason);
    const problem = found === null ? null : found === 'tooMany' ? c.problems.tooMany(issue.outstandingQty) : c.problems[found];
    run(problem, async () => {
      await source.returnIssue(issue.id, {
        ...parts,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
        idempotencyKey: key,
      });
      return c.done(issue.itemName);
    });
  };

  return (
    <Frame name="return-stock" title={c.title} description={c.lead(holder, issue.itemName)} saveLabel={c.save} t={t} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <p className="m-0 text-body font-semibold" data-part="still-out">
        {c.stillOut(issue.outstandingQty)}
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <FieldRow label={c.returned} htmlFor={`${ids}-returned`}>
          <Input id={`${ids}-returned`} value={returned} inputMode="numeric" autoComplete="off" data-field="returned" onChange={(e) => setReturned(e.target.value)} />
        </FieldRow>
        <FieldRow label={c.lost} htmlFor={`${ids}-lost`}>
          <Input id={`${ids}-lost`} value={lost} inputMode="numeric" autoComplete="off" data-field="lost" onChange={(e) => setLost(e.target.value)} />
        </FieldRow>
        <FieldRow label={c.damaged} htmlFor={`${ids}-damaged`}>
          <Input id={`${ids}-damaged`} value={damaged} inputMode="numeric" autoComplete="off" data-field="damaged" onChange={(e) => setDamaged(e.target.value)} />
        </FieldRow>
      </div>
      <FieldRow label={c.reason} hint={c.reasonHint} htmlFor={`${ids}-reason`}>
        <Input id={`${ids}-reason`} value={reason} maxLength={500} autoComplete="off" data-field="reason" onChange={(e) => setReason(e.target.value)} />
      </FieldRow>
      <p className="m-0 rounded-inner border border-border bg-[var(--cos-state-loading-bg)] px-3 py-2 text-body text-muted-foreground" data-part="no-charge">
        {c.noCharge}
      </p>
    </Frame>
  );
}

// -------------------------------------------------- write off and correct

function WriteOffDialog({ t, source, onClose, onDone, item }: DialogProps & { item: ItemView }) {
  const c = t.inventory.writeOffDialog;
  const ids = useId();
  const { busy, error, run } = useForm(t, onDone);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const submit = () => {
    const units = wholeUnits(qty);
    const problem = !(units >= 1) ? t.inventory.needs.qty : reason.trim().length < 3 ? t.inventory.needs.reason : null;
    run(problem, async () => {
      await source.writeOff({ itemId: item.id, qty: units, reason: reason.trim() });
      return c.done(units, item.name);
    });
  };
  return (
    <Frame name="write-off" title={c.title} description={c.lead(item.name, item.onHand)} saveLabel={c.save} t={t} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <FieldRow label={c.qty} htmlFor={`${ids}-qty`}>
        <Input id={`${ids}-qty`} value={qty} inputMode="numeric" autoComplete="off" data-field="qty" onChange={(e) => setQty(e.target.value)} />
      </FieldRow>
      <FieldRow label={c.reason} hint={c.reasonHint} htmlFor={`${ids}-reason`}>
        <Input id={`${ids}-reason`} value={reason} maxLength={500} autoComplete="off" data-field="reason" onChange={(e) => setReason(e.target.value)} />
      </FieldRow>
    </Frame>
  );
}

function CorrectDialog({ t, source, onClose, onDone, item }: DialogProps & { item: ItemView }) {
  const c = t.inventory.correctDialog;
  const ids = useId();
  const { busy, error, run } = useForm(t, onDone);
  const [counted, setCounted] = useState(String(item.onHand));
  const [reason, setReason] = useState('');
  const submit = () => {
    const count = counted.trim() === '' ? Number.NaN : wholeUnits(counted);
    const problem = Number.isNaN(count) ? t.inventory.needs.count : reason.trim().length < 3 ? t.inventory.needs.reason : null;
    run(problem, async () => {
      await source.correct({ itemId: item.id, countedQty: count, reason: reason.trim() });
      return c.done(item.name);
    });
  };
  return (
    <Frame name="correct-count" title={c.title} description={c.lead(item.name, item.onHand)} saveLabel={c.save} t={t} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <FieldRow label={c.counted} hint={c.countedHint} htmlFor={`${ids}-counted`}>
        <Input id={`${ids}-counted`} value={counted} inputMode="numeric" autoComplete="off" data-field="counted" onChange={(e) => setCounted(e.target.value)} />
      </FieldRow>
      <FieldRow label={c.reason} hint={c.reasonHint} htmlFor={`${ids}-reason`}>
        <Input id={`${ids}-reason`} value={reason} maxLength={500} autoComplete="off" data-field="reason" onChange={(e) => setReason(e.target.value)} />
      </FieldRow>
    </Frame>
  );
}

// -------------------------------------------------------------- supplier

function SupplierDialog({ t, source, onClose, onDone, supplier }: DialogProps & { supplier: SupplierView | undefined }) {
  const c = t.inventory.supplierDialog;
  const ids = useId();
  const { fixed, branches } = useCampusChoice();
  const { busy, error, run } = useForm(t, onDone);
  const [branchId, setBranchId] = useState(supplier?.branchId ?? fixed);
  const [name, setName] = useState(supplier?.name ?? '');
  const [phone, setPhone] = useState(supplier?.phone ?? '');
  const [email, setEmail] = useState(supplier?.email ?? '');
  const [gstin, setGstin] = useState(supplier?.gstin ?? '');
  const [address, setAddress] = useState(supplier?.address ?? '');
  const [notes, setNotes] = useState(supplier?.notes ?? '');
  const [active, setActive] = useState(supplier?.active ?? true);

  const submit = () => {
    const problem = !supplier && !branchId ? t.inventory.needs.campus : name.trim() === '' ? t.inventory.needs.name : null;
    const fields = {
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      gstin: gstin.trim().toUpperCase(),
      address: address.trim(),
      notes: notes.trim(),
    };
    run(problem, async () => {
      if (supplier) {
        await source.changeSupplier(supplier.id, { ...fields, active });
        return c.saved(fields.name);
      }
      const given = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== '')) as typeof fields;
      await source.addSupplier({ branchId, ...given });
      return c.added(fields.name);
    });
  };

  return (
    <Frame name={supplier ? 'edit-supplier' : 'add-supplier'} title={supplier ? c.editTitle : c.addTitle} description={c.lead} saveLabel={c.save} t={t} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      {!supplier && !fixed ? <CampusField t={t} value={branchId} onChange={setBranchId} branches={branches} id={`${ids}-campus`} /> : null}
      <FieldRow label={c.name} htmlFor={`${ids}-name`}>
        <Input id={`${ids}-name`} value={name} maxLength={120} autoComplete="off" data-field="name" onChange={(e) => setName(e.target.value)} />
      </FieldRow>
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldRow label={c.phone} htmlFor={`${ids}-phone`}>
          <Input id={`${ids}-phone`} value={phone} maxLength={30} autoComplete="off" data-field="phone" onChange={(e) => setPhone(e.target.value)} />
        </FieldRow>
        <FieldRow label={c.email} htmlFor={`${ids}-email`}>
          <Input id={`${ids}-email`} type="email" value={email} maxLength={200} autoComplete="off" data-field="email" onChange={(e) => setEmail(e.target.value)} />
        </FieldRow>
      </div>
      <FieldRow label={c.gstin} hint={c.gstinHint} htmlFor={`${ids}-gstin`}>
        <Input id={`${ids}-gstin`} value={gstin} maxLength={15} autoComplete="off" data-field="gstin" onChange={(e) => setGstin(e.target.value)} />
      </FieldRow>
      <FieldRow label={c.address} htmlFor={`${ids}-address`}>
        <Textarea id={`${ids}-address`} value={address} maxLength={400} data-field="address" onChange={(e) => setAddress(e.target.value)} />
      </FieldRow>
      <FieldRow label={c.notes} htmlFor={`${ids}-notes`}>
        <Textarea id={`${ids}-notes`} value={notes} maxLength={1000} data-field="notes" onChange={(e) => setNotes(e.target.value)} />
      </FieldRow>
      {supplier ? (
        <FieldRow label={t.inventory.suppliers.cols.status} htmlFor={`${ids}-active`}>
          <Select
            id={`${ids}-active`}
            label={t.inventory.suppliers.cols.status}
            value={active ? 'yes' : 'no'}
            onChange={(v) => setActive(v === 'yes')}
            options={[
              { value: 'yes', label: c.inUse },
              { value: 'no', label: t.inventory.suppliers.outOfUse },
            ]}
            data={{ 'data-field': 'active' }}
          />
        </FieldRow>
      ) : null}
    </Frame>
  );
}
