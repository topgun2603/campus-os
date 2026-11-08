/**
 * The careers portal's data, as the site reads it (S4-PUB-29, S4-API-49).
 *
 * Shaped like the `/v1/careers/*` API: the job board with its facets, a job
 * by slug, a school by slug, and the signed-in candidate's profile and
 * applications. Every read goes to API_URL and the pages draw their honest
 * error and empty states.
 *
 * Every read goes from this site's own server to the API (the API has no
 * CORS, the browser never holds a token). A read never throws: it returns
 * one of the states a screen draws, so a page cannot forget the API being
 * down - the type makes it handle `error` the same way it handles `ok`.
 */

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
  founded: number | null;
  /** As the school states it; null where it does not say. */
  students: number | null;
  staff: number | null;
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

/** That there is a photo; the bytes are at PHOTO_PATH, and updatedAt busts the cache. */
export interface CandidatePhoto {
  updatedAt: string;
}

/** The photo's URL on this site. A new photo is a new URL, so the browser's copy is never stale. */
export const photoSrc = (photo: CandidatePhoto): string => `/api/careers/me/photo?v=${encodeURIComponent(photo.updatedAt)}`;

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
  photo: CandidatePhoto | null;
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
  /** When Campus OS took the job off the network while this was live. The school still has it. */
  postingRemovedAt: string | null;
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
  /** The clock, for "posted 2 hours ago". Read by the page loaders. */
  now?: number;
}

export const apiBase = (): string => process.env['API_URL'] ?? 'http://127.0.0.1:3000';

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

export const listJobs = (query: JobQuery, opts: ApiOptions = {}, limit = 20) =>
  read<JobPage>(`/v1/careers/jobs?${apiJobParams(query, limit).toString()}`, opts);

export function getJob(slug: string, opts: ApiOptions = {}): Promise<Loaded<Job>> {
  if (!SLUG_RE.test(slug) || slug.length > 120) return Promise.resolve({ kind: 'notFound' });
  return read<Job>(`/v1/careers/jobs/${encodeURIComponent(slug)}`, opts);
}

export function getSchool(slug: string, opts: ApiOptions = {}): Promise<Loaded<School>> {
  if (!SLUG_RE.test(slug) || slug.length > 120) return Promise.resolve({ kind: 'notFound' });
  return read<School>(`/v1/careers/schools/${encodeURIComponent(slug)}`, opts);
}

export const listSchools = (opts: ApiOptions = {}) =>
  read<{ items: (SchoolRef & { openJobs: number })[] }>('/v1/careers/schools', opts);

export const getStats = (opts: ApiOptions = {}) => read<CareersStats>('/v1/careers/stats', { revalidate: 300, ...opts });

// ---------------------------------------------------- the candidate's own

/** The signed-in candidate. Bearer reads: never cached. */
export const getMe = (token: string, opts: ApiOptions = {}) => read<Candidate>('/v1/careers/me', opts, token);

export const listMyApplications = (token: string, opts: ApiOptions = {}) =>
  read<ApplicationList>('/v1/careers/me/applications', opts, token);

/** The paths the writes go to, so the BFF and its tests agree on them. */
export const WRITE_PATHS = {
  profile: '/v1/careers/me/profile',
  resume: '/v1/careers/me/resume',
  photo: '/v1/careers/me/photo',
  apply: (slug: string) => `/v1/careers/jobs/${encodeURIComponent(slug)}/applications`,
  withdraw: (id: string) => `/v1/careers/me/applications/${encodeURIComponent(id)}/withdraw`,
  report: (slug: string) => `/v1/careers/jobs/${encodeURIComponent(slug)}/reports`,
} as const;

// ------------------------------------------------------- input validation

const clean = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/[ \t]+/g, ' ');
  return s.length <= max ? s : null;
};

export type InputError = { field: string };

/** Why a candidate may report a job: the API's own list, in the order the form shows them. */
export const REPORT_REASONS = ['misleading', 'fake_job', 'asks_for_money', 'discriminatory', 'inappropriate', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export interface ReportInput {
  reason: ReportReason;
  details?: string;
}

/** A report as the page sent it: one of the fixed reasons, and details of up to 1000 characters if any. */
export function checkReport(raw: unknown): ReportInput | InputError {
  const o = (raw ?? {}) as Record<string, unknown>;
  const reason = REPORT_REASONS.find((r) => r === o['reason']);
  if (!reason) return { field: 'reason' };
  const details = o['details'] === undefined || o['details'] === null ? '' : clean(o['details'], 1000);
  if (details === null) return { field: 'details' };
  return details ? { reason, details } : { reason };
}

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
