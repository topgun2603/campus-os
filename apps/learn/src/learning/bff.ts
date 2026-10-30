/**
 * My learning and the player, from this site's server to the API (S4-PUB-04,
 * ADR-0020 section 1). The browser holds no token; these run as the
 * signed-in person through `withSession`, which refreshes the pair when it
 * has run out and ends the session cleanly when the API will not.
 *
 * Each function returns a status, a JSON body and the cookies to write, so the
 * tests run the same code against a fake API with no Next runtime.
 *
 * The child learns under the parent's account (ADR-0020 section 4, as
 * amended): a course bought for a child is one of the parent's purchases with
 * the child's id on it, and the learner switch on My learning is a filter
 * over those, not a second session.
 */
import type { FetchLike } from '../market.ts';
import { apiBase } from '../market.ts';
import type { BffContext, BffResult, SessionCookies } from '../auth/bff.ts';
import { withSession } from '../auth/bff.ts';
import type { CookieWrite } from '../auth/session.ts';
import type {
  Child,
  CourseLessons,
  Lesson,
  LessonKind,
  LessonTextBody,
  PlaybackGrant,
  ProgressPacket,
  Purchase,
  PurchaseStatus,
  RefundRefusal,
  RefundStatus,
} from './model.ts';
import { REFUND_REASON_MAX, REFUND_REASON_MIN } from './model.ts';
import { readLearnerQuiz, readQuizResult } from './quiz-model.ts';
import { handedInType, MAX_HANDED_IN_BYTES, MAX_HANDED_IN_CHARS, MAX_HANDED_IN_FILES, readLearnerAssignment } from './assignment-model.ts';
import { isUuid } from './model.ts';

/** What a learning page can be told went wrong. A closed set, each with words of the page's own. */
export type LearnError =
  | 'expired' // the session is over; sign in again
  | 'forbidden' // signed in, but this account cannot learn here (a teacher account)
  | 'notOwned' // not this account's course, not paid, or refunded
  | 'notFound' // no such lesson, or nothing to play in it
  | 'processing' // the video is still being processed
  | 'fields' // a malformed request from the page
  | 'busy' // rate limited
  | 'already' // a refund was already asked for, or it is refunded
  | 'notPaid' // never paid for, so nothing to give back
  | 'gateway' // the payment aggregator refused or did not answer; nothing was charged
  | 'unreachable' // the API did not answer
  | 'server'; // the API answered with a failure of its own

const fail = (status: number, error: LearnError, cookies: CookieWrite[] = []): BffResult => ({ status, body: { error }, cookies });

async function call(ctx: BffContext, method: 'GET' | 'POST', path: string, token: string, body?: unknown): Promise<Response | null> {
  const doFetch: FetchLike = ctx.fetch ?? ((input, init) => fetch(input, init));
  const headers: Record<string, string> = { accept: 'application/json', authorization: `Bearer ${token}` };
  // A form (an assignment's files, S4-PUB-16) goes as it is, with its own boundary and longer to send.
  const form = body instanceof FormData;
  if (body !== undefined && !form) headers['content-type'] = 'application/json';
  if (ctx.forwardedFor) headers['x-forwarded-for'] = ctx.forwardedFor;
  if (ctx.userAgent) headers['user-agent'] = ctx.userAgent.slice(0, 300);
  try {
    return await doFetch(`${ctx.baseUrl ?? apiBase()}${path}`, {
      method,
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(ctx.timeoutMs ?? (form ? 120_000 : 8000)),
      ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
    });
  } catch {
    return null;
  }
}

/**
 * The API's refusals, in the page's terms. A 404 on a purchase and a 402 are
 * the same thing to the person: this course is not theirs to watch. The API
 * says 404 for another family's purchase, so it is never told apart from one
 * that does not exist.
 */
function refusal(response: Response | null, cookies: CookieWrite[], on404: LearnError = 'notOwned'): BffResult {
  if (!response) return fail(502, 'unreachable', cookies);
  switch (response.status) {
    case 400:
    case 422:
      return fail(422, 'fields', cookies);
    case 402:
      return fail(403, 'notOwned', cookies);
    case 403:
      return fail(403, 'forbidden', cookies);
    case 404:
      return fail(404, on404, cookies);
    case 409:
      return fail(409, 'processing', cookies);
    case 429:
      return fail(429, 'busy', cookies);
    default:
      return fail(502, 'server', cookies);
  }
}

const isResult = (v: unknown): v is BffResult => typeof v === 'object' && v !== null && 'status' in v && 'body' in v;

