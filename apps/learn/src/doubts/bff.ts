/**
 * Course doubts through this site (S4-PUB-21): the learner's, on their
 * purchase, and the creator's, across their courses. Each request is checked
 * here before the API is asked - ids, lengths, the key a write is replayed
 * under - and a query is rebuilt from known keys, never forwarded as it came.
 */
import type { BffContext, BffResult, SessionCookies } from '../auth/bff.ts';
import { call, isResult, withSession } from '../auth/bff.ts';
import { apiListQuery, isBool, isDay, isUuid } from '../data/api-query.ts';
import { apiFailure, asCreator } from '../studio/courses-bff.ts';
import { MAX_DOUBT_BODY, MAX_DOUBT_TITLE, readCreatorDoubt, readPage, readSummary, readThread, REPORT_REASONS } from './model.ts';

export type DoubtError = 'expired' | 'forbidden' | 'notOwned' | 'notFound' | 'closed' | 'reported' | 'fields' | 'busy' | 'unreachable' | 'server';

const fail = (status: number, error: DoubtError, field?: string): BffResult => ({ status, body: field ? { error, field } : { error }, cookies: [] });
const DOUBT_SORTS = ['active', 'newest', 'oldest', 'most_comments'] as const;
const uuid = (v: unknown): v is string => typeof v === 'string' && isUuid(v);

async function jsonOf(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** A key the browser made once for this write; a replay sends it again. */
const keyOf = (v: unknown): string | null => (typeof v === 'string' && v.trim().length >= 8 && v.trim().length <= 100 ? v.trim() : null);

export function checkAsk(input: unknown): { title: string; body: string; lessonId?: string; idempotencyKey: string } | { field: string } {
  const r = (input ?? {}) as Record<string, unknown>;
  const title = typeof r['title'] === 'string' ? r['title'].trim() : '';
  const body = typeof r['body'] === 'string' ? r['body'].trim() : '';
  const key = keyOf(r['idempotencyKey']);
  if (title.length < 3 || title.length > MAX_DOUBT_TITLE) return { field: 'title' };
  if (!body || body.length > MAX_DOUBT_BODY) return { field: 'body' };
  if (r['lessonId'] !== undefined && r['lessonId'] !== null && !uuid(r['lessonId'])) return { field: 'lessonId' };
  if (!key) return { field: 'idempotencyKey' };
  return { title, body, ...(uuid(r['lessonId']) ? { lessonId: r['lessonId'] } : {}), idempotencyKey: key };
}

export function checkComment(input: unknown): { body: string; idempotencyKey: string } | { field: string } {
  const r = (input ?? {}) as Record<string, unknown>;
  const body = typeof r['body'] === 'string' ? r['body'].trim() : '';
  const key = keyOf(r['idempotencyKey']);
  if (!body || body.length > MAX_DOUBT_BODY) return { field: 'body' };
  if (!key) return { field: 'idempotencyKey' };
  return { body, idempotencyKey: key };
}

// ---------------------------------------------------------------- the learner

export const learnerDoubtQuery = (input: URLSearchParams): URLSearchParams =>
  apiListQuery(input, DOUBT_SORTS, { lessonId: isUuid, answered: isBool, mine: (v) => v === 'true' });

async function asLearner(
  purchaseId: unknown,
  session: SessionCookies,
  ctx: BffContext,
  run: (token: string, purchase: string) => Promise<Response | null>,
  read: (response: Response) => Promise<Record<string, unknown>>,
  status = 200,
): Promise<BffResult> {
  if (!uuid(purchaseId)) return fail(404, 'notOwned');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');
  const outcome = await withSession(session, ctx, (t) => run(t, purchaseId));
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response) return { ...fail(502, 'unreachable'), cookies };
  if (response.ok) return { status, body: await read(response), cookies };
  const err: [number, DoubtError] =
    response.status === 400
      ? [422, 'fields']
      : response.status === 403
        ? [403, 'forbidden']
        : response.status === 404
          ? [404, 'notFound']
          : response.status === 409
            ? [409, 'closed']
            : response.status === 429
              ? [429, 'busy']
              : [502, 'server'];
  return { ...fail(err[0], err[1]), cookies };
}

const base = (purchase: string) => `/v1/open/purchases/${purchase}/doubts`;

export function listDoubts(purchaseId: unknown, input: URLSearchParams, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const q = learnerDoubtQuery(input);
  return asLearner(purchaseId, session, ctx, (t, p) => call(ctx, 'GET', `${base(p)}?${q}`, undefined, t), async (r) => ({
    ...readPage(await jsonOf(r), readSummary),
  }));
}

export function askDoubt(purchaseId: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const checked = checkAsk(input);
  if ('field' in checked) return Promise.resolve(fail(422, 'fields', checked.field));
  return asLearner(purchaseId, session, ctx, (t, p) => call(ctx, 'POST', base(p), checked, t), async (r) => ({ thread: readThread(await jsonOf(r)) }), 201);
}

