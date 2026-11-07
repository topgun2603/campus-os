/**
 * Course authoring, from this site's server to the API (S4-PUB-06).
 *
 * The same shape as bff.ts: each function takes what the route handler read
 * and returns a status, a body and cookies, so the tests run it against a
 * fake API. Nothing here is a new rule about courses - the API's course,
 * library, video, listing and network endpoints (S3-API-03, S3-OPS-01,
 * S3-API-16, S4-API-14) decide everything, on the creator preset's cells.
 * What this adds is the order of calls a creator's single click needs, and
 * the creator's own words for every refusal.
 *
 * A lesson is a video: made in the library, filmed straight to Mux from the
 * browser, then approved by its author (the creator is their own school; the
 * platform's review comes after) and placed in the playlist. The playlist
 * refuses an unapproved lesson, so a lesson joins it only once its film is
 * sent.
 */
import type { Lesson } from '@campus-os/authoring';
import { playlistBody, splitSection } from '@campus-os/authoring';
import type { AuthError, BffContext, BffResult, SessionCookies } from '../auth/bff.ts';
import { call, fail, isResult, withSession } from '../auth/bff.ts';
import type { CookieWrite } from '../auth/session.ts';
import type { Category, StudioCourse, StudioCourseCard } from './course.ts';
import { checkPrice, isLanguage, readCategories, readCourseCore, readReview, MIN_SUMMARY } from './course.ts';
import { readKyc } from './kyc.ts';
import { apiBase } from '../market.ts';
import { checkDocumentFile, documentType } from './upload.ts';
import { questionProblem, readDraftQuiz, toPayload } from '../learning/quiz-model.ts';
import type { InboxItem } from '../learning/assignment-model.ts';
import { readInboxItem, readSubmission } from '../learning/assignment-model.ts';
import { apiListQuery, isDay, listOf, oneOf } from '../data/api-query.ts';

export type CourseError =
  | AuthError
  | 'missing' // no such course here (or another creator's: the same answer)
  | 'noLessons' // submit with nothing in it
  | 'noCategory' // submit without a category
  | 'noPrice' // submit before pricing
  | 'videos' // submit while a film is processing or failed
  | 'kyc' // submit before KYC is active
  | 'details' // submit without a title and summary
  | 'already' // approved already, or nothing to withdraw
  | 'split' // a section in two places
  | 'videoDown'; // the video service is not configured or did not answer

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH';
export type Api = (method: Method, path: string, body?: unknown, headers?: Record<string, string>) => Promise<Response | null>;

class Unauthorized extends Error {
  constructor(readonly response: Response) {
    super('unauthorized');
  }
}

const result = (status: number, body: Record<string, unknown>): BffResult => ({ status, body, cookies: [] });
const refuse = (status: number, error: CourseError, extra: Record<string, unknown> = {}): BffResult => result(status, { error, ...extra });

async function jsonOf(response: Response | null): Promise<unknown> {
  if (!response) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Runs a multi-call piece of work with the signed-in creator's token. Any call
 * answered 401 stops the work so withSession can refresh once and run it
 * again from the top - every step here is safe to repeat (an approval met
 * again is a 409 taken as done; a playlist is replaced, not appended to).
 */
export async function asCreator(session: SessionCookies, ctx: BffContext, work: (api: Api) => Promise<BffResult>): Promise<BffResult> {
  if (session.who && session.who.kind !== 'teacher') return fail(403, 'forbidden');
  let out: BffResult | null = null;
  const outcome = await withSession(session, ctx, async (token) => {
    const api: Api = async (method, path, body, headers) => {
      const r = body instanceof FormData ? await callForm(ctx, method, path, body, token) : await call(ctx, method, path, body, token, headers);
      if (r?.status === 401) throw new Unauthorized(r);
      return r;
    };
    try {
      out = await work(api);
      return new Response(null, { status: 204 });
    } catch (error) {
      if (error instanceof Unauthorized) return error.response;
      throw error;
    }
  });
  if (isResult(outcome)) return outcome;
  const done = out as BffResult | null;
  const cookies: CookieWrite[] = outcome.cookies;
  if (!done) return fail(502, 'unreachable', cookies);
  return { ...done, cookies: [...cookies, ...done.cookies] };
}

/** A multipart call: `call` sends JSON, and a file lesson's bytes are a form (S4-PUB-13). */
async function callForm(ctx: BffContext, method: Method, path: string, form: FormData, bearer: string): Promise<Response | null> {
  const doFetch = ctx.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const headers: Record<string, string> = { accept: 'application/json', authorization: `Bearer ${bearer}` };
  if (ctx.forwardedFor) headers['x-forwarded-for'] = ctx.forwardedFor;
  try {
    return await doFetch(`${ctx.baseUrl ?? apiBase()}${path}`, {
      method,
      headers,
      body: form,
      cache: 'no-store',
      signal: AbortSignal.timeout(ctx.timeoutMs ?? 120_000),
    });
  } catch {
    return null;
  }
}

/** An API failure in the studio's words. 404 and 403 are "not yours", whichever it was. */
export function apiFailure(response: Response | null): BffResult {
  if (!response) return fail(502, 'unreachable');
  switch (response.status) {
    case 403:
    case 404:
      return refuse(404, 'missing');
    case 400:
      return refuse(422, 'fields');
    case 429:
      return fail(429, 'busy');
    default:
      return fail(502, 'server');
  }
}

const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const clean = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/[ \t]+/g, ' ');
  return s.length > 0 && s.length <= max ? s : null;
};

