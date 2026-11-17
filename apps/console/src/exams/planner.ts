import type { PlannerStrings } from '../i18n/exam-planner.strings.js';
import type { DateSheet, DateSheetChange, DateSheetRow, ExamPlanClass, PlannerClass } from './planner.source.js';
import { intlTag } from '../i18n/strings.js';

/**
 * The planner's own arithmetic, kept out of the components so the tests can
 * hold it without drawing anything.
 */

/** What a paper's chip says: its marks once they move, its date sheet before that. */
export type RowStatus = 'draft' | 'published' | 'entering' | 'handedIn' | 'marksPublished';

export function rowStatus(row: Pick<DateSheetRow, 'status' | 'marksStatus'>): RowStatus {
  switch (row.marksStatus) {
    case 'published':
      return 'marksPublished';
    case 'submitted':
    case 'signed_off':
      return 'handedIn';
    case 'entering':
      return 'entering';
    default:
      return row.status === 'signed_off' ? 'published' : 'draft';
  }
}

/** A subject that may be taken off the sheet: a draft paper written outside the Studio. */
export const removable = (row: DateSheetRow): boolean =>
  row.source === 'marks_only' && row.status === 'draft' && row.marksEditable && row.marksStatus === null;

/** One row as the person is editing it: every field text, as typed. */
export interface RowDraft {
  sitsOn: string;
  startsAt: string;
  durationMinutes: string;
  totalMarks: string;
  passMarks: string;
  drop: boolean;
}

export const timeOf = (value: string | null): string => (value ? value.slice(0, 5) : '');

export function draftOf(row: DateSheetRow): RowDraft {
  return {
    sitsOn: row.sitsOn ?? '',
    startsAt: timeOf(row.startsAt),
    durationMinutes: String(row.durationMinutes),
    totalMarks: String(row.totalMarks),
    passMarks: row.passMarks === null ? '' : String(row.passMarks),
    drop: false,
  };
}

/** A whole number above zero, or null. Marks may be fractional in a school's books, but the planner takes whole ones. */
export function whole(text: string): number | null {
  const v = text.trim();
  if (!/^\d+$/.test(v)) return null;
  const n = Number(v);
  return n > 0 ? n : null;
}

/** Zero is a pass mark too. */
function wholeOrZero(text: string): number | null {
  const v = text.trim();
  return /^\d+$/.test(v) ? Number(v) : null;
}

export type SheetProblem = { kind: 'number' | 'passOverMax'; subject: string };

/**
 * What to send: only the fields a person changed, and only the ones the row
 * lets them. The API refuses a body that touches a locked field, so a locked
 * field is never in it.
 */
export function changesOf(
  rows: readonly DateSheetRow[],
  drafts: Readonly<Record<string, RowDraft>>,
): { changes: DateSheetChange[]; problem: SheetProblem | null } {
  const changes: DateSheetChange[] = [];
  for (const row of rows) {
    const d = drafts[row.paperId];
    if (!d) continue;
    if (d.drop) {
      if (removable(row)) changes.push({ paperId: row.paperId, drop: true });
      continue;
    }
    const before = draftOf(row);
    const change: DateSheetChange = { paperId: row.paperId };
    let touched = false;
    if (row.marksEditable) {
      if (d.totalMarks !== before.totalMarks) {
        const n = whole(d.totalMarks);
        if (n === null) return { changes: [], problem: { kind: 'number', subject: row.subjectName } };
        change.totalMarks = n;
        touched = true;
      }
      if (d.durationMinutes !== before.durationMinutes) {
        const n = whole(d.durationMinutes);
        if (n === null) return { changes: [], problem: { kind: 'number', subject: row.subjectName } };
        change.durationMinutes = n;
        touched = true;
      }
    }
    if (row.scheduleEditable) {
      if (d.sitsOn !== before.sitsOn) {
        change.sitsOn = d.sitsOn === '' ? null : d.sitsOn;
        touched = true;
      }
      if (d.startsAt !== before.startsAt && d.startsAt !== '') {
        change.startsAt = d.startsAt;
        touched = true;
      }
      if (d.passMarks !== before.passMarks) {
        if (d.passMarks.trim() === '') change.passMarks = null;
        else {
          const n = wholeOrZero(d.passMarks);
          if (n === null) return { changes: [], problem: { kind: 'number', subject: row.subjectName } };
          change.passMarks = n;
        }
        touched = true;
      }
    }
    const max = row.marksEditable ? (whole(d.totalMarks) ?? row.totalMarks) : row.totalMarks;
    const pass = d.passMarks.trim() === '' ? null : wholeOrZero(d.passMarks);
    if (touched && pass !== null && pass > max) {
      return { changes: [], problem: { kind: 'passOverMax', subject: row.subjectName } };
    }
    if (touched) changes.push(change);
  }
  return { changes, problem: null };
}

