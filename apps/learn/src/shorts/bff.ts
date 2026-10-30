/**
 * Reporting a short (S4-PUB-11): a signed-in adult's report goes to the API
 * with their session; a visitor is asked to sign in. Children hold no account
 * (ADR-0020 as amended), so only an adult can report.
 */
import type { BffContext, BffResult, SessionCookies } from '../auth/bff.ts';
import { call, fail, isResult, withSession } from '../auth/bff.ts';

export const REPORT_REASONS = ['misleading', 'inappropriate', 'copyright', 'unsafe_for_children', 'spam', 'other'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function reportShort(id: unknown, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const reason = REPORT_REASONS.find((r) => r === raw['reason']);
  const details = typeof raw['details'] === 'string' ? raw['details'].trim().slice(0, 1000) : '';
  if (typeof id !== 'string' || !UUID.test(id) || !reason) return fail(422, 'fields');
  if (!session.refresh) return fail(401, 'expired');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');
  const outcome = await withSession(session, ctx, (token) =>
    call(ctx, 'POST', `/v1/open/shorts/${id}/reports`, { reason, ...(details ? { details } : {}) }, token),
  );
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response) return fail(502, 'unreachable', cookies);
  if (response.ok) return { status: 201, body: { reported: true }, cookies };
  switch (response.status) {
    case 409:
      return { status: 409, body: { error: 'conflict' }, cookies };
    case 404:
      return { status: 404, body: { error: 'fields' }, cookies };
    case 403:
      return fail(403, 'forbidden', cookies);
    case 429:
      return fail(429, 'busy', cookies);
    default:
      return fail(502, 'server', cookies);
  }
}