/** The Indian academic year a course made today belongs to: "2026-27". The API wants one; a creator never sees it. */
export function academicYearOf(now: Date): string {
  const start = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export async function categories(ctx: BffContext): Promise<Category[]> {
  const r = await call(ctx, 'GET', '/v1/market/categories');
  return r?.ok ? readCategories(await jsonOf(r)) : [];
}

async function priceOf(api: Api, id: string): Promise<{ pricePaise: number | null } | BffResult> {
  const r = await api('GET', `/v1/learning/courses/${id}/listing`);
  if (r?.status === 404) return { pricePaise: null };
  if (!r?.ok) return apiFailure(r);
  const body = (await jsonOf(r)) as { pricePaise?: unknown } | null;
  return { pricePaise: typeof body?.pricePaise === 'number' ? body.pricePaise : null };
}

async function reviewOf(api: Api, id: string) {
  const r = await api('GET', `/v1/learning/courses/${id}/listing/network`);
  return r?.ok ? readReview(await jsonOf(r)) : null;
}

// ------------------------------------------------------------------- reads

/** The courses table's query (S4-PUB-22): the list contract and the course filters, checked. */
export const COURSE_SORTS = ['newest', 'oldest', 'title_asc', 'title_desc', 'lessons'] as const;
export function courseListQuery(input: URLSearchParams): URLSearchParams {
  return apiListQuery(input, COURSE_SORTS, {
    statuses: listOf('draft', 'published', 'archived'),
    language: (v) => /^[a-z]{2,3}$/.test(v),
    categorySlug: (v) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v) && v.length <= 60,
  });
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/**
 * The studio's course table: one page, filtered and sorted by the API, each
 * course with its price and where its marketplace review stands, and the
 * counts per status for the status filter.
 */
export async function listCourses(input: URLSearchParams, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const q = courseListQuery(input);
  return asCreator(session, ctx, async (api) => {
    const r = await api('GET', `/v1/learning/courses?${q}`);
    if (!r?.ok) return r?.status === 403 ? fail(403, 'forbidden') : apiFailure(r);
    const page = ((await jsonOf(r)) ?? {}) as { items?: unknown[]; total?: unknown; page?: unknown; pageSize?: unknown; facets?: { status?: Record<string, unknown> } };
    const items = page.items ?? [];
    const cards = await Promise.all(
      items.map(async (raw): Promise<StudioCourseCard | null> => {
        const core = readCourseCore(raw);
        if (!core) return null;
        const count = (raw as { itemCount?: unknown }).itemCount;
        const [price, review] = await Promise.all([priceOf(api, core.id), reviewOf(api, core.id)]);
        return {
          id: core.id,
          title: core.title,
          status: core.status,
          lessonCount: typeof count === 'number' ? count : 0,
          categorySlug: core.categorySlug,
          language: core.language,
          pricePaise: isResult(price) ? null : price.pricePaise,
          review: review?.state ?? null,
        };
      }),
    );
    const status = page.facets?.status ?? {};
    return result(200, {
      items: cards.filter((c) => c !== null),
      total: num(page.total),
      page: num(page.page) || 1,
      pageSize: num(page.pageSize) || 20,
      facets: { status: { draft: num(status['draft']), published: num(status['published']), archived: num(status['archived']) } },
      categories: await categories(ctx),
    });
  });
}

/** One course for the builder: the course and its playlist, its price, its review, and the creator's KYC. */
export async function getCourse(id: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return refuse(404, 'missing');
  return asCreator(session, ctx, async (api) => {
    const r = await api('GET', `/v1/learning/courses/${id}`);
    if (!r?.ok) return r?.status === 403 ? fail(403, 'forbidden') : apiFailure(r);
    const core = readCourseCore(await jsonOf(r));
    if (!core) return fail(502, 'server');
    const [price, review, kycRes, cats] = await Promise.all([
      priceOf(api, id),
      reviewOf(api, id),
      api('GET', '/v1/creator/kyc'),
      categories(ctx),
    ]);
    if (isResult(price)) return price;
    const kyc = kycRes?.ok ? readKyc(await jsonOf(kycRes)) : null;
    const course: StudioCourse = {
      ...core,
      pricePaise: price.pricePaise,
      review,
      kycState: kyc?.state ?? 'draft',
      canSell: kyc?.canSell ?? false,
    };
    return result(200, { course: { ...course }, categories: cats });
  });
}

// ------------------------------------------------------------------ writes

/** A new course: a title, and optionally its category and language. The rest is filled in the builder. */
export async function createCourse(input: unknown, session: SessionCookies, ctx: BffContext, now = new Date()): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const title = clean(raw['title'], 200);
  const language = raw['language'] === undefined ? 'en' : raw['language'];
  const category = raw['categorySlug'] === undefined || raw['categorySlug'] === null || raw['categorySlug'] === '' ? null : raw['categorySlug'];
  const fields: Record<string, string> = {};
  if (!title) fields['title'] = 'required';
  if (!isLanguage(language)) fields['language'] = 'language';
  if (category !== null && (typeof category !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(category))) fields['categorySlug'] = 'category';
  if (Object.keys(fields).length > 0) return refuse(422, 'fields', { fields });

  return asCreator(session, ctx, async (api) => {
    const me = await api('GET', '/v1/me/context');
    if (!me?.ok) return me?.status === 403 ? fail(403, 'forbidden') : apiFailure(me);
    const context = (await jsonOf(me)) as { branches?: { id?: unknown }[] } | null;
    const branchId = context?.branches?.[0]?.id;
    if (!uuid(branchId)) return fail(403, 'forbidden');
    const made = await api('POST', '/v1/learning/courses', {
      branchId,
      title,
      academicYear: academicYearOf(now),
      language,
      ...(category ? { categorySlug: category } : {}),
    });
    if (made?.status === 422) return refuse(422, 'fields', { fields: { categorySlug: 'category' } });
    // One title per year per studio: the API's uniqueness, said on the field.
    if (made?.status === 409) return refuse(422, 'fields', { fields: { title: 'taken' } });
    if (!made?.ok) return apiFailure(made);
    const core = readCourseCore(await jsonOf(made));
    return core ? result(201, { id: core.id }) : fail(502, 'server');
  });
}

