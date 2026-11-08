/**
 * The job board's search, as plain functions (S4-API-49).
 *
 * The board is public and small: every open posting is read, then filtered,
 * sorted, paged and counted here. At the size the network will be for a long
 * while that is cheaper than the SQL for facets, and it needs no database to
 * test. When it stops being small, this file is what gets replaced.
 */

export const BOARDS = ['cbse', 'icse', 'state'] as const;
export type Board = (typeof BOARDS)[number];

export const JOB_TYPES = ['full_time', 'part_time', 'contract'] as const;
export const ROLE_FAMILIES = ['teaching', 'leadership', 'support', 'operations'] as const;
export const ROLES = [
  'pgt',
  'tgt',
  'prt',
  'pre-primary',
  'special-educator',
  'sports-coach',
  'coordinator',
  'vice-principal',
  'counsellor',
  'librarian',
  'lab-assistant',
  'accountant',
  'transport-manager',
  'front-office',
] as const;

export const SORTS = ['newest', 'salary'] as const;

/** What a posting says about the school and the job (S4-API-59). */
export const MEDIUMS = ['english', 'hindi', 'regional'] as const;
export const CAMPUS_KINDS = ['day', 'residential', 'day_boarding'] as const;
export const SCHOOL_PUPILS = ['co_ed', 'girls', 'boys'] as const;
export const PERK_KEYS = ['pf', 'esi', 'gratuity', 'medical', 'housing', 'meals', 'transport', 'child_fee_waiver', 'paid_leave'] as const;
/** "Posted within", in days. */
export const POSTED_WITHIN = ['1', '7', '30'] as const;
const DAY = 24 * 3600 * 1000;

/** Experience bands the board filters by, in years. */
export const EXPERIENCE_BANDS = {
  fresher: { min: 0, max: 1 },
  '1-3': { min: 1, max: 3 },
  '3-6': { min: 3, max: 6 },
  '6-10': { min: 6, max: 10 },
  '10+': { min: 10, max: 99 },
} as const satisfies Record<string, { min: number; max: number }>;
export type ExperienceBand = keyof typeof EXPERIENCE_BANDS;

export interface SchoolRef {
  slug: string;
  name: string;
  city: string;
  state: string;
  board: Board;
  crest: { initials: string; palette: number };
}

export interface JobSummary {
  id: string;
  slug: string;
  title: string;
  role: string;
  family: string;
  subject: string | null;
  level: string | null;
  school: SchoolRef;
  type: string;
  salary: { minMonthly: number; maxMonthly: number };
  experience: { minYears: number; maxYears: number | null };
  openings: number;
  postedAt: string;
  closesAt: string | null;
  perks: string[];
  urgent: boolean;
  mediums: string[];
  requiredTraining: string[];
  campus: string;
  pupils: string;
  perkKeys: string[];
}

export interface ApplyQuestion {
  id: string;
  label: string;
  kind: 'text' | 'choice';
  options?: string[];
  required: boolean;
}

export interface Job extends JobSummary {
  summary: string;
  about: string[];
  responsibilities: string[];
  requirements: string[];
  benefits: string[];
  hours: string;
  startDate: string;
  questions: ApplyQuestion[];
}

export interface Facet {
  value: string;
  count: number;
}

export interface JobPage {
  items: JobSummary[];
  total: number;
  facets: {
    role: Facet[];
    subject: Facet[];
    board: Facet[];
    city: Facet[];
    experience: Facet[];
    type: Facet[];
    medium: Facet[];
    campus: Facet[];
    pupils: Facet[];
    perk: Facet[];
    posted: Facet[];
    urgent: number;
    salary: { min: number; max: number };
  };
  nextCursor: string | null;
}

export interface JobFilter {
  q?: string | undefined;
  role?: string | undefined;
  subject?: string | undefined;
  board?: string | undefined;
  city?: string | undefined;
  experience?: string | undefined;
  type?: string | undefined;
  medium?: string | undefined;
  campus?: string | undefined;
  pupils?: string | undefined;
  perk?: string | undefined;
  posted?: string | undefined;
  urgent?: boolean | undefined;
  minSalary?: number | undefined;
  sort?: string | undefined;
  cursor?: string | undefined;
}

