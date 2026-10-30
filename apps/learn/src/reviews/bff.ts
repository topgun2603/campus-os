/**
 * Course reviews through this site (S4-PUB-20), the server half of three
 * pages: the course page's reviews (anyone, no session), a learner's own
 * review on their purchase, and the studio's Reviews table. Each checks what
 * it is sent before the API is asked, and passes on only the fields a page
 * draws. A query is rebuilt from known keys, never forwarded as it came.
 */
import type { BffContext, BffResult, SessionCookies } from '../auth/bff.ts';
import { call, isResult, withSession } from '../auth/bff.ts';
import type { CookieWrite } from '../auth/session.ts';
import { apiFailure, asCreator } from '../studio/courses-bff.ts';
import { MAX_REVIEW_CHARS, readCreatorPage, readCreatorReview, readMyReview, readOwnReview, readPublicPage } from './model.ts';

export type ReviewError = 'expired' | 'forbidden' | 'notOwned' | 'refunded' | 'fields' | 'notFound' | 'busy' | 'unreachable' | 'server';

const fail = (status: number, error: ReviewError, cookies: CookieWrite[] = [], field?: string): BffResult => ({
  status,
  body: field ? { error, field } : { error },
  cookies,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function jsonOf(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Only the list contract's keys, each checked; anything else is dropped rather than forwarded. */
export function listQuery(input: URLSearchParams, extra: Record<string, (v: string) => boolean> = {}): URLSearchParams {
  const out = new URLSearchParams();
  const page = Number(input.get('page'));
  const size = Number(input.get('pageSize'));
  if (Number.isInteger(page) && page >= 1 && page <= 10_000) out.set('page', String(page));
  if (Number.isInteger(size) && size >= 1 && size <= 100) out.set('pageSize', String(size));
  const sort = input.get('sort');
  if (sort && ['newest', 'oldest', 'highest', 'lowest'].includes(sort)) out.set('sort', sort);
  const q = (input.get('q') ?? '').trim();
  if (q) out.set('q', q.slice(0, 100));
  const stars = (input.get('stars') ?? '')
    .split(',')
    .filter((s) => /^[1-5]$/.test(s));
  if (stars.length) out.set('stars', [...new Set(stars)].join(','));
  for (const [key, ok] of Object.entries(extra)) {
    const v = input.get(key);
    if (v !== null && ok(v)) out.set(key, v);
  }
  return out;
}

const bool = (v: string) => v === 'true' || v === 'false';

// ---------------------------------------------------------- the course page

/** A course's reviews and rating summary. Signed out: the API serves these to anyone. */
export async function courseReviews(slug: string, input: URLSearchParams, ctx: BffContext): Promise<BffResult> {
  if (!SLUG.test(slug) || slug.length > 90) return fail(404, 'notFound');
  const q = listQuery(input, { withWords: bool });
  const response = await call(ctx, 'GET', `/v1/market/courses/${slug}/reviews?${q}`);
  if (!response) return fail(502, 'unreachable');
  if (response.status === 404) return fail(404, 'notFound');
  if (response.status === 429) return fail(429, 'busy');
  if (!response.ok) return fail(502, 'server');
  return { status: 200, body: { ...readPublicPage(await jsonOf(response)) }, cookies: [] };
}

// ---------------------------------------------------------- the learner

function asLearner(
  purchaseId: string,
  session: SessionCookies,
  ctx: BffContext,
  run: (token: string) => Promise<Response | null>,
  read: (response: Response) => Promise<BffResult>,
): Promise<BffResult> {
  if (!UUID.test(purchaseId)) return Promise.resolve(fail(404, 'notOwned'));
  if (session.who && session.who.kind !== 'learner') return Promise.resolve(fail(403, 'forbidden'));
  return withSession(session, ctx, run).then(async (outcome) => {
    if (isResult(outcome)) return outcome;
    const { response, cookies } = outcome;
    if (!response) return fail(502, 'unreachable', cookies);
    if (response.ok) {
      const done = await read(response);
      return { ...done, cookies: [...cookies, ...done.cookies] };
    }
    switch (response.status) {
      case 400:
        return fail(422, 'fields', cookies);
      case 403:
        return fail(403, 'forbidden', cookies);
      case 404:
        return fail(404, 'notOwned', cookies);
      case 409:
        return fail(409, 'refunded', cookies);
      case 429:
        return fail(429, 'busy', cookies);
      default:
        return fail(502, 'server', cookies);
    }
  });
}

export function myReview(purchaseId: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  return asLearner(
    purchaseId,
    session,
    ctx,
    (t) => call(ctx, 'GET', `/v1/open/purchases/${purchaseId}/review`, undefined, t),
    async (r) => ({ status: 200, body: { ...readMyReview(await jsonOf(r)) }, cookies: [] }),
  );
}

/** Checked here first: stars 1-5, words optional and at most 2000 characters. */
export function checkReview(input: unknown): { stars: number; body: string | null } | { field: 'stars' | 'body' } {
  const raw = (input ?? {}) as Record<string, unknown>;
  const stars = raw['stars'];
  if (typeof stars !== 'number' || !Number.isInteger(stars) || stars < 1 || stars > 5) return { field: 'stars' };
  const words = raw['body'];
  if (words !== undefined && words !== null && typeof words !== 'string') return { field: 'body' };
  const body = typeof words === 'string' ? words.trim() : '';
  if (body.length > MAX_REVIEW_CHARS) return { field: 'body' };
  return { stars, body: body || null };
}

export function writeReview(purchaseId: string, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const checked = checkReview(input);
  if ('field' in checked) return Promise.resolve(fail(422, 'fields', [], checked.field));
  return asLearner(
    purchaseId,
    session,
    ctx,
    (t) => call(ctx, 'PUT', `/v1/open/purchases/${purchaseId}/review`, checked, t),
    async (r) => ({ status: 200, body: { review: readOwnReview(await jsonOf(r)) }, cookies: [] }),
  );
}

export function removeReview(purchaseId: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  return asLearner(
    purchaseId,
    session,
    ctx,
    (t) => call(ctx, 'DELETE', `/v1/open/purchases/${purchaseId}/review`, undefined, t),
    () => Promise.resolve({ status: 200, body: { removed: true }, cookies: [] }),
  );
}

// ---------------------------------------------------------- the studio

/** The creator's reviews table: one page, filtered, with counts per filter. */
export function studioReviews(input: URLSearchParams, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const q = listQuery(input, {
    replied: bool,
    from: (v) => DAY.test(v),
    to: (v) => DAY.test(v),
    entryId: (v) => UUID.test(v),
  });
  return asCreator(session, ctx, async (api) => {
    const r = await api('GET', `/v1/creator/reviews?${q}`);
    if (!r?.ok) return apiFailure(r);
    return { status: 200, body: { ...readCreatorPage(await jsonOf(r)) }, cookies: [] };
  });
}

export function replyToReview(reviewId: string, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!UUID.test(reviewId)) return Promise.resolve(fail(404, 'notFound'));
  const raw = (input ?? {}) as Record<string, unknown>;
  const body = typeof raw['body'] === 'string' ? raw['body'].trim() : '';
  if (!body || body.length > MAX_REVIEW_CHARS) return Promise.resolve(fail(422, 'fields', [], 'body'));
  return asCreator(session, ctx, async (api) => {
    const r = await api('PUT', `/v1/creator/reviews/${reviewId}/reply`, { body });
    if (!r?.ok) return apiFailure(r);
    return { status: 200, body: { review: readCreatorReview(await jsonOf(r)) }, cookies: [] };
  });
}
