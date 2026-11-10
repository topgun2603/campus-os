/**
 * The creator studio, from this site's server to the API (S4-PUB-05).
 *
 * Same shape as src/auth/bff.ts: each function takes what the route handler
 * read and returns a status, a body and cookies, so the tests run it against
 * a fake API. The session is the signed-in teacher's creator tenant; the API
 * decides everything through the creator preset's cells, and a learner
 * account is refused there (403), which the page draws as no-permission.
 *
 * The PAN and account number pass through to the API once, on submission,
 * and are never logged, kept or echoed: the answer is the API's masked KYC,
 * copied field by field (`readKyc`).
 */
import type { AuthError, BffContext, BffResult, SessionCookies } from '../auth/bff.ts';
import { call, fail, isResult, refusal, withSession } from '../auth/bff.ts';
import type { CookieWrite } from '../auth/session.ts';
import { apiBase } from '../market.ts';
import type { KycForm, ProfileForm, StudioKyc, StudioProfile } from './kyc.ts';
import { checkKyc, checkProfile, kycBody, readKyc, readProfile } from './kyc.ts';

export type StudioError =
  | AuthError
  | 'pan' // the API does not recognise the PAN
  | 'panFixed' // a different PAN once the linked account exists
  | 'locked' // rejected or suspended: no resubmission
  | 'route' // Route refused the bank details
  | 'routeDown' // Route did not answer; submitting again is safe
  | 'detailsNotKept' // submitted before details were kept: submit once more
  | 'notSubmitted'; // nothing is waiting to be connected

export interface StudioOverview {
  profile: StudioProfile;
  kyc: StudioKyc;
}

async function jsonOf(response: Response | null): Promise<unknown> {
  if (!response) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

const studioFail = (status: number, error: StudioError, cookies: CookieWrite[] = [], extra: Record<string, unknown> = {}): BffResult => ({
  status,
  body: { error, ...extra },
  cookies,
});

/**
 * The studio's first read: the creator's profile and their KYC. A session
 * that is not a creator's (a learner account) is `forbidden`, and so is a
 * creator tenant with no profile - there is nothing for the studio to draw.
 */
export async function studioOverview(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (session.who && session.who.kind !== 'teacher') return fail(403, 'forbidden');
  let kycResponse: Response | null = null;
  const outcome = await withSession(session, ctx, async (token) => {
    const me = await call(ctx, 'GET', '/v1/creator/me', undefined, token);
    if (!me || !me.ok) return me;
    kycResponse = await call(ctx, 'GET', '/v1/creator/kyc', undefined, token);
    return me;
  });
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response) return fail(502, 'unreachable', cookies);
  if (response.status === 403 || response.status === 404) return fail(403, 'forbidden', cookies);
  if (!response.ok) return refusal(response, cookies);
  const profile = readProfile(await jsonOf(response));
  const kycRes = kycResponse as Response | null;
  if (!kycRes) return fail(502, 'unreachable', cookies);
  if (!kycRes.ok) return refusal(kycRes, cookies);
  const kyc = readKyc(await jsonOf(kycRes));
  if (!profile || !kyc) return fail(502, 'server', cookies);
  const body: StudioOverview = { profile, kyc };
  return { status: 200, body: { ...body }, cookies };
}

/**
 * Submits the KYC form. Checked here first, field by field, so a typo never
 * costs a round trip to Route; then sent once. When Route refuses or does not
 * answer, the API has recorded what it said, and the KYC as it now stands is
 * read back so the page can show it.
 */
