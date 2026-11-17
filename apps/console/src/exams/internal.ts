import type { InternalStrings } from '../i18n/internal-assessment.strings.js';
import type { InternalCell, InternalComponent, InternalEntry, InternalRow, InternalSheet } from './internal.source.js';
import { intlTag } from '../i18n/strings.js';

/**
 * The internal assessment sheet's own arithmetic, kept out of the components so
 * the tests can hold it without drawing anything.
 */

export const cellKey = (studentId: string, componentId: string): string => `${studentId}:${componentId}`;

export const cellOf = (row: InternalRow, componentId: string): InternalCell | undefined =>
  row.cells.find((c) => c.componentId === componentId);

/** The text a manual cell starts with: the kept mark as typed. */
export const textOf = (cell: InternalCell | undefined): string => (cell?.value == null ? '' : String(cell.value));

/** Every manual cell's saved text, by key. What typing is compared against. */
export function baselineOf(sheet: InternalSheet): Record<string, string> {
  const out: Record<string, string> = {};
  const manual = sheet.components.filter((c) => c.kind === 'manual');
  for (const row of sheet.rows) {
    for (const c of manual) out[cellKey(row.studentId, c.id)] = textOf(cellOf(row, c.id));
  }
  return out;
}

/**
 * The drafts after a new sheet arrives. A cell the person has typed into and not
 * saved keeps what they typed, even when the sheet is replaced by a confirm or an
 * override made in a dialog; every other cell takes the saved text.
 */
export function mergeDrafts(
  previous: InternalSheet | null,
  drafts: Readonly<Record<string, string>>,
  next: InternalSheet,
): Record<string, string> {
  const before = previous ? baselineOf(previous) : {};
  const fresh = baselineOf(next);
  const out: Record<string, string> = {};
  for (const [key, saved] of Object.entries(fresh)) {
    const typed = drafts[key];
    out[key] = typed !== undefined && key in before && typed !== before[key] ? typed : saved;
  }
  return out;
}

/** The manual cells the person changed, as the API's entries. A blanked cell clears; a typed one enters. */
export function entriesOf(sheet: InternalSheet, drafts: Readonly<Record<string, string>>): InternalEntry[] {
  const base = baselineOf(sheet);
  const entries: InternalEntry[] = [];
  if (!sheet.writable) return entries;
  const manual = sheet.components.filter((c) => c.kind === 'manual');
  for (const row of sheet.rows) {
    for (const c of manual) {
      const key = cellKey(row.studentId, c.id);
      const text = drafts[key];
      if (text === undefined || text === base[key]) continue;
      if (text === '') entries.push({ studentId: row.studentId, componentId: c.id, action: 'clear' });
      else entries.push({ studentId: row.studentId, componentId: c.id, action: 'enter', value: Number(text) });
    }
  }
  return entries;
}

export const changedCount = (sheet: InternalSheet, drafts: Readonly<Record<string, string>>): number =>
  entriesOf(sheet, drafts).length;

/** Whether a manual cell has been typed into and not saved. */
export const isUnsaved = (base: Readonly<Record<string, string>>, drafts: Readonly<Record<string, string>>, key: string): boolean =>
  drafts[key] !== undefined && drafts[key] !== base[key];

export type CellFigure =
  | { kind: 'kept'; value: number; overridden: boolean }
  | { kind: 'proposed'; value: number }
  | { kind: 'cannot' };

/** What a calculated cell shows: the kept mark, the figure worked out now, or that it cannot be worked out. */
export function figureOf(cell: InternalCell | undefined): CellFigure {
  if (cell && cell.value !== null) return { kind: 'kept', value: cell.value, overridden: cell.source === 'override' };
  const proposed = cell?.calculated?.value;
  return proposed == null ? { kind: 'cannot' } : { kind: 'proposed', value: proposed };
}

const asNumber = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * What a figure came from, in words: "19 of 20 days (95%)", "3 of 4 handed in",
 * or the average. The kept cell's own frozen inputs win; a proposed one uses
 * the figure worked out now. Empty when the API sent nothing to say.
 */
export function inputsLine(t: InternalStrings, cell: InternalCell | undefined): string {
  const inputs = cell?.inputs ?? cell?.calculated?.inputs ?? null;
  if (!inputs) return cell?.calculated?.note ?? '';
  const present = asNumber(inputs['daysPresent']);
  const marked = asNumber(inputs['daysMarked']);
  if (present !== null && marked !== null) return t.inputs.attendance(present, marked, asNumber(inputs['pct']));
  const handed = asNumber(inputs['handedIn']);
  const set = asNumber(inputs['set']);
  if (handed !== null && set !== null) return t.inputs.handedIn(handed, set);
  const average = asNumber(inputs['averagePct']);
  const scored = asNumber(inputs['scored']);
  if (average !== null && scored !== null) return t.inputs.average(average, scored);
  return typeof inputs['note'] === 'string' ? inputs['note'] : '';
}

/** Calculated cells with a figure not yet kept: what Confirm all would keep. */
export function toConfirm(sheet: InternalSheet): number {
  const calculated = new Set(sheet.components.filter((c) => c.kind !== 'manual').map((c) => c.id));
  let n = 0;
  for (const row of sheet.rows) {
    for (const cell of row.cells) {
      if (calculated.has(cell.componentId) && cell.value === null && cell.calculated?.value != null) n++;
    }
  }
  return n;
}

export interface SheetCounts {
  complete: number;
  incomplete: number;
}

export const countsOf = (rows: readonly InternalRow[]): SheetCounts => ({
  complete: rows.filter((r) => r.complete).length,
  incomplete: rows.filter((r) => !r.complete).length,
});

/** The text of a manual box after a keystroke: up to two decimals, never above the maximum. */
export type Typed = { ok: true; text: string } | { ok: false; reason: 'over' | 'format' };

export function typed(text: string, max: number): Typed {
  const v = text.trim();
  if (v === '') return { ok: true, text: '' };
  if (!/^\d{1,4}(\.\d{0,2})?$/.test(v)) return { ok: false, reason: 'format' };
  if (Number(v) > max) return { ok: false, reason: 'over' };
  return { ok: true, text: v };
}

/** The component's rule in words, where the strings have one. */
export const ruleOf = (t: InternalStrings, c: InternalComponent): string => (c.rule ? (t.rule[c.rule] ?? '') : '');

export function showStamp(iso: string | null, locale: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(intlTag(locale), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(d);
}
