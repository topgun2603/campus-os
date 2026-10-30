/**
 * Shorts in the studio, from this site's server to the API (S4-PUB-10,
 * ADR-0024). The same shape as courses-bff: the session's creator token is
 * used here and never reaches the browser; the clip itself goes from the
 * browser straight to the video service at a single-use address.
 */
import type { BffContext, BffResult, SessionCookies } from '../auth/bff.ts';
import { apiBase } from '../market.ts';
import type { FetchLike } from '../market.ts';
import { withSession } from '../auth/bff.ts';
import type { CookieWrite } from '../auth/session.ts';
import { apiFailure, asCreator } from './courses-bff.ts';
import { apiListQuery, isUuid, listOf } from '../data/api-query.ts';
import type { UploadOrigin } from './courses-bff.ts';

export const SHORT_MAX_SECONDS = 120;
export const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_COVER_BYTES = 2 * 1024 * 1024;

export type ShortState =
  | 'awaiting_upload'
  | 'processing'
  | 'needs_fixing'
  | 'ready'
  | 'in_review'
  | 'live'
  | 'rejected'
  | 'withdrawn'
  | 'delisted';

export interface StudioShort {
  id: string;
  caption: string;
  courseId: string | null;
  courseTitle: string | null;
  state: ShortState;
  problem: 'not_vertical' | 'too_long' | 'video_failed' | null;
  reviewNote: string | null;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  submittedAt: string | null;
  createdAt: string;
  thumbnailSeconds: number;
  hasCover: boolean;
  thumbnailVersion: string;
}

const STATES: readonly ShortState[] = ['awaiting_upload', 'processing', 'needs_fixing', 'ready', 'in_review', 'live', 'rejected', 'withdrawn', 'delisted'];
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** The API's short, reduced to what the studio draws. Null when it is not one. */
export function readShort(raw: unknown): StudioShort | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = str(r['id']);
  const state = STATES.find((s) => s === r['state']);
  if (!id || !state) return null;
  const problem = r['problem'];
  return {
    id,
    caption: str(r['caption']) ?? '',
    courseId: str(r['courseId']),
    courseTitle: str(r['courseTitle']),
    state,
    problem: problem === 'not_vertical' || problem === 'too_long' || problem === 'video_failed' ? problem : null,
    reviewNote: str(r['reviewNote']),
    durationSeconds: num(r['durationSeconds']),
    width: num(r['width']),
    height: num(r['height']),
    submittedAt: str(r['submittedAt']),
    createdAt: str(r['createdAt']) ?? new Date(0).toISOString(),
    thumbnailSeconds: num(r['thumbnailSeconds']) ?? 1,
    hasCover: r['hasCover'] === true,
    thumbnailVersion: str(r['thumbnailVersion']) ?? '0',
  };
}

const result = (status: number, body: Record<string, unknown>): BffResult => ({ status, body, cookies: [] });

