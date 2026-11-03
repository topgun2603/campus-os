/**
 * The careers portal's data, as the site reads it (S4-PUB-29).
 *
 * Shaped like the `/v1/careers/*` API that S4-API-49 will build: the job
 * board with its facets, a job by slug, a school by slug, and the signed-in
 * candidate's profile and applications. Until that API exists, setting
 * `CAREERS_DEMO=1` answers every read from the typed fixture in
 * ./fixtures, and the layout shows a "Demo data" badge. Without it, every read
 * goes to API_URL and the pages draw their honest error and empty states.
 * S4-API-49 deletes the fixture and the demo switch; nothing above this file
 * changes.
 *
 * Every read goes from this site's own server to the API (the API has no
 * CORS, the browser never holds a token). A read never throws: it returns
 * one of the states a screen draws, so a page cannot forget the API being
 * down - the type makes it handle `error` the same way it handles `ok`.
 */
import { fixtureJobs, fixtureSchools } from './fixtures/index.ts';

// ------------------------------------------------------------------ types

export const BOARDS = ['cbse', 'icse', 'state'] as const;
export type Board = (typeof BOARDS)[number];

export const JOB_TYPES = ['full_time', 'part_time', 'contract'] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const ROLE_FAMILIES = ['teaching', 'leadership', 'support', 'operations'] as const;
export type RoleFamily = (typeof ROLE_FAMILIES)[number];

/** The roles schools post for. A key, so the label can be translated and the facet counted. */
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
export type Role = (typeof ROLES)[number];

/** Experience bands the board filters by, in years. */
export const EXPERIENCE_BANDS = {
  fresher: { min: 0, max: 1 },
  '1-3': { min: 1, max: 3 },
  '3-6': { min: 3, max: 6 },
  '6-10': { min: 6, max: 10 },
  '10+': { min: 10, max: 99 },
} as const satisfies Record<string, { min: number; max: number }>;
export type ExperienceBand = keyof typeof EXPERIENCE_BANDS;

export const SORTS = ['newest', 'salary'] as const;
export type Sort = (typeof SORTS)[number];

/** A school's face without a logo: two letters on one of six crest palettes. */
export interface Crest {
  initials: string;
  palette: number;
}

export interface SchoolRef {
  slug: string;
  name: string;
  city: string;
  state: string;
  board: Board;
  crest: Crest;
}

/** Monthly, in whole rupees. Schools on the network must show a band (ADR-0026 as amended). */
export interface SalaryBand {
  minMonthly: number;
  maxMonthly: number;
}

