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

import { BOARD_LABEL, TRAINING_NAME } from './labels.ts';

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

/** The medium of instruction, the kind of campus and who the school teaches: what a teacher asks before the salary. */
export const MEDIUMS = ['english', 'hindi', 'regional'] as const;
export type Medium = (typeof MEDIUMS)[number];

export const CAMPUS_KINDS = ['day', 'residential', 'day_boarding'] as const;
export type CampusKind = (typeof CAMPUS_KINDS)[number];

export const SCHOOL_PUPILS = ['co_ed', 'girls', 'boys'] as const;
export type SchoolPupils = (typeof SCHOOL_PUPILS)[number];

/** The perks a posting states as keys, so the board can count and filter them. */
export const PERK_KEYS = ['pf', 'esi', 'gratuity', 'medical', 'housing', 'meals', 'transport', 'child_fee_waiver', 'paid_leave'] as const;
export type PerkKey = (typeof PERK_KEYS)[number];

/** "Posted within" the last 1, 7 or 30 days. */
export const POSTED_WITHIN = ['1', '7', '30'] as const;
export type PostedWithin = (typeof POSTED_WITHIN)[number];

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
  /** Medium of instruction, campus kind, the school's pupils, the training a teacher must hold and the perks as keys (S4-API-59). */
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

export interface JobFacets {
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
  /** Openings marked "hiring fast" that match the rest of the query. */
  urgent: number;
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

// ------------------------------------------- a profile in entries (S4-API-58)

export const EDUCATION_LEVELS = ['secondary', 'higher_secondary', 'diploma', 'bachelor', 'master', 'mphil', 'phd', 'other'] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];

/** Teacher training first, then the eligibility tests. A school's requirement names one of these. */
export const TRAINING_KINDS = ['bed', 'deled', 'ntt', 'montessori', 'bped', 'med', 'ctet_1', 'ctet_2', 'state_tet', 'net', 'set', 'other'] as const;
export type TrainingKind = (typeof TRAINING_KINDS)[number];

/** A state TET and "other" are meaningless without the candidate saying which. */
export const TRAINING_NEEDS_NAME: readonly TrainingKind[] = ['state_tet', 'other'];

export const GENDERS = ['female', 'male', 'other'] as const;
export type Gender = (typeof GENDERS)[number];

export const STUDY_MODES = ['regular', 'distance'] as const;
export type StudyMode = (typeof STUDY_MODES)[number];

/** 'YYYY-MM': a job starts and ends in a month; nobody remembers the day. */
export const MONTH_RE = /^(19[5-9][0-9]|20[0-9]{2})-(0[1-9]|1[0-2])$/;
const DATE_RE = /^(19[4-9][0-9]|20[0-9]{2})-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;

export interface EducationEntry {
  level: EducationLevel;
  degree: string;
  specialisation: string;
  institution: string;
  university: string;
  year: number | null;
  pursuing: boolean;
  score: string;
  mode: StudyMode | null;
}

export interface TrainingEntry {
  kind: TrainingKind;
  /** Which state's TET and which paper, or what "other" is. */
  name: string;
  institution: string;
  year: number | null;
  pursuing: boolean;
  score: string;
  validUntil: string | null;
}

export interface ExperienceEntry {
  school: string;
  city: string;
  title: string;
  role: Role | null;
  type: JobType;
  boards: Board[];
  subjects: string[];
  classes: string;
  from: string;
  to: string | null;
  current: boolean;
}

export interface Preferences {
  roles: Role[];
  jobTypes: JobType[];
  cities: string[];
  willingToRelocate: boolean;
}

export interface Candidate {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  headline: string;
  city: string;
  /** Derived by the API from the experience entries; read-only. */
  experienceYears: number;
  subjects: string[];
  boards: Board[];
  /** Derived by the API from education and training; read-only. */
  qualifications: string[];
  about: string;
  expectedMonthly: number | null;
  noticeDays: number;
  education: EducationEntry[];
  training: TrainingEntry[];
  experience: ExperienceEntry[];
  gender: Gender | null;
  /** YYYY-MM-DD. */
  dateOfBirth: string | null;
  languages: string[];
  skills: string[];
  preferences: Preferences;
  currentMonthly: number | null;
  /** Read-only, derived from the entries. */
  currentSchool: string | null;
  currentTitle: string | null;
  highestEducation: EducationLevel | null;
  trainingKinds: TrainingKind[];
  resume: Resume | null;
  photo: CandidatePhoto | null;
}

