/**
 * A creator's course, as the studio reads, checks and prices it (S4-PUB-06).
 *
 * Pure, so the browser and this site's server run the same rules and the
 * tests reach them without a DOM. The playlist rules (a section is a run of
 * lessons; moves; money) are @campus-os/authoring's, shared with the school
 * console rather than copied. What is the studio's own is here: what the API
 * answers, copied field by field; the price floor; the fee preview; and the
 * checklist that decides whether a course can go to review.
 */
import type { Lesson } from '@campus-os/authoring';
import { MAX_PRICE_PAISE, parseRupees, rupees, sectionsOf, splitSection } from '@campus-os/authoring';
import type { KycState } from './kyc.ts';

export const VIDEO_STATES = ['awaiting_upload', 'processing', 'ready', 'errored'] as const;
export type VideoState = (typeof VIDEO_STATES)[number];

export const REVIEW_STATES = ['not_submitted', 'pending', 'approved', 'rejected', 'changed', 'withdrawn'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

export type CourseStatus = 'draft' | 'published' | 'archived';

/** A lesson in the builder: what the playlist needs, plus where its film stands. */
export interface StudioLesson extends Lesson {
  videoStatus: VideoState | null;
  videoFailure: string | null;
  /** The film's shape once ready (S4-PUB-12). */
  orientation: 'vertical' | 'horizontal' | null;
}

export interface StudioReview {
  state: ReviewState;
  note: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
}

export interface StudioCourse {
  id: string;
  branchId: string;
  title: string;
  summary: string | null;
  language: string;
  categorySlug: string | null;
  status: CourseStatus;
  lessons: StudioLesson[];
  /** Null until the course has been priced. */
  pricePaise: number | null;
  review: StudioReview | null;
  kycState: KycState;
  canSell: boolean;
}

/** One course on the studio's list. */
export interface StudioCourseCard {
  id: string;
  title: string;
  status: CourseStatus;
  lessonCount: number;
  categorySlug: string | null;
  language: string;
  pricePaise: number | null;
  review: ReviewState | null;
}

export interface Category {
  slug: string;
  name: string;
}

// ------------------------------------------------------------- languages

/**
 * The languages a course can be taught in: India's most taught, by ISO 639
 * code. English, Tamil and Hindi lead, in that order (owner, 2026-11-16).
 */
export const LANGUAGES: readonly { code: string; name: string; native: string }[] = [
  { code: 'en', name: 'English', native: 'English' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം' },
  { code: 'mr', name: 'Marathi', native: 'मराठी' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'or', name: 'Odia', native: 'ଓଡ଼ିଆ' },
  { code: 'ur', name: 'Urdu', native: 'اردو' },
];

export const isLanguage = (code: unknown): code is string => typeof code === 'string' && LANGUAGES.some((l) => l.code === code);
export const languageName = (code: string): string => LANGUAGES.find((l) => l.code === code)?.name ?? code.toUpperCase();

// ----------------------------------------------------------------- reading

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : null);
const STATUSES = ['draft', 'published', 'archived'] as const;
// Text (S4-PUB-14) and quiz (S4-PUB-15) lessons too: a kind missing here is dropped from the
// builder, and the next playlist save would take it out of the course.
const KINDS = ['video', 'notes', 'question_bank', 'pack', 'checkpoint', 'text', 'quiz', 'assignment'] as const;

/** The API's playlist, in position order, with each lesson's film. Unknown kinds are dropped, not guessed. */
export function readLessons(raw: unknown): StudioLesson[] {
  if (!Array.isArray(raw)) return [];
  const out: (StudioLesson & { position: number })[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const r = item as Record<string, unknown>;
    const id = str(r['contentItemId']);
    const kind = oneOf(KINDS, r['kind']);
    if (!id || !kind) continue;
    out.push({
      position: typeof r['position'] === 'number' ? r['position'] : out.length + 1,
      contentItemId: id,
      title: str(r['title']) ?? '',
      kind,
      durationSeconds: typeof r['durationSeconds'] === 'number' ? r['durationSeconds'] : null,
      isRequired: r['isRequired'] !== false,
      lockedUntilPreviousComplete: r['lockedUntilPreviousComplete'] === true,
      sectionTitle: str(r['sectionTitle']),
      videoStatus: oneOf(VIDEO_STATES, r['videoStatus']),
      videoFailure: str(r['videoFailureReason']),
      orientation: r['orientation'] === 'vertical' || r['orientation'] === 'horizontal' ? r['orientation'] : null,
    });
  }
  return out.sort((a, b) => a.position - b.position).map(({ position: _p, ...lesson }) => lesson);
}

export function readReview(raw: unknown): StudioReview | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const state = oneOf(REVIEW_STATES, r['reviewState']);
  if (!state) return null;
  return { state, note: str(r['reviewNote']), submittedAt: str(r['submittedAt']), reviewedAt: str(r['reviewedAt']) };
}

