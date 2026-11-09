import type { CareersStrings } from '../i18n/careers.strings.js';
import type { Applicant, ApplicantFit, FitKey, MoveResult, MoveStatus } from './careers.source.js';

/**
 * How a school narrows a posting's applicants (S4-API-60).
 *
 * What a school may filter on is what bears on the job: experience, training,
 * education, pay, place, board, subject. There is deliberately no gender, age
 * or date-of-birth filter and none to add here: the API refuses them too.
 */
export const SORTS = ['fit', 'newest', 'experience', 'expected'] as const;
export type Sort = (typeof SORTS)[number];

export const EDUCATION_LEVELS = ['bachelor', 'master', 'mphil', 'phd'] as const;
export const BOARDS = ['cbse', 'icse', 'state'] as const;

/** What the filter bar holds: strings and booleans as typed, '' for not set. */
export interface ApplicantFilter {
  q: string;
  minYears: string;
  maxYears: string;
  /** Every one listed must be held. */
  training: string[];
  /** At least this level. */
  education: string;
  employed: '' | 'true' | 'false';
  maxNotice: string;
  inBand: boolean;
  city: string;
  relocate: boolean;
  board: string;
  subject: string;
  sort: Sort;
}

export const blankFilter = (): ApplicantFilter => ({
  q: '', minYears: '', maxYears: '', training: [], education: '', employed: '', maxNotice: '', inBand: false,
  city: '', relocate: false, board: '', subject: '', sort: 'fit',
});

/** Every filter off; the sort stays as it was chosen. */
export const clearedFilter = (f: ApplicantFilter): ApplicantFilter => ({ ...blankFilter(), sort: f.sort });

const digits = (v: string): string | null => (/^\d{1,3}$/.test(v.trim()) ? String(Number(v.trim())) : null);

/** The query parameters, in a fixed order; `training` repeats once per kind. Anything unset, or not a number where one is needed, is left out. */
export function filterParams(f: ApplicantFilter): [string, string][] {
  const out: [string, string][] = [];
  const text = (key: string, v: string) => {
    if (v.trim()) out.push([key, v.trim()]);
  };
  const num = (key: string, v: string) => {
    const n = digits(v);
    if (n !== null) out.push([key, n]);
  };
  text('q', f.q);
  num('minYears', f.minYears);
  num('maxYears', f.maxYears);
  for (const t of f.training) out.push(['training', t]);
  if (f.education) out.push(['education', f.education]);
  if (f.employed) out.push(['employed', f.employed]);
  num('maxNotice', f.maxNotice);
  if (f.inBand) out.push(['inBand', 'true']);
  text('city', f.city);
  if (f.relocate) out.push(['relocate', 'true']);
  if (f.board) out.push(['board', f.board]);
  text('subject', f.subject);
  if (f.sort !== 'fit') out.push(['sort', f.sort]);
  return out;
}

/** "q=ctet&training=bed&training=ctet_2": no leading "?". */
export const filterQuery = (f: ApplicantFilter): string => new URLSearchParams(filterParams(f)).toString();

/** The filters in force, not counting the sort: what the chips show and what "Clear all" removes. */
export const activeCount = (f: ApplicantFilter): number => filterParams({ ...f, sort: 'fit' }).length;

export type ChipKey = 'q' | 'years' | 'training' | 'education' | 'employed' | 'maxNotice' | 'inBand' | 'city' | 'relocate' | 'board' | 'subject';

export interface Chip {
  /** Unique: the training kind is part of its own chip's id. */
  id: string;
  key: ChipKey;
  label: string;
}