async function jsonOf(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const STATUSES: readonly PurchaseStatus[] = ['pending', 'paid', 'failed', 'refunded'];
const REFUND_STATUSES: readonly RefundStatus[] = ['refunding', 'open', 'refunded', 'declined', 'failed'];
const REFUSALS: readonly RefundRefusal[] = ['not_paid', 'window_closed', 'watched_too_much'];
const KINDS: readonly LessonKind[] = ['video', 'notes', 'question_bank', 'pack', 'checkpoint', 'text', 'quiz', 'assignment'];

/** Only the fields a page draws, so nothing the API adds later leaks to the browser by default. */
function purchaseOf(raw: unknown): Purchase | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = str(r['id']);
  const status = STATUSES.find((s) => s === r['status']);
  if (!id || !status) return null;
  return {
    id,
    courseId: str(r['courseId']) ?? '',
    courseTitle: str(r['courseTitle']) ?? '',
    sellerName: str(r['sellerName']) ?? '',
    learnerId: str(r['learnerId']),
    status,
    access: r['access'] === true,
    paidAt: str(r['paidAt']),
    watchedBp: num(r['watchedBp']),
    createdAt: str(r['createdAt']) ?? new Date(0).toISOString(),
    totalPaise: num(r['totalPaise']),
    refundable: r['refundable'] === true,
    refundableUntil: str(r['refundableUntil']),
    refundRefusal: REFUSALS.find((x) => x === r['refundRefusal']) ?? null,
    refundRequestStatus: REFUND_STATUSES.find((x) => x === r['refundRequestStatus']) ?? null,
  };
}

function childOf(raw: unknown): Child | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = str(r['id']);
  const fullName = str(r['fullName']);
  return id && fullName ? { id, fullName, gradeLabel: str(r['gradeLabel']) } : null;
}

function lessonOf(raw: unknown): Lesson | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = str(r['contentItemId']);
  if (!id) return null;
  const p = r['progress'] as Record<string, unknown> | null | undefined;
  return {
    contentItemId: id,
    position: num(r['position']),
    sectionTitle: str(r['sectionTitle']),
    title: str(r['title']) ?? '',
    description: str(r['description']),
    kind: KINDS.find((k) => k === r['kind']) ?? 'video',
    durationSeconds: typeof r['durationSeconds'] === 'number' ? r['durationSeconds'] : null,
    required: r['required'] !== false,
    lockedUntilPreviousComplete: r['lockedUntilPreviousComplete'] === true,
    hasMedia: r['hasMedia'] === true,
    orientation: r['orientation'] === 'vertical' || r['orientation'] === 'horizontal' ? r['orientation'] : null,
    progress: p
      ? {
          contentItemId: id,
          furthestPositionMs: num(p['furthestPositionMs']),
          watchedMs: num(p['watchedMs']),
          firstOpenedAt: str(p['firstOpenedAt']) ?? '',
          completedAt: str(p['completedAt']),
        }
      : null,
  };
}

// ------------------------------------------------------------ the library

/**
 * Everything My learning draws: the account's purchases and the children they
 * were bought for. One session use for both calls - a second refresh with
 * the same token would read as reuse and end the session.
 */
export async function library(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');
  let token = '';
  const outcome = await withSession(session, ctx, (t) => {
    token = t;
    return call(ctx, 'GET', '/v1/open/purchases', t);
  });
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response || !response.ok) return refusal(response, cookies, 'server');
  const raw = await jsonOf(response);
  if (!Array.isArray(raw)) return fail(502, 'server', cookies);
  const purchases = raw.map(purchaseOf).filter((p): p is Purchase => p !== null);

  // The family is for names on the switch; without it the courses still show.
  let children: Child[] = [];
  const fam = await call(ctx, 'GET', '/v1/open/family', token);
  if (fam?.ok) {
    const data = (await jsonOf(fam)) as { children?: unknown } | null;
    if (Array.isArray(data?.children)) children = data.children.map(childOf).filter((c): c is Child => c !== null);
  }
  return { status: 200, body: { purchases, children }, cookies };
}

// ------------------------------------------------------------ a refund

/**
 * Ask for the money back on a course (S4-PUB-25). The API decides which way it
 * goes: inside the promise it is refunded at once, from the seller; outside it,
 * AI School decides. The reason goes to AI School only, never to the seller.
 * Answers with where the request stands, for the page to show at once.
 */
