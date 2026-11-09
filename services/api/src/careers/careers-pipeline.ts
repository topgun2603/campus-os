/**
 * A posting's applicants, as plain functions (S4-API-60): how well each fits the
 * job, the filters a hiring manager narrows by, and the facets that say what each
 * filter would leave.
 *
 * One posting's applicants are few, so they are all read, then scored, filtered,
 * sorted and counted here, the way the board does it (careers-board.ts). It needs
 * no database to test. Gender and date of birth are on the application but are
 * not read here: nothing in this file can filter or rank by them.
 */
import type { Facet } from './careers-board';

export const FIT_KEYS = ['training', 'experience', 'subject', 'pay', 'city', 'board'] as const;
export type FitKey = (typeof FIT_KEYS)[number];

/** Out of a hundred. Training and experience are what a school is hiring for; the board counts least. */
export const FIT_WEIGHTS: Record<FitKey, number> = { training: 30, experience: 25, subject: 15, pay: 15, city: 10, board: 5 };

export const APPLICANT_SORTS = ['fit', 'newest', 'experience', 'expected'] as const;
export type ApplicantSort = (typeof APPLICANT_SORTS)[number];

/** Lowest to highest. "other" ranks nowhere: nobody can say what it is worth. */
export const EDUCATION_RANK = ['secondary', 'higher_secondary', 'diploma', 'bachelor', 'master', 'mphil', 'phd'] as const;
/** The levels a school filters by, and the facet lists. */
export const EDUCATION_FLOORS = ['bachelor', 'master', 'mphil', 'phd'] as const;

/** What a posting asks, and where the school is. */
export interface FitPosting {
  subject: string | null;
  experienceMin: number;
  experienceMax: number | null;
  salaryMax: number;
  requiredTraining: string[];
  city: string;
  board: string;
}

/** What the pipeline reads of an applicant. */
export interface PipelineApplicant {
  status: string;
  submittedAt: string;
  fullName: string;
  headline: string;
  city: string;
  experienceYears: number;
  subjects: string[];
  boards: string[];
  expectedMonthly: number | null;
  noticeDays: number;
  preferredCities: string[];
  willingToRelocate: boolean;
  currentSchool: string | null;
  currentTitle: string | null;
  highestEducation: string | null;
  trainingKinds: string[];
}

export interface Fit {
  score: number;
  met: FitKey[];
  missed: FitKey[];
}

export interface ApplicantFilter {
  status?: string;
  q?: string;
  minYears?: number;
  maxYears?: number;
  training?: string[];
  education?: string;
  employed?: boolean;
  maxNotice?: number;
  inBand?: boolean;
  city?: string;
  relocate?: boolean;
  board?: string;
  subject?: string;
}

export interface ApplicantFacets {
  status: Facet[];
  training: Facet[];
  education: Facet[];
  employed: number;
  inBand: number;
  relocate: number;
}

const lower = (s: string): string => s.trim().toLowerCase();

const rankOf = (level: string | null): number => (level ? (EDUCATION_RANK as readonly string[]).indexOf(level) : -1);

const withinBand = (a: PipelineApplicant, salaryMax: number): boolean => a.expectedMonthly == null || a.expectedMonthly <= salaryMax;

/**
 * How well one applicant fits. A criterion the posting does not set (no training
 * required, no subject, no city on the school) is met by everybody. An application
 * sent before the entries existed has them empty, and simply meets less.
 */
export function fitOf(a: PipelineApplicant, p: FitPosting): Fit {
  const city = lower(p.city);
  const met: Record<FitKey, boolean> = {
    training: p.requiredTraining.every((kind) => a.trainingKinds.includes(kind)),
    experience: a.experienceYears >= p.experienceMin && (p.experienceMax == null || a.experienceYears <= p.experienceMax),
    subject: !p.subject || a.subjects.some((s) => lower(s) === lower(p.subject as string)),
    pay: withinBand(a, p.salaryMax),
    city: !city || lower(a.city) === city || a.preferredCities.some((c) => lower(c) === city) || a.willingToRelocate,
    board: !p.board || a.boards.includes(p.board),
  };
  const kept = FIT_KEYS.filter((k) => met[k]);
  return {
    score: kept.reduce((sum, k) => sum + FIT_WEIGHTS[k], 0),
    met: [...kept],
    missed: FIT_KEYS.filter((k) => !met[k]),
  };
}

type FacetKey = 'status' | 'training' | 'education' | 'employed' | 'inBand' | 'relocate';