export function readCourseCore(raw: unknown): Omit<StudioCourse, 'pricePaise' | 'review' | 'kycState' | 'canSell'> | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const id = str(r['id']);
  const status = oneOf(STATUSES, r['status']);
  if (!id || !status) return null;
  return {
    id,
    branchId: str(r['branchId']) ?? '',
    title: str(r['title']) ?? '',
    summary: str(r['summary']),
    language: str(r['language']) ?? 'en',
    categorySlug: str(r['categorySlug']),
    status,
    lessons: readLessons(r['items']),
  };
}

export function readCategories(raw: unknown): Category[] {
  const items = (raw as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((c) => {
    const r = c as Record<string, unknown>;
    const slug = str(r['slug']);
    const name = str(r['name']);
    return slug && name ? [{ slug, name }] : [];
  });
}

// -------------------------------------------------------------- the price

/** The lowest price a creator may set (owner question J; the build follows Rs 99). */
export const MIN_PRICE_PAISE = 9900;

/**
 * The platform's standard fee on a creator's sale, for the preview only:
 * ADR-0020's default of 30% and ADR-0015's 18% GST on the fee. The rate in
 * force is the platform console's and is snapshotted on each sale; the
 * preview says so rather than promising this figure.
 */
export const PREVIEW_FEE_BP = 3000;
export const PREVIEW_FEE_GST_BP = 1800;

export type PriceProblem = 'empty' | 'format' | 'min' | 'max';

export function checkPrice(text: string): { ok: true; paise: number } | { ok: false; problem: PriceProblem } {
  const parsed = parseRupees(text);
  if (!parsed.ok) {
    if (parsed.reason === 'range') {
      const amount = Number(text.trim().replace(/^₹\s*/, '').replaceAll(',', ''));
      return { ok: false, problem: amount * 100 > MAX_PRICE_PAISE ? 'max' : 'min' };
    }
    return { ok: false, problem: parsed.reason === 'empty' ? 'empty' : 'format' };
  }
  if (parsed.value < MIN_PRICE_PAISE) return { ok: false, problem: 'min' };
  if (parsed.value > MAX_PRICE_PAISE) return { ok: false, problem: 'max' };
  return { ok: true, paise: parsed.value };
}

export interface FeePreview {
  learnerPays: number;
  gst: number;
  fee: number;
  feeGst: number;
  youReceive: number;
}

/**
 * What one sale comes to. A creator without a GSTIN sells under the
 * registration threshold (ADR-0020 section 3), so the learner pays the price
 * with no GST and gets a bill of supply; the platform's fee is on that price,
 * with GST on the fee. Rounded as the API rounds: half up, to the paisa.
 */
export function feePreview(pricePaise: number, feeBp = PREVIEW_FEE_BP, feeGstBp = PREVIEW_FEE_GST_BP): FeePreview {
  const fee = Math.floor((pricePaise * feeBp + 5000) / 10000);
  const feeGst = Math.floor((fee * feeGstBp + 5000) / 10000);
  return { learnerPays: pricePaise, gst: 0, fee, feeGst, youReceive: pricePaise - fee - feeGst };
}

export const priceText = (paise: number): string => rupees(paise).replace(/\.00$/, '');

// ----------------------------------------------------------- the checklist

export type CheckKey = 'details' | 'category' | 'lessons' | 'videos' | 'price' | 'kyc';
export type BuilderTab = 'details' | 'curriculum' | 'pricing' | 'submit';

export interface Check {
  key: CheckKey;
  done: boolean;
  /** Where the creator fixes it. */
  tab: BuilderTab | 'kyc';
}

/** A summary short enough to be a tagline is not a summary. */
export const MIN_SUMMARY = 40;

/**
 * Whether a course can go to review, item by item. The API is the boundary -
 * it refuses a course with no lessons, no category or no KYC - but asking
 * first is what lets the page show a checklist instead of a refusal.
 */
export function readiness(course: Pick<StudioCourse, 'title' | 'summary' | 'categorySlug' | 'lessons' | 'pricePaise' | 'canSell'>): { checks: Check[]; ready: boolean } {
  const films = course.lessons.filter((l) => l.kind === 'video');
  const checks: Check[] = [
    { key: 'details', done: course.title.trim().length > 0 && (course.summary?.trim().length ?? 0) >= MIN_SUMMARY, tab: 'details' },
    { key: 'category', done: course.categorySlug !== null, tab: 'details' },
    { key: 'lessons', done: course.lessons.length > 0, tab: 'curriculum' },
    { key: 'videos', done: course.lessons.length > 0 && films.every((l) => l.videoStatus === null || l.videoStatus === 'ready'), tab: 'curriculum' },
    { key: 'price', done: course.pricePaise !== null && course.pricePaise >= MIN_PRICE_PAISE, tab: 'pricing' },
    { key: 'kyc', done: course.canSell, tab: 'kyc' },
  ];
  return { checks, ready: checks.every((c) => c.done) };
}

/** Whether the review state lets the creator send it (again). */
export const canSubmitFrom = (review: ReviewState | null): boolean =>
  review === null || review === 'not_submitted' || review === 'rejected' || review === 'changed' || review === 'withdrawn';

/** Whether it is with the platform, or out there: withdrawing makes sense. */
export const canWithdrawFrom = (review: ReviewState | null): boolean => review === 'pending' || review === 'approved';

/** The course's one word on the list and in the header. */
export type CourseBadge = 'draft' | 'inReview' | 'live' | 'rejected' | 'changed' | 'withdrawn';

export function badgeOf(review: ReviewState | null): CourseBadge {
  switch (review) {
    case 'pending':
      return 'inReview';
    case 'approved':
      return 'live';
    case 'rejected':
      return 'rejected';
    case 'changed':
      return 'changed';
    case 'withdrawn':
      return 'withdrawn';
    default:
      return 'draft';
  }
}

// -------------------------------------------------------------- the tree

export interface TreeSection {
  /** Stable across renames while the page is open; the title is what is saved. */
  key: string;
  title: string | null;
  lessons: StudioLesson[];
}

/**
 * The curriculum as the builder draws it: the saved runs, then the sections
 * the creator has named but not yet filled (a section exists on the server
 * only as a label on its lessons, so an empty one lives in the page).
 */
export function treeOf(lessons: readonly StudioLesson[], drafts: readonly string[]): TreeSection[] {
  const runs = sectionsOf(lessons) as { title: string | null; lessons: StudioLesson[] }[];
  const named = new Set(runs.map((r) => r.title));
  return [
    ...runs.map((r, i) => ({ key: `s:${r.title ?? '-'}:${i}`, title: r.title, lessons: r.lessons })),
    ...drafts.filter((d) => !named.has(d)).map((d) => ({ key: `d:${d}`, title: d, lessons: [] })),
  ];
}

export type SectionNameProblem = 'empty' | 'long' | 'taken';

export function checkSectionName(name: string, taken: readonly (string | null)[], current?: string | null): SectionNameProblem | null {
  const t = name.trim();
  if (!t) return 'empty';
  if (t.length > 120) return 'long';
  if (t !== current && taken.includes(t)) return 'taken';
  return null;
}

export { splitSection };