export async function submitKyc(input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const form: KycForm = {
    legalName: typeof raw['legalName'] === 'string' ? raw['legalName'] : '',
    pan: typeof raw['pan'] === 'string' ? raw['pan'] : '',
    accountNumber: typeof raw['accountNumber'] === 'string' ? raw['accountNumber'] : '',
    accountConfirm: typeof raw['accountConfirm'] === 'string' ? raw['accountConfirm'] : '',
    ifsc: typeof raw['ifsc'] === 'string' ? raw['ifsc'] : '',
    email: typeof raw['email'] === 'string' ? raw['email'] : '',
    street: typeof raw['street'] === 'string' ? raw['street'] : '',
    city: typeof raw['city'] === 'string' ? raw['city'] : '',
    postalCode: typeof raw['postalCode'] === 'string' ? raw['postalCode'] : '',
  };
  const problems = checkKyc(form);
  if (Object.keys(problems).length > 0) return studioFail(422, 'fields', [], { fields: problems });
  if (session.who && session.who.kind !== 'teacher') return fail(403, 'forbidden');

  let after: Response | null = null;
  const outcome = await withSession(session, ctx, async (token) => {
    const sent = await call(ctx, 'POST', '/v1/creator/kyc', kycBody(form), token);
    if (sent && (sent.status === 502 || sent.status === 503)) after = await call(ctx, 'GET', '/v1/creator/kyc', undefined, token);
    return sent;
  });
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response) return fail(502, 'unreachable', cookies);
  if (response.ok) {
    const kyc = readKyc(await jsonOf(response));
    return kyc ? { status: 200, body: { kyc }, cookies } : fail(502, 'server', cookies);
  }
  const afterRes = after as Response | null;
  const kycNow = afterRes?.ok ? readKyc(await jsonOf(afterRes)) : null;
  const withKyc = kycNow ? { kyc: kycNow } : {};
  switch (response.status) {
    case 400:
      return studioFail(422, 'fields', cookies);
    case 422:
      return studioFail(422, 'pan', cookies, { fields: { pan: 'pan' } });
    case 409: {
      const body = (await jsonOf(response)) as { code?: unknown } | null;
      return studioFail(409, body?.code === 'creator_kyc_pan_fixed' ? 'panFixed' : 'locked', cookies);
    }
    case 502:
      return studioFail(502, 'route', cookies, withKyc);
    case 503:
      return studioFail(503, 'routeDown', cookies, withKyc);
    case 403:
    case 404:
      return fail(403, 'forbidden', cookies);
    default:
      return refusal(response, cookies);
  }
}

/**
 * Sends the details the creator already submitted on to Route, without
 * retyping. No body: the API holds them. When Route refuses or does not
 * answer the KYC as it now stands is read back, like a submission.
 */
export async function connectKyc(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (session.who && session.who.kind !== 'teacher') return fail(403, 'forbidden');
  let after: Response | null = null;
  const outcome = await withSession(session, ctx, async (token) => {
    const sent = await call(ctx, 'POST', '/v1/creator/kyc/connect', undefined, token);
    if (sent && (sent.status === 502 || sent.status === 503)) after = await call(ctx, 'GET', '/v1/creator/kyc', undefined, token);
    return sent;
  });
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response) return fail(502, 'unreachable', cookies);
  if (response.ok) {
    const kyc = readKyc(await jsonOf(response));
    return kyc ? { status: 200, body: { kyc }, cookies } : fail(502, 'server', cookies);
  }
  const afterRes = after as Response | null;
  const kycNow = afterRes?.ok ? readKyc(await jsonOf(afterRes)) : null;
  const withKyc = kycNow ? { kyc: kycNow } : {};
  switch (response.status) {
    case 409: {
      const body = (await jsonOf(response)) as { code?: unknown } | null;
      if (body?.code === 'creator_kyc_details_not_kept') return studioFail(409, 'detailsNotKept', cookies);
      if (body?.code === 'creator_kyc_not_submitted') return studioFail(409, 'notSubmitted', cookies);
      return studioFail(409, 'locked', cookies);
    }
    case 502:
      return studioFail(502, 'route', cookies, withKyc);
    case 503:
      return studioFail(503, 'routeDown', cookies, withKyc);
    case 403:
    case 404:
      return fail(403, 'forbidden', cookies);
    default:
      return refusal(response, cookies);
  }
}