/** What the profile form saves. Years of experience and qualifications are derived by the API from the entries. */
export type ProfileInput = Pick<
  Candidate,
  | 'fullName'
  | 'headline'
  | 'city'
  | 'subjects'
  | 'boards'
  | 'about'
  | 'expectedMonthly'
  | 'noticeDays'
  | 'education'
  | 'training'
  | 'experience'
  | 'gender'
  | 'dateOfBirth'
  | 'languages'
  | 'skills'
  | 'preferences'
  | 'currentMonthly'
>;

// ---------------------------------------------------- months and durations

const monthIndex = (m: string): number => {
  const [y, mo] = m.split('-').map(Number);
  return (y as number) * 12 + ((mo as number) - 1);
};

/** 'YYYY-MM' for a moment, in UTC like the API. */
export const thisMonth = (now: Date): string => `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

/**
 * Months worked across all jobs, a month counted once however many jobs
 * filled it. The same sum the API makes for the years it stores, so the page
 * and the school agree.
 */
export function experienceMonths(entries: Pick<ExperienceEntry, 'from' | 'to'>[], now: Date = new Date()): number {
  const today = monthIndex(thisMonth(now));
  const spans = entries
    .filter((e) => MONTH_RE.test(e.from) && (e.to === null || MONTH_RE.test(e.to)))
    .map((e) => [monthIndex(e.from), e.to === null ? today : monthIndex(e.to)] as const)
    .sort((a, b) => a[0] - b[0]);
  let months = 0;
  let end = -Infinity;
  for (const [from, to] of spans) {
    const start = Math.max(from, end + 1);
    if (to >= start) months += to - start + 1;
    end = Math.max(end, to);
  }
  return months;
}

/** Months from a job's first month to its last, both counted: Jun 2018 to Nov 2024 is 77. */
export function jobMonths(e: Pick<ExperienceEntry, 'from' | 'to'>, now: Date = new Date()): number {
  const end = e.to === null ? monthIndex(thisMonth(now)) : monthIndex(e.to);
  return Math.max(0, end - monthIndex(e.from) + 1);
}

/** "6 yrs 5 mos", "1 yr", "8 mos". */
export function durationText(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const years = y === 1 ? '1 yr' : `${y} yrs`;
  const mos = m === 1 ? '1 mo' : `${m} mos`;
  if (y === 0) return mos;
  return m === 0 ? years : `${years} ${mos}`;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** "2018-06" -> "Jun 2018". */
export function monthText(m: string): string {
  if (!MONTH_RE.test(m)) return m;
  const [y, mo] = m.split('-');
  return `${MONTH_NAMES[Number(mo) - 1]} ${y}`;
}

/** "Jun 2018 – Present", "Jun 2018 – Mar 2021". */
export const monthRangeText = (e: Pick<ExperienceEntry, 'from' | 'to' | 'current'>): string =>
  `${monthText(e.from)} – ${e.current || e.to === null ? 'Present' : monthText(e.to)}`;

/**
 * Why the experience list cannot be saved, or null. The month a job ended is
 * required unless it is the current one, and only one job is current. The
 * API says the same; this lets the page say it first.
 */
export function experienceProblem(entries: ExperienceEntry[], now: Date = new Date()): { index: number; message: string } | null {
  const today = monthIndex(thisMonth(now));
  let current = -1;
  for (const [index, e] of entries.entries()) {
    if (e.current) {
      if (current >= 0) return { index, message: 'Only one job can be marked as current.' };
      current = index;
      if (e.to !== null) return { index, message: 'A current job has no end month.' };
    } else if (e.to === null) {
      return { index, message: 'Add the month this job ended, or mark it as your current job.' };
    }
    if (monthIndex(e.from) > today) return { index, message: 'A job cannot start in the future.' };
    if (e.to !== null && (monthIndex(e.to) < monthIndex(e.from) || monthIndex(e.to) > today)) {
      return { index, message: 'The end month must be after the start and not in the future.' };
    }
  }
  return null;
}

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
  medium: Medium | null;
  campus: CampusKind | null;
  pupils: SchoolPupils | null;
  perk: PerkKey | null;
  posted: PostedWithin | null;
  /** Only the openings marked "hiring fast". */
  urgent: boolean;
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
  medium: null,
  campus: null,
  pupils: null,
  perk: null,
  posted: null,
  urgent: false,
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
    medium: pick(MEDIUMS, one(params['medium'])),
    campus: pick(CAMPUS_KINDS, one(params['campus'])),
    pupils: pick(SCHOOL_PUPILS, one(params['pupils'])),
    perk: pick(PERK_KEYS, one(params['perk'])),
    posted: pick(POSTED_WITHIN, one(params['posted'])),
    urgent: one(params['urgent']) === 'true',
    minSalary: Number.isFinite(salary) && salary > 0 && salary <= 1_000_000 ? salary : null,
    sort: pick(SORTS, sort),
    cursor: CURSOR_RE.test(cursor) ? cursor : null,
  };
}

const QUERY_KEYS = ['q', 'role', 'subject', 'board', 'city', 'experience', 'type', 'medium', 'campus', 'pupils', 'perk', 'posted', 'urgent', 'minSalary', 'sort', 'cursor'] as const;

function toParams(query: JobQuery): URLSearchParams {
  const out = new URLSearchParams();
  for (const k of QUERY_KEYS) {
    const v = query[k];
    if (v !== null && v !== '' && v !== false) out.set(k, String(v));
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
  Boolean(q.q || q.role || q.subject || q.board || q.city || q.experience || q.type || q.medium || q.campus || q.pupils || q.perk || q.posted || q.urgent || q.minSalary);

export const activeFilterCount = (q: JobQuery): number =>
  [q.role, q.subject, q.board, q.city, q.experience, q.type, q.medium, q.campus, q.pupils, q.perk, q.posted, q.minSalary].filter((v) => v !== null).length + (q.urgent ? 1 : 0);

// ------------------------------------------------------------------ reads

export const listJobs = (query: JobQuery, opts: ApiOptions = {}, limit = 20) =>
  read<JobPage>(`/v1/careers/jobs?${apiJobParams(query, limit).toString()}`, opts).then((r): Loaded<JobPage> => (r.kind === 'ok' ? { kind: 'ok', data: normaliseJobPage(r.data) } : r));

export function getJob(slug: string, opts: ApiOptions = {}): Promise<Loaded<Job>> {
  if (!SLUG_RE.test(slug) || slug.length > 120) return Promise.resolve({ kind: 'notFound' });
  return read<Job>(`/v1/careers/jobs/${encodeURIComponent(slug)}`, opts).then((r): Loaded<Job> => (r.kind === 'ok' ? { kind: 'ok', data: normaliseJob(r.data) } : r));
}

export function getSchool(slug: string, opts: ApiOptions = {}): Promise<Loaded<School>> {
  if (!SLUG_RE.test(slug) || slug.length > 120) return Promise.resolve({ kind: 'notFound' });
  return read<School>(`/v1/careers/schools/${encodeURIComponent(slug)}`, opts).then((r): Loaded<School> => (r.kind === 'ok' ? { kind: 'ok', data: { ...r.data, jobs: arr<JobSummary>(r.data.jobs).map(normaliseJob) } } : r));
}

export const listSchools = (opts: ApiOptions = {}) =>
  read<{ items: (SchoolRef & { openJobs: number })[] }>('/v1/careers/schools', opts);

export const getStats = (opts: ApiOptions = {}) => read<CareersStats>('/v1/careers/stats', { revalidate: 300, ...opts });

// ---------------------------------------------------- the candidate's own

/** The signed-in candidate. Bearer reads: never cached. */
export const getMe = (token: string, opts: ApiOptions = {}) => read<unknown>('/v1/careers/me', opts, token).then((r): Loaded<Candidate> => (r.kind === 'ok' ? { kind: 'ok', data: normaliseCandidate(r.data) } : r));

export const listMyApplications = (token: string, opts: ApiOptions = {}) =>
  read<ApplicationList>('/v1/careers/me/applications', opts, token).then(
    (r): Loaded<ApplicationList> => (r.kind === 'ok' ? { kind: 'ok', data: { ...r.data, items: arr<Application>(r.data.items).map((a) => (a.job ? { ...a, job: normaliseJob(a.job) } : a)) } } : r),
  );

/** The paths the writes go to, so the BFF and its tests agree on them. */
export const WRITE_PATHS = {
  profile: '/v1/careers/me/profile',
  resume: '/v1/careers/me/resume',
  photo: '/v1/careers/me/photo',
  apply: (slug: string) => `/v1/careers/jobs/${encodeURIComponent(slug)}/applications`,
  withdraw: (id: string) => `/v1/careers/me/applications/${encodeURIComponent(id)}/withdraw`,
  report: (slug: string) => `/v1/careers/jobs/${encodeURIComponent(slug)}/reports`,
} as const;

// ------------------------------------------------- an older API's candidate

function arr<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const numOrNull = (v: unknown): number | null => (typeof v === 'number' ? v : null);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const count = (v: unknown): number => (typeof v === 'number' ? v : 0);

/**
 * A job as the pages can rely on it. An API from before S4-API-59 sends none
 * of the school-and-perks fields; they become what such a school was: English
 * medium, a day school, co-ed, no required training, no stated perks.
 */
export function normaliseJob<T extends JobSummary>(raw: T): T {
  const o = raw as unknown as Record<string, unknown>;
  const mediums = arr<string>(o['mediums']);
  return {
    ...raw,
    mediums: mediums.length > 0 ? mediums : ['english'],
    requiredTraining: arr<string>(o['requiredTraining']),
    campus: typeof o['campus'] === 'string' && o['campus'] ? o['campus'] : 'day',
    pupils: typeof o['pupils'] === 'string' && o['pupils'] ? o['pupils'] : 'co_ed',
    perkKeys: arr<string>(o['perkKeys']),
  };
}

/** A board page with every facet list present; an older API's missing ones are empty. */
export function normaliseJobPage(raw: JobPage): JobPage {
  const f = (raw.facets ?? {}) as unknown as Record<string, unknown>;
  return {
    ...raw,
    items: arr<JobSummary>(raw.items).map(normaliseJob),
    facets: {
      ...(f as unknown as JobFacets),
      medium: arr<Facet>(f['medium']),
      campus: arr<Facet>(f['campus']),
      pupils: arr<Facet>(f['pupils']),
      perk: arr<Facet>(f['perk']),
      posted: arr<Facet>(f['posted']),
      urgent: count(f['urgent']),
    },
  };
}

/**
 * The candidate as the page can rely on it. The site can reach production
 * before the API does, and a local API may be an older build: a field the
 * API did not send becomes an empty list, null, or the empty preferences,
 * so no screen has to ask whether it exists. Everything else the API sent is
 * kept as it came.
 */
export function normaliseCandidate(raw: unknown): Candidate {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const p = (typeof o['preferences'] === 'object' && o['preferences'] !== null ? o['preferences'] : {}) as Record<string, unknown>;
  return {
    ...(o as unknown as Candidate),
    fullName: text(o['fullName']),
    headline: text(o['headline']),
    city: text(o['city']),
    about: text(o['about']),
    experienceYears: count(o['experienceYears']),
    noticeDays: count(o['noticeDays']),
    subjects: arr<string>(o['subjects']),
    boards: arr<Board>(o['boards']),
    qualifications: arr<string>(o['qualifications']),
    education: arr<EducationEntry>(o['education']),
    training: arr<TrainingEntry>(o['training']),
    experience: arr<ExperienceEntry>(o['experience']),
    gender: (GENDERS as readonly unknown[]).includes(o['gender']) ? (o['gender'] as Gender) : null,
    dateOfBirth: strOrNull(o['dateOfBirth']),
    languages: arr<string>(o['languages']),
    skills: arr<string>(o['skills']),
    preferences: {
      roles: arr<Role>(p['roles']),
      jobTypes: arr<JobType>(p['jobTypes']),
      cities: arr<string>(p['cities']),
      willingToRelocate: p['willingToRelocate'] === true,
    },
    expectedMonthly: numOrNull(o['expectedMonthly']),
    currentMonthly: numOrNull(o['currentMonthly']),
    currentSchool: strOrNull(o['currentSchool']),
    currentTitle: strOrNull(o['currentTitle']),
    highestEducation: (EDUCATION_LEVELS as readonly unknown[]).includes(o['highestEducation']) ? (o['highestEducation'] as EducationLevel) : null,
    trainingKinds: arr<TrainingKind>(o['trainingKinds']),
    resume: (o['resume'] ?? null) as Candidate['resume'],
    photo: (o['photo'] ?? null) as Candidate['photo'],
  };
}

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

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : null);
const intOrNull = (v: unknown, min: number, max: number): number | null | undefined =>
  v === null || v === undefined ? null : typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined;
const monthOrNull = (v: unknown): string | null | undefined => (v === null || v === undefined ? null : typeof v === 'string' && MONTH_RE.test(v) ? v : undefined);

/** Strings the API takes in a list: trimmed, none empty, none over `max` characters, at most `limit` of them. */
function strings(v: unknown, limit: number, max: number): string[] | null {
  if (!Array.isArray(v) || v.length > limit) return null;
  const out: string[] = [];
  for (const s of v) {
    if (typeof s !== 'string') return null;
    const t = s.trim().replace(/[ \t]+/g, ' ');
    if (t.length === 0 || t.length > max) return null;
    out.push(t);
  }
  return out;
}

function checkEducation(raw: unknown): EducationEntry[] | InputError {
  if (!Array.isArray(raw) || raw.length > 15) return { field: 'education' };
  const out: EducationEntry[] = [];
  for (const [i, item] of raw.entries()) {
    const o = isObj(item) ? item : {};
    const at = (k: string) => ({ field: `education.${i}.${k}` });
    const level = oneOf(EDUCATION_LEVELS, o['level']);
    if (!level) return at('level');
    const degree = clean(o['degree'], 80);
    if (!degree) return at('degree');
    const specialisation = clean(o['specialisation'], 80);
    if (specialisation === null) return at('specialisation');
    const institution = clean(o['institution'], 120);
    if (institution === null) return at('institution');
    const university = clean(o['university'], 120);
    if (university === null) return at('university');
    const year = intOrNull(o['year'], 1950, 2100);
    if (year === undefined) return at('year');
    if (typeof o['pursuing'] !== 'boolean') return at('pursuing');
    const score = clean(o['score'], 20);
    if (score === null) return at('score');
    const mode = o['mode'] === null || o['mode'] === undefined ? null : oneOf(STUDY_MODES, o['mode']);
    if (o['mode'] !== null && o['mode'] !== undefined && !mode) return at('mode');
    out.push({ level, degree, specialisation, institution, university, year, pursuing: o['pursuing'], score, mode });
  }
  return out;
}

function checkTraining(raw: unknown): TrainingEntry[] | InputError {
  if (!Array.isArray(raw) || raw.length > 15) return { field: 'training' };
  const out: TrainingEntry[] = [];
  for (const [i, item] of raw.entries()) {
    const o = isObj(item) ? item : {};
    const at = (k: string) => ({ field: `training.${i}.${k}` });
    const kind = oneOf(TRAINING_KINDS, o['kind']);
    if (!kind) return at('kind');
    const name = clean(o['name'], 80);
    if (name === null || (TRAINING_NEEDS_NAME.includes(kind) && !name)) return at('name');
    const institution = clean(o['institution'], 120);
    if (institution === null) return at('institution');
    const year = intOrNull(o['year'], 1950, 2100);
    if (year === undefined) return at('year');
    if (typeof o['pursuing'] !== 'boolean') return at('pursuing');
    const score = clean(o['score'], 20);
    if (score === null) return at('score');
    const validUntil = monthOrNull(o['validUntil']);
    if (validUntil === undefined) return at('validUntil');
    out.push({ kind, name, institution, year, pursuing: o['pursuing'], score, validUntil });
  }
  return out;
}

function checkExperience(raw: unknown, now: Date): ExperienceEntry[] | InputError {
  if (!Array.isArray(raw) || raw.length > 30) return { field: 'experience' };
  const out: ExperienceEntry[] = [];
  for (const [i, item] of raw.entries()) {
    const o = isObj(item) ? item : {};
    const at = (k: string) => ({ field: `experience.${i}.${k}` });
    const school = clean(o['school'], 120);
    if (!school) return at('school');
    const city = clean(o['city'], 60);
    if (city === null) return at('city');
    const title = clean(o['title'], 80);
    if (!title) return at('title');
    const role = o['role'] === null || o['role'] === undefined ? null : oneOf(ROLES, o['role']);
    if (o['role'] !== null && o['role'] !== undefined && !role) return at('role');
    const type = oneOf(JOB_TYPES, o['type']);
    if (!type) return at('type');
    const boards = strings(o['boards'], 3, 10);
    if (!boards || !boards.every((b) => (BOARDS as readonly string[]).includes(b))) return at('boards');
    const subjects = strings(o['subjects'], 10, 60);
    if (!subjects) return at('subjects');
    const classes = clean(o['classes'], 60);
    if (classes === null) return at('classes');
    if (typeof o['from'] !== 'string' || !MONTH_RE.test(o['from'])) return at('from');
    const to = monthOrNull(o['to']);
    if (to === undefined) return at('to');
    if (typeof o['current'] !== 'boolean') return at('current');
    out.push({ school, city, title, role, type, boards: boards as Board[], subjects, classes, from: o['from'], to, current: o['current'] });
  }
  const problem = experienceProblem(out, now);
  return problem ? { field: `experience.${problem.index}` } : out;
}

/**
 * A profile as the page sent it. It checks and forwards exactly what the API's
 * save takes, and nothing else: years of experience and the qualification
 * lines are the API's to derive, so a stale page cannot send them. A failure
 * names the field the way the API does ('experience.1', 'training.0.name').
 */
export function checkProfile(raw: unknown, now: Date = new Date()): ProfileInput | InputError {
  const o = isObj(raw) ? raw : {};
  const fullName = clean(o['fullName'], 120);
  if (!fullName) return { field: 'fullName' };
  const headline = clean(o['headline'], 140);
  if (headline === null) return { field: 'headline' };
  const city = clean(o['city'], 60);
  if (city === null) return { field: 'city' };
  const subjects = strings(o['subjects'], 20, 60);
  if (!subjects) return { field: 'subjects' };
  const boards = strings(o['boards'], 20, 10);
  if (!boards || !boards.every((b) => (BOARDS as readonly string[]).includes(b))) return { field: 'boards' };
  const about = clean(o['about'], 2000);
  if (about === null) return { field: 'about' };
  const expectedMonthly = intOrNull(o['expectedMonthly'], 5000, 1_000_000);
  if (expectedMonthly === undefined) return { field: 'expectedMonthly' };
  const currentMonthly = intOrNull(o['currentMonthly'], 1000, 1_000_000);
  if (currentMonthly === undefined) return { field: 'currentMonthly' };
  const notice = o['noticeDays'];
  if (typeof notice !== 'number' || !Number.isInteger(notice) || notice < 0 || notice > 180) return { field: 'noticeDays' };
  const education = checkEducation(o['education']);
  if (isInputError(education)) return education;
  const training = checkTraining(o['training']);
  if (isInputError(training)) return training;
  const experience = checkExperience(o['experience'], now);
  if (isInputError(experience)) return experience;
  const gender = o['gender'] === null || o['gender'] === undefined ? null : oneOf(GENDERS, o['gender']);
  if (o['gender'] !== null && o['gender'] !== undefined && !gender) return { field: 'gender' };
  const dob = o['dateOfBirth'];
  const dateOfBirth = dob === null || dob === undefined ? null : typeof dob === 'string' && DATE_RE.test(dob) ? dob : undefined;
  if (dateOfBirth === undefined) return { field: 'dateOfBirth' };
  const languages = strings(o['languages'], 10, 40);
  if (!languages) return { field: 'languages' };
  const skills = strings(o['skills'], 20, 60);
  if (!skills) return { field: 'skills' };
  const p = isObj(o['preferences']) ? o['preferences'] : {};
  const roles = strings(p['roles'], 6, 30);
  if (!roles || !roles.every((r) => (ROLES as readonly string[]).includes(r))) return { field: 'preferences.roles' };
  const jobTypes = strings(p['jobTypes'], 3, 20);
  if (!jobTypes || !jobTypes.every((t) => (JOB_TYPES as readonly string[]).includes(t))) return { field: 'preferences.jobTypes' };
  const cities = strings(p['cities'], 10, 60);
  if (!cities) return { field: 'preferences.cities' };
  if (typeof p['willingToRelocate'] !== 'boolean') return { field: 'preferences.willingToRelocate' };
  return {
    fullName,
    headline,
    city,
    subjects,
    boards: boards as Board[],
    about,
    expectedMonthly,
    noticeDays: notice,
    education,
    training,
    experience,
    gender,
    dateOfBirth,
    languages,
    skills,
    preferences: { roles: roles as Role[], jobTypes: jobTypes as JobType[], cities, willingToRelocate: p['willingToRelocate'] },
    currentMonthly,
  };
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

/** One thing a profile can still be missing, where it is filled in, and the percent it adds. */
export interface MissingItem {
  key: string;
  label: string;
  /** Which part of the profile page fills it in: 'about', 'experience', 'photo'. */
  section: string;
  weight: number;
}

export interface Completeness {
  score: number;
  /** Heaviest first. */
  missing: MissingItem[];
}

/**
 * A fresher has no jobs to list and should not be marked down for it: a
 * profile with no experience counts as whole when the candidate is still
 * studying or finished within the last year.
 */
const isFresher = (c: Candidate, now: Date): boolean =>
  c.experience.length === 0 && c.education.some((e) => e.pursuing || (e.year !== null && e.year >= now.getUTCFullYear() - 1));

/**
 * How complete a profile is, and what is left to add: what a school sees
 * before it opens the resume. The weights add up to exactly 100, so a
 * missing item's weight is the percent it adds.
 */
export function completeness(c: Candidate, now: Date = new Date()): Completeness {
  const items: (MissingItem & { done: boolean })[] = [
    { key: 'fullName', label: 'Add your full name', section: 'about', weight: 5, done: c.fullName.length > 0 },
    { key: 'headline', label: 'Write a headline', section: 'about', weight: 6, done: c.headline.length > 0 },
    { key: 'city', label: 'Add your city', section: 'about', weight: 4, done: c.city.length > 0 },
    { key: 'photo', label: 'Add a photo', section: 'photo', weight: 5, done: c.photo !== null },
    { key: 'resume', label: 'Upload your resume', section: 'resume', weight: 12, done: c.resume !== null },
    { key: 'education', label: 'Add your education', section: 'education', weight: 12, done: c.education.length > 0 },
    { key: 'experience', label: 'Add your jobs', section: 'experience', weight: 12, done: c.experience.length > 0 || isFresher(c, now) },
    { key: 'training', label: 'Add your teacher training or eligibility test', section: 'training', weight: 12, done: c.training.length > 0 },
    { key: 'subjects', label: 'Add the subjects you teach', section: 'teach', weight: 6, done: c.subjects.length > 0 },
    { key: 'boards', label: 'Pick the boards you have taught', section: 'teach', weight: 4, done: c.boards.length > 0 },
    { key: 'languages', label: 'Add the languages you teach in', section: 'teach', weight: 5, done: c.languages.length > 0 },
    { key: 'about', label: 'Write a few lines about your teaching', section: 'teach', weight: 5, done: c.about.length >= 40 },
    { key: 'preferences', label: 'Set your job preferences', section: 'prefs', weight: 7, done: c.preferences.roles.length > 0 || c.preferences.cities.length > 0 },
    { key: 'pay', label: 'Add your expected salary', section: 'prefs', weight: 5, done: c.expectedMonthly !== null },
  ];
  const missing = items
    .filter((i) => !i.done)
    .map(({ key, label, section, weight }) => ({ key, label, section, weight }))
    .sort((a, b) => b.weight - a.weight);
  return { score: 100 - missing.reduce((n, m) => n + m.weight, 0), missing };
}

/** An application a candidate can still take back. */
export const canWithdraw = (status: ApplicationStatus): boolean =>
  status === 'submitted' || status === 'viewed' || status === 'shortlisted' || status === 'interview';

// ------------------------------------------------------------- matching

export interface MatchedJob {
  job: JobSummary;
  /** What about this job fits the candidate, in the words a card shows: "Mathematics", "Chennai". */
  reasons: string[];
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The openings that fit a profile best, for the profile's header. A preferred
 * role or a subject the candidate teaches is what makes a job a match; city,
 * board, job type and experience order the matches. Places the matches do not
 * fill go to the newest other openings, which carry no reasons; matched says
 * whether any fit at all.
 */
export function matchJobs(candidate: Candidate, jobs: JobSummary[], n = 3): { matched: boolean; items: MatchedJob[] } {
  const cities = [candidate.city, ...candidate.preferences.cities].filter(Boolean);
  const scored = jobs.map((job) => {
    const reasons: string[] = [];
    let core = 0;
    let extra = 0;
    if (candidate.preferences.roles.includes(job.role)) core += 4;
    if (job.subject && candidate.subjects.some((s) => same(s, job.subject as string))) {
      core += 3;
      reasons.push(job.subject);
    }
    if (cities.some((c) => same(c, job.school.city))) {
      extra += 2;
      reasons.push(job.school.city);
    }
    if (candidate.boards.includes(job.school.board)) extra += 1;
    if (candidate.preferences.jobTypes.includes(job.type)) extra += 1;
    const years = candidate.experienceYears;
    if (years >= job.experience.minYears && (job.experience.maxYears === null || years <= job.experience.maxYears)) extra += 1;
    return { job, reasons, core, score: core + extra };
  });
  const fits = scored
    .filter((s) => s.core > 0)
    .sort((a, b) => b.score - a.score || Date.parse(b.job.postedAt) - Date.parse(a.job.postedAt))
    .slice(0, n);
  const taken = new Set(fits.map((f) => f.job.id));
  const newest = jobs
    .filter((j) => !taken.has(j.id))
    .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt))
    .slice(0, n - fits.length);
  return { matched: fits.length > 0, items: [...fits.map(({ job, reasons }) => ({ job, reasons })), ...newest.map((job) => ({ job, reasons: [] }))] };
}

// ------------------------------------------------------------------- fit

/** The parts of a job a fit is worked out from, so the job page can hand over just these. */
export interface FitJob {
  requiredTraining: string[];
  experience: { minYears: number; maxYears: number | null };
  salary: { maxMonthly: number };
  subject: string | null;
  school: { city: string; board: Board };
}

/** Just what a fit reads from a job, so a client component is handed these few fields and not the whole posting. */
export const fitJobOf = (job: FitJob): FitJob => ({
  requiredTraining: job.requiredTraining ?? [],
  experience: job.experience,
  salary: { maxMonthly: job.salary.maxMonthly },
  subject: job.subject,
  school: { city: job.school.city, board: job.school.board },
});

/** One thing about a job set against the profile: what it is, the words for it, and where on the profile it is fixed. */
export interface FitPoint {
  key: string;
  /** hard = training or experience (a school filters on these); soft = pay, city, subject, board. */
  kind: 'training' | 'experience' | 'pay' | 'city' | 'subject' | 'board';
  /** The full sentence the job page shows: "Asks for 5+ years". */
  text: string;
  /** The few words a job card has room for: "CTET Paper II", "5+ years". */
  short: string;
  /** The profile section that fixes it: 'training', 'experience', 'teach', 'prefs'. */
  section: string;
}

export interface JobFit {
  /** strong: nothing missing. good: only pay, city, subject or board are off. partial: training or experience is missing. */
  level: 'strong' | 'good' | 'partial';
  met: FitPoint[];
  missing: FitPoint[];
}

/**
 * True while a profile says too little to measure a job against: no
 * training, education, experience, subjects, city or pay yet. The job page
 * asks for the profile instead of listing every requirement as missing.
 */
export const profileIsBare = (c: Candidate): boolean =>
  c.training.length === 0 && c.education.length === 0 && c.experience.length === 0 && c.subjects.length === 0 && c.city.trim() === '' && c.expectedMonthly === null;

/**
 * How a candidate fits one job, worked out from their own profile in the
 * browser; nothing is sent anywhere. Each thing the job asks for is either
 * met or missing, in words. Training is what the candidate holds (a test
 * they are still preparing for does not count, matching `trainingKinds`).
 * A part of the profile that is blank is not counted against the job for
 * city, board and subject - only for training, experience and pay, which
 * the profile can answer even when empty.
 */
export function jobFit(candidate: Candidate, job: FitJob): JobFit {
  const met: FitPoint[] = [];
  const missing: FitPoint[] = [];
  const add = (ok: boolean, yes: FitPoint, no: FitPoint) => (ok ? met : missing).push(ok ? yes : no);

  const held = new Set<string>(candidate.trainingKinds);
  for (const kind of job.requiredTraining ?? []) {
    const name = TRAINING_NAME[kind as TrainingKind] ?? kind;
    add(
      held.has(kind),
      { key: `training:${kind}`, kind: 'training', text: `You hold ${name}`, short: name, section: 'training' },
      { key: `training:${kind}`, kind: 'training', text: `Asks for ${name}`, short: name, section: 'training' },
    );
  }

  const { minYears, maxYears } = job.experience;
  if (minYears > 0 || maxYears !== null) {
    const years = candidate.experienceYears;
    const below = years < minYears;
    const above = maxYears !== null && years > maxYears;
    const ask = below ? (maxYears === null ? `${minYears}+ years` : `${minYears}–${maxYears} years`) : `Up to ${maxYears} ${maxYears === 1 ? 'year' : 'years'}`;
    add(
      !below && !above,
      { key: 'experience', kind: 'experience', text: 'Your experience fits', short: 'Experience', section: 'experience' },
      { key: 'experience', kind: 'experience', text: below ? `Asks for ${ask}` : ask, short: ask, section: 'experience' },
    );
  }

  const expected = candidate.expectedMonthly;
  if (expected !== null) {
    const top = job.salary.maxMonthly;
    add(
      expected <= top,
      { key: 'pay', kind: 'pay', text: 'Pay meets what you expect', short: 'Pay', section: 'prefs' },
      { key: 'pay', kind: 'pay', text: `Pays up to ${shortRupees(top)}, you expect ${shortRupees(expected)}`, short: 'Pay', section: 'prefs' },
    );
  }

  const city = job.school.city;
  const cities = [candidate.city, ...candidate.preferences.cities].filter((c) => c.trim() !== '');
  if (cities.length > 0 || candidate.preferences.willingToRelocate) {
    const near = cities.some((c) => same(c, city));
    add(
      near || candidate.preferences.willingToRelocate,
      { key: 'city', kind: 'city', text: near ? `In ${city}, one of your cities` : `In ${city}, and you are open to moving`, short: 'City', section: 'prefs' },
      { key: 'city', kind: 'city', text: `In ${city}, outside your cities`, short: 'City', section: 'prefs' },
    );
  }

  const subject = job.subject;
  if (subject && candidate.subjects.length > 0) {
    add(
      candidate.subjects.some((s) => same(s, subject)),
      { key: 'subject', kind: 'subject', text: `You teach ${subject}`, short: 'Subject', section: 'teach' },
      { key: 'subject', kind: 'subject', text: `${subject} is not in your subjects`, short: 'Subject', section: 'teach' },
    );
  }

  if (candidate.boards.length > 0) {
    const board = BOARD_LABEL[job.school.board];
    add(
      candidate.boards.includes(job.school.board),
      { key: 'board', kind: 'board', text: `You have taught ${board}`, short: 'Board', section: 'teach' },
      { key: 'board', kind: 'board', text: `${board} is not in your boards`, short: 'Board', section: 'teach' },
    );
  }

  const hard = missing.some((p) => p.kind === 'training' || p.kind === 'experience');
  return { level: missing.length === 0 ? 'strong' : hard ? 'partial' : 'good', met, missing };
}

/** The mark a job card carries: "Strong fit", "Good fit", or "Missing: CTET Paper II +1". */
export function fitLabel(fit: JobFit): string {
  if (fit.level === 'strong') return 'Strong fit';
  if (fit.level === 'good') return 'Good fit';
  const hard = fit.missing.filter((p) => p.kind === 'training' || p.kind === 'experience');
  const first = hard[0];
  return `Missing: ${first?.short ?? ''}${hard.length > 1 ? ` +${hard.length - 1}` : ''}`;
}