export interface JobSummary {
  id: string;
  slug: string;
  title: string;
  role: Role;
  family: RoleFamily;
  subject: string | null;
  /** "Classes 11-12", "Pre-primary", or null where it does not apply. */
  level: string | null;
  school: SchoolRef;
  type: JobType;
  salary: SalaryBand;
  experience: { minYears: number; maxYears: number | null };
  openings: number;
  postedAt: string;
  closesAt: string | null;
  /** The two or three things a candidate scans for: housing, PF, a fee waiver. */
  perks: string[];
  urgent: boolean;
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

export interface JobFacets {
  role: Facet[];
  subject: Facet[];
  board: Facet[];
  city: Facet[];
  experience: Facet[];
  type: Facet[];
  /** The board's salary range, for the slider's ends. */
  salary: { min: number; max: number };
}

export interface JobPage {
  items: JobSummary[];
  total: number;
  facets: JobFacets;
  nextCursor: string | null;
}

export interface School extends SchoolRef {
  tagline: string;
  about: string[];
  founded: number;
  students: number;
  staff: number;
  classes: string;
  address: string;
  facts: { label: string; value: string }[];
  jobs: JobSummary[];
}

export interface CareersStats {
  openJobs: number;
  schools: number;
  cities: number;
  newThisWeek: number;
}

export interface Resume {
  fileName: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface Candidate {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  headline: string;
  city: string;
  experienceYears: number;
  subjects: string[];
  boards: Board[];
  qualifications: string[];
  about: string;
  expectedMonthly: number | null;
  noticeDays: number;
  resume: Resume | null;
}

export type ProfileInput = Pick<
  Candidate,
  'fullName' | 'headline' | 'city' | 'experienceYears' | 'subjects' | 'boards' | 'qualifications' | 'about' | 'expectedMonthly' | 'noticeDays'
>;

export const APPLICATION_STATUSES = [
  'submitted',
  'viewed',
  'shortlisted',
  'interview',
  'offered',
  'hired',
  'not_selected',
  'withdrawn',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export interface ApplicationStep {
  status: ApplicationStatus;
  at: string;
  note: string | null;
}

export interface Application {
  id: string;
  job: JobSummary;
  status: ApplicationStatus;
  submittedAt: string;
  timeline: ApplicationStep[];
  interviewAt: string | null;
  coverNote: string;
}

export interface ApplicationList {
  items: Application[];
}

export interface ApplyInput {
  coverNote: string;
  expectedMonthly: number | null;
  noticeDays: number;
  answers: Record<string, string>;
  idempotencyKey: string;
}

/**
 * What a read came back as. `noPermission` is a 401 or 403: a signed-out
 * visitor asking for their applications, or a school's posting the network
 * has paused.
 */
export type Loaded<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'notFound' }
  | { kind: 'noPermission' }
  | { kind: 'error'; reason: 'unreachable' | 'busy' | 'server' | 'invalid' };

export type FetchLike = (input: string, init?: RequestInit & { next?: { revalidate?: number } }) => Promise<Response>;

export interface ApiOptions {
  /** The API base. From API_URL, never a literal in a page. */
  baseUrl?: string;
  /** Injected in tests; the global fetch otherwise. */
  fetch?: FetchLike;
  /** Seconds the server may reuse a public read. */
  revalidate?: number;
  timeoutMs?: number;
  /** Answer from the fixture. Defaults to CAREERS_DEMO=1. */
  demo?: boolean;
  /** The clock, for the fixture's "posted 2 hours ago". */
  now?: number;
}

export const apiBase = (): string => process.env['API_URL'] ?? 'http://127.0.0.1:3000';

/** Whether this server answers from the demo fixture instead of the API. */
export const isDemo = (opts: ApiOptions = {}): boolean => opts.demo ?? process.env['CAREERS_DEMO'] === '1';

/** An HTTP status as the screen state it draws. */
export function stateOf<T>(status: number): Loaded<T> | null {
  if (status === 404) return { kind: 'notFound' };
  if (status === 401 || status === 403) return { kind: 'noPermission' };
  if (status === 429) return { kind: 'error', reason: 'busy' };
  if (status === 400 || status === 422) return { kind: 'error', reason: 'invalid' };
  if (status < 200 || status >= 300) return { kind: 'error', reason: 'server' };
  return null;
}

async function read<T>(path: string, opts: ApiOptions = {}, bearer?: string): Promise<Loaded<T>> {
  const doFetch: FetchLike = opts.fetch ?? ((input, init) => fetch(input, init));
  let response: Response;
  try {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (bearer) headers['authorization'] = `Bearer ${bearer}`;
    response = await doFetch(`${opts.baseUrl ?? apiBase()}${path}`, {
      headers,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 6000),
      ...(bearer ? { cache: 'no-store' as const } : { next: { revalidate: opts.revalidate ?? 60 } }),
    });
  } catch {
    return { kind: 'error', reason: 'unreachable' };
  }
  const refused = stateOf<T>(response.status);
  if (refused) return refused;
  try {
    return { kind: 'ok', data: (await response.json()) as T };
  } catch {
    return { kind: 'error', reason: 'server' };
  }
}

// -------------------------------------------------------------- the query

export interface JobQuery {
  q: string;
  role: Role | null;
  subject: string | null;
  board: Board | null;
  city: string | null;
  experience: ExperienceBand | null;
  type: JobType | null;
  /** Monthly rupees: jobs whose band reaches at least this. */
  minSalary: number | null;
  sort: Sort | null;
  cursor: string | null;
}

export const EMPTY_QUERY: JobQuery = {
  q: '',
  role: null,
  subject: null,
  board: null,
  city: null,
  experience: null,
  type: null,
  minSalary: null,
  sort: null,
  cursor: null,
};

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const WORDS_RE = /^[\p{L}\p{N} .&'-]{1,60}$/u;
const CURSOR_RE = /^[A-Za-z0-9_-]{1,100}$/;

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? '') : (v ?? '')).trim();
const pick = <T extends string>(list: readonly T[], v: string): T | null => ((list as readonly string[]).includes(v) ? (v as T) : null);