/**
 * Saves the profile form (S4-PUB-09): checked here first, then one PATCH. The
 * answer is the profile as the API now holds it, so the page draws what was
 * kept - trimmed, repeats folded - not what was typed.
 */
export async function updateProfile(input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const form: ProfileForm = {
    displayName: typeof raw['displayName'] === 'string' ? raw['displayName'] : '',
    bio: typeof raw['bio'] === 'string' ? raw['bio'] : '',
    subjects: Array.isArray(raw['subjects']) ? raw['subjects'].filter((x): x is string => typeof x === 'string') : [],
  };
  const problems = checkProfile(form);
  if (Object.keys(problems).length > 0) return studioFail(422, 'fields', [], { fields: problems });
  if (session.who && session.who.kind !== 'teacher') return fail(403, 'forbidden');

  const body = { displayName: form.displayName.trim(), bio: form.bio.trim() || null, subjects: form.subjects };
  const outcome = await withSession(session, ctx, (token) => call(ctx, 'PATCH', '/v1/creator/me', body, token));
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response) return fail(502, 'unreachable', cookies);
  if (response.status === 403 || response.status === 404) return fail(403, 'forbidden', cookies);
  if (!response.ok) return refusal(response, cookies);
  const profile = readProfile(await jsonOf(response));
  return profile ? { status: 200, body: { profile }, cookies } : fail(502, 'server', cookies);
}

/** What a photograph may be, as the API decides; checked here so a wrong file costs no upload. */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/**
 * Passes one photograph through to the API as multipart. Its bytes are held
 * here only for the length of the request.
 */
export async function uploadPhoto(file: Blob | null, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!file || file.size === 0) return studioFail(422, 'fields', [], { fields: { photo: 'required' } });
  if (!PHOTO_TYPES.includes(file.type)) return studioFail(415, 'fields', [], { fields: { photo: 'type' } });
  if (file.size > MAX_PHOTO_BYTES) return studioFail(413, 'fields', [], { fields: { photo: 'large' } });
  if (session.who && session.who.kind !== 'teacher') return fail(403, 'forbidden');

  const doFetch = ctx.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const outcome = await withSession(session, ctx, async (token) => {
    const form = new FormData();
    form.append('photo', file, 'photo');
    const headers: Record<string, string> = { accept: 'application/json', authorization: `Bearer ${token}` };
    if (ctx.forwardedFor) headers['x-forwarded-for'] = ctx.forwardedFor;
    try {
      return await doFetch(`${ctx.baseUrl ?? apiBase()}/v1/creator/me/photo`, {
        method: 'PUT',
        headers,
        body: form,
        cache: 'no-store',
        signal: AbortSignal.timeout(ctx.timeoutMs ?? 20000),
      });
    } catch {
      return null;
    }
  });
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response) return fail(502, 'unreachable', cookies);
  if (response.status === 415 || response.status === 413) return studioFail(response.status, 'fields', cookies, { fields: { photo: response.status === 415 ? 'type' : 'large' } });
  if (response.status === 403 || response.status === 404) return fail(403, 'forbidden', cookies);
  if (!response.ok) return refusal(response, cookies);
  const profile = readProfile(await jsonOf(response));
  return profile ? { status: 200, body: { profile }, cookies } : fail(502, 'server', cookies);
}

/** The photograph's bytes from the API, or the reason there are none. */
export async function photoOf(
  session: SessionCookies,
  ctx: BffContext,
): Promise<{ response: Response | null; cookies: CookieWrite[] } | BffResult> {
  if (session.who && session.who.kind !== 'teacher') return fail(403, 'forbidden');
  const doFetch = ctx.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  return withSession(session, ctx, async (token) => {
    try {
      return await doFetch(`${ctx.baseUrl ?? apiBase()}/v1/creator/me/photo`, {
        headers: { authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(ctx.timeoutMs ?? 8000),
      });
    } catch {
      return null;
    }
  });
}