export async function askRefund(purchaseId: string, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!isUuid(purchaseId)) return fail(404, 'notOwned');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');
  const raw = (input ?? {}) as Record<string, unknown>;
  const reason = typeof raw['reason'] === 'string' ? raw['reason'].trim() : '';
  if (reason.length < REFUND_REASON_MIN || reason.length > REFUND_REASON_MAX) return fail(422, 'fields');
  const outcome = await withSession(session, ctx, (t) => call(ctx, 'POST', `/v1/open/purchases/${purchaseId}/refund`, t, { reason }));
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response || !response.ok) {
    switch (response?.status) {
      case 409:
        return fail(409, 'already', cookies);
      case 422:
        return fail(422, 'notPaid', cookies);
      case 502:
      case 503:
        return fail(502, 'gateway', cookies);
      default:
        return refusal(response, cookies);
    }
  }
  const r = ((await jsonOf(response)) ?? {}) as Record<string, unknown>;
  const status = REFUND_STATUSES.find((x) => x === r['status']);
  if (!status) return fail(502, 'server', cookies);
  return {
    status: 201,
    body: { request: { status, route: r['route'] === 'policy' ? 'policy' : 'dispute' } },
    cookies,
  };
}

// ------------------------------------------------------------- the course

export async function lessons(purchaseId: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!isUuid(purchaseId)) return fail(404, 'notOwned');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');
  const outcome = await withSession(session, ctx, (t) => call(ctx, 'GET', `/v1/open/purchases/${purchaseId}/lessons`, t));
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response || !response.ok) return refusal(response, cookies);
  const r = ((await jsonOf(response)) ?? {}) as Record<string, unknown>;
  if (!Array.isArray(r['lessons'])) return fail(502, 'server', cookies);
  const course: CourseLessons = {
    purchaseId,
    courseTitle: str(r['courseTitle']) ?? '',
    sellerName: str(r['sellerName']) ?? '',
    watchedBp: num(r['watchedBp']),
    lessons: r['lessons'].map(lessonOf).filter((l): l is Lesson => l !== null).sort((a, b) => a.position - b.position),
  };
  return { status: 200, body: course as unknown as Record<string, unknown>, cookies };
}

// ------------------------------------------------------------- playback

const MEDIA_PREFIX = '/v1/learning/media/';
export const GRANT_TOKEN = /^[A-Za-z0-9._~-]{8,4096}$/;

/**
 * Where the page may point a <video>. The API's own signed media route is
 * relative to the API, which the browser cannot reach (no CORS, and its host
 * is not this site's), so it is served through this site at the same path
 * under /api. A Mux stream is an absolute https URL on Mux's own host and is
 * passed as it is. Anything else is refused rather than handed to a player.
 */
export function playableUrl(url: string): string | null {
  if (url.startsWith(MEDIA_PREFIX)) {
    const grant = url.slice(MEDIA_PREFIX.length);
    return GRANT_TOKEN.test(grant) ? `/api/learning/media/${grant}` : null;
  }
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && (u.hostname === 'stream.mux.com' || u.hostname.endsWith('.mux.com'))) return u.toString();
  } catch {
    // not a URL at all
  }
  return null;
}

export async function playback(purchaseId: string, lessonId: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!isUuid(purchaseId) || !isUuid(lessonId)) return fail(404, 'notOwned');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');
  const outcome = await withSession(session, ctx, (t) =>
    call(ctx, 'GET', `/v1/open/purchases/${purchaseId}/lessons/${lessonId}/playback`, t),
  );
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response || !response.ok) return refusal(response, cookies, 'notFound');
  const r = ((await jsonOf(response)) ?? {}) as Record<string, unknown>;
  const url = playableUrl(str(r['url']) ?? '');
  const expiresAt = str(r['expiresAt']);
  if (!url || !expiresAt) return fail(502, 'server', cookies);
  const grant: PlaybackGrant = {
    contentItemId: lessonId,
    url,
    expiresAt,
    expiresInSeconds: num(r['expiresInSeconds'], 600),
    contentType: str(r['contentType']) ?? 'video/mp4',
    durationSeconds: typeof r['durationSeconds'] === 'number' ? r['durationSeconds'] : null,
    provider: r['provider'] === 'mux' ? 'mux' : 'file',
  };
  return { status: 200, body: grant as unknown as Record<string, unknown>, cookies };
}

/**
 * A text lesson's body and its pictures' links (S4-PUB-14), for the learner
 * who bought the course. Only the fields the reader draws are passed on.
 */
