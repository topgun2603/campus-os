import type { AnswerSheetQuestion, AnswerSheetRead, Confirmation } from './sheets.source.js';

/**
 * The answer-sheet review's rules, apart from its drawing (S4-WEB-18).
 *
 * Functions of what the API answered, so each can be held in a test: who may
 * scan, which plain sentence a refusal gets, what a teacher's typed mark means,
 * whether the questions agree with the sheet's own total, and exactly what a
 * confirm sends.
 */

/** Whether to offer scanning, reading and deciding: W on exams_grading, as the API's routes need. Undefined means the level is unknown and the API decides. */
export const canScan = (level: 'R' | 'W' | 'A' | null | undefined): boolean =>
  level === undefined || level === 'W' || level === 'A';

export type SheetOp = 'upload' | 'read' | 'queue' | 'confirm' | 'reject';

export type SheetRefusal =
  | 'noConsent'
  | 'consentWithdrawn'
  | 'addonOff'
  | 'capReached'
  | 'modelFailed'
  | 'stale'
  | 'expired'
  | 'notSignedOff'
  | 'notInClass'
  | 'tooLarge'
  | 'unsupported'
  | 'alreadyConfirmed'
  | 'permission'
  | 'offline'
  | 'plain';

/** A code the API gives for a pupil whose sheet is not read, or a refusal, mapped to a sentence of ours. */
function byCode(code: string): SheetRefusal | null {
  switch (code) {
    case 'consent_missing':
      return 'noConsent';
    case 'consent_withdrawn':
      return 'consentWithdrawn';
    case 'addon_disabled':
      return 'addonOff';
    case 'addon_cap_reached':
      return 'capReached';
    case 'already_confirmed':
      return 'alreadyConfirmed';
    case 'not_permitted':
      return 'permission';
    default:
      return null;
  }
}

/** Why one sheet was skipped by a read. Null: a code we have no sentence for, so the server's own reason is shown. */
export function skipRefusal(code: string): SheetRefusal | null {
  return byCode(code);
}

/**
 * Which plain sentence a refused call gets. Status 0 never reached the server.
 *
 * The machine code wins where there is one: a missing consent and a spent
 * month are different things to fix and by different people. A 409 means the
 * paper is not signed off when uploading, and a stale read when deciding. A
 * 410 is a read older than it may be confirmed, which can still be rejected.
 */
export function sheetRefusal(status: number, code: string, op: SheetOp): SheetRefusal {
  if (status === 0) return 'offline';
  const coded = byCode(code);
  if (coded) return coded;
  if (status === 403) return 'permission';
  if (status === 409) return op === 'upload' ? 'notSignedOff' : 'stale';
  if (status === 410) return 'expired';
  if (status === 413) return 'tooLarge';
  if (status === 415) return 'unsupported';
  if (status === 422 && op === 'upload') return 'notInClass';
  if (status === 502 || status === 503 || status === 504) return 'modelFailed';
  return 'plain';
}

/** A reason is required to reject, and whitespace is not one. */
export function reasonGiven(reason: string): boolean {
  return reason.trim().length > 0;
}

// ------------------------------------------------------------------ marks

const round2 = (n: number): number => Math.round(n * 100) / 100;

export type MarkEntry = { kind: 'ok'; value: number } | { kind: 'missing' } | { kind: 'invalid' };

/** A teacher's typed mark: a number from 0 to the question's maximum, to two decimals at most. */
export function parseMark(text: string, max: number): MarkEntry {
  const trimmed = text.trim();
  if (trimmed === '') return { kind: 'missing' };
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return { kind: 'invalid' };
  const value = Number(trimmed);
  return value >= 0 && value <= max ? { kind: 'ok', value } : { kind: 'invalid' };
}

/** What the mark box starts with: the model's read, or empty where it could not read one. */
export function startingText(question: AnswerSheetQuestion): string {
  return question.marks === null ? '' : String(question.marks);
}

/** The typed marks, keyed by question number, filled in from the read where the teacher has not typed. */
export function entriesOf(read: AnswerSheetRead, typed: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(read.questions.map((q) => [q.number, typed[q.number] ?? startingText(q)]));
}

/** The questions' total as the teacher has them, or null while any mark is missing or invalid. */
export function sumOf(read: AnswerSheetRead, typed: Readonly<Record<string, string>>): number | null {
  const entries = entriesOf(read, typed);
  let sum = 0;
  for (const q of read.questions) {
    const entry = parseMark(entries[q.number] ?? '', q.maxMarks);
    if (entry.kind !== 'ok') return null;
    sum += entry.value;
  }
  return round2(sum);
}

export type TotalState =
  /** The sheet's own total was not read, so there is nothing to compare. */
  | { kind: 'unwritten' }
  | { kind: 'agrees' }
  /** The total written on the sheet is not what the questions add up to. */
  | { kind: 'mismatch'; written: number; sum: number | null };

/**
 * Whether the questions agree with the total written on the sheet.
 *
 * Judged on the marks as they stand now, so a teacher who fixes the question
 * that was misread sees the flag clear. `totalMismatch` from the API is the
 * starting point and still decides when the sum cannot be computed yet.
 */
export function totalState(read: AnswerSheetRead, typed: Readonly<Record<string, string>>): TotalState {
  if (read.writtenTotal === null) return { kind: 'unwritten' };
  const sum = sumOf(read, typed);
  if (sum === null) return read.totalMismatch ? { kind: 'mismatch', written: read.writtenTotal, sum } : { kind: 'agrees' };
  return round2(sum) === round2(read.writtenTotal) ? { kind: 'agrees' } : { kind: 'mismatch', written: read.writtenTotal, sum };
}

/** Per-question problem to show beside the box, if any. */
export function entryProblem(question: AnswerSheetQuestion, text: string): 'missing' | 'invalid' | null {
  const entry = parseMark(text, question.maxMarks);
  return entry.kind === 'ok' ? null : entry.kind;
}

/**
 * What a confirm sends, or null while it cannot be sent.
 *
 * A correction for every question the read flagged (the API refuses without
 * one) and for any the teacher changed; the total is the questions as
 * confirmed, which the API requires when the sheet's own total disagreed and
 * checks against the corrections. Questions that were read with confidence and
 * left alone are not sent: the read stands for them.
 */
export function buildConfirmation(read: AnswerSheetRead, typed: Readonly<Record<string, string>>): Confirmation | null {
  const entries = entriesOf(read, typed);
  const corrections: Confirmation['corrections'] = [];
  for (const q of read.questions) {
    const entry = parseMark(entries[q.number] ?? '', q.maxMarks);
    if (entry.kind !== 'ok') {
      if (q.needsReview || entry.kind === 'invalid') return null;
      continue;
    }
    const changed = q.marks === null || entry.value !== q.marks;
    if (q.needsReview || changed) corrections.push({ question: q.number, marks: entry.value });
  }
  const total = sumOf(read, typed);
  if (total === null) return null;
  return { corrections, total };
}

/** Flagged sheets first, as the API already orders them; kept here so a refreshed list is held to the same rule. */
export function flaggedFirst(reads: readonly AnswerSheetRead[]): AnswerSheetRead[] {
  return [...reads].sort((a, b) => Number(b.needsReview) - Number(a.needsReview));
}

/** A fraction of the page as a CSS percentage. */
export function pct(fraction: number): string {
  return `${Math.round(Math.min(1, Math.max(0, fraction)) * 10000) / 100}%`;
}