/** The details tab: title, summary and language in one PATCH; the category through its own PUT. */
export async function saveDetails(id: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return refuse(404, 'missing');
  const raw = (input ?? {}) as Record<string, unknown>;
  const title = clean(raw['title'], 200);
  const summary = typeof raw['summary'] === 'string' ? raw['summary'].trim() : '';
  const language = raw['language'];
  const category = raw['categorySlug'] === '' || raw['categorySlug'] === undefined ? null : raw['categorySlug'];
  const fields: Record<string, string> = {};
  if (!title) fields['title'] = 'required';
  if (summary.length > 2000) fields['summary'] = 'long';
  if (!isLanguage(language)) fields['language'] = 'language';
  if (category !== null && (typeof category !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(category))) fields['categorySlug'] = 'category';
  if (Object.keys(fields).length > 0) return refuse(422, 'fields', { fields });

  return asCreator(session, ctx, async (api) => {
    const patched = await api('PATCH', `/v1/learning/courses/${id}`, { title, summary: summary || null, language });
    if (patched?.status === 409) return refuse(422, 'fields', { fields: { title: 'taken' } });
    if (!patched?.ok) return apiFailure(patched);
    const now = readCourseCore(await jsonOf(patched));
    if (now && now.categorySlug !== category) {
      const filed = await api('PUT', `/v1/learning/courses/${id}/category`, { categorySlug: category });
      if (filed?.status === 422) return refuse(422, 'fields', { fields: { categorySlug: 'category' } });
      if (!filed?.ok) return apiFailure(filed);
    }
    return result(200, { saved: true });
  });
}

/** The lessons as the creator arranged them. Checked for a split section before the API is asked. */
function lessonsFrom(raw: unknown): Lesson[] | null {
  if (!Array.isArray(raw) || raw.length > 500) return null;
  const out: Lesson[] = [];
  for (const item of raw) {
    const r = (item ?? {}) as Record<string, unknown>;
    if (!uuid(r['contentItemId'])) return null;
    const section = r['sectionTitle'] === null || r['sectionTitle'] === undefined ? null : clean(r['sectionTitle'], 120);
    if (r['sectionTitle'] !== null && r['sectionTitle'] !== undefined && section === null) return null;
    out.push({
      contentItemId: r['contentItemId'],
      title: '',
      kind: 'video',
      durationSeconds: null,
      isRequired: r['isRequired'] !== false,
      lockedUntilPreviousComplete: r['lockedUntilPreviousComplete'] === true,
      sectionTitle: section,
    });
  }
  return out;
}

async function putPlaylist(api: Api, id: string, lessons: Lesson[]): Promise<BffResult | null> {
  const r = await api('PUT', `/v1/learning/courses/${id}/playlist`, playlistBody(lessons));
  if (r?.ok) return null;
  if (r?.status === 400) return refuse(422, 'split');
  if (r?.status === 422) return refuse(422, 'fields');
  return apiFailure(r);
}

/** A reorder, a rename, a move between sections or a removal: the whole playlist, replaced. */
export async function savePlaylist(id: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return refuse(404, 'missing');
  const lessons = lessonsFrom((input as { lessons?: unknown } | null)?.lessons);
  if (!lessons) return refuse(422, 'fields');
  const split = splitSection(lessons);
  if (split) return refuse(422, 'split', { section: split });
  return asCreator(session, ctx, async (api) => (await putPlaylist(api, id, lessons)) ?? result(200, { saved: true }));
}

/** The browser's own origin, so Mux answers the upload's CORS preflight. */
export interface UploadOrigin {
  origin: string;
}