export async function lessonText(purchaseId: string, lessonId: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!isUuid(purchaseId) || !isUuid(lessonId)) return fail(404, 'notOwned');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');
  const outcome = await withSession(session, ctx, (t) => call(ctx, 'GET', `/v1/open/purchases/${purchaseId}/lessons/${lessonId}/text`, t));
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response || !response.ok) return refusal(response, cookies, 'notFound');
  const r = ((await jsonOf(response)) ?? {}) as Record<string, unknown>;
  const images: Record<string, string> = {};
  for (const img of Array.isArray(r['images']) ? (r['images'] as unknown[]) : []) {
    const i = (img ?? {}) as Record<string, unknown>;
    const id = str(i['id']);
    const url = playableUrl(str(i['url']) ?? '');
    if (id && url) images[id] = url;
  }
  const text: LessonTextBody = { body: str(r['body']) ?? '', version: num(r['version'], 0), wordCount: num(r['wordCount'], 0), images };
  return { status: 200, body: { ...text }, cookies };
}

/** A quiz of a bought course, without its key (S4-PUB-15). */
export async function lessonQuiz(purchaseId: string, lessonId: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!isUuid(purchaseId) || !isUuid(lessonId)) return fail(404, 'notOwned');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');
  const outcome = await withSession(session, ctx, (t) => call(ctx, 'GET', `/v1/open/purchases/${purchaseId}/lessons/${lessonId}/quiz`, t));
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response || !response.ok) return refusal(response, cookies, 'notFound');
  return { status: 200, body: { ...readLearnerQuiz(await jsonOf(response)) }, cookies };
}

/**
 * Hands in an attempt. The idempotency key comes from the page, made once per
 * attempt, so a retry after a dropped connection is the same attempt.
 */
export async function submitQuiz(purchaseId: string, lessonId: string, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!isUuid(purchaseId) || !isUuid(lessonId)) return fail(404, 'notOwned');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');
  const raw = (input ?? {}) as Record<string, unknown>;
  const key = typeof raw['idempotencyKey'] === 'string' ? raw['idempotencyKey'].trim() : '';
  const answers = raw['answers'] && typeof raw['answers'] === 'object' && !Array.isArray(raw['answers']) ? raw['answers'] : null;
  if (!key || key.length > 200 || !answers) return fail(422, 'fields');
  const outcome = await withSession(session, ctx, (t) =>
    call(ctx, 'POST', `/v1/open/purchases/${purchaseId}/lessons/${lessonId}/quiz/attempts`, t, { answers, idempotencyKey: key }),
  );
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (response?.status === 409) return { status: 409, body: { error: 'noAttempts' }, cookies };
  if (!response || !response.ok) return refusal(response, cookies, 'notFound');
  const result = readQuizResult(await jsonOf(response));
  return result ? { status: 200, body: { ...result }, cookies } : fail(502, 'server', cookies);
}

// ------------------------------------------------------------- progress

/**
 * Watch progress from the player: checked here so a malformed batch is
 * refused before the API is asked, and passed on as the API takes it. The
 * API clamps and never rewinds, so a replay is safe.
 */
export function packetsOf(input: unknown): ProgressPacket[] | null {
  const raw = (input ?? {}) as { packets?: unknown };
  if (!Array.isArray(raw.packets) || raw.packets.length === 0 || raw.packets.length > 200) return null;
  const seen = new Set<string>();
  const out: ProgressPacket[] = [];
  for (const p of raw.packets as Record<string, unknown>[]) {
    if (!p || typeof p !== 'object') return null;
    const id = p['contentItemId'];
    if (!isUuid(id) || seen.has(id)) return null;
    seen.add(id);
    const furthest = p['furthestPositionMs'];
    const watched = p['watchedMs'];
    const ok = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0;
    if (!ok(furthest) || !ok(watched)) return null;
    const clientTs = p['clientTs'];
    if (typeof clientTs !== 'string' || Number.isNaN(Date.parse(clientTs))) return null;
    const key = p['idempotencyKey'];
    if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
    out.push({
      contentItemId: id,
      furthestPositionMs: furthest as number,
      watchedMs: watched as number,
      completed: p['completed'] === true,
      clientTs,
      idempotencyKey: key,
    });
  }
  return out;
}

export async function progress(purchaseId: string, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!isUuid(purchaseId)) return fail(404, 'notOwned');
  const packets = packetsOf(input);
  if (!packets) return fail(422, 'fields');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');
  const outcome = await withSession(session, ctx, (t) => call(ctx, 'POST', `/v1/open/purchases/${purchaseId}/progress`, t, { packets }));
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response || !response.ok) return refusal(response, cookies);
  const r = ((await jsonOf(response)) ?? {}) as { records?: unknown; watchedBp?: unknown };
  const rows: unknown[] = Array.isArray(r.records) ? (r.records as unknown[]) : [];
  const records = rows
    .map((x) => lessonOf({ contentItemId: ((x ?? {}) as Record<string, unknown>)['contentItemId'], progress: x }))
    .flatMap((l) => (l?.progress ? [l.progress] : []));
  return { status: 200, body: { records, watchedBp: num(r.watchedBp) }, cookies };
}