/**
 * The URL's search parameters, made safe. Anything the API would refuse is
 * dropped here rather than sent, so a hand-edited link shows results instead
 * of an error page.
 */
export function parseJobQuery(params: Record<string, string | string[] | undefined>): JobQuery {
  const q = one(params['q']).replace(/\s+/g, ' ').slice(0, 100);
  const subject = one(params['subject']);
  const city = one(params['city']);
  const experience = one(params['experience']);
  const salary = Number.parseInt(one(params['minSalary']), 10);
  const sort = one(params['sort']);
  const cursor = one(params['cursor']);
  return {
    q,
    role: pick(ROLES, one(params['role'])),
    subject: WORDS_RE.test(subject) ? subject : null,
    board: pick(BOARDS, one(params['board'])),
    city: WORDS_RE.test(city) ? city : null,
    experience: Object.hasOwn(EXPERIENCE_BANDS, experience) ? (experience as ExperienceBand) : null,
    type: pick(JOB_TYPES, one(params['type'])),
    minSalary: Number.isFinite(salary) && salary > 0 && salary <= 1_000_000 ? salary : null,
    sort: pick(SORTS, sort),
    cursor: CURSOR_RE.test(cursor) ? cursor : null,
  };
}

const QUERY_KEYS = ['q', 'role', 'subject', 'board', 'city', 'experience', 'type', 'minSalary', 'sort', 'cursor'] as const;

function toParams(query: JobQuery): URLSearchParams {
  const out = new URLSearchParams();
  for (const k of QUERY_KEYS) {
    const v = query[k];
    if (v !== null && v !== '') out.set(k, String(v));
  }
  return out;
}

/** The query string the API takes. */
export function apiJobParams(query: JobQuery, limit = 20): URLSearchParams {
  const out = toParams(query);
  out.set('limit', String(limit));
  return out;
}

/** The site's own link for the board, with filters changed. `null` removes one. A change resets the page. */
export function jobsHref(query: JobQuery, change: Partial<JobQuery> = {}): string {
  const s = toParams({ ...query, cursor: null, ...change }).toString();
  return s ? `/jobs?${s}` : '/jobs';
}

export const isFiltered = (q: JobQuery): boolean =>
  Boolean(q.q || q.role || q.subject || q.board || q.city || q.experience || q.type || q.minSalary);

export const activeFilterCount = (q: JobQuery): number =>
  [q.role, q.subject, q.board, q.city, q.experience, q.type, q.minSalary].filter((v) => v !== null).length;

// ------------------------------------------------------------------ reads

export function listJobs(query: JobQuery, opts: ApiOptions = {}, limit = 20): Promise<Loaded<JobPage>> {
  if (isDemo(opts)) return Promise.resolve({ kind: 'ok', data: searchFixture(query, opts.now ?? Date.now(), limit) });
  return read<JobPage>(`/v1/careers/jobs?${apiJobParams(query, limit).toString()}`, opts);
}

export function getJob(slug: string, opts: ApiOptions = {}): Promise<Loaded<Job>> {
  if (!SLUG_RE.test(slug) || slug.length > 120) return Promise.resolve({ kind: 'notFound' });
  if (isDemo(opts)) {
    const job = fixtureJobs(opts.now ?? Date.now()).find((j) => j.slug === slug);
    return Promise.resolve(job ? { kind: 'ok', data: job } : { kind: 'notFound' });
  }
  return read<Job>(`/v1/careers/jobs/${encodeURIComponent(slug)}`, opts);
}

export function getSchool(slug: string, opts: ApiOptions = {}): Promise<Loaded<School>> {
  if (!SLUG_RE.test(slug) || slug.length > 120) return Promise.resolve({ kind: 'notFound' });
  if (isDemo(opts)) {
    const now = opts.now ?? Date.now();
    const school = fixtureSchools().find((s) => s.slug === slug);
    if (!school) return Promise.resolve({ kind: 'notFound' });
    const jobs = newestFirst(fixtureJobs(now).filter((j) => j.school.slug === slug)).map(summaryOf);
    return Promise.resolve({ kind: 'ok', data: { ...school, jobs } });
  }
  return read<School>(`/v1/careers/schools/${encodeURIComponent(slug)}`, opts);
}

