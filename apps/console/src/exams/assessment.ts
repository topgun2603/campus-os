import type { AssessmentComponentInput, AssessmentComponentView, AssessmentSchemeView } from './assessment.source.js';

/**
 * Assessment schemes' own arithmetic, kept out of the components so the tests
 * can hold it without drawing anything.
 */

export type ComponentKind = AssessmentComponentInput['kind'];
export type ExamKind = NonNullable<AssessmentComponentInput['examKind']>;

export const COMPONENT_KINDS: readonly ComponentKind[] = ['exam', 'attendance', 'homework', 'manual'];
export const EXAM_KINDS: readonly ExamKind[] = ['unit_test', 'periodic_test', 'quarterly', 'half_yearly', 'annual', 'pre_board', 'other'];

/** One attendance rung as typed. */
export interface BandDraft {
  minPct: string;
  marks: string;
}

/** One component as the person is editing it: every number is text, as typed. */
export interface ComponentDraft {
  /** A key for the row, so a reorder keeps what was typed with its row. */
  key: string;
  label: string;
  kind: ComponentKind;
  maxMarks: string;
  examKind: ExamKind;
  /** Kept as loaded: the screen does not offer a plan picker, but saving must not drop it. */
  examPlanId: string | null;
  combine: 'average' | 'best';
  bestCount: string;
  attendanceRule: 'bands' | 'proportional';
  bands: BandDraft[];
  homeworkRule: 'completion' | 'average';
}

let counter = 0;
export const nextKey = (): string => `c${++counter}`;

export const blankComponent = (kind: ComponentKind = 'manual'): ComponentDraft => ({
  key: nextKey(),
  label: '',
  kind,
  maxMarks: '',
  examKind: 'half_yearly',
  examPlanId: null,
  combine: 'average',
  bestCount: '2',
  attendanceRule: 'bands',
  bands: [
    { minPct: '95', marks: '5' },
    { minPct: '85', marks: '3' },
  ],
  homeworkRule: 'completion',
});

type Source = AssessmentComponentView | AssessmentComponentInput;

/** A saved or preset component as a draft. */
export function draftOf(c: Source): ComponentDraft {
  const base = blankComponent(c.kind);
  return {
    ...base,
    label: c.label,
    maxMarks: String(c.maxMarks),
    examKind: c.examKind ?? base.examKind,
    examPlanId: c.examPlanId ?? null,
    combine: c.combine ?? 'average',
    bestCount: c.bestCount == null ? base.bestCount : String(c.bestCount),
    attendanceRule: c.attendanceRule ?? 'bands',
    bands: c.attendanceBands && c.attendanceBands.length > 0
      ? c.attendanceBands.map((b) => ({ minPct: String(b.minPct), marks: String(b.marks) }))
      : base.bands,
    homeworkRule: c.homeworkRule ?? 'completion',
  };
}

const num = (text: string): number => (text.trim() === '' ? Number.NaN : Number(text));

/** Total of the maximums that parse; a row not yet typed counts for nothing. */
export const totalOf = (rows: readonly ComponentDraft[]): number =>
  Math.round(rows.reduce((sum, r) => sum + (Number.isFinite(num(r.maxMarks)) ? num(r.maxMarks) : 0), 0) * 100) / 100;

export type Problem = 'noRows' | 'label' | 'max' | 'bestCount' | 'bands';

/** What the form can say before it asks the API; the API's own sentence covers the rest. */
export function problemOf(rows: readonly ComponentDraft[]): { problem: Problem; row?: number } | null {
  if (rows.length === 0) return { problem: 'noRows' };
  for (const [i, r] of rows.entries()) {
    if (r.label.trim() === '') return { problem: 'label', row: i };
    const max = num(r.maxMarks);
    if (!Number.isFinite(max) || max <= 0) return { problem: 'max', row: i };
    if (r.kind === 'exam' && r.combine === 'best') {
      const n = num(r.bestCount);
      if (!Number.isInteger(n) || n < 1) return { problem: 'bestCount', row: i };
    }
    if (r.kind === 'attendance' && r.attendanceRule === 'bands') {
      if (r.bands.length === 0) return { problem: 'bands', row: i };
      for (const b of r.bands) {
        if (!Number.isFinite(num(b.minPct)) || !Number.isFinite(num(b.marks))) return { problem: 'bands', row: i };
      }
    }
  }
  return null;
}

/** A draft as the API takes it: only the fields its kind uses. */
export function toInput(r: ComponentDraft): AssessmentComponentInput {
  const out: AssessmentComponentInput = { label: r.label.trim(), kind: r.kind, maxMarks: num(r.maxMarks) };
  if (r.kind === 'exam') {
    if (r.examPlanId) out.examPlanId = r.examPlanId;
    else out.examKind = r.examKind;
    out.combine = r.combine;
    if (r.combine === 'best') out.bestCount = num(r.bestCount);
  } else if (r.kind === 'attendance') {
    out.attendanceRule = r.attendanceRule;
    if (r.attendanceRule === 'bands') {
      out.attendanceBands = r.bands
        .map((b) => ({ minPct: num(b.minPct), marks: num(b.marks) }))
        .sort((a, b) => b.minPct - a.minPct);
    }
  } else if (r.kind === 'homework') {
    out.homeworkRule = r.homeworkRule;
  }
  return out;
}

/** Move a row up or down; out of range leaves the list as it was. */
export function moved<T>(rows: readonly T[], from: number, by: -1 | 1): T[] {
  const to = from + by;
  if (to < 0 || to >= rows.length) return [...rows];
  const next = [...rows];
  const [one] = next.splice(from, 1);
  next.splice(to, 0, one as T);
  return next;
}

/** "Term exam 80 + Attendance 5": the scheme on one line. */
export const summaryOf = (scheme: Pick<AssessmentSchemeView, 'components'>): string =>
  scheme.components.map((c) => `${c.label} ${c.maxMarks}`).join(' + ');

/** The scheme a class opens on: its all-subject default, or null. Subject schemes are the overrides. */
export function schemeOfClass(
  schemes: readonly AssessmentSchemeView[],
  classId: string,
  subjectId: string | null,
): AssessmentSchemeView | null {
  return schemes.find((s) => s.classId === classId && (s.subjectId ?? null) === subjectId) ?? null;
}
