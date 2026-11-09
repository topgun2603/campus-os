import type { ApiClient, components } from '@campus-os/api-client';
import { filterQuery, type ApplicantFilter } from './careers.filter.js';

/**
 * A school's postings and their applicants, from `/v1/careers` (S4-WEB-50).
 *
 * The school-profile route is deliberately not here: the item does not ask for
 * it. Withdrawing is the candidate's alone, so there is no call for it.
 */
/**
 * What a posting says about the school and its terms (S4-API-59). The generated
 * client carries these once it is regenerated; until then they are added here,
 * optional, since an older API sends none (read as an English-medium, co-ed
 * day school with no required training and no perks).
 */
export interface SchoolAndPerks {
  mediums: string[];
  requiredTraining: string[];
  campus: string;
  pupils: string;
  perkKeys: string[];
}
export type Posting = components['schemas']['PostingDto'] & Partial<SchoolAndPerks>;
export type PostingBody = components['schemas']['SavePostingDto'] & Partial<SchoolAndPerks>;
/**
 * How well an applicant fits the posting (S4-API-60): 0-100, and which of the
 * six things it weighs they meet or miss. The generated client carries it once
 * regenerated; until then it is added here, optional, since an older API sends none.
 */
export type FitKey = 'training' | 'experience' | 'subject' | 'pay' | 'city' | 'board';
export interface ApplicantFit {
  score: number;
  met: FitKey[];
  missed: FitKey[];
}
export type Applicant = components['schemas']['ApplicantDto'] & { fit?: ApplicantFit };
/** A value the filter bar can offer, with how many applicants hold it. */
export interface Facet {
  value: string;
  count: number;
}
export interface Facets {
  status: Facet[];
  training: Facet[];
  education: Facet[];
  employed: number;
  inBand: number;
  relocate: number;
}
/** `total` is everyone who applied; `matching` is those the filters leave. */
export interface ApplicantPage {
  items: Applicant[];
  total: number;
  matching: number;
  facets: Facets;
}
export interface MoveResult {
  moved: Applicant[];
  skipped: { id: string; reason: string }[];
}
export interface BulkMoveBody {
  ids: string[];
  status: MoveStatus;
  note?: string;
  interviewAt?: string;
}
export type ApplicationStep = components['schemas']['ApplicationStepDto'];
export type Question = components['schemas']['ApplyQuestionDto'];
export type MoveBody = components['schemas']['MoveApplicationDto'];

export type PostingStatus = Posting['status'];
export type ApplicationStatus = Applicant['status'];

/**
 * The photo that went with an application, or nothing when none did. Behind
 * the token, so it is drawn through StudentPhoto, never handed to an img.
 */
export const applicantPhotoUrl = (a: Pick<Applicant, 'id' | 'hasPhoto'>): string | undefined =>
  a.hasPhoto ? `/v1/careers/applications/${encodeURIComponent(a.id)}/photo` : undefined;
export type MoveStatus = MoveBody['status'];
export type PostingRole = PostingBody['role'];
export type JobType = PostingBody['type'];

export interface ResumeFile {
  blob: Blob;
  fileName: string;
}

export interface CareersSource {
  postings(): Promise<Posting[]>;
  /** `id` null drafts a new posting; otherwise the posting is changed. */
  save(id: string | null, body: PostingBody): Promise<Posting>;
  /** closesAt: a new closing date, which a posting past its own needs to reopen (S4-API-54). */
  publish(id: string, closesAt?: string): Promise<Posting>;
  close(id: string): Promise<Posting>;
  applicants(postingId: string, filter?: ApplicantFilter): Promise<ApplicantPage>;
  /** Opening it with write access marks a submitted application viewed. */
  applicant(id: string): Promise<Applicant>;
  move(id: string, body: MoveBody): Promise<Applicant>;
  /** Up to 100 at once; the ones the rules refuse come back in `skipped`, not as an error. Needs write. */
  moveMany(postingId: string, body: BulkMoveBody): Promise<MoveResult>;
  /** The filtered list as a CSV, through the signed-in client. Needs write. */
  exportCsv(postingId: string, filter: ApplicantFilter): Promise<ResumeFile>;
  /** The bytes, through the signed-in client: the route needs the bearer token. Each call is recorded by the API. */
  resume(id: string, fileName: string): Promise<ResumeFile>;
}

