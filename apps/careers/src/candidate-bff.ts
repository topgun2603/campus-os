/**
 * The candidate's own screens, from this site's server to the API: the
 * profile, the resume, applying, and the applications with their status.
 *
 * Every function is what a route handler under app/api/careers answers. A
 * signed-out visitor gets `expired` (401) and the page draws its
 * no-permission state with a way to sign in.
 */
import { WRITE_PATHS, checkApply, checkProfile, checkReport, getJob, isInputError } from './careers-api.ts';
import type { BffContext, BffResult, SessionCookies } from './auth/bff.ts';
import { call, fail, isResult, reasonOf, refusal, withSession } from './auth/bff.ts';
import { clearedCookies } from './auth/session.ts';

const ok = (body: Record<string, unknown>, cookies: BffResult['cookies'] = []): BffResult => ({ status: 200, body, cookies });

async function asCandidate(session: SessionCookies, ctx: BffContext, method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<BffResult> {
  const outcome = await withSession(session, ctx, (token) => call(ctx, method, path, body, token));
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  // No name saved yet: the page sends the candidate to finish the profile.
  if (response?.status === 422 && (await reasonOf(response)) === 'profile_incomplete') return fail(422, 'profileIncomplete', cookies);
  if (!response || !response.ok) return refusal(response, cookies);
  try {
    return ok((await response.json()) as Record<string, unknown>, cookies);
  } catch {
    return fail(502, 'server', cookies);
  }
}

// ------------------------------------------------------------------ reads

export async function readMe(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  return asCandidate(session, ctx, 'GET', '/v1/careers/me');
}

export async function readApplications(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  return asCandidate(session, ctx, 'GET', '/v1/careers/me/applications');
}

// ----------------------------------------------------------------- writes

export async function saveProfile(input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const checked = checkProfile(input);
  if (isInputError(checked)) return fail(422, 'fields', [], { field: checked.field });
  return asCandidate(session, ctx, 'PUT', WRITE_PATHS.profile, checked);
}

export const RESUME_TYPES = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'] as const;
export const RESUME_MAX_BYTES = 5 * 1024 * 1024;

/** Whether a file can be a resume: PDF or Word, under 5 MB, with a sane name. */
export function checkResume(file: { name: string; type: string; size: number } | null): { ok: true } | { ok: false; field: 'resume'; why: 'missing' | 'type' | 'size' } {
  if (!file || file.size === 0) return { ok: false, field: 'resume', why: 'missing' };
  if (!(RESUME_TYPES as readonly string[]).includes(file.type) || !/\.(pdf|docx?)$/i.test(file.name)) return { ok: false, field: 'resume', why: 'type' };
  if (file.size > RESUME_MAX_BYTES) return { ok: false, field: 'resume', why: 'size' };
  return { ok: true };
}

export async function uploadResume(file: File | null, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const checked = checkResume(file);
  if (!checked.ok) return fail(422, 'fields', [], { field: 'resume', why: checked.why });
  const f = file as File;
  const form = new FormData();
  form.set('file', f, f.name);
  return asCandidate(session, ctx, 'POST', WRITE_PATHS.resume, form);
}

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Whether a file can be a photo: a JPEG, PNG or WebP under 8 MB. A first look
 * only; the API reads the bytes and re-encodes the picture.
 */
export function checkPhoto(file: { type: string; size: number } | null): { ok: true } | { ok: false; field: 'photo'; why: 'missing' | 'type' | 'size' } {
  if (!file || file.size === 0) return { ok: false, field: 'photo', why: 'missing' };
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return { ok: false, field: 'photo', why: 'type' };
  if (file.size > PHOTO_MAX_BYTES) return { ok: false, field: 'photo', why: 'size' };
  return { ok: true };
}

export async function uploadPhoto(file: File | null, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const checked = checkPhoto(file);
  if (!checked.ok) return fail(422, 'fields', [], { field: 'photo', why: checked.why });
  const f = file as File;
  const form = new FormData();
  form.set('file', f, f.name || 'photo');
  return asCandidate(session, ctx, 'POST', WRITE_PATHS.photo, form);
}

export function removePhoto(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  return asCandidate(session, ctx, 'DELETE', WRITE_PATHS.photo);
}

/** The candidate's own photo, as bytes for an img, or why not. */
export type PhotoRead = { kind: 'photo'; bytes: ArrayBuffer; contentType: string; cookies: BffResult['cookies'] } | { kind: 'refused'; result: BffResult };

export async function readPhoto(session: SessionCookies, ctx: BffContext): Promise<PhotoRead> {
  const outcome = await withSession(session, ctx, (token) => call(ctx, 'GET', WRITE_PATHS.photo, undefined, token, { accept: 'image/*' }));
  if (isResult(outcome)) return { kind: 'refused', result: outcome };
  const { response, cookies } = outcome;
  if (!response || !response.ok) return { kind: 'refused', result: refusal(response, cookies) };
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.startsWith('image/')) return { kind: 'refused', result: fail(502, 'server', cookies) };
  return { kind: 'photo', bytes: await response.arrayBuffer(), contentType, cookies };
}

/**
 * Applying. The job is read first so its own questions are checked, and the
 * idempotency key makes a double tap or a retried request one application,
 * not two - the API holds the same rule.
 */
export async function apply(slug: string, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!session.refresh) return fail(401, 'expired', clearedCookies());
  const job = await getJob(slug, { ...(ctx.baseUrl ? { baseUrl: ctx.baseUrl } : {}), ...(ctx.fetch ? { fetch: ctx.fetch } : {}) });
  if (job.kind === 'notFound') return fail(404, 'notFound');
  if (job.kind !== 'ok') return fail(502, job.kind === 'noPermission' ? 'forbidden' : 'unreachable');
  const checked = checkApply(input, job.data.questions);
  if (isInputError(checked)) return fail(422, 'fields', [], { field: checked.field });
  return asCandidate(session, ctx, 'POST', WRITE_PATHS.apply(slug), checked);
}

/**
 * Reporting a job to Campus OS. Checked here first; the API tells the school
 * nothing of who reported, and a second open report by the same person on the
 * same job is a 409 (`conflict`), too many from one address a 429 (`busy`).
 */
export async function reportJob(slug: string, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!session.refresh) return fail(401, 'expired', clearedCookies());
  const checked = checkReport(input);
  if (isInputError(checked)) return fail(422, 'fields', [], { field: checked.field });
  return asCandidate(session, ctx, 'POST', WRITE_PATHS.report(slug), checked);
}

export async function withdraw(id: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return fail(404, 'notFound');
  return asCandidate(session, ctx, 'POST', WRITE_PATHS.withdraw(id));
}