type FacetKey = 'role' | 'subject' | 'board' | 'city' | 'experience' | 'type' | 'medium' | 'campus' | 'pupils' | 'perk' | 'posted' | 'urgent';

const fold = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ');

const same = (a: string | null, b: string): boolean => a?.toLowerCase() === b.toLowerCase();

/** Whether a job's experience range meets a band at all. */
export function inBand(exp: JobSummary['experience'], band: ExperienceBand): boolean {
  const b = EXPERIENCE_BANDS[band];
  return exp.minYears < b.max && (exp.maxYears ?? 99) >= b.min;
}

function matchesText(j: Job, q: string): boolean {
  const hay = fold([j.title, j.subject ?? '', j.level ?? '', j.school.name, j.school.city, j.school.state, j.role, j.summary].join(' '));
  return fold(q)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

/** Whether a job was published within the last `days` days of `now`. */
function postedWithin(j: JobSummary, days: number, now: number): boolean {
  return Date.parse(j.postedAt) >= now - days * DAY;
}

function matches(j: Job, f: JobFilter, now: number, skip?: FacetKey): boolean {
  if (f.q && !matchesText(j, f.q)) return false;
  if (skip !== 'role' && f.role && j.role !== f.role) return false;
  if (skip !== 'subject' && f.subject && !same(j.subject, f.subject)) return false;
  if (skip !== 'board' && f.board && j.school.board !== f.board) return false;
  if (skip !== 'city' && f.city && !same(j.school.city, f.city)) return false;
  if (skip !== 'experience' && f.experience && !inBand(j.experience, f.experience as ExperienceBand)) return false;
  if (skip !== 'type' && f.type && j.type !== f.type) return false;
  if (skip !== 'medium' && f.medium && !j.mediums.includes(f.medium)) return false;
  if (skip !== 'campus' && f.campus && j.campus !== f.campus) return false;
  if (skip !== 'pupils' && f.pupils && j.pupils !== f.pupils) return false;
  if (skip !== 'perk' && f.perk && !j.perkKeys.includes(f.perk)) return false;
  if (skip !== 'posted' && f.posted && !postedWithin(j, Number(f.posted), now)) return false;
  if (skip !== 'urgent' && f.urgent && !j.urgent) return false;
  if (f.minSalary && j.salary.maxMonthly < f.minSalary) return false;
  return true;
}

function count(values: string[]): Facet[] {
  const seen = new Map<string, number>();
  for (const v of values) seen.set(v, (seen.get(v) ?? 0) + 1);
  return [...seen.entries()].map(([value, n]) => ({ value, count: n })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

export const summaryOf = (j: Job): JobSummary => ({
  id: j.id,
  slug: j.slug,
  title: j.title,
  role: j.role,
  family: j.family,
  subject: j.subject,
  level: j.level,
  school: j.school,
  type: j.type,
  salary: j.salary,
  experience: j.experience,
  openings: j.openings,
  postedAt: j.postedAt,
  closesAt: j.closesAt,
  perks: j.perks,
  urgent: j.urgent,
  mediums: j.mediums,
  requiredTraining: j.requiredTraining,
  campus: j.campus,
  pupils: j.pupils,
  perkKeys: j.perkKeys,
});

const newestFirst = <T extends { postedAt: string }>(list: T[]): T[] => [...list].sort((a, b) => b.postedAt.localeCompare(a.postedAt));

/**
 * Filters applied, newest or best-paid first, a page behind an opaque cursor,
 * and each facet counted with every other filter applied but its own - so a
 * visitor sees how many PGT jobs there are in Pune before choosing Pune.
 */
export function searchJobs(all: readonly Job[], f: JobFilter, limit: number, now: number = Date.now()): JobPage {
  const hits = all.filter((j) => matches(j, f, now));
  const sorted =
    f.sort === 'salary'
      ? [...hits].sort((a, b) => b.salary.maxMonthly - a.salary.maxMonthly || b.postedAt.localeCompare(a.postedAt))
      : newestFirst(hits);
  const offset = f.cursor && /^o[0-9]{1,6}$/.test(f.cursor) ? Number(f.cursor.slice(1)) : 0;
  const facetOf = (key: FacetKey, value: (j: Job) => string[]) => count(all.filter((j) => matches(j, f, now, key)).flatMap(value));
  const salaries = all.flatMap((j) => [j.salary.minMonthly, j.salary.maxMonthly]);
  return {
    items: sorted.slice(offset, offset + limit).map(summaryOf),
    total: hits.length,
    nextCursor: offset + limit < sorted.length ? `o${offset + limit}` : null,
    facets: {
      role: facetOf('role', (j) => [j.role]),
      subject: facetOf('subject', (j) => (j.subject ? [j.subject] : [])),
      board: facetOf('board', (j) => [j.school.board]),
      city: facetOf('city', (j) => (j.school.city ? [j.school.city] : [])),
      experience: facetOf('experience', (j) => (Object.keys(EXPERIENCE_BANDS) as ExperienceBand[]).filter((b) => inBand(j.experience, b))),
      type: facetOf('type', (j) => [j.type]),
      medium: facetOf('medium', (j) => j.mediums),
      campus: facetOf('campus', (j) => [j.campus]),
      pupils: facetOf('pupils', (j) => [j.pupils]),
      perk: facetOf('perk', (j) => j.perkKeys),
      posted: POSTED_WITHIN.map((d) => ({ value: d, count: all.filter((j) => matches(j, f, now, 'posted') && postedWithin(j, Number(d), now)).length })),
      urgent: all.filter((j) => matches(j, f, now, 'urgent') && j.urgent).length,
      salary: salaries.length ? { min: Math.min(...salaries), max: Math.max(...salaries) } : { min: 0, max: 0 },
    },
  };
}

export function statsOf(jobs: readonly JobSummary[], now: number): { openJobs: number; schools: number; cities: number; newThisWeek: number } {
  const week = now - 7 * 24 * 3600 * 1000;
  return {
    openJobs: jobs.reduce((n, j) => n + j.openings, 0),
    schools: new Set(jobs.map((j) => j.school.slug)).size,
    cities: new Set(jobs.map((j) => j.school.city).filter(Boolean)).size,
    newThisWeek: jobs.filter((j) => Date.parse(j.postedAt) >= week).length,
  };
}

/** Two letters for a crest: "St. Clare's Convent School" -> "SC". */
export function initialsOf(name: string): string {
  const words = name
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}]/gu, ''))
    .filter((w) => w.length > 0 && !/^(the|of|and|school|st|sri|shri)$/i.test(w));
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || (name[0] ?? '?').toUpperCase();
}