export function listSchools(opts: ApiOptions = {}): Promise<Loaded<{ items: (SchoolRef & { openJobs: number })[] }>> {
  if (isDemo(opts)) {
    const jobs = fixtureJobs(opts.now ?? Date.now());
    const items = fixtureSchools().map((s) => ({ ...refOf(s), openJobs: jobs.filter((j) => j.school.slug === s.slug).length }));
    return Promise.resolve({ kind: 'ok', data: { items } });
  }
  return read(`/v1/careers/schools`, opts);
}

export function getStats(opts: ApiOptions = {}): Promise<Loaded<CareersStats>> {
  if (isDemo(opts)) return Promise.resolve({ kind: 'ok', data: statsOf(fixtureJobs(opts.now ?? Date.now()), opts.now ?? Date.now()) });
  return read<CareersStats>('/v1/careers/stats', { revalidate: 300, ...opts });
}

// ---------------------------------------------------- the candidate's own

/** The signed-in candidate. Bearer reads: never cached. */
export const getMe = (token: string, opts: ApiOptions = {}) => read<Candidate>('/v1/careers/me', opts, token);

export const listMyApplications = (token: string, opts: ApiOptions = {}) =>
  read<ApplicationList>('/v1/careers/me/applications', opts, token);

/** The paths the writes go to, so the BFF and its tests agree on them. */
export const WRITE_PATHS = {
  profile: '/v1/careers/me/profile',
  resume: '/v1/careers/me/resume',
  apply: (slug: string) => `/v1/careers/jobs/${encodeURIComponent(slug)}/applications`,
  withdraw: (id: string) => `/v1/careers/me/applications/${encodeURIComponent(id)}/withdraw`,
} as const;

// ------------------------------------------------------- input validation

const clean = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/[ \t]+/g, ' ');
  return s.length <= max ? s : null;
};

export type InputError = { field: string };

/** An application as the page sent it, checked before the API is asked. */
export function checkApply(raw: unknown, questions: ApplyQuestion[] = []): ApplyInput | InputError {
  const o = (raw ?? {}) as Record<string, unknown>;
  const coverNote = clean(o['coverNote'], 2000);
  if (coverNote === null) return { field: 'coverNote' };
  const expected = o['expectedMonthly'];
  const expectedMonthly =
    expected === null || expected === undefined || expected === ''
      ? null
      : typeof expected === 'number' && Number.isInteger(expected) && expected >= 5000 && expected <= 1_000_000
        ? expected
        : undefined;
  if (expectedMonthly === undefined) return { field: 'expectedMonthly' };
  const notice = o['noticeDays'];
  if (typeof notice !== 'number' || !Number.isInteger(notice) || notice < 0 || notice > 180) return { field: 'noticeDays' };
  const rawAnswers = (o['answers'] ?? {}) as Record<string, unknown>;
  const answers: Record<string, string> = {};
  for (const q of questions) {
    const a = clean(rawAnswers[q.id], 1000);
    if (a === null || (q.required && !a)) return { field: `answers.${q.id}` };
    if (q.kind === 'choice' && a && !(q.options ?? []).includes(a)) return { field: `answers.${q.id}` };
    if (a) answers[q.id] = a;
  }
  const key = o['idempotencyKey'];
  if (typeof key !== 'string' || !/^[A-Za-z0-9-]{8,100}$/.test(key)) return { field: 'idempotencyKey' };
  return { coverNote, expectedMonthly, noticeDays: notice, answers, idempotencyKey: key };
}