async function uploadUrl(api: Api, contentId: string, site: UploadOrigin): Promise<{ uploadUrl: string } | BffResult> {
  const r = await api('POST', `/v1/learning/content/${contentId}/video-upload`, undefined, { origin: site.origin });
  if (r?.status === 503 || r?.status === 502) return refuse(503, 'videoDown', { contentItemId: contentId });
  if (!r?.ok) return apiFailure(r);
  const body = (await jsonOf(r)) as { uploadUrl?: unknown } | null;
  const url = body?.uploadUrl;
  // Only an https address goes back to the browser to PUT a file to.
  if (typeof url !== 'string' || !/^https:\/\//.test(url)) return fail(502, 'server');
  return { uploadUrl: url };
}

/**
 * A new lesson: made in the library as a video of the length the browser read
 * from the file, then an upload address for that file. The lesson is not in
 * the playlist yet; `attachLesson` puts it there once the film is sent.
 */
export async function startLesson(id: unknown, input: unknown, session: SessionCookies, ctx: BffContext, site: UploadOrigin): Promise<BffResult> {
  if (!uuid(id)) return refuse(404, 'missing');
  const raw = (input ?? {}) as Record<string, unknown>;
  const title = clean(raw['title'], 200);
  const seconds = typeof raw['durationSeconds'] === 'number' && Number.isFinite(raw['durationSeconds']) ? Math.max(1, Math.round(raw['durationSeconds'])) : null;
  const fields: Record<string, string> = {};
  if (!title) fields['title'] = 'required';
  if (!seconds || seconds > 12 * 3600) fields['file'] = 'video';
  if (Object.keys(fields).length > 0) return refuse(422, 'fields', { fields });

  return asCreator(session, ctx, async (api) => {
    const courseRes = await api('GET', `/v1/learning/courses/${id}`);
    if (!courseRes?.ok) return apiFailure(courseRes);
    const course = readCourseCore(await jsonOf(courseRes));
    if (!course) return fail(502, 'server');
    const made = await api('POST', '/v1/learning/content', {
      kind: 'video',
      title,
      durationSeconds: seconds,
      branchId: course.branchId,
      // Captions follow the lesson's language; a course's is the best guess.
      language: course.language,
    });
    if (!made?.ok) return apiFailure(made);
    const contentId = ((await jsonOf(made)) as { id?: unknown } | null)?.id;
    if (!uuid(contentId)) return fail(502, 'server');
    const url = await uploadUrl(api, contentId, site);
    if (isResult(url)) return url;
    return result(201, { contentItemId: contentId, uploadUrl: url.uploadUrl });
  });
}

/**
 * A file lesson (S4-PUB-13): made in the library as notes, then the file
 * passed through to the API, which keeps it. Like a video it is not in the
 * playlist yet; `attachLesson` puts it there. Checked here first, so a wrong
 * or oversized file costs no round trip.
 */
export async function startFileLesson(id: unknown, title: unknown, file: Blob | null, name: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return refuse(404, 'missing');
  const t = clean(title, 200);
  const fields: Record<string, string> = {};
  if (!t) fields['title'] = 'required';
  const problem = file ? checkDocumentFile({ name, type: file.type, size: file.size }) : 'type';
  if (problem) fields['file'] = problem;
  if (Object.keys(fields).length > 0) return refuse(422, 'fields', { fields });
  const type = documentType({ name, type: file!.type }) as string;

  return asCreator(session, ctx, async (api) => {
    const courseRes = await api('GET', `/v1/learning/courses/${id}`);
    if (!courseRes?.ok) return apiFailure(courseRes);
    const course = readCourseCore(await jsonOf(courseRes));
    if (!course) return fail(502, 'server');
    const made = await api('POST', '/v1/learning/content', { kind: 'notes', title: t, branchId: course.branchId, language: course.language });
    if (!made?.ok) return apiFailure(made);
    const contentId = ((await jsonOf(made)) as { id?: unknown } | null)?.id;
    if (!uuid(contentId)) return fail(502, 'server');
    const form = new FormData();
    form.append('media', new Blob([await file!.arrayBuffer()], { type }), name);
    const sent = await api('POST', `/v1/learning/content/${contentId}/media`, form);
    if (sent?.status === 413 || sent?.status === 415 || sent?.status === 422) return refuse(422, 'fields', { fields: { file: sent.status === 413 ? 'size' : 'type' }, contentItemId: contentId });
    if (!sent?.ok) return { ...apiFailure(sent), body: { ...apiFailure(sent).body, contentItemId: contentId } };
    return result(201, { contentItemId: contentId, contentType: type });
  });
}

/** A fresh upload address for a lesson whose upload failed or timed out. Each is single use. */
export async function retryUpload(contentId: unknown, session: SessionCookies, ctx: BffContext, site: UploadOrigin): Promise<BffResult> {
  if (!uuid(contentId)) return refuse(404, 'missing');
  return asCreator(session, ctx, async (api) => {
    const url = await uploadUrl(api, contentId, site);
    if (isResult(url)) return url;
    return result(200, { contentItemId: contentId, uploadUrl: url.uploadUrl });
  });
}

/**
 * The film is sent: its author approves the lesson for their own studio, and
 * the playlist is saved with it in place. An approval already given (a
 * retried click) is a 409, which is the same as done.
 */
export async function attachLesson(id: unknown, contentId: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id) || !uuid(contentId)) return refuse(404, 'missing');
  const lessons = lessonsFrom((input as { lessons?: unknown } | null)?.lessons);
  if (!lessons || !lessons.some((l) => l.contentItemId === contentId)) return refuse(422, 'fields');
  const split = splitSection(lessons);
  if (split) return refuse(422, 'split', { section: split });
  return asCreator(session, ctx, async (api) => {
    const approved = await api('POST', `/v1/learning/content/${contentId}/review`, { decision: 'approve' });
    if (!approved?.ok && approved?.status !== 409) return apiFailure(approved);
    return (await putPlaylist(api, id, lessons)) ?? result(200, { saved: true });
  });
}

/**
 * The price. A creator sells under the GST registration threshold unless they
 * tell us otherwise, so the listing is an exempt line with no tax and the
 * creator as the one person who made it; the floor is the owner's default
 * minimum (question J).
 */