async function jsonOf(response: Response | null): Promise<unknown> {
  if (!response) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** A short-shaped answer, or the API's refusal in the studio's words; 409 and 422 keep the API's message. */
async function shortOrFailure(r: Response | null, status = 200): Promise<BffResult> {
  if (r && (r.status === 409 || r.status === 422)) {
    const body = (await jsonOf(r)) as { message?: unknown } | null;
    const message = typeof body?.message === 'string' ? body.message : null;
    return result(r.status, { error: r.status === 409 ? 'locked' : 'fields', ...(message ? { message } : {}) });
  }
  if (r?.status === 503 || r?.status === 502) return result(503, { error: 'videoDown' });
  if (!r?.ok) return apiFailure(r);
  const short = readShort(await jsonOf(r));
  return short ? result(status, { short }) : result(502, { error: 'server' });
}

export const SHORT_SORTS = ['newest', 'oldest', 'caption_asc', 'caption_desc'] as const;
const SHORT_STATES = ['awaiting_upload', 'processing', 'needs_fixing', 'ready', 'in_review', 'live', 'rejected', 'withdrawn', 'delisted'];
export const shortsQuery = (input: URLSearchParams): URLSearchParams =>
  apiListQuery(input, SHORT_SORTS, { states: listOf(...SHORT_STATES), courseId: isUuid });

/** One page of the creator's shorts (S4-PUB-23), with how many shorts each state has. */
export async function listShorts(input: URLSearchParams, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const q = shortsQuery(input);
  return asCreator(session, ctx, async (api) => {
    const r = await api('GET', `/v1/creator/shorts?${q}`);
    if (!r?.ok) return apiFailure(r);
    const raw = ((await jsonOf(r)) ?? {}) as { items?: unknown[]; total?: unknown; page?: unknown; pageSize?: unknown; facets?: { state?: Record<string, unknown> } };
    const items = (Array.isArray(raw.items) ? raw.items : []).map(readShort).filter((s): s is StudioShort => s !== null);
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    const state = Object.fromEntries(SHORT_STATES.map((k) => [k, n(raw.facets?.state?.[k])]));
    return result(200, { items, total: n(raw.total), page: n(raw.page) || 1, pageSize: n(raw.pageSize) || 20, facets: { state } });
  });
}

export async function getShort(id: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return result(404, { error: 'missing' });
  return asCreator(session, ctx, async (api) => shortOrFailure(await api('GET', `/v1/creator/shorts/${id}`)));
}

/**
 * Starts a short and opens its single-use upload address in one go: the
 * browser read the clip's length and shape, so a clip that cannot be a short
 * is refused before a byte is sent.
 */
export async function startShort(input: unknown, session: SessionCookies, ctx: BffContext, site: UploadOrigin): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const caption = typeof raw['caption'] === 'string' ? raw['caption'].trim() : '';
  const seconds = num(raw['durationSeconds']);
  const courseId = raw['courseId'] === null || raw['courseId'] === undefined || raw['courseId'] === '' ? null : raw['courseId'];
  const fields: Record<string, string> = {};
  if (!caption) fields['caption'] = 'required';
  else if (caption.length > 300) fields['caption'] = 'long';
  if (seconds === null || seconds <= 0) fields['file'] = 'video';
  else if (seconds > SHORT_MAX_SECONDS) fields['file'] = 'tooLong';
  if (courseId !== null && !uuid(courseId)) fields['courseId'] = 'missing';
  if (Object.keys(fields).length > 0) return result(422, { error: 'fields', fields });

  return asCreator(session, ctx, async (api) => {
    const made = await api('POST', '/v1/creator/shorts', {
      caption,
      durationSeconds: Math.max(1, Math.round(seconds ?? 1)),
      ...(courseId ? { courseId } : {}),
    });
    if (!made?.ok) return made?.status === 404 ? result(422, { error: 'fields', fields: { courseId: 'missing' } }) : apiFailure(made);
    const short = readShort(await jsonOf(made));
    if (!short) return result(502, { error: 'server' });
    const up = await api('POST', `/v1/creator/shorts/${short.id}/upload`, undefined, { origin: site.origin });
    if (up?.status === 503 || up?.status === 502) return result(503, { error: 'videoDown', short });
    if (!up?.ok) return apiFailure(up);
    const uploadUrl = str(((await jsonOf(up)) as { uploadUrl?: unknown } | null)?.uploadUrl);
    return uploadUrl ? result(201, { short, uploadUrl }) : result(502, { error: 'server' });
  });
}

/** A fresh upload address: to replace the clip, or after an upload that failed. */
export async function reupload(id: unknown, session: SessionCookies, ctx: BffContext, site: UploadOrigin): Promise<BffResult> {
  if (!uuid(id)) return result(404, { error: 'missing' });
  return asCreator(session, ctx, async (api) => {
    const up = await api('POST', `/v1/creator/shorts/${id}/upload`, undefined, { origin: site.origin });
    if (up && (up.status === 409 || up.status === 503 || up.status === 502)) return shortOrFailure(up);
    if (!up?.ok) return apiFailure(up);
    const uploadUrl = str(((await jsonOf(up)) as { uploadUrl?: unknown } | null)?.uploadUrl);
    return uploadUrl ? result(200, { uploadUrl }) : result(502, { error: 'server' });
  });
}

