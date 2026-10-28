import type { EvidenceItem, ScoreView } from './appraisal.source.js';

/** The five competencies, in the order the screen draws them. */
export const COMPETENCIES = [
  'subject_knowledge',
  'lesson_delivery',
  'assessment_feedback',
  'student_care',
  'professionalism',
] as const;
export type Competency = (typeof COMPETENCIES)[number];

/** The four pieces of evidence the ERP supplies, in the order the screen draws them. */
export const EVIDENCE_KEYS = ['attendance_on_time', 'homework_set', 'homework_checked', 'marks_on_time'] as const;

/** A whole percentage, or null when there was nothing to measure (0 of 0 is not 100%, nor 0%). */
export function percent(item: Pick<EvidenceItem, 'count' | 'of'>): number | null {
  if (item.of <= 0) return null;
  return Math.round((item.count / item.of) * 100);
}

/** The score given for a competency, if any. */
export function scoreOf(scores: readonly ScoreView[], competency: Competency): ScoreView | undefined {
  return scores.find((s) => s.competency === competency);
}

/** The mean of the scores given so far, to one decimal; null with none. A preview only: the API fixes the real one at finalise. */
export function runningMean(scores: readonly Pick<ScoreView, 'score'>[]): number | null {
  if (scores.length === 0) return null;
  return Math.round((scores.reduce((sum, s) => sum + s.score, 0) / scores.length) * 10) / 10;
}

/** A date (YYYY-MM-DD) as the viewer's locale writes it. */
export function dayLabel(iso: string, locale: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
}