export async function setPrice(id: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return refuse(404, 'missing');
  const raw = (input as { price?: unknown } | null)?.price;
  const checked = checkPrice(typeof raw === 'string' ? raw : typeof raw === 'number' ? String(raw) : '');
  if (!checked.ok) return refuse(422, 'fields', { fields: { price: checked.problem } });
  return asCreator(session, ctx, async (api) => {
    const me = await api('GET', '/v1/me/context');
    if (!me?.ok) return apiFailure(me);
    const userId = ((await jsonOf(me)) as { user?: { id?: unknown } } | null)?.user?.id;
    if (!uuid(userId)) return fail(403, 'forbidden');
    const r = await api('PUT', `/v1/learning/courses/${id}/listing`, {
      pricePaise: checked.paise,
      gstRateBp: 0,
      hsnSac: '999293',
      creatorUserId: userId,
      creatorShareBp: 0,
      onSale: true,
    });
    if (!r?.ok) return apiFailure(r);
    return result(200, { pricePaise: checked.paise });
  });
}

/**
 * Sends the course to the platform's review. Everything the checklist shows
 * is asked again here, in order, so a stale page cannot send what is not
 * ready - and with nothing in it, nothing is sent at all. A draft is
 * published first (the API offers only published courses); then it is offered.
 */
export async function submitCourse(id: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return refuse(404, 'missing');
  return asCreator(session, ctx, async (api) => {
    const r = await api('GET', `/v1/learning/courses/${id}`);
    if (!r?.ok) return apiFailure(r);
    const course = readCourseCore(await jsonOf(r));
    if (!course) return fail(502, 'server');
    if (course.lessons.length === 0) return refuse(422, 'noLessons');
    if (!course.title || (course.summary?.length ?? 0) < MIN_SUMMARY) return refuse(422, 'details');
    if (!course.categorySlug) return refuse(422, 'noCategory');
    if (course.lessons.some((l) => l.kind === 'video' && l.videoStatus !== null && l.videoStatus !== 'ready')) return refuse(422, 'videos');
    const price = await priceOf(api, id);
    if (isResult(price)) return price;
    if (price.pricePaise === null) return refuse(422, 'noPrice');

    if (course.status === 'draft') {
      const published = await api('POST', `/v1/learning/courses/${id}/publish`);
      if (!published?.ok && published?.status !== 409) {
        return published?.status === 422 ? refuse(422, 'noLessons') : apiFailure(published);
      }
    }
    const offered = await api('POST', `/v1/learning/courses/${id}/listing/network`);
    if (offered?.ok) return result(200, { review: readReview(await jsonOf(offered)) });
    if (offered?.status === 409) return refuse(409, 'already');
    if (offered?.status === 422) {
      const said = ((await jsonOf(offered)) as { message?: unknown } | null)?.message;
      const message = typeof said === 'string' ? said : '';
      if (/KYC/i.test(message)) return refuse(422, 'kyc');
      if (/categor/i.test(message)) return refuse(422, 'noCategory');
      return refuse(422, 'noPrice');
    }
    return apiFailure(offered);
  });
}

/** Takes the course off review or off the shelf. Learners who bought it keep it. */
export async function withdrawCourse(id: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return refuse(404, 'missing');
  return asCreator(session, ctx, async (api) => {
    const r = await api('POST', `/v1/learning/courses/${id}/listing/network/withdraw`);
    if (r?.ok) return result(200, { review: readReview(await jsonOf(r)) });
    if (r?.status === 409) return refuse(409, 'already');
    return apiFailure(r);
  });
}

// ------------------------------------------------------------ text lessons

/** A text lesson as its editor draws it (S4-PUB-14): the body, its version, and its pictures' links. */
export interface StudioText {
  contentItemId: string;
  title: string;
  body: string;
  version: number;
  wordCount: number;
  images: Record<string, string>;
}

export const MAX_TEXT_CHARS = 100_000;
export const TEXT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const MAX_TEXT_IMAGE_BYTES = 5 * 1024 * 1024;

/** The API's /v1/learning/media/.. link as this site serves it. */
const siteMedia = (url: string): string =>
  url.startsWith('/v1/learning/media/') ? `/api/learning/media/${url.slice('/v1/learning/media/'.length)}` : url;

function readText(raw: unknown, title: string): StudioText | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (!uuid(r['contentItemId'])) return null;
  const images: Record<string, string> = {};
  for (const img of Array.isArray(r['images']) ? (r['images'] as unknown[]) : []) {
    const i = (img ?? {}) as Record<string, unknown>;
    if (typeof i['id'] === 'string' && typeof i['url'] === 'string') images[i['id']] = siteMedia(i['url']);
  }
  return {
    contentItemId: r['contentItemId'],
    title,
    body: typeof r['body'] === 'string' ? r['body'] : '',
    version: typeof r['version'] === 'number' ? r['version'] : 0,
    wordCount: typeof r['wordCount'] === 'number' ? r['wordCount'] : 0,
    images,
  };
}

/**
 * A new text lesson: made in the library with its title and nothing written
 * yet. Like a film or a file it is not in the playlist until `attachLesson`.
 */
