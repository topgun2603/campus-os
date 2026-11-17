import type { MarkEntry, MarkRow } from './marks.source.js';
import { intlTag } from '../i18n/strings.js';

/**
 * Mark entry's own arithmetic, kept out of the components so the tests can
 * hold it without drawing anything.
 */

/** One row as the teacher is editing it: the mark as typed. */
export interface MarkDraft {
  marks: string;
  absent: boolean;
  remark: string;
}

export const draftOf = (row: MarkRow): MarkDraft => ({
  marks: row.marks === null ? '' : String(row.marks),
  absent: row.absent,
  remark: row.remark ?? '',
});

export type Typed = { ok: true; text: string } | { ok: false; reason: 'over' | 'format' };

/**
 * What typing into the marks box may produce. Up to two decimals, never above
 * the paper's total: a refused keystroke leaves the box as it was.
 */
export function typed(text: string, total: number): Typed {
  const v = text.trim();
  if (v === '') return { ok: true, text: '' };
  if (!/^\d{1,4}(\.\d{0,2})?$/.test(v)) return { ok: false, reason: 'format' };
  if (Number(v) > total) return { ok: false, reason: 'over' };
  return { ok: true, text: v };
}

const same = (a: MarkDraft, b: MarkDraft) =>
  a.marks === b.marks && a.absent === b.absent && a.remark.trim() === b.remark.trim();

export const changedRows = (rows: readonly MarkRow[], drafts: Readonly<Record<string, MarkDraft>>): MarkRow[] =>
  rows.filter((r) => r.writable && drafts[r.studentId] && !same(drafts[r.studentId] as MarkDraft, draftOf(r)));

/**
 * The changed rows as the API takes them. A changed row with neither a mark
 * nor an absence cannot be sent (a mark is not cleared back to blank), so it
 * is named in `incomplete` and Save waits for the teacher to settle it.
 */
export function entriesOf(
  rows: readonly MarkRow[],
  drafts: Readonly<Record<string, MarkDraft>>,
): { entries: MarkEntry[]; incomplete: string[] } {
  const entries: MarkEntry[] = [];
  const incomplete: string[] = [];
  for (const row of changedRows(rows, drafts)) {
    const d = drafts[row.studentId] as MarkDraft;
    const remark = d.remark.trim();
    if (d.absent) entries.push({ studentId: row.studentId, absent: true, ...(remark ? { remark } : {}) });
    else if (d.marks !== '') entries.push({ studentId: row.studentId, marks: Number(d.marks), ...(remark ? { remark } : {}) });
    else incomplete.push(row.studentId);
  }
  return { entries, incomplete };
}

export interface Counts {
  marked: number;
  absent: number;
  blank: number;
}

/** What the confirm dialog says, from the saved rows. */
export function countsOf(rows: readonly MarkRow[]): Counts {
  let marked = 0;
  let absent = 0;
  let blank = 0;
  for (const r of rows) {
    if (r.absent) absent++;
    else if (r.entered) marked++;
    else blank++;
  }
  return { marked, absent, blank };
}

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
