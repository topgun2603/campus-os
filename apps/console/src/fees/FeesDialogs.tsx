import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
  Textarea,
} from '../ui/index.js';
import { useStrings } from '../i18n/context.js';
import { rupees } from '../money.js';
import type {
  ConcessionScheme,
  FeeHead,
  FeeStructure,
  NewScheme,
  NewStructure,
  PriceableClass,
} from './fees.source.js';

/**
 * The four things somebody adds on this screen.
 *
 * Each is a dialog rather than an inline row, and for one reason: all four
 * create something the school then bills against. A form that is always
 * present at the bottom of a list gets filled in by somebody who meant to
 * scroll.
 */

// ------------------------------------------------------------ a structure

export function AddStructureDialog({
  classes,
  academicYear,
  busy,
  error,
  onSave,
  onClose,
}: {
  classes: readonly PriceableClass[];
  academicYear: string;
  busy: boolean;
  error?: string | null | undefined;
  onSave: (body: NewStructure) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const [name, setName] = useState('');
  /** '' is the campus default, which is a real answer rather than "none". */
  const [classId, setClassId] = useState('');
  const [instalments, setInstalments] = useState('3');

  const forYear = classes.filter((c) => c.academicYear === academicYear);
  const chosen = forYear.find((c) => c.id === classId);
  const branchId = chosen?.branchId ?? forYear[0]?.branchId ?? '';
  const many = new Set(forYear.map((c) => c.branchId)).size > 1;

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t.fees.addTitle}</DialogTitle>
          <DialogDescription>{t.fees.addLead}</DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || busy || !branchId) return;
            onSave({
              branchId,
              academicYear,
              name: name.trim(),
              ...(classId ? { classId } : {}),
              instalments: Number(instalments) || 1,
            });
          }}
        >
          <Field label={t.fees.fieldClass} hint={t.fees.fieldClassHint}>
            <Select
              label={t.fees.fieldClass}
              value={classId}
              onChange={setClassId}
              placeholder={t.fees.campusWide}
              clearable
              options={forYear.map((c) => ({
                value: c.id,
                label: c.name,
                // The campus only where there are two of them, and the "already
                // priced" note always: a class that has one is the commonest
                // way to arrive at a 409 from this dialog.
                ...(c.priced || many
                  ? {
                      hint: [many ? c.branchName : null, c.priced ? t.fees.alreadyPriced : null]
                        .filter(Boolean)
                        .join(' · '),
                    }
                  : {}),
              }))}
            />
          </Field>

          <Field label={t.fees.fieldName} hint={t.fees.fieldNameHint}>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              placeholder={chosen ? `${chosen.name} — standard` : ''}
              required
            />
          </Field>

          <Field label={t.fees.fieldInstalments} hint={t.fees.fieldInstalmentsHint}>
            <Select
              label={t.fees.fieldInstalments}
              value={instalments}
              onChange={setInstalments}
              options={[1, 2, 3, 4, 6, 10, 12].map((n) => ({
                value: String(n),
                label: t.fees.instalmentCount(n),
              }))}
            />
          </Field>

          <p className="m-0 text-[11px] text-muted-foreground">
            {t.fees.fieldYear}: {academicYear}
          </p>

          {error ? (
            <p className="m-0 text-[12.5px] text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t.fees.cancel}
            </Button>
            <Button type="submit" disabled={busy || !name.trim() || !branchId}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              {t.fees.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------- a copy of one

/**
 * Pricing the next class up.
 *
 * The uplift exists because a school's Grade 7 is usually Grade 6 plus a few
 * per cent, and the way that is entered today is by retyping the whole grid.
 * The preview underneath shows what it does to the total before it is done,
 * because "+5%" applied to a figure nobody can see is a number somebody has
 * to go and check afterwards.
 */
export function DuplicateDialog({
  structure,
  classes,
  busy,
  error,
  onSave,
  onClose,
}: {
  structure: FeeStructure;
  classes: readonly PriceableClass[];
  busy: boolean;
  error?: string | null | undefined;
  onSave: (body: { classId: string; name?: string; upliftPercent?: number }) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const open = classes.filter(
    (c) => c.academicYear === structure.academicYear && c.id !== structure.classId,
  );
  const [classId, setClassId] = useState(open.find((c) => !c.priced)?.id ?? open[0]?.id ?? '');
  // Two campuses means two Grade 6s, and a picker that shows one of each
  // without saying which is a picker somebody chooses wrongly.
  const many = new Set(open.map((c) => c.branchId)).size > 1;
  const [name, setName] = useState('');
  const [uplift, setUplift] = useState('0');

  const percent = Number(uplift) || 0;
  // Rounded to the rupee per line on the server, so this is close rather than
  // exact where a structure has many lines. Shown as the total it is.
  const after = Math.round((structure.totalPaise * (100 + percent)) / 100 / 100) * 100;

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t.fees.duplicateTitle(structure.name)}</DialogTitle>
          <DialogDescription>{t.fees.duplicateLead}</DialogDescription>
        </DialogHeader>

        {open.length === 0 ? (
          <>
            <p className="m-0 text-[12.5px] text-muted-foreground">{t.fees.noClassLeft}</p>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                {t.fees.cancel}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!classId || busy) return;
              onSave({
                classId,
                ...(name.trim() ? { name: name.trim() } : {}),
                ...(percent !== 0 ? { upliftPercent: percent } : {}),
              });
            }}
          >
            <Field label={t.fees.fieldClass}>
              <Select
                label={t.fees.fieldClass}
                value={classId}
                onChange={setClassId}
                options={open.map((c) => ({
                  value: c.id,
                  label: c.name,
                  ...(c.priced || many
                    ? {
                        hint: [many ? c.branchName : null, c.priced ? t.fees.alreadyPriced : null]
                          .filter(Boolean)
                          .join(' · '),
                      }
                    : {}),
                }))}
              />
            </Field>

            <Field label={t.fees.fieldName} hint={t.fees.fieldNameHint}>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                placeholder={structure.name}
              />
            </Field>

            <Field label={t.fees.fieldUplift} hint={t.fees.fieldUpliftHint}>
              <Input
                type="text"
                inputMode="numeric"
                value={uplift}
                onChange={(e) => setUplift(e.target.value.replace(/[^\d-]/g, ''))}
                maxLength={4}
              />
            </Field>

            {structure.totalPaise > 0 ? (
              <p className="m-0 text-[11px] text-muted-foreground">
                {t.fees.upliftPreview(structure.total, rupees(after))}
              </p>
            ) : null}

            {error ? (
              <p className="m-0 text-[12.5px] text-destructive" role="alert">
                {error}
              </p>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                {t.fees.cancel}
              </Button>
              <Button type="submit" disabled={busy || !classId}>
                {busy ? <Loader2 className="animate-spin" /> : null}
                {t.fees.duplicate}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ----------------------------------------------------- drafts into force

/**
 * Put several drafts in force at once (S4-WEB-101).
 *
 * A school prices every class in an afternoon and then had to open each one
 * to press "Put in force". This lists the drafts with what each would bill,
 * every priced one ticked, so the head reads down the totals they are about
 * to make binding and confirms once. A draft with nothing priced is shown and
 * cannot be ticked: it would bill nothing.
 *
 * The package dialog's layout: header, a list that scrolls inside, a footer
 * that stays put with the buttons and any refusal.
 */
export function ActivateDraftsDialog({
  drafts,
  busy,
  error,
  onSave,
  onClose,
}: {
  drafts: readonly FeeStructure[];
  busy: boolean;
  error?: string | null | undefined;
  onSave: (ids: string[]) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const priced = drafts.filter((d) => d.totalPaise > 0);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(priced.map((d) => d.id)));
  const all = priced.length > 0 && priced.every((d) => ticked.has(d.id));

  const toggle = (id: string, on: boolean) =>
    setTicked((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent
        className="flex max-h-[min(90vh,760px)] w-[calc(100vw-2rem)] max-w-[620px] flex-col gap-0 overflow-hidden p-0"
        data-dialog="activate-drafts"
      >
        <DialogHeader className="border-b border-border px-6 pb-4 pt-5">
          <DialogTitle>{t.fees.bulkTitle}</DialogTitle>
          <DialogDescription>{t.fees.bulkLead}</DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-3">
          <label className="flex items-center gap-3 border-b border-border py-2 text-[12.5px] font-semibold">
            <Checkbox
              checked={all}
              disabled={busy || priced.length === 0}
              onCheckedChange={(on) => setTicked(on === true ? new Set(priced.map((d) => d.id)) : new Set())}
              aria-label={t.fees.bulkAll}
            />
            {t.fees.bulkAll}
          </label>
          <ul className="m-0 list-none p-0">
            {drafts.map((draft) => {
              const empty = draft.totalPaise <= 0;
              return (
                <li key={draft.id} className="border-b border-border last:border-b-0">
                  <label
                    className={`flex items-center gap-3 py-2.5 text-[13px] ${empty ? 'text-muted-foreground' : ''}`}
                    data-draft={draft.id}
                  >
                    <Checkbox
                      checked={ticked.has(draft.id)}
                      disabled={busy || empty}
                      onCheckedChange={(on) => toggle(draft.id, on === true)}
                      aria-label={draft.className ?? draft.name}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{draft.className ?? t.fees.campusDefault}</span>
                      <span className="block truncate text-[12px] text-muted-foreground">{draft.name}</span>
                    </span>
                    <span className="flex-none tabular-nums">{empty ? t.fees.bulkNothingPriced : draft.total}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-6 py-4">
          <span className="min-w-0 flex-1">
            {error ? (
              <p className="m-0 text-[12.5px] font-medium text-destructive" role="alert">
                {error}
              </p>
            ) : null}
          </span>
          <span className="flex gap-2">
            <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
              {t.fees.cancel}
            </Button>
            <Button
              type="button"
              disabled={busy || ticked.size === 0}
              onClick={() => onSave(drafts.filter((d) => ticked.has(d.id)).map((d) => d.id))}
            >
              {busy ? <Loader2 className="animate-spin" /> : null}
              {t.fees.bulkConfirm(ticked.size)}
            </Button>
          </span>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ a head

export function AddHeadDialog({
  busy,
  error,
  onSave,
  onClose,
}: {
  busy: boolean;
  error?: string | null | undefined;
  onSave: (head: { key: string; name: string; concessionable: boolean }) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [waivable, setWaivable] = useState(true);

  /*
   * The key follows the name until somebody types one.
   *
   * Nobody thinks in keys, and a form that demands one before the name gets
   * "fee1". Suggesting it from the name gets "transport" for free, and the
   * field stays editable for the school that already has its own.
   */
  const [keyTouched, setKeyTouched] = useState(false);
  const suggested = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const effectiveKey = keyTouched ? key : suggested;

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t.fees.addHead}</DialogTitle>
          <DialogDescription>{t.fees.headsLead}</DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || !effectiveKey || busy) return;
            onSave({ key: effectiveKey, name: name.trim(), concessionable: waivable });
          }}
        >
          <Field label={t.fees.headName}>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              required
            />
          </Field>

          <Field label={t.fees.headKey} hint={t.fees.headKeyHint}>
            <Input
              value={effectiveKey}
              onChange={(e) => {
                setKeyTouched(true);
                setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''));
              }}
              maxLength={48}
              className="font-mono"
              required
            />
          </Field>

          <label className="flex items-center gap-2 text-[12.5px]">
            <input
              type="checkbox"
              checked={waivable}
              onChange={(e) => setWaivable(e.target.checked)}
              className="size-4 accent-[var(--cos-color-accent-indigo)]"
            />
            {t.fees.mayBeWaived}
          </label>

          {error ? (
            <p className="m-0 text-[12.5px] text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t.fees.cancel}
            </Button>
            <Button type="submit" disabled={busy || !name.trim() || !effectiveKey}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              {t.fees.addHead}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// -------------------------------------------------------------- a discount

/**
 * A discount the school offers.
 *
 * A percentage or an amount, never both - the database says so with a check
 * constraint and the form says so with a pair of radio buttons, which is the
 * same rule expressed where somebody can act on it. Two number fields with a
 * note underneath would let both be filled in and then fail on save.
 */
export function SchemeDialog({
  scheme,
  heads,
  busy,
  error,
  onSave,
  onClose,
}: {
  /** Absent means a new one. */
  scheme?: ConcessionScheme | undefined;
  heads: readonly FeeHead[];
  busy: boolean;
  error?: string | null | undefined;
  onSave: (body: NewScheme) => void;
  onClose: () => void;
}) {
  const t = useStrings();
  const [name, setName] = useState(scheme?.name ?? '');
  const [kind, setKind] = useState(scheme?.kind ?? '');
  const [about, setAbout] = useState(scheme?.description ?? '');
  const [measure, setMeasure] = useState<'percent' | 'amount'>(
    scheme && scheme.percent === null ? 'amount' : 'percent',
  );
  const [percent, setPercent] = useState(scheme?.percent === null ? '' : String(scheme?.percent ?? 10));
  const [amount, setAmount] = useState(
    scheme?.amountPaise == null ? '' : String(Math.round(scheme.amountPaise / 100)),
  );
  const [headId, setHeadId] = useState(scheme?.feeHeadId ?? '');
  const [active, setActive] = useState(scheme?.active ?? true);

  // Only waivable heads. Offering a discount off the government examination
  // fee the school merely collects is offering money the school does not own.
  const waivable = heads.filter((h) => h.concessionable);

  const measured =
    measure === 'percent' ? Number(percent) > 0 : Number(amount) > 0;

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{scheme ? t.fees.editScheme : t.fees.addScheme}</DialogTitle>
          <DialogDescription>{t.fees.schemesLead}</DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || !kind.trim() || !measured || busy) return;
            onSave({
              name: name.trim(),
              kind: kind.trim(),
              ...(about.trim() ? { description: about.trim() } : {}),
              ...(measure === 'percent'
                ? { percent: Number(percent) }
                : { amountPaise: Number(amount) * 100 }),
              ...(headId ? { feeHeadId: headId } : {}),
              active,
            });
          }}
        >
          <Field label={t.fees.schemeName}>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              required
            />
          </Field>

          <Field label={t.fees.schemeKind} hint={t.fees.schemeKindHint}>
            <Input
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              maxLength={60}
              required
            />
          </Field>

          <Field label={t.fees.schemeAbout}>
            <Textarea value={about} onChange={(e) => setAbout(e.target.value)} maxLength={500} />
          </Field>

          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1 p-0 text-[12.5px] font-medium text-[var(--cos-color-text-secondary)]">
              {t.fees.schemeMeasure}
            </legend>
            <div className="flex gap-4">
              {(['percent', 'amount'] as const).map((which) => (
                <label key={which} className="flex items-center gap-2 text-[12.5px]">
                  <input
                    type="radio"
                    name="measure"
                    checked={measure === which}
                    onChange={() => setMeasure(which)}
                    className="size-4 accent-[var(--cos-color-accent-indigo)]"
                  />
                  {which === 'percent' ? t.fees.measurePercent : t.fees.measureAmount}
                </label>
              ))}
            </div>

            {measure === 'percent' ? (
              <Field label={t.fees.schemePercent}>
                <Input
                  type="text"
                  inputMode="numeric"
                  value={percent}
                  onChange={(e) => setPercent(e.target.value.replace(/[^\d]/g, ''))}
                  maxLength={3}
                />
              </Field>
            ) : (
              <Field label={t.fees.schemeAmount}>
                <Input
                  type="text"
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))}
                  maxLength={9}
                />
              </Field>
            )}
          </fieldset>

          <Field label={t.fees.schemeHead} hint={t.fees.schemeHeadHint}>
            <Select
              label={t.fees.schemeHead}
              value={headId}
              onChange={setHeadId}
              placeholder={t.fees.wholeBill}
              clearable
              options={waivable.map((h) => ({ value: h.id, label: h.name }))}
            />
          </Field>

          <label className="flex items-start gap-2 text-[12.5px]">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="mt-0.5 size-4 accent-[var(--cos-color-accent-indigo)]"
            />
            <span className="flex flex-col gap-0.5">
              {t.fees.schemeOffered}
              <span className="text-[11px] text-muted-foreground">{t.fees.schemeOfferedHint}</span>
            </span>
          </label>

          {error ? (
            <p className="m-0 text-[12.5px] text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t.fees.cancel}
            </Button>
            <Button type="submit" disabled={busy || !name.trim() || !kind.trim() || !measured}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              {t.fees.saveScheme}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