export async function startTextLesson(id: unknown, title: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return refuse(404, 'missing');
  const t = clean(title, 200);
  if (!t) return refuse(422, 'fields', { fields: { title: 'required' } });
  return asCreator(session, ctx, async (api) => {
    const courseRes = await api('GET', `/v1/learning/courses/${id}`);
    if (!courseRes?.ok) return apiFailure(courseRes);
    const course = readCourseCore(await jsonOf(courseRes));
    if (!course) return fail(502, 'server');
    const made = await api('POST', '/v1/learning/content', { kind: 'text', title: t, branchId: course.branchId, language: course.language });
    if (!made?.ok) return apiFailure(made);
    const contentId = ((await jsonOf(made)) as { id?: unknown } | null)?.id;
    if (!uuid(contentId)) return fail(502, 'server');
    return result(201, { contentItemId: contentId });
  });
}

/** The text lesson for its editor: the item's title, then its body. */
export async function getTextLesson(contentId: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(contentId)) return refuse(404, 'missing');
  return asCreator(session, ctx, async (api) => {
    const item = await api('GET', `/v1/learning/content/${contentId}`);
    if (!item?.ok) return apiFailure(item);
    const meta = (await jsonOf(item)) as { title?: unknown; kind?: unknown } | null;
    if (meta?.kind !== 'text') return refuse(404, 'missing');
    const r = await api('GET', `/v1/learning/content/${contentId}/text`);
    if (!r?.ok) return apiFailure(r);
    const text = readText(await jsonOf(r), typeof meta.title === 'string' ? meta.title : '');
    return text ? result(200, { text }) : fail(502, 'server');
  });
}

/**
 * Saves the body. An edit sends a reviewed lesson back to pending (the API),
 * and a creator approves their own work for their own studio, as when a
 * lesson is first added (`attachLesson`); a course already in the platform's
 * review goes back to it on its own path. What sanitising removed comes back.
 */
export async function saveTextLesson(contentId: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(contentId)) return refuse(404, 'missing');
  const body = (input as { body?: unknown } | null)?.body;
  if (typeof body !== 'string' || !body.trim()) return refuse(422, 'fields', { fields: { body: 'required' } });
  if (body.length > MAX_TEXT_CHARS) return refuse(422, 'fields', { fields: { body: 'long' } });
  return asCreator(session, ctx, async (api) => {
    const r = await api('PUT', `/v1/learning/content/${contentId}/text`, { body });
    if (r?.status === 422) return refuse(422, 'fields', { fields: { body: 'empty' } });
    if (!r?.ok) return apiFailure(r);
    const raw = (await jsonOf(r)) as Record<string, unknown> | null;
    const approved = await api('POST', `/v1/learning/content/${contentId}/review`, { decision: 'approve' });
    if (!approved?.ok && approved?.status !== 409) return apiFailure(approved);
    const text = readText(raw, '');
    if (!text) return fail(502, 'server');
    const removed = (raw?.['removed'] ?? {}) as Record<string, unknown>;
    return result(200, {
      text,
      removed: { html: Number(removed['html'] ?? 0), images: Number(removed['images'] ?? 0), links: Number(removed['links'] ?? 0) },
    });
  });
}

/** A picture for the body, passed through as multipart. The answer is its id, link and Markdown. */
export async function uploadTextImage(contentId: unknown, file: Blob | null, name: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(contentId)) return refuse(404, 'missing');
  if (!file || file.size === 0) return refuse(422, 'fields', { fields: { image: 'required' } });
  if (!TEXT_IMAGE_TYPES.includes(file.type)) return refuse(422, 'fields', { fields: { image: 'type' } });
  if (file.size > MAX_TEXT_IMAGE_BYTES) return refuse(422, 'fields', { fields: { image: 'size' } });
  return asCreator(session, ctx, async (api) => {
    const form = new FormData();
    form.append('image', new Blob([await file.arrayBuffer()], { type: file.type }), name || 'picture');
    const r = await api('POST', `/v1/learning/content/${contentId}/text/images`, form);
    if (r?.status === 413 || r?.status === 422) return refuse(422, 'fields', { fields: { image: r.status === 413 ? 'size' : 'type' } });
    if (!r?.ok) return apiFailure(r);
    const raw = ((await jsonOf(r)) ?? {}) as Record<string, unknown>;
    if (!uuid(raw['id']) || typeof raw['url'] !== 'string') return fail(502, 'server');
    return result(201, { id: raw['id'], url: siteMedia(raw['url']), markdown: `![](image:${raw['id']})` });
  });
}

// ------------------------------------------------------------- quiz lessons

/** A new quiz lesson: made with its title and no questions yet (S4-PUB-15). */
export async function startQuizLesson(id: unknown, title: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return refuse(404, 'missing');
  const t = clean(title, 200);
  if (!t) return refuse(422, 'fields', { fields: { title: 'required' } });
  return asCreator(session, ctx, async (api) => {
    const courseRes = await api('GET', `/v1/learning/courses/${id}`);
    if (!courseRes?.ok) return apiFailure(courseRes);
    const course = readCourseCore(await jsonOf(courseRes));
    if (!course) return fail(502, 'server');
    const made = await api('POST', '/v1/learning/content', { kind: 'quiz', title: t, branchId: course.branchId, language: course.language });
    if (!made?.ok) return apiFailure(made);
    const contentId = ((await jsonOf(made)) as { id?: unknown } | null)?.id;
    if (!uuid(contentId)) return fail(502, 'server');
    return result(201, { contentItemId: contentId });
  });
}

