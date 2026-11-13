import { useEffect, useId, useState } from 'react';
import { Badge, Button, Checkbox, DatePicker, Input, Select } from '../ui/index.js';
import { istDay } from '../ui/list-tools.js';
import { useLanguage } from '../i18n/context.js';
import type { Strings } from '../i18n/strings.js';
import { FieldRow, Frame, useForm, writeFailure } from './InventoryDialogs.js';
import { freshKey } from './inventory.js';
import { handInput, handLines } from './handout.js';
import type { HandLine } from './handout.js';
import { InventoryError } from './inventory.source.js';
import type {
  BulkHandoutResult,
  Collector,
  HandoutResult,
  HandoutView,
  KitGuardian,
  KitSection,
  KitSheet,
  KitSource,
  SheetLine,
  SheetRow,
} from './kits.source.js';

/**
 * The hand-out forms (S4-WEB-81): to one person, one item to a section, and
 * what a person has received with undo. Each is a dialog with the API's
 * refusal in its footer. Every opening of a hand-over holds a fresh
 * idempotency key, so a double click or a retry is the same hand-over and
 * moves no stock twice.
 */
export type HandoutDialogState =
  | { kind: 'hand'; row: SheetRow }
  | { kind: 'bulk'; line: SheetLine; section: KitSection }
  | { kind: 'received'; row: SheetRow };

export interface HandoutDialogProps {
  t: Strings;
  source: KitSource;
  kitId: string;
  sheet: KitSheet | null;
  /** May hand over and undo: the grant allows it and the device is online. */
  write: boolean;
  onClose: () => void;
  /** Said, closed, and the sheet read again. */
  onDone: (message: string) => void;
}

export function HandoutDialog({ dialog, ...props }: HandoutDialogProps & { dialog: HandoutDialogState | null }) {
  if (!dialog || !props.sheet) return null;
  switch (dialog.kind) {
    case 'hand':
      return <HandOverDialog {...props} sheet={props.sheet} row={dialog.row} />;
    case 'bulk':
      return <BulkDialog {...props} line={dialog.line} section={dialog.section} />;
    case 'received':
      return <ReceivedDialog {...props} row={dialog.row} />;
  }
}

const today = () => istDay(new Date().toISOString());

/** What the hand-over did, in one sentence. */
export function handResultMessage(t: Strings, r: HandoutResult): string {
  const c = t.handout.handDialog;
  if (r.status === 'already_had') return c.alreadyHad(r.holder.name);
  if (r.status === 'short' || r.short.length > 0) return c.doneShort(r.holder.name, r.short.map((s) => s.itemName).join(', '));
  return c.done(r.handouts.reduce((n, h) => n + h.qty, 0), r.holder.name);
}