/** A profile as the page sent it. */
export function checkProfile(raw: unknown): ProfileInput | InputError {
  const o = (raw ?? {}) as Record<string, unknown>;
  const fullName = clean(o['fullName'], 120);
  if (!fullName) return { field: 'fullName' };
  const headline = clean(o['headline'], 140);
  if (headline === null) return { field: 'headline' };
  const city = clean(o['city'], 60);
  if (city === null) return { field: 'city' };
  const years = o['experienceYears'];
  if (typeof years !== 'number' || !Number.isInteger(years) || years < 0 || years > 50) return { field: 'experienceYears' };
  const list = (v: unknown, max: number): string[] | null =>
    Array.isArray(v) && v.length <= 20 && v.every((s) => typeof s === 'string' && s.trim().length > 0 && s.length <= max)
      ? v.map((s: string) => s.trim())
      : null;
  const subjects = list(o['subjects'], 60);
  if (!subjects) return { field: 'subjects' };
  const boards = list(o['boards'], 10);
  if (!boards || !boards.every((b) => (BOARDS as readonly string[]).includes(b))) return { field: 'boards' };
  const qualifications = list(o['qualifications'], 120);
  if (!qualifications) return { field: 'qualifications' };
  const about = clean(o['about'], 2000);
  if (about === null) return { field: 'about' };
  const exp = o['expectedMonthly'];
  const expectedMonthly = exp === null || exp === undefined ? null : typeof exp === 'number' && Number.isInteger(exp) && exp >= 5000 && exp <= 1_000_000 ? exp : undefined;
  if (expectedMonthly === undefined) return { field: 'expectedMonthly' };
  const notice = o['noticeDays'];
  if (typeof notice !== 'number' || !Number.isInteger(notice) || notice < 0 || notice > 180) return { field: 'noticeDays' };
  return { fullName, headline, city, experienceYears: years, subjects, boards: boards as Board[], qualifications, about, expectedMonthly, noticeDays: notice };
}

export const isInputError = (v: unknown): v is InputError => typeof v === 'object' && v !== null && 'field' in v && Object.keys(v).length === 1;

// ------------------------------------------------------ the fixture's search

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
});

const refOf = (s: SchoolRef): SchoolRef => ({ slug: s.slug, name: s.name, city: s.city, state: s.state, board: s.board, crest: s.crest });

const newestFirst = <T extends { postedAt: string }>(list: T[]): T[] => [...list].sort((a, b) => b.postedAt.localeCompare(a.postedAt));

/** Whether a job's experience range meets a band at all. */
export function inBand(exp: { minYears: number; maxYears: number | null }, band: ExperienceBand): boolean {
  const b = EXPERIENCE_BANDS[band];
  const max = exp.maxYears ?? 99;
  return exp.minYears < b.max && max >= b.min;
}

const fold = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ');