/** The quiz for its builder: the title, the questions with their key, and how each has gone. */
export async function getQuizLesson(contentId: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(contentId)) return refuse(404, 'missing');
  return asCreator(session, ctx, async (api) => {
    const item = await api('GET', `/v1/learning/content/${contentId}`);
    if (!item?.ok) return apiFailure(item);
    const meta = (await jsonOf(item)) as { title?: unknown; kind?: unknown } | null;
    if (meta?.kind !== 'quiz') return refuse(404, 'missing');
    const [edit, stats] = await Promise.all([
      api('GET', `/v1/learning/content/${contentId}/quiz/edit`),
      api('GET', `/v1/learning/content/${contentId}/quiz/stats`),
    ]);
    if (!edit?.ok) return apiFailure(edit);
    const quiz = readDraftQuiz(await jsonOf(edit));
    const s = stats?.ok ? ((await jsonOf(stats)) as Record<string, unknown> | null) : null;
    const questionStats = Array.isArray(s?.['questions'])
      ? (s['questions'] as Record<string, unknown>[]).map((q) => ({ id: typeof q['id'] === 'string' ? q['id'] : '', attempts: Number(q['attempts'] ?? 0), right: Number(q['right'] ?? 0) }))
      : [];
    return result(200, {
      title: typeof meta.title === 'string' ? meta.title : '',
      quiz,
      stats: { attempts: Number(s?.['attempts'] ?? 0), passed: Number(s?.['passed'] ?? 0), questions: questionStats },
    });
  });
}

/**
 * Saves the quiz, checked here as the API checks it so a fault is named on
 * its question before a round trip; then the creator approves their own
 * work for their studio, as on every lesson they add.
 */
export async function saveQuizLesson(contentId: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(contentId)) return refuse(404, 'missing');
  const quiz = readDraftQuiz(input);
  if (quiz.questions.length === 0) return refuse(422, 'fields', { fields: { questions: 'none' } });
  const faults = quiz.questions.map((q, i) => [i, questionProblem(q)] as const).filter(([, p]) => p !== null);
  if (faults.length) return refuse(422, 'fields', { fields: { questions: 'fault' }, faults: Object.fromEntries(faults.map(([i, p]) => [String(i), p])) });
  if (quiz.passMarkPct < 0 || quiz.passMarkPct > 100 || (quiz.maxAttempts !== null && (quiz.maxAttempts < 1 || quiz.maxAttempts > 50))) {
    return refuse(422, 'fields', { fields: { settings: 'range' } });
  }
  return asCreator(session, ctx, async (api) => {
    const r = await api('PUT', `/v1/learning/content/${contentId}/quiz`, toPayload(quiz));
    if (r?.status === 422) {
      const message = ((await jsonOf(r)) as { message?: unknown } | null)?.message;
      return refuse(422, 'fields', { fields: { questions: 'fault' }, message: typeof message === 'string' ? message : null });
    }
    if (!r?.ok) return apiFailure(r);
    const saved = readDraftQuiz(await jsonOf(r));
    const approved = await api('POST', `/v1/learning/content/${contentId}/review`, { decision: 'approve' });
    if (!approved?.ok && approved?.status !== 409) return apiFailure(approved);
    return result(200, { quiz: saved });
  });
}

// ------------------------------------------------------- assignment lessons

/** A new assignment lesson: made with its title and no brief yet (S4-PUB-16). */
export async function startAssignmentLesson(id: unknown, title: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return refuse(404, 'missing');
  const t = clean(title, 200);
  if (!t) return refuse(422, 'fields', { fields: { title: 'required' } });
  return asCreator(session, ctx, async (api) => {
    const courseRes = await api('GET', `/v1/learning/courses/${id}`);
    if (!courseRes?.ok) return apiFailure(courseRes);
    const course = readCourseCore(await jsonOf(courseRes));
    if (!course) return fail(502, 'server');
    const made = await api('POST', '/v1/learning/content', { kind: 'assignment', title: t, branchId: course.branchId, language: course.language });
    if (!made?.ok) return apiFailure(made);
    const contentId = ((await jsonOf(made)) as { id?: unknown } | null)?.id;
    if (!uuid(contentId)) return fail(502, 'server');
    return result(201, { contentItemId: contentId });
  });
}

export interface AssignmentSettings {
  acceptsText: boolean;
  acceptsFiles: boolean;
  suggestedDays: number | null;
}

/** The brief for its editor, in the text editor's shape, with what the assignment takes. */
export async function getAssignmentLesson(contentId: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(contentId)) return refuse(404, 'missing');
  return asCreator(session, ctx, async (api) => {
    const item = await api('GET', `/v1/learning/content/${contentId}`);
    if (!item?.ok) return apiFailure(item);
    const meta = (await jsonOf(item)) as { title?: unknown; kind?: unknown } | null;
    if (meta?.kind !== 'assignment') return refuse(404, 'missing');
    const r = await api('GET', `/v1/learning/content/${contentId}/assignment/edit`);
    if (!r?.ok) return apiFailure(r);
    return result(200, assignmentOut(await jsonOf(r), contentId, typeof meta.title === 'string' ? meta.title : ''));
  });
}

function assignmentOut(raw: unknown, contentId: string, title: string): { text: StudioText; settings: AssignmentSettings } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const images: Record<string, string> = {};
  for (const img of Array.isArray(r['images']) ? (r['images'] as unknown[]) : []) {
    const i = (img ?? {}) as Record<string, unknown>;
    if (typeof i['id'] === 'string' && typeof i['url'] === 'string') images[i['id']] = siteMedia(i['url']);
  }
  const brief = typeof r['brief'] === 'string' ? r['brief'] : '';
  return {
    text: { contentItemId: contentId, title, body: brief, version: typeof r['version'] === 'number' ? r['version'] : 0, wordCount: 0, images },
    settings: {
      acceptsText: r['acceptsText'] !== false,
      acceptsFiles: r['acceptsFiles'] !== false,
      suggestedDays: typeof r['suggestedDays'] === 'number' ? r['suggestedDays'] : null,
    },
  };
}