/** One chip per filter in force, in words. */
export function chipsFor(c: CareersStrings, f: ApplicantFilter): Chip[] {
  const p = c.pipeline.chip;
  const chips: Chip[] = [];
  if (f.q.trim()) chips.push({ id: 'q', key: 'q', label: p.q(f.q.trim()) });
  const lo = digits(f.minYears);
  const hi = digits(f.maxYears);
  if (lo !== null || hi !== null) chips.push({ id: 'years', key: 'years', label: p.years(lo, hi) });
  for (const t of f.training) chips.push({ id: `training:${t}`, key: 'training', label: p.training((c.person.trainingKinds as Record<string, string>)[t] ?? t) });
  if (f.education) chips.push({ id: 'education', key: 'education', label: p.education((c.person.levels as Record<string, string>)[f.education] ?? f.education) });
  if (f.employed) chips.push({ id: 'employed', key: 'employed', label: f.employed === 'true' ? p.employed : p.notEmployed });
  const notice = digits(f.maxNotice);
  if (notice !== null) chips.push({ id: 'maxNotice', key: 'maxNotice', label: p.notice(Number(notice)) });
  if (f.inBand) chips.push({ id: 'inBand', key: 'inBand', label: p.inBand });
  if (f.city.trim()) chips.push({ id: 'city', key: 'city', label: p.city(f.city.trim()) });
  if (f.relocate) chips.push({ id: 'relocate', key: 'relocate', label: p.relocate });
  if (f.board) chips.push({ id: 'board', key: 'board', label: p.board(f.board.toUpperCase()) });
  if (f.subject.trim()) chips.push({ id: 'subject', key: 'subject', label: p.subject(f.subject.trim()) });
  return chips;
}

/** The filter with that chip's filter taken off. */
export function withoutChip(f: ApplicantFilter, chip: Chip): ApplicantFilter {
  switch (chip.key) {
    case 'q': return { ...f, q: '' };
    case 'years': return { ...f, minYears: '', maxYears: '' };
    case 'training': return { ...f, training: f.training.filter((t) => `training:${t}` !== chip.id) };
    case 'education': return { ...f, education: '' };
    case 'employed': return { ...f, employed: '' };
    case 'maxNotice': return { ...f, maxNotice: '' };
    case 'inBand': return { ...f, inBand: false };
    case 'city': return { ...f, city: '' };
    case 'relocate': return { ...f, relocate: false };
    case 'board': return { ...f, board: '' };
    case 'subject': return { ...f, subject: '' };
  }
}

// -------------------------------------------------------------------- fit

/** Green from 75, amber from 50, rose below: the number is always shown beside the colour. */
export const fitBand = (score: number): 'good' | 'fair' | 'low' => (score >= 75 ? 'good' : score >= 50 ? 'fair' : 'low');

/**
 * The fit in words: what the applicant meets and what is missing. A missing
 * training names the ones the posting requires and this person lacks, when the
 * posting's list is known; otherwise it says "required training".
 */
export function fitWords(
  c: CareersStrings,
  fit: ApplicantFit,
  lacking: readonly string[] = [],
): { meets: string; missing: string } {
  const f = c.pipeline.fit;
  const kinds = c.person.trainingKinds as Record<string, string>;
  const met = fit.met.map((k) => (f.met as Record<string, string>)[k] ?? k);
  const missed = fit.missed.map((k) =>
    k === 'training' && lacking.length > 0 ? lacking.map((t) => kinds[t] ?? t).join(', ') : ((f.missed as Record<string, string>)[k] ?? k),
  );
  return {
    meets: met.length > 0 ? f.meets(met.join(', ')) : '',
    missing: missed.length > 0 ? f.missing(missed.join(', ')) : '',
  };
}

/** The required training this applicant does not hold. */
export const lackingTraining = (required: readonly string[] | undefined, a: Pick<Applicant, 'trainingKinds'>): string[] =>
  (required ?? []).filter((t) => !(a.trainingKinds as readonly string[]).includes(t));

export const FIT_KEYS: readonly FitKey[] = ['training', 'experience', 'subject', 'pay', 'city', 'board'];

// ------------------------------------------------------------------- bulk

/** The three moves the bulk bar offers; the rest are one at a time, on the profile. */
export const BULK_MOVES: readonly MoveStatus[] = ['shortlisted', 'interview', 'not_selected'];

/** What a bulk move did, in words: how many moved to where, then each one skipped and why (the API's own reason). */
export function bulkSummary(
  c: CareersStrings,
  status: MoveStatus,
  result: MoveResult,
  nameOf: (id: string) => string,
): { moved: string; skipped: string[] } {
  const b = c.pipeline.bulk;
  return {
    moved: b.moved(result.moved.length, c.statuses[status]),
    skipped: result.skipped.length > 0 ? [b.skipped(result.skipped.length), ...result.skipped.map((s) => `${nameOf(s.id)}: ${s.reason}`)] : [],
  };
}