// ---------------------------------------------------------------- media

/**
 * The API's signed media route, streamed through this site. The grant in the
 * path is the whole authority (the API checks its signature and expiry), so
 * no session is needed; only the byte range the player asked for is passed
 * on, and only the headers a player needs come back.
 */
export async function media(grant: string, range: string | null, ctx: BffContext): Promise<Response> {
  if (!GRANT_TOKEN.test(grant)) return new Response(null, { status: 404 });
  const doFetch: FetchLike = ctx.fetch ?? ((input, init) => fetch(input, init));
  const headers: Record<string, string> = {};
  if (range && /^bytes=\d*-\d*$/.test(range)) headers['range'] = range;
  let upstream: Response;
  try {
    upstream = await doFetch(`${ctx.baseUrl ?? apiBase()}${MEDIA_PREFIX}${grant}`, { method: 'GET', headers, cache: 'no-store' });
  } catch {
    return new Response(null, { status: 502 });
  }
  // An expired grant is a 404 from the API; the player asks for a fresh one on any failure.
  if (!upstream.ok && upstream.status !== 206) return new Response(null, { status: upstream.status === 416 ? 416 : 404 });
  const out = new Headers();
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  out.set('cache-control', 'private, no-store');
  out.set('x-content-type-options', 'nosniff');
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

// ------------------------------------------------------------- assignments

/** An assignment of a bought course: the brief and this learner's rounds (S4-PUB-16). */
export async function lessonAssignment(purchaseId: string, lessonId: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!isUuid(purchaseId) || !isUuid(lessonId)) return fail(404, 'notOwned');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');
  const outcome = await withSession(session, ctx, (t) => call(ctx, 'GET', `/v1/open/purchases/${purchaseId}/lessons/${lessonId}/assignment`, t));
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response || !response.ok) return refusal(response, cookies, 'notFound');
  return { status: 200, body: { ...readLearnerAssignment(await jsonOf(response)) }, cookies };
}

/**
 * Hands work in: words and files, checked here as the API checks them so a
 * wrong file costs no upload, then passed through as multipart.
 */
export async function handInAssignment(
  purchaseId: string,
  lessonId: string,
  input: { body: string | null; files: { blob: Blob; name: string }[]; idempotencyKey: string },
  session: SessionCookies,
  ctx: BffContext,
): Promise<BffResult> {
  if (!isUuid(purchaseId) || !isUuid(lessonId)) return fail(404, 'notOwned');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');
  const key = input.idempotencyKey.trim();
  const body = input.body?.trim() ? input.body.trim() : null;
  if (!key || key.length > 200) return fail(422, 'fields');
  if (!body && input.files.length === 0) return { status: 422, body: { error: 'fields', field: 'empty' }, cookies: [] };
  if ((body?.length ?? 0) > MAX_HANDED_IN_CHARS) return { status: 422, body: { error: 'fields', field: 'long' }, cookies: [] };
  if (input.files.length > MAX_HANDED_IN_FILES) return { status: 422, body: { error: 'fields', field: 'tooMany' }, cookies: [] };
  for (const f of input.files) {
    if (!handedInType({ name: f.name, type: f.blob.type })) return { status: 422, body: { error: 'fields', field: 'type' }, cookies: [] };
    if (f.blob.size === 0 || f.blob.size > MAX_HANDED_IN_BYTES) return { status: 422, body: { error: 'fields', field: 'size' }, cookies: [] };
  }
  const form = new FormData();
  if (body) form.append('body', body);
  form.append('idempotencyKey', key);
  for (const f of input.files) {
    form.append('files', new Blob([await f.blob.arrayBuffer()], { type: handedInType({ name: f.name, type: f.blob.type }) as string }), f.name.slice(0, 200));
  }
  const outcome = await withSession(session, ctx, (t) => call(ctx, 'POST', `/v1/open/purchases/${purchaseId}/lessons/${lessonId}/assignment/submissions`, t, form));
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (response?.status === 409) return { status: 409, body: { error: 'passed' }, cookies };
  if (response?.status === 422) return { status: 422, body: { error: 'fields', field: 'refused' }, cookies };
  if (!response || !response.ok) return refusal(response, cookies, 'notFound');
  return { status: 201, body: { ...readLearnerAssignment(await jsonOf(response)) }, cookies };
}