/** 0 never reached the server; 403 no access; 409 the rule said no (its words are in `said`); 422 the body was refused. */
export class CareersError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The careers API returned ${status}`);
    this.name = 'CareersError';
  }
}

function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new CareersError(0);
  }
}

/**
 * The S4-API-60 routes, until the generated client carries them. Same client,
 * same token; only the types are loose.
 */
type Loose = {
  GET(path: string, init: Record<string, unknown>): Promise<{ data?: unknown; error?: unknown; response: Response }>;
  POST(path: string, init: Record<string, unknown>): Promise<{ data?: unknown; error?: unknown; response: Response }>;
};

const NO_FACETS: Facets = { status: [], training: [], education: [], employed: 0, inBand: 0, relocate: 0 };

export function apiCareersSource(client: ApiClient): CareersSource {
  const loose = client as unknown as Loose;
  return {
    async postings() {
      const { data, error, response } = await reach(() => client.GET('/v1/careers/postings'));
      if (!response.ok || !data) throw new CareersError(response.status, said(error));
      return data.items;
    },
    async save(id, body) {
      const { data, error, response } = await reach(() =>
        id
          ? client.PUT('/v1/careers/postings/{id}', { params: { path: { id } }, body })
          : client.POST('/v1/careers/postings', { body }),
      );
      if (!response.ok || !data) throw new CareersError(response.status, said(error));
      return data;
    },
    async publish(id, closesAt) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/careers/postings/{id}/publish', { params: { path: { id } }, body: closesAt ? { closesAt } : {} }),
      );
      if (!response.ok || !data) throw new CareersError(response.status, said(error));
      return data;
    },
    async close(id) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/careers/postings/{id}/close', { params: { path: { id } } }),
      );
      if (!response.ok || !data) throw new CareersError(response.status, said(error));
      return data;
    },
    async applicants(postingId, filter) {
      const query = filter ? filterQuery(filter) : '';
      const { data, error, response } = await reach(() =>
        loose.GET('/v1/careers/postings/{id}/applications', {
          params: { path: { id: postingId } },
          // The training filter repeats, which the client's own query object would not do for us.
          querySerializer: () => query,
        }),
      );
      if (!response.ok || !data) throw new CareersError(response.status, said(error));
      // An API that does not count yet sends the list alone: everyone matches.
      const page = data as Partial<ApplicantPage> & { items: Applicant[] };
      return {
        items: page.items,
        total: page.total ?? page.items.length,
        matching: page.matching ?? page.items.length,
        facets: page.facets ?? NO_FACETS,
      };
    },
    async applicant(id) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/careers/applications/{id}', { params: { path: { id } } }),
      );
      if (!response.ok || !data) throw new CareersError(response.status, said(error));
      return data;
    },
    async move(id, body) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/careers/applications/{id}', { params: { path: { id } }, body }),
      );
      if (!response.ok || !data) throw new CareersError(response.status, said(error));
      return data;
    },
    async moveMany(postingId, body) {
      const { data, error, response } = await reach(() =>
        loose.POST('/v1/careers/postings/{id}/applications/move', { params: { path: { id: postingId } }, body }),
      );
      if (!response.ok || !data) throw new CareersError(response.status, said(error));
      return data as MoveResult;
    },
    async exportCsv(postingId, filter) {
      const query = filterQuery(filter);
      const { data, error, response } = await reach(() =>
        loose.GET('/v1/careers/postings/{id}/applications.csv', {
          params: { path: { id: postingId } },
          querySerializer: () => query,
          parseAs: 'blob',
        }),
      );
      if (!response.ok || !data) throw new CareersError(response.status, said(error));
      return { blob: data as Blob, fileName: `applicants-${postingId}.csv` };
    },
    async resume(id, fileName) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/careers/applications/{id}/resume', { params: { path: { id } }, parseAs: 'blob' }),
      );
      if (!response.ok || !data) throw new CareersError(response.status, said(error));
      return { blob: data, fileName };
    },
  };
}

// ------------------------------------------------------------------ the board

/**
 * The board's six columns, and which API statuses sit in each.
 *
 * The API has eight statuses. `submitted` and `viewed` are both "applied" (viewed
 * is the school having opened it, which the candidate sees). `offered` is the
 * offer column and `not_selected` is rejected. `withdrawn` has no column of the
 * six: it is the candidate's own act, so it is drawn as a seventh, read-only
 * lane rather than dropped or passed off as a rejection.
 */
export const COLUMNS = ['applied', 'shortlisted', 'interview', 'offer', 'hired', 'rejected'] as const;
export type Column = (typeof COLUMNS)[number];

export const COLUMN_STATUSES: Record<Column, readonly ApplicationStatus[]> = {
  applied: ['submitted', 'viewed'],
  shortlisted: ['shortlisted'],
  interview: ['interview'],
  offer: ['offered'],
  hired: ['hired'],
  rejected: ['not_selected'],
};

/** The API status a column's card is moved to; applied has none: an application cannot go back to it. */
export const MOVE_TO: Partial<Record<Column, MoveStatus>> = {
  shortlisted: 'shortlisted',
  interview: 'interview',
  offer: 'offered',
  hired: 'hired',
  rejected: 'not_selected',
};

export function columnOf(status: ApplicationStatus): Column | 'withdrawn' {
  if (status === 'withdrawn') return 'withdrawn';
  return COLUMNS.find((c) => COLUMN_STATUSES[c].includes(status)) ?? 'applied';
}

/** Hired and withdrawn do not move: the API answers 409. */
export const isFinal = (status: ApplicationStatus): boolean => status === 'hired' || status === 'withdrawn';

/** Where an applicant may be moved to: everything the API accepts but where they already are. */
export function moveTargets(status: ApplicationStatus): MoveStatus[] {
  if (isFinal(status)) return [];
  const all: MoveStatus[] = ['shortlisted', 'interview', 'offered', 'hired', 'not_selected'];
  return all.filter((s) => s !== status);
}

export function groupApplicants(list: readonly Applicant[]): Record<Column | 'withdrawn', Applicant[]> {
  const out: Record<Column | 'withdrawn', Applicant[]> = {
    applied: [], shortlisted: [], interview: [], offer: [], hired: [], rejected: [], withdrawn: [],
  };
  for (const a of list) out[columnOf(a.status)].push(a);
  return out;
}

// ----------------------------------------------------------------- the postings

export const STATUS_FILTERS = ['all', 'draft', 'published', 'closed'] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

const istDay = (iso: string): string => new Date(new Date(iso).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** The postings the filters leave: words in the title, subject or role; a status; the day posted, inclusive. */
export function visiblePostings(
  list: readonly Posting[],
  f: { search: string; status: StatusFilter; from: string; to: string },
): Posting[] {
  const q = f.search.trim().toLowerCase();
  return list.filter((p) => {
    if (f.status !== 'all' && p.status !== f.status) return false;
    if (q && ![p.title, p.subject ?? '', p.role].some((v) => v.toLowerCase().includes(q))) return false;
    const day = istDay(p.postedAt);
    return (!f.from || day >= f.from) && (!f.to || day <= f.to);
  });
}

export const ROLE_OPTIONS: readonly PostingRole[] = [
  'pgt', 'tgt', 'prt', 'pre-primary', 'special-educator', 'sports-coach', 'coordinator', 'vice-principal',
  'counsellor', 'librarian', 'lab-assistant', 'accountant', 'transport-manager', 'front-office',
];
export const TYPE_OPTIONS: readonly JobType[] = ['full_time', 'part_time', 'contract'];

/** The API's own lists (S4-API-59). "Campus" here is the kind of campus; the branch a posting sits at is the form's "Campus" select. */
export const MEDIUM_OPTIONS = ['english', 'hindi', 'regional'] as const;
export const CAMPUS_KIND_OPTIONS = ['day', 'residential', 'day_boarding'] as const;
export const PUPILS_OPTIONS = ['co_ed', 'girls', 'boys'] as const;
export const PERK_OPTIONS = ['pf', 'esi', 'gratuity', 'medical', 'housing', 'meals', 'transport', 'child_fee_waiver', 'paid_leave'] as const;
export const TRAINING_OPTIONS = ['bed', 'deled', 'ntt', 'montessori', 'bped', 'med', 'ctet_1', 'ctet_2', 'state_tet', 'net', 'set', 'other'] as const;

/** What an older posting was: English medium, a day school, co-ed. */
export const DEFAULT_MEDIUMS: readonly string[] = ['english'];

/** The school facts that are not the default, as keys the screen words: "residential", "girls", "hindi". Empty for a day, co-ed, English school. */
export function schoolNotes(p: Pick<Posting, 'mediums' | 'campus' | 'pupils'>): { campus: string | null; pupils: string | null; mediums: string[] } {
  return {
    campus: p.campus && p.campus !== 'day' ? p.campus : null,
    pupils: p.pupils && p.pupils !== 'co_ed' ? p.pupils : null,
    mediums: (p.mediums ?? []).filter((m) => m !== 'english'),
  };
}

const FAMILY: Record<PostingRole, PostingBody['family']> = {
  pgt: 'teaching', tgt: 'teaching', prt: 'teaching', 'pre-primary': 'teaching', 'special-educator': 'teaching', 'sports-coach': 'teaching',
  coordinator: 'leadership', 'vice-principal': 'leadership',
  counsellor: 'support', librarian: 'support', 'lab-assistant': 'support',
  accountant: 'operations', 'transport-manager': 'operations', 'front-office': 'operations',
};

/** What the form holds: strings and booleans only, as typed. */
export interface PostingDraft {
  branchId: string;
  title: string;
  role: PostingRole;
  type: JobType;
  subject: string;
  level: string;
  salaryMin: string;
  salaryMax: string;
  experienceMin: string;
  experienceMax: string;
  openings: string;
  closesOn: string;
  urgent: boolean;
  summary: string;
  perks: string;
  responsibilities: string;
  requirements: string;
  benefits: string;
  hours: string;
  startDate: string;
  mediums: string[];
  campusKind: string;
  pupils: string;
  requiredTraining: string[];
  perkKeys: string[];
}

export type DraftField = keyof PostingDraft;

export const blankDraft = (branchId: string): PostingDraft => ({
  branchId, title: '', role: 'tgt', type: 'full_time', subject: '', level: '', salaryMin: '', salaryMax: '',
  experienceMin: '0', experienceMax: '', openings: '1', closesOn: '', urgent: false, summary: '', perks: '',
  responsibilities: '', requirements: '', benefits: '', hours: '', startDate: '',
  mediums: ['english'], campusKind: 'day', pupils: 'co_ed', requiredTraining: [], perkKeys: [],
});

const lines = (v: string[]): string => v.join('\n');

export function draftFrom(p: Posting): PostingDraft {
  return {
    branchId: p.branchId, title: p.title, role: p.role, type: p.type, subject: p.subject ?? '', level: p.level ?? '',
    salaryMin: String(p.salary.minMonthly), salaryMax: String(p.salary.maxMonthly),
    experienceMin: String(p.experience.minYears), experienceMax: p.experience.maxYears === null ? '' : String(p.experience.maxYears),
    openings: String(p.openings), closesOn: p.closesAt ? istDay(p.closesAt) : '', urgent: p.urgent, summary: p.summary,
    perks: p.perks.join(', '), responsibilities: lines(p.responsibilities), requirements: lines(p.requirements),
    benefits: lines(p.benefits), hours: p.hours, startDate: p.startDate,
    mediums: p.mediums && p.mediums.length > 0 ? [...p.mediums] : [...DEFAULT_MEDIUMS], campusKind: p.campus || 'day', pupils: p.pupils || 'co_ed',
    requiredTraining: [...(p.requiredTraining ?? [])], perkKeys: [...(p.perkKeys ?? [])],
  };
}

const whole = (v: string): number | null => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);

/**
 * What is wrong with the form, by field, before anything is sent. The limits are
 * the API's own (SavePostingDto), so a refusal from the server is the exception.
 */
export function validateDraft(d: PostingDraft): Partial<Record<DraftField, string>> {
  const bad: Partial<Record<DraftField, string>> = {};
  const title = d.title.trim();
  if (!title) bad.title = 'title';
  else if (title.length > 140) bad.title = 'titleLong';
  if (!d.branchId) bad.branchId = 'branch';
  const lo = whole(d.salaryMin);
  const hi = whole(d.salaryMax);
  if (lo === null || lo < 5000 || lo > 1_000_000) bad.salaryMin = 'salary';
  if (hi === null || hi < 5000 || hi > 1_000_000) bad.salaryMax = 'salary';
  else if (lo !== null && hi < lo) bad.salaryMax = 'salaryOrder';
  const emin = whole(d.experienceMin);
  if (emin === null || emin > 50) bad.experienceMin = 'experience';
  if (d.experienceMax.trim()) {
    const emax = whole(d.experienceMax);
    if (emax === null || emax > 50) bad.experienceMax = 'experience';
    else if (emin !== null && emax < emin) bad.experienceMax = 'experienceOrder';
  }
  const openings = whole(d.openings);
  if (openings === null || openings < 1 || openings > 500) bad.openings = 'openings';
  if (d.summary.length > 400) bad.summary = 'summary';
  if (d.subject.length > 60) bad.subject = 'subject';
  if (d.level.length > 60) bad.level = 'level';
  const perks = splitPerks(d.perks);
  if (perks.length > 6 || perks.some((p) => p.length > 40)) bad.perks = 'perks';
  if (d.mediums.length === 0) bad.mediums = 'mediums';
  if (d.hours.trim().length > 120) bad.hours = 'hours';
  if (d.startDate.trim().length > 120) bad.startDate = 'startDate';
  for (const field of ['responsibilities', 'requirements', 'benefits'] as const) {
    const list = splitLines(d[field]);
    if (list.length > 20 || list.some((line) => line.length > 300)) bad[field] = 'lines';
  }
  return bad;
}

const splitPerks = (v: string): string[] => v.split(',').map((s) => s.trim()).filter(Boolean);
const splitLines = (v: string): string[] => v.split('\n').map((s) => s.trim()).filter(Boolean);

/**
 * The request. A posting being changed keeps the questions and the "about" text
 * it already has, since this form does not edit them and a PUT replaces.
 */
export function bodyFrom(d: PostingDraft, kept?: Posting): PostingBody {
  const emax = d.experienceMax.trim();
  return {
    branchId: d.branchId,
    title: d.title.trim(),
    role: d.role,
    family: FAMILY[d.role],
    subject: d.subject.trim() || null,
    level: d.level.trim() || null,
    type: d.type,
    salaryMin: Number(d.salaryMin),
    salaryMax: Number(d.salaryMax),
    experienceMin: Number(d.experienceMin),
    experienceMax: emax ? Number(emax) : null,
    openings: Number(d.openings),
    perks: splitPerks(d.perks),
    urgent: d.urgent,
    summary: d.summary.trim(),
    about: kept?.about ?? [],
    responsibilities: splitLines(d.responsibilities),
    requirements: splitLines(d.requirements),
    benefits: splitLines(d.benefits),
    hours: d.hours.trim(),
    startDate: d.startDate.trim(),
    questions: kept?.questions ?? [],
    closesAt: d.closesOn ? endOfDay(d.closesOn) : null,
    // The form offers only the API's own values, so these narrow safely.
    mediums: d.mediums as SaveField<'mediums'>,
    requiredTraining: d.requiredTraining as SaveField<'requiredTraining'>,
    campus: d.campusKind as SaveField<'campus'>,
    pupils: d.pupils as SaveField<'pupils'>,
    perkKeys: d.perkKeys as SaveField<'perkKeys'>,
  };
}

type SaveField<K extends keyof SchoolAndPerks> = components['schemas']['SavePostingDto'][K];

/** The end of that day in India: a closing date is the last day to apply. */
export const endOfDay = (day: string): string => `${day}T23:59:59+05:30`;

/** Today in India, yyyy-mm-dd: the earliest a new closing date can be. */
export const todayInIndia = (now = Date.now()): string => new Date(now + 330 * 60_000).toISOString().slice(0, 10);

/** A passed closing date: publishing would be refused (409), so the screen says so first. */
export const closingPassed = (p: Posting, now = Date.now()): boolean => p.closesAt !== null && Date.parse(p.closesAt) <= now;

/** Campus OS took it down: final, and it reads as closed. The reason is for the school's careers staff. */
export const isTakenDown = (p: Posting): boolean => p.takenDown != null;

/**
 * Closed with its closing date passed. A closed posting cannot be edited, so it
 * reopens with a new closing date given on the way (S4-API-54, owner 2026-11-08).
 * A posting Campus OS took down has no way back, and says so on its own (isTakenDown).
 */
export const needsNewDate = (p: Posting, now = Date.now()): boolean => p.status === 'closed' && !isTakenDown(p) && closingPassed(p, now);