function CollectorPicker({
  t,
  value,
  options,
  onChange,
}: {
  t: Strings;
  value: string;
  options: readonly { key: string; label: string; disabled?: boolean }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={t.handout.handDialog.collectedBy} data-part="collector">
      {options.map((o) => (
        <Button
          key={o.key}
          type="button"
          size="sm"
          variant={value === o.key ? 'default' : 'secondary'}
          aria-pressed={value === o.key}
          disabled={o.disabled}
          data-action={`collector-${o.key}`}
          onClick={() => onChange(o.key)}
        >
          {o.label}
        </Button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------- hand over

function HandOverDialog({ t, source, kitId, sheet, row, onClose, onDone }: HandoutDialogProps & { sheet: KitSheet; row: SheetRow }) {
  const c = t.handout.handDialog;
  const ids = useId();
  const locale = useLanguage()?.locale ?? 'en';
  const { busy, error, run } = useForm(t, onDone);
  const [key] = useState(freshKey);
  const holderKind = row.holder.kind === 'staff' ? 'staff' : 'student';
  const [lines, setLines] = useState<HandLine[]>(() => handLines(sheet.lines, row));
  const [collector, setCollector] = useState<Collector>('self');
  const [guardians, setGuardians] = useState<KitGuardian[] | null>(null);
  const [guardiansDenied, setGuardiansDenied] = useState(false);
  const [guardianId, setGuardianId] = useState('');
  const [name, setName] = useState('');
  const [on, setOn] = useState(today);
  const [partial, setPartial] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (holderKind !== 'student' || !row.holder.id) return undefined;
    let live = true;
    source
      .guardians(row.holder.id)
      .then((g) => {
        if (live) setGuardians(g);
      })
      .catch((e: unknown) => {
        if (!live) return;
        setGuardians([]);
        setGuardiansDenied(e instanceof InventoryError && e.status === 403);
      });
    return () => {
      live = false;
    };
  }, [source, row, holderKind]);

  const set = (i: number, patch: Partial<HandLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const submit = () => {
    const input = handInput(lines);
    const problem =
      'problem' in input
        ? input.problem.kind === 'lines'
          ? t.handout.problems.lines
          : t.handout.problems.qty(input.problem.item, input.problem.max)
        : collector === 'guardian' && !guardianId
          ? t.handout.problems.guardian
          : collector === 'other' && name.trim() === ''
            ? t.handout.problems.name
            : on && on > today()
              ? t.handout.problems.date
              : null;
    run(problem, async () => {
      if ('problem' in input) return '';
      const result = await source.handOut(kitId, {
        holder: { kind: holderKind, id: row.holder.id as string },
        lines: input.lines,
        collectedBy: collector,
        ...(collector === 'guardian' ? { guardianId } : {}),
        ...(collector === 'other' ? { collectedByName: name.trim() } : {}),
        ...(on ? { handedOn: on } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(partial ? { partial: true } : {}),
        idempotencyKey: key,
      });
      return handResultMessage(t, result);
    });
  };

  const collectors = [
    { key: 'self', label: t.handout.collectors.self },
    ...(holderKind === 'student'
      ? [{ key: 'guardian', label: t.handout.collectors.guardian, disabled: guardians !== null && guardians.length === 0 }]
      : []),
    { key: 'other', label: t.handout.collectors.other },
  ];

  return (
    <Frame name="hand-over" title={c.title(row.holder.name)} description={c.lead} saveLabel={c.save} t={t} busy={busy} error={error} onClose={onClose} onSubmit={submit} width={640}>
      <ul className="m-0 flex list-none flex-col gap-2 p-0" data-part="hand-lines">
        {lines.map((l, i) => {
          const cell = row.cells.find((x) => x.kitLineId === l.kitLineId);
          return (
            <li key={l.kitLineId} className="grid grid-cols-[auto_minmax(0,1fr)_6rem] items-center gap-3" data-hand-line={l.kitLineId}>
              <Checkbox
                id={`${ids}-tick-${i}`}
                checked={l.ticked}
                disabled={l.pending === 0}
                onCheckedChange={(v) => set(i, { ticked: v === true })}
                aria-label={l.itemName}
                data-field="hand-tick"
              />
              <label htmlFor={`${ids}-tick-${i}`} className="min-w-0">
                <span className="block font-medium">{l.itemName}</span>
                <span className="text-meta text-muted-foreground">
                  {l.pending === 0 ? c.hasAll : c.has(cell?.handedQty ?? 0, cell?.entitledQty ?? 0)}
                </span>
              </label>
              <Input
                value={l.qty}
                inputMode="numeric"
                autoComplete="off"
                aria-label={`${c.qty}: ${l.itemName}`}
                disabled={!l.ticked || l.pending === 0}
                data-field="hand-qty"
                onChange={(e) => set(i, { qty: e.target.value })}
              />
            </li>
          );
        })}
      </ul>

      <div className="flex flex-col gap-1.5">
        <span className="text-body font-medium text-[var(--cos-color-text-secondary)]">{c.collectedBy}</span>
        <CollectorPicker t={t} value={collector} options={collectors} onChange={(v) => setCollector(v as Collector)} />
        {holderKind === 'student' && guardians !== null && guardians.length === 0 ? (
          <span className="text-meta text-muted-foreground" data-part="no-guardians">
            {guardiansDenied ? c.guardiansDenied : c.noGuardians}
          </span>
        ) : null}
      </div>
      {collector === 'guardian' ? (
        <FieldRow label={c.guardian} htmlFor={`${ids}-guardian`}>
          <Select
            id={`${ids}-guardian`}
            label={c.guardian}
            value={guardianId}
            onChange={setGuardianId}
            options={(guardians ?? []).map((g) => ({ value: g.userId, label: `${g.name} (${g.relationship})` }))}
            placeholder={c.pickGuardian}
            data={{ 'data-field': 'guardian' }}
          />
        </FieldRow>
      ) : collector === 'other' ? (
        <FieldRow label={c.otherName} htmlFor={`${ids}-name`}>
          <Input id={`${ids}-name`} value={name} maxLength={120} autoComplete="off" placeholder={c.otherPlaceholder} data-field="collector-name" onChange={(e) => setName(e.target.value)} />
        </FieldRow>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <FieldRow label={c.date} htmlFor={`${ids}-date`}>
          <DatePicker id={`${ids}-date`} label={c.date} value={on} onChange={setOn} placeholder={c.pickDate} locale={locale} />
        </FieldRow>
        <FieldRow label={c.note} htmlFor={`${ids}-note`}>
          <Input id={`${ids}-note`} value={note} maxLength={500} autoComplete="off" data-field="note" onChange={(e) => setNote(e.target.value)} />
        </FieldRow>
      </div>
      <PartialBox t={t} id={`${ids}-partial`} checked={partial} onChange={setPartial} />
    </Frame>
  );
}

function PartialBox({ t, id, checked, onChange }: { t: Strings; id: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start gap-3">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} data-field="partial" />
      <label htmlFor={id} className="flex flex-col">
        <span className="font-medium">{t.handout.handDialog.partial}</span>
        <span className="text-meta text-muted-foreground">{t.handout.handDialog.partialHint}</span>
      </label>
    </div>
  );
}

// ------------------------------------------------------------------ bulk

function BulkDialog({ t, source, kitId, sheet, line, section, onClose, onDone }: HandoutDialogProps & { line: SheetLine; section: KitSection }) {
  const c = t.handout.bulkDialog;
  const ids = useId();
  const locale = useLanguage()?.locale ?? 'en';
  const [key] = useState(freshKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [collector, setCollector] = useState<'self' | 'other'>('self');
  const [name, setName] = useState('');
  const [on, setOn] = useState(today);
  const [partial, setPartial] = useState(false);
  const [result, setResult] = useState<BulkHandoutResult | null>(null);

  const submit = () => {
    if (busy || result) return;
    const problem = collector === 'other' && name.trim() === '' ? t.handout.problems.name : on && on > today() ? t.handout.problems.date : null;
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    source
      .handOutBulk(kitId, {
        sectionId: section.id,
        lines: [{ kitLineId: line.kitLineId }],
        collectedBy: collector,
        ...(collector === 'other' ? { collectedByName: name.trim() } : {}),
        ...(on ? { handedOn: on } : {}),
        ...(partial ? { partial: true } : {}),
        idempotencyKey: key,
      })
      .then(setResult)
      .catch((e: unknown) => setError(writeFailure(t, e)))
      .finally(() => setBusy(false));
  };

  // Once it has run, the dialog shows what happened to each pupil; closing it reads the sheet again.
  const close = result ? () => onDone(c.summary(result.doneCount, result.shortCount, result.alreadyHadCount)) : onClose;
  const names = new Map((sheet?.rows ?? []).map((r) => [r.holder.id, r.holder.name]));

  return (
    <Frame
      name="hand-to-all"
      title={c.title(line.itemName)}
      description={c.lead(section.name)}
      saveLabel={result ? null : c.save}
      closeLabel={result ? t.handout.close : undefined}
      t={t}
      busy={busy}
      error={error}
      onClose={close}
      onSubmit={submit}
    >
      {result ? (
        <div className="flex flex-col gap-3" data-part="bulk-result">
          <p className="m-0 text-body font-semibold" data-part="bulk-summary">
            {c.summary(result.doneCount, result.shortCount, result.alreadyHadCount)}
          </p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label={c.resultLabel}>
            {result.results.map((r, i) => (
              <li key={r.holder.id ?? i} className="flex items-center justify-between gap-2" data-bulk-person={r.holder.id ?? ''} data-status={r.status}>
                <span>{names.get(r.holder.id) ?? r.holder.name}</span>
                <Badge tone={r.status === 'done' ? 'paid' : r.status === 'short' ? 'highRisk' : 'skipped'}>{c.statuses[r.status]}</Badge>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <span className="text-body font-medium text-[var(--cos-color-text-secondary)]">{c.collectedBy}</span>
            <CollectorPicker
              t={t}
              value={collector}
              options={[
                { key: 'self', label: c.pupils },
                { key: 'other', label: c.named },
              ]}
              onChange={(v) => setCollector(v as 'self' | 'other')}
            />
          </div>
          {collector === 'other' ? (
            <FieldRow label={t.handout.handDialog.otherName} htmlFor={`${ids}-name`}>
              <Input id={`${ids}-name`} value={name} maxLength={120} autoComplete="off" placeholder={c.namedPlaceholder} data-field="collector-name" onChange={(e) => setName(e.target.value)} />
            </FieldRow>
          ) : null}
          <FieldRow label={t.handout.handDialog.date} htmlFor={`${ids}-date`}>
            <DatePicker id={`${ids}-date`} label={t.handout.handDialog.date} value={on} onChange={setOn} placeholder={t.handout.handDialog.pickDate} locale={locale} />
          </FieldRow>
          <PartialBox t={t} id={`${ids}-partial`} checked={partial} onChange={setPartial} />
        </>
      )}
    </Frame>
  );
}

// -------------------------------------------------------------- received

function ReceivedDialog({ t, source, row, write, onClose, onDone }: HandoutDialogProps & { row: SheetRow }) {
  const c = t.handout.receivedDialog;
  const ids = useId();
  const locale = useLanguage()?.locale ?? 'en';
  const [list, setList] = useState<HandoutView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [undoing, setUndoing] = useState<HandoutView | null>(null);
  const [reason, setReason] = useState('');
  const { busy, error, run } = useForm(t, onDone);
  const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

  useEffect(() => {
    let live = true;
    const kind = row.holder.kind === 'staff' ? 'staff' : 'student';
    source
      .handouts({ kind, id: row.holder.id as string })
      .then((l) => {
        if (live) setList(l);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [source, row]);

  if (undoing) {
    const submit = () =>
      run(reason.trim() === '' ? t.handout.problems.reason : null, async () => {
        await source.undo(undoing.id, reason.trim());
        return c.undoneDone(undoing.itemName);
      });
    return (
      <Frame name="undo-handout" title={c.undoTitle(undoing.itemName)} description={c.undoLead(undoing.itemName, row.holder.name)} saveLabel={c.undoSave} t={t} busy={busy} error={error} onClose={() => setUndoing(null)} onSubmit={submit}>
        <FieldRow label={c.reason} hint={c.reasonHint} htmlFor={`${ids}-reason`}>
          <Input id={`${ids}-reason`} value={reason} maxLength={500} autoComplete="off" data-field="reason" onChange={(e) => setReason(e.target.value)} />
        </FieldRow>
      </Frame>
    );
  }

  return (
    <Frame name="received" title={c.title(row.holder.name)} description={c.lead} saveLabel={null} closeLabel={t.handout.close} t={t} busy={false} error={null} onClose={onClose} onSubmit={onClose}>
      {failed ? (
        <p role="alert" className="m-0 text-body text-destructive" data-part="received-failed">
          {c.failed}
        </p>
      ) : !list ? (
        <p className="m-0 text-body text-muted-foreground" data-part="received-loading">
          …
        </p>
      ) : list.length === 0 ? (
        <p className="m-0 text-body text-muted-foreground" data-part="received-none">
          {c.none}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" data-part="received-list">
          {list.map((h) => (
            <li key={h.id} className="flex items-start justify-between gap-3 rounded-inner border border-border p-3" data-handout={h.id} data-state={h.state}>
              <div className="min-w-0">
                <span className={h.state === 'undone' ? 'block font-medium line-through' : 'block font-medium'}>{c.item(h.itemName, h.qty, h.unit)}</span>
                <span className="text-meta text-muted-foreground">
                  {[
                    h.kitName,
                    c.on(day(h.handedOn)),
                    c.by(h.collectedBy === 'self' ? t.handout.collectors.self : [h.collectedByName, h.collectedRelationship ? `(${h.collectedRelationship})` : null].filter(Boolean).join(' ')),
                    h.dueOn ? c.dueBack(day(h.dueOn)) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {h.state === 'undone' ? <span className="block text-meta text-muted-foreground">{c.undone(h.undoReason ?? '')}</span> : null}
              </div>
              {write && h.state === 'handed' ? (
                <Button type="button" size="xs" variant="ghost" onClick={() => setUndoing(h)} data-action="undo-handout">
                  {c.undo}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Frame>
  );
}