/** Caption, linked course and thumbnail time: only what was sent changes. */
export async function updateShort(id: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return result(404, { error: 'missing' });
  const raw = (input ?? {}) as Record<string, unknown>;
  const body: Record<string, unknown> = {};
  if (typeof raw['caption'] === 'string') {
    const caption = raw['caption'].trim();
    if (!caption) return result(422, { error: 'fields', fields: { caption: 'required' } });
    if (caption.length > 300) return result(422, { error: 'fields', fields: { caption: 'long' } });
    body['caption'] = caption;
  }
  if ('courseId' in raw) {
    const c = raw['courseId'];
    if (c !== null && c !== '' && !uuid(c)) return result(422, { error: 'fields', fields: { courseId: 'missing' } });
    body['courseId'] = c === '' ? null : c;
  }
  if (typeof raw['thumbnailSeconds'] === 'number' && Number.isFinite(raw['thumbnailSeconds'])) {
    body['thumbnailSeconds'] = Math.max(0, Math.round(raw['thumbnailSeconds'] * 100) / 100);
  }
  if (Object.keys(body).length === 0) return result(422, { error: 'fields' });
  return asCreator(session, ctx, async (api) => shortOrFailure(await api('PATCH', `/v1/creator/shorts/${id}`, body)));
}

export async function submitShort(id: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return result(404, { error: 'missing' });
  return asCreator(session, ctx, async (api) => shortOrFailure(await api('POST', `/v1/creator/shorts/${id}/submit`)));
}

export async function withdrawShort(id: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return result(404, { error: 'missing' });
  return asCreator(session, ctx, async (api) => shortOrFailure(await api('POST', `/v1/creator/shorts/${id}/withdraw`)));
}

/** Requests that are not JSON (a multipart cover, a DELETE, an image): the token goes on by hand. */
async function rawCall(
  session: SessionCookies,
  ctx: BffContext,
  method: 'PUT' | 'DELETE' | 'GET',
  path: string,
  body?: FormData,
): Promise<{ response: Response | null; cookies: CookieWrite[] } | BffResult> {
  if (session.who && session.who.kind !== 'teacher') return result(403, { error: 'forbidden' });
  const doFetch: FetchLike = ctx.fetch ?? ((input, init) => fetch(input, init));
  return withSession(session, ctx, async (token) => {
    try {
      return await doFetch(`${ctx.baseUrl ?? apiBase()}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(ctx.forwardedFor ? { 'x-forwarded-for': ctx.forwardedFor } : {}) },
        ...(body ? { body } : {}),
        cache: 'no-store',
        redirect: 'manual',
        signal: AbortSignal.timeout(ctx.timeoutMs ?? 20000),
      });
    } catch {
      return null;
    }
  });
}

const isResult = (v: unknown): v is BffResult => typeof v === 'object' && v !== null && 'status' in v && 'body' in v;

export async function setCover(id: unknown, file: Blob | null, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return result(404, { error: 'missing' });
  if (!file || file.size === 0) return result(422, { error: 'fields', fields: { cover: 'required' } });
  if (!COVER_TYPES.includes(file.type)) return result(415, { error: 'fields', fields: { cover: 'type' } });
  if (file.size > MAX_COVER_BYTES) return result(413, { error: 'fields', fields: { cover: 'large' } });
  const form = new FormData();
  form.append('cover', file, 'cover');
  const outcome = await rawCall(session, ctx, 'PUT', `/v1/creator/shorts/${id}/cover`, form);
  if (isResult(outcome)) return outcome;
  const r = await shortOrFailure(outcome.response);
  return { ...r, cookies: [...outcome.cookies, ...r.cookies] };
}

export async function removeCover(id: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!uuid(id)) return result(404, { error: 'missing' });
  const outcome = await rawCall(session, ctx, 'DELETE', `/v1/creator/shorts/${id}/cover`);
  if (isResult(outcome)) return outcome;
  const r = await shortOrFailure(outcome.response);
  return { ...r, cookies: [...outcome.cookies, ...r.cookies] };
}

/** The thumbnail as the API answers it: image bytes, or a redirect to a signed frame. */
export async function thumbnailOf(
  id: unknown,
  session: SessionCookies,
  ctx: BffContext,
): Promise<{ response: Response | null; cookies: CookieWrite[] } | BffResult> {
  if (!uuid(id)) return result(404, { error: 'missing' });
  return rawCall(session, ctx, 'GET', `/v1/creator/shorts/${id}/thumbnail`);
}