/** Saves the brief and what the assignment takes; then the creator approves their own work. */
export async function saveAssignmentLesson(contentId: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(contentId)) return refuse(404, 'missing');
  const raw = (input ?? {}) as Record<string, unknown>;
  const brief = raw['body'];
  if (typeof brief !== 'string' || !brief.trim()) return refuse(422, 'fields', { fields: { body: 'required' } });
  if (brief.length > 20_000) return refuse(422, 'fields', { fields: { body: 'long' } });
  const acceptsText = raw['acceptsText'] !== false;
  const acceptsFiles = raw['acceptsFiles'] !== false;
  if (!acceptsText && !acceptsFiles) return refuse(422, 'fields', { fields: { settings: 'nothing' } });
  const days = raw['suggestedDays'];
  const suggestedDays = typeof days === 'number' && Number.isInteger(days) && days >= 1 && days <= 365 ? days : null;
  return asCreator(session, ctx, async (api) => {
    const r = await api('PUT', `/v1/learning/content/${contentId}/assignment`, { brief, acceptsText, acceptsFiles, suggestedDays });
    if (r?.status === 422) return refuse(422, 'fields', { fields: { body: 'empty' } });
    if (!r?.ok) return apiFailure(r);
    const saved = await jsonOf(r);
    const approved = await api('POST', `/v1/learning/content/${contentId}/review`, { decision: 'approve' });
    if (!approved?.ok && approved?.status !== 409) return apiFailure(approved);
    return result(200, { ...assignmentOut(saved, contentId, ''), removed: { html: 0, images: 0, links: 0 } });
  });
}

/** The teacher's inbox: their school's learners and the network's, waiting or reviewed. */
/** The submissions table's query (S4-PUB-22): the list contract and the inbox filters, checked. */
export const INBOX_SORTS = ['waiting_first', 'newest', 'oldest', 'title'] as const;
export function inboxQuery(input: URLSearchParams): URLSearchParams {
  return apiListQuery(input, INBOX_SORTS, {
    state: oneOf('waiting', 'reviewed'),
    states: listOf('submitted', 'needs_work', 'passed'),
    source: oneOf('school', 'network'),
    from: isDay,
    to: isDay,
  });
}

/** One page of the inbox, with counts per state and per source. */
export async function listSubmissions(input: URLSearchParams, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const q = inboxQuery(input);
  return asCreator(session, ctx, async (api) => {
    const r = await api('GET', `/v1/learning/assignments/submissions?${q}`);
    if (!r?.ok) return apiFailure(r);
    const raw = ((await jsonOf(r)) ?? {}) as { items?: unknown[]; total?: unknown; page?: unknown; pageSize?: unknown; facets?: { state?: Record<string, unknown>; source?: Record<string, unknown> } };
    const items = (Array.isArray(raw.items) ? raw.items : []).map(readInboxItem).filter((x): x is InboxItem => x !== null);
    const st = raw.facets?.state ?? {};
    const so = raw.facets?.source ?? {};
    return result(200, {
      items,
      total: num(raw.total),
      page: num(raw.page) || 1,
      pageSize: num(raw.pageSize) || 20,
      facets: {
        state: { submitted: num(st['submitted']), needs_work: num(st['needs_work']), passed: num(st['passed']) },
        source: { school: num(so['school']), network: num(so['network']) },
      },
    });
  });
}

export async function getSubmission(id: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return refuse(404, 'missing');
  return asCreator(session, ctx, async (api) => {
    const r = await api('GET', `/v1/learning/assignments/submissions/${id}`);
    if (!r?.ok) return apiFailure(r);
    const submission = readSubmission(await jsonOf(r));
    return submission ? result(200, { submission }) : fail(502, 'server');
  });
}

/** A review: passed, or needs work with what to change; checked here first. */
export async function reviewSubmission(id: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return refuse(404, 'missing');
  const raw = (input ?? {}) as Record<string, unknown>;
  const decision = raw['decision'] === 'passed' || raw['decision'] === 'needs_work' ? raw['decision'] : null;
  const feedback = typeof raw['feedback'] === 'string' ? raw['feedback'].trim().slice(0, 5000) : '';
  const score = raw['scorePct'];
  const scorePct = typeof score === 'number' && Number.isInteger(score) && score >= 0 && score <= 100 ? score : undefined;
  if (!decision) return refuse(422, 'fields', { fields: { decision: 'required' } });
  if (decision === 'needs_work' && !feedback) return refuse(422, 'fields', { fields: { feedback: 'required' } });
  return asCreator(session, ctx, async (api) => {
    const r = await api('POST', `/v1/learning/assignments/submissions/${id}/review`, {
      decision,
      ...(feedback ? { feedback } : {}),
      ...(scorePct !== undefined ? { scorePct } : {}),
    });
    if (r?.status === 409) return refuse(409, 'already');
    if (!r?.ok) return apiFailure(r);
    const submission = readSubmission(await jsonOf(r));
    return submission ? result(200, { submission }) : fail(502, 'server');
  });
}