/**
 * Days with two subjects. The API's own list stands while nothing is edited;
 * once the dates move, the clash is worked out from what is on screen, so the
 * warning follows the person's hand rather than lagging a save behind.
 */
export function clashDays(sheet: DateSheet, drafts: Readonly<Record<string, RowDraft>>, dirty: boolean): string[] {
  if (!dirty) return [...sheet.clashes];
  const seen = new Map<string, number>();
  for (const row of sheet.rows) {
    const d = drafts[row.paperId];
    if (!d || d.drop) continue;
    const day = row.scheduleEditable ? d.sitsOn : (row.sitsOn ?? '');
    if (day) seen.set(day, (seen.get(day) ?? 0) + 1);
  }
  return [...seen].filter(([, n]) => n > 1).map(([day]) => day).sort();
}

/** The classes in the school's own order, standard by standard. */
export function inSchoolOrder<T extends { ordinal: number; name: string }>(classes: readonly T[]): T[] {
  return [...classes].sort((a, b) => a.ordinal - b.ordinal || a.name.localeCompare(b.name));
}

export const classesOf = (all: readonly PlannerClass[], branchId: string | undefined): PlannerClass[] =>
  inSchoolOrder(all.filter((c) => !branchId || c.branchId === branchId));

/** A day as the school reads it: 14 Sep 2026. */
export function showDay(day: string, locale: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return new Intl.DateTimeFormat(intlTag(locale), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** The compact progress line of one class: dated, published, then marks, saying only what has begun. */
export function progressLine(t: PlannerStrings, c: ExamPlanClass): string {
  const parts = [t.progress.dated(c.dated, c.papers), t.progress.published(c.published, c.papers)];
  const handedIn = c.marksSubmitted + c.marksSignedOff;
  if (handedIn > 0) parts.push(t.progress.submitted(handedIn));
  if (c.marksPublished > 0) parts.push(t.progress.marksPublished(c.marksPublished));
  return parts.join(' · ');
}

export function yearChoices(years: readonly string[], ...also: string[]): string[] {
  return [...new Set([...years, ...also.filter(Boolean)])].sort().reverse();
}

/** A name folded for matching: lower case, letters and digits only. */
const foldName = (s: string): string => s.toLocaleLowerCase('en').normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

/**
 * The kind a term's name says, when it says one: a school that names its
 * terms Quarterly, Half-yearly and Annual has a term called by a kind
 * (owner, 2026-11-17: "what is kind and terms, both are confusing"). Each kind
 * is tried under every label given (English and the reader's language), and
 * the longest label wins, so "Pre-board" is never read as another kind.
 */
export function kindOfTerm<K extends string>(termName: string, labels: readonly Readonly<Record<K, string>>[]): K | null {
  const name = foldName(termName);
  let best: { kind: K; length: number } | null = null;
  for (const set of labels) {
    for (const kind of Object.keys(set) as K[]) {
      const label = foldName(set[kind]);
      if (label.length >= 3 && name.includes(label) && (!best || label.length > best.length)) best = { kind, length: label.length };
    }
  }
  return best?.kind ?? null;
}

/** The term named after a kind, if the campus has exactly one. */
export function termForKind<K extends string, T extends { id: string; name: string }>(
  kind: K,
  terms: readonly T[],
  labels: readonly Readonly<Record<K, string>>[],
): T | null {
  const named = terms.filter((x) => kindOfTerm(x.name, labels) === kind);
  return named.length === 1 ? named[0]! : null;
}