/** One of six palettes, the same one every time for the same school. */
export function paletteOf(slug: string): number {
  let hash = 0;
  for (const ch of slug) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) % 9973;
  return hash % 6;
}

/** "PGT Physics, Greenwood" -> "pgt-physics-greenwood-3f9a1c". The tail keeps it unique without a lookup. */
export function postingSlug(title: string, school: string, tail: string): string {
  const words = `${title} ${school}`
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100)
    .replace(/-+$/g, '');
  return words ? `${words}-${tail}` : `job-${tail}`;
}

/**
 * The answers to a job's own questions, or the id of the first that is wrong.
 * An answer to a question the job does not ask is dropped, so what a school
 * reads is only ever what it asked.
 */
export function checkAnswers(questions: readonly ApplyQuestion[], raw: Record<string, unknown>): { ok: Record<string, string> } | { wrong: string } {
  const ok: Record<string, string> = {};
  for (const q of questions) {
    const value = raw[q.id];
    const answer = typeof value === 'string' ? value.trim() : '';
    if (answer.length > 1000 || (q.required && !answer)) return { wrong: q.id };
    if (q.kind === 'choice' && answer && !(q.options ?? []).includes(answer)) return { wrong: q.id };
    if (answer) ok[q.id] = answer;
  }
  return { ok };
}