export function doubtThread(purchaseId: unknown, doubtId: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(doubtId)) return Promise.resolve(fail(404, 'notFound'));
  return asLearner(purchaseId, session, ctx, (t, p) => call(ctx, 'GET', `${base(p)}/${doubtId}`, undefined, t), async (r) => ({
    thread: readThread(await jsonOf(r)),
  }));
}

export function commentOnDoubt(purchaseId: unknown, doubtId: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(doubtId)) return Promise.resolve(fail(404, 'notFound'));
  const checked = checkComment(input);
  if ('field' in checked) return Promise.resolve(fail(422, 'fields', checked.field));
  return asLearner(purchaseId, session, ctx, (t, p) => call(ctx, 'POST', `${base(p)}/${doubtId}/comments`, checked, t), async (r) => ({
    thread: readThread(await jsonOf(r)),
  }));
}

export function markDoubtAnswer(purchaseId: unknown, doubtId: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(doubtId)) return Promise.resolve(fail(404, 'notFound'));
  const raw = ((input ?? {}) as Record<string, unknown>)['commentId'];
  if (raw !== null && !uuid(raw)) return Promise.resolve(fail(422, 'fields', 'commentId'));
  return asLearner(purchaseId, session, ctx, (t, p) => call(ctx, 'POST', `${base(p)}/${doubtId}/answer`, { commentId: raw }, t), async (r) => ({
    thread: readThread(await jsonOf(r)),
  }));
}

export async function reportDoubt(purchaseId: unknown, doubtId: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(doubtId)) return fail(404, 'notFound');
  const r = (input ?? {}) as Record<string, unknown>;
  const reason = r['reason'];
  if (typeof reason !== 'string' || !(REPORT_REASONS as readonly string[]).includes(reason)) return fail(422, 'fields', 'reason');
  if (r['commentId'] !== undefined && r['commentId'] !== null && !uuid(r['commentId'])) return fail(422, 'fields', 'commentId');
  const body = { reason, ...(uuid(r['commentId']) ? { commentId: r['commentId'] } : {}) };
  const out = await asLearner(purchaseId, session, ctx, (t, p) => call(ctx, 'POST', `${base(p)}/${doubtId}/reports`, body, t), () => Promise.resolve({ reported: true }), 201);
  // A second report is the same answer to the person: we have it.
  return out.status === 409 ? { ...out, status: 409, body: { error: 'reported' } } : out;
}

// ---------------------------------------------------------------- the creator

export const creatorDoubtQuery = (input: URLSearchParams): URLSearchParams =>
  apiListQuery(input, DOUBT_SORTS, { entryId: isUuid, lessonId: isUuid, answered: isBool, from: isDay, to: isDay });

export function studioDoubts(input: URLSearchParams, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const q = creatorDoubtQuery(input);
  return asCreator(session, ctx, async (api) => {
    const r = await api('GET', `/v1/creator/doubts?${q}`);
    if (!r?.ok) return apiFailure(r);
    return { status: 200, body: { ...readPage(await jsonOf(r), readCreatorDoubt) }, cookies: [] };
  });
}

export function studioDoubtThread(doubtId: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(doubtId)) return Promise.resolve(fail(404, 'notFound'));
  return asCreator(session, ctx, async (api) => {
    const r = await api('GET', `/v1/creator/doubts/${doubtId}`);
    if (!r?.ok) return apiFailure(r);
    return { status: 200, body: { thread: readThread(await jsonOf(r)) }, cookies: [] };
  });
}

export function studioCommentOnDoubt(doubtId: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(doubtId)) return Promise.resolve(fail(404, 'notFound'));
  const checked = checkComment(input);
  if ('field' in checked) return Promise.resolve(fail(422, 'fields', checked.field));
  return asCreator(session, ctx, async (api) => {
    const r = await api('POST', `/v1/creator/doubts/${doubtId}/comments`, checked);
    if (r?.status === 409) return fail(409, 'closed');
    if (!r?.ok) return apiFailure(r);
    return { status: 200, body: { thread: readThread(await jsonOf(r)) }, cookies: [] };
  });
}

export function studioMarkAnswer(doubtId: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(doubtId)) return Promise.resolve(fail(404, 'notFound'));
  const raw = ((input ?? {}) as Record<string, unknown>)['commentId'];
  if (raw !== null && !uuid(raw)) return Promise.resolve(fail(422, 'fields', 'commentId'));
  return asCreator(session, ctx, async (api) => {
    const r = await api('POST', `/v1/creator/doubts/${doubtId}/answer`, { commentId: raw });
    if (!r?.ok) return apiFailure(r);
    return { status: 200, body: { thread: readThread(await jsonOf(r)) }, cookies: [] };
  });
}