function matches(a: PipelineApplicant, f: ApplicantFilter, p: FitPosting, skip?: FacetKey): boolean {
  if (skip !== 'status' && f.status && a.status !== f.status) return false;
  if (f.q) {
    const hay = lower([a.fullName, a.headline, a.currentSchool ?? '', a.currentTitle ?? ''].join(' '));
    if (!lower(f.q).split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false;
  }
  if (f.minYears != null && a.experienceYears < f.minYears) return false;
  if (f.maxYears != null && a.experienceYears > f.maxYears) return false;
  if (skip !== 'training' && f.training?.length && !f.training.every((k) => a.trainingKinds.includes(k))) return false;
  if (skip !== 'education' && f.education && (rankOf(a.highestEducation) < 0 || rankOf(a.highestEducation) < rankOf(f.education))) return false;
  if (skip !== 'employed' && f.employed != null && Boolean(a.currentSchool) !== f.employed) return false;
  if (f.maxNotice != null && a.noticeDays > f.maxNotice) return false;
  if (skip !== 'inBand' && f.inBand && !withinBand(a, p.salaryMax)) return false;
  if (f.city) {
    const city = lower(f.city);
    if (lower(a.city) !== city && !a.preferredCities.some((c) => lower(c) === city)) return false;
  }
  if (skip !== 'relocate' && f.relocate && !a.willingToRelocate) return false;
  if (f.board && !a.boards.includes(f.board)) return false;
  if (f.subject && !a.subjects.some((s) => lower(s) === lower(f.subject as string))) return false;
  return true;
}

function count(values: string[]): Facet[] {
  const seen = new Map<string, number>();
  for (const v of values) seen.set(v, (seen.get(v) ?? 0) + 1);
  return [...seen.entries()].map(([value, n]) => ({ value, count: n })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

const byNewest = (a: PipelineApplicant, b: PipelineApplicant): number => b.submittedAt.localeCompare(a.submittedAt);

/** Newest breaks every tie, so the order never wobbles between two calls. */
function order(sort: ApplicantSort): (a: PipelineApplicant & { fit: Fit }, b: PipelineApplicant & { fit: Fit }) => number {
  switch (sort) {
    case 'newest':
      return byNewest;
    case 'experience':
      return (a, b) => b.experienceYears - a.experienceYears || byNewest(a, b);
    case 'expected':
      return (a, b) => {
        if (a.expectedMonthly == null && b.expectedMonthly == null) return byNewest(a, b);
        if (a.expectedMonthly == null) return 1;
        if (b.expectedMonthly == null) return -1;
        return a.expectedMonthly - b.expectedMonthly || byNewest(a, b);
      };
    default:
      return (a, b) => b.fit.score - a.fit.score || byNewest(a, b);
  }
}

export interface Pipeline<T> {
  items: (T & { fit: Fit })[];
  total: number;
  matching: number;
  facets: ApplicantFacets;
}

/**
 * Score, filter, sort and count. Each facet is counted with every other filter
 * applied but its own, so choosing "bachelor" still shows what "master" would leave.
 */
export function pipeline<T extends PipelineApplicant>(all: T[], p: FitPosting, f: ApplicantFilter = {}, sort: ApplicantSort = 'fit'): Pipeline<T> {
  const scored = all.map((a) => ({ ...a, fit: fitOf(a, p) }));
  const items = scored.filter((a) => matches(a, f, p)).sort(order(sort));
  const without = (key: FacetKey) => scored.filter((a) => matches(a, f, p, key));
  return {
    items,
    total: all.length,
    matching: items.length,
    facets: {
      status: count(without('status').map((a) => a.status)),
      training: count(without('training').flatMap((a) => [...new Set(a.trainingKinds)])),
      education: EDUCATION_FLOORS.map((floor) => ({
        value: floor,
        count: without('education').filter((a) => rankOf(a.highestEducation) >= rankOf(floor)).length,
      })),
      employed: without('employed').filter((a) => Boolean(a.currentSchool)).length,
      inBand: without('inBand').filter((a) => withinBand(a, p.salaryMax)).length,
      relocate: without('relocate').filter((a) => a.willingToRelocate).length,
    },
  };
}

// --------------------------------------------------------------------- csv

/** A spreadsheet runs a cell that starts with one of these. A leading apostrophe makes it text. */
const FORMULA = /^[=+\-@\t\r]/;

/** One cell, neutralised and quoted as RFC 4180 asks. */
export function csvCell(value: string | number | boolean | null | undefined): string {
  let text = value == null ? '' : String(value);
  if (FORMULA.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The file's rows, CRLF between them, behind the byte order mark Excel needs to read UTF-8. */
export function csvOf(header: string[], rows: (string | number | boolean | null)[][]): string {
  return `\uFEFF${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