function matchesText(j: Job, q: string): boolean {
  if (!q) return true;
  const hay = fold([j.title, j.subject ?? '', j.level ?? '', j.school.name, j.school.city, j.school.state, j.role, j.summary].join(' '));
  return fold(q)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

type FacetKey = 'role' | 'subject' | 'board' | 'city' | 'experience' | 'type';

function matches(j: Job, q: JobQuery, skip?: FacetKey): boolean {
  if (!matchesText(j, q.q)) return false;
  if (skip !== 'role' && q.role && j.role !== q.role) return false;
  if (skip !== 'subject' && q.subject && j.subject?.toLowerCase() !== q.subject.toLowerCase()) return false;
  if (skip !== 'board' && q.board && j.school.board !== q.board) return false;
  if (skip !== 'city' && q.city && j.school.city.toLowerCase() !== q.city.toLowerCase()) return false;
  if (skip !== 'experience' && q.experience && !inBand(j.experience, q.experience)) return false;
  if (skip !== 'type' && q.type && j.type !== q.type) return false;
  if (q.minSalary && j.salary.maxMonthly < q.minSalary) return false;
  return true;
}

function count(values: string[]): Facet[] {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].map(([value, n]) => ({ value, count: n })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

/**
 * The board, answered from the fixture the way the API will: filters
 * applied, newest or best-paid first, twenty a page behind an opaque cursor,
 * and each facet counted with every other filter applied but its own - so a
 * visitor sees how many PGT jobs there are in Pune before choosing Pune.
 */
export function searchFixture(query: JobQuery, now: number, limit = 20): JobPage {
  const all = fixtureJobs(now);
  const hits = all.filter((j) => matches(j, query));
  const sorted =
    query.sort === 'salary'
      ? [...hits].sort((a, b) => b.salary.maxMonthly - a.salary.maxMonthly || b.postedAt.localeCompare(a.postedAt))
      : newestFirst(hits);
  const offset = query.cursor && /^o[0-9]{1,4}$/.test(query.cursor) ? Number(query.cursor.slice(1)) : 0;
  const page = sorted.slice(offset, offset + limit);
  const facetOf = (key: FacetKey, value: (j: Job) => string[]) => count(all.filter((j) => matches(j, query, key)).flatMap(value));
  const salaries = all.flatMap((j) => [j.salary.minMonthly, j.salary.maxMonthly]);
  return {
    items: page.map(summaryOf),
    total: hits.length,
    nextCursor: offset + limit < sorted.length ? `o${offset + limit}` : null,
    facets: {
      role: facetOf('role', (j) => [j.role]),
      subject: facetOf('subject', (j) => (j.subject ? [j.subject] : [])),
      board: facetOf('board', (j) => [j.school.board]),
      city: facetOf('city', (j) => [j.school.city]),
      experience: facetOf('experience', (j) =>
        (Object.keys(EXPERIENCE_BANDS) as ExperienceBand[]).filter((b) => inBand(j.experience, b)),
      ),
      type: facetOf('type', (j) => [j.type]),
      salary: { min: Math.min(...salaries), max: Math.max(...salaries) },
    },
  };
}

export function statsOf(jobs: JobSummary[], now: number): CareersStats {
  const week = now - 7 * 24 * 3600 * 1000;
  return {
    openJobs: jobs.reduce((n, j) => n + j.openings, 0),
    schools: new Set(jobs.map((j) => j.school.slug)).size,
    cities: new Set(jobs.map((j) => j.school.city)).size,
    newThisWeek: jobs.filter((j) => Date.parse(j.postedAt) >= week).length,
  };
}

// ------------------------------------------------------------- formatting

/** "₹48,000". Whole rupees in, Indian grouping out. */
export function rupees(amount: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);
}

/** "₹48k", "₹1.2L": the compact form a card has room for. */
export function shortRupees(amount: number): string {
  if (amount >= 100_000) return `₹${(amount / 100_000).toFixed(amount % 100_000 === 0 ? 0 : 1).replace(/\.0$/, '')}L`;
  if (amount >= 1000) return `₹${Math.round(amount / 1000)}k`;
  return `₹${amount}`;
}

/** "₹48k – ₹62k a month". */
export const salaryText = (s: SalaryBand): string =>
  s.minMonthly === s.maxMonthly ? shortRupees(s.minMonthly) : `${shortRupees(s.minMonthly)} – ${shortRupees(s.maxMonthly)}`;

/** "3–6 yrs", "Fresher", "10+ yrs". */
export function experienceText(e: { minYears: number; maxYears: number | null }): string {
  if (e.minYears === 0 && (e.maxYears ?? 0) <= 1) return 'Freshers welcome';
  if (e.maxYears === null) return `${e.minYears}+ yrs`;
  if (e.minYears === 0) return `Up to ${e.maxYears} yrs`;
  return `${e.minYears}–${e.maxYears} yrs`;
}

/** "Just now", "3h ago", "2d ago", "3w ago". */
export function postedAgo(iso: string, now = Date.now()): string {
  const mins = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return `${Math.round(days / 7)}w ago`;
}

/** Two letters for a crest: "St. Clare's Convent School" -> "SC". */
export function initials(name: string): string {
  const words = name
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}]/gu, ''))
    .filter((w) => w.length > 0 && !/^(the|of|and|school|st|sri|shri)$/i.test(w));
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || (name[0] ?? '?').toUpperCase();
}

/** How complete a profile is, 0-100: what a school sees before it opens the resume. */
export function completeness(c: Candidate): number {
  const checks = [
    c.fullName.length > 0,
    c.headline.length > 0,
    c.city.length > 0,
    c.subjects.length > 0,
    c.boards.length > 0,
    c.qualifications.length > 0,
    c.about.length >= 40,
    c.resume !== null,
    c.expectedMonthly !== null,
    c.phone !== null || c.email !== null,
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

/** An application a candidate can still take back. */
export const canWithdraw = (status: ApplicationStatus): boolean =>
  status === 'submitted' || status === 'viewed' || status === 'shortlisted' || status === 'interview';
