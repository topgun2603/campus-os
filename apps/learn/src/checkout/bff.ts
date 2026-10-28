/**
 * Checkout, from this site's server to the API (S4-PUB-03).
 *
 * An adult buys a course for themselves or for a child in their own family
 * (ADR-0020 as amended: a child never signs up and never asks). The API
 * decides everything that matters - whether the child is this family's,
 * whether the seller can sell, what the invoice says - and is told only what
 * the form chose. The payment itself happens in Razorpay's sheet in the
 * browser; a purchase is paid only when the aggregator says so, which the
 * page learns by asking for the purchase again (`purchaseStatus`).
 */
import type { BffContext, BffResult, SessionCookies } from '../auth/bff.ts';
import { withSession } from '../auth/bff.ts';
import { GST_STATES } from '../auth/gst-states.ts';
import type { CookieWrite } from '../auth/session.ts';
import type { FetchLike } from '../market.ts';
import { apiBase } from '../market.ts';

export type CheckoutError =
  | 'expired' // the session is over; sign in again
  | 'forbidden' // a teacher account, which does not buy
  | 'learner' // that child is not in this family (or no such course)
  | 'owned' // already bought for this learner
  | 'review' // being reviewed again, or the seller cannot sell right now
  | 'notConfigured' // payments are not set up on this deployment
  | 'gateway' // the aggregator did not open the order
  | 'fields' // a malformed request from the page
  | 'busy' // rate limited
  | 'unreachable' // the API did not answer
  | 'server'; // the API answered with a failure of its own

/** What Razorpay's sheet needs, and what the page shows beside it. */
export interface Checkout {
  purchaseId: string;
  orderId: string;
  amountPaise: number;
  currency: string;
  keyId: string;
  sellerName: string;
  refundPolicy: string;
}

export type PurchaseState = 'pending' | 'paid' | 'failed' | 'refunded';

export interface PurchaseStatus {
  id: string;
  status: PurchaseState;
  access: boolean;
  invoiceNumber: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fail = (status: number, error: CheckoutError, cookies: CookieWrite[] = []): BffResult => ({ status, body: { error }, cookies });
const isResult = (v: unknown): v is BffResult => typeof v === 'object' && v !== null && 'status' in v && 'body' in v;

async function call(ctx: BffContext, method: 'GET' | 'POST', path: string, token: string, body?: unknown): Promise<Response | null> {
  const doFetch: FetchLike = ctx.fetch ?? ((input, init) => fetch(input, init));
  const headers: Record<string, string> = { accept: 'application/json', authorization: `Bearer ${token}` };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (ctx.forwardedFor) headers['x-forwarded-for'] = ctx.forwardedFor;
  if (ctx.userAgent) headers['user-agent'] = ctx.userAgent.slice(0, 300);
  try {
    return await doFetch(`${ctx.baseUrl ?? apiBase()}${path}`, {
      method,
      headers,
      cache: 'no-store',
      // Opening an order calls the aggregator; give it longer than a read.
      signal: AbortSignal.timeout(ctx.timeoutMs ?? 20000),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    return null;
  }
}

async function jsonOf(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

function checkoutOf(raw: unknown): Checkout | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const purchaseId = str(r['purchaseId']);
  const orderId = str(r['orderId']);
  const keyId = str(r['keyId']);
  const amountPaise = r['amountPaise'];
  if (!purchaseId || !orderId || !keyId || typeof amountPaise !== 'number') return null;
  return {
    purchaseId,
    orderId,
    amountPaise,
    currency: str(r['currency']) ?? 'INR',
    keyId,
    sellerName: str(r['sellerName']) ?? '',
    refundPolicy: str(r['refundPolicy']) ?? '',
  };
}

/** The form's choices, checked before a round trip. Null when malformed. */
export function readOrder(input: unknown): { courseId: string; learnerId: string | null; buyerStateCode: string } | null {
  const r = (input ?? {}) as Record<string, unknown>;
  const courseId = str(r['courseId']);
  const learnerId = r['learnerId'] === null || r['learnerId'] === undefined || r['learnerId'] === '' ? null : str(r['learnerId']);
  const buyerStateCode = str(r['buyerStateCode']);
  if (!courseId || !UUID.test(courseId)) return null;
  if (learnerId !== null && !UUID.test(learnerId)) return null;
  if (!buyerStateCode || !(buyerStateCode in GST_STATES)) return null;
  return { courseId, learnerId, buyerStateCode };
}

/**
 * Opens the order. For a child, the API checks the child is this family's and
 * answers 404 otherwise - the same answer as for a course that does not
 * exist, so the form cannot be used to ask whether a child exists.
 */
export async function startCheckout(input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const order = readOrder(input);
  if (!order) return fail(422, 'fields');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');

  const body = { buyerStateCode: order.buyerStateCode, ...(order.learnerId ? { learnerId: order.learnerId } : {}) };
  const outcome = await withSession(session, ctx, (token) => call(ctx, 'POST', `/v1/open/courses/${order.courseId}/purchases`, token, body));
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response) return fail(502, 'unreachable', cookies);
  if (response.ok) {
    const checkout = checkoutOf(await jsonOf(response));
    return checkout ? { status: 200, body: { checkout }, cookies } : fail(502, 'server', cookies);
  }
  switch (response.status) {
    case 400:
      return fail(422, 'fields', cookies);
    case 403:
      return fail(403, 'forbidden', cookies);
    case 404:
      return fail(404, 'learner', cookies);
    case 409:
      return fail(409, 'owned', cookies);
    case 422:
      return fail(422, 'review', cookies);
    case 429:
      return fail(429, 'busy', cookies);
    case 501:
      return fail(503, 'notConfigured', cookies);
    case 502:
    case 503:
    case 504:
      return fail(502, 'gateway', cookies);
    default:
      return fail(502, 'server', cookies);
  }
}

/**
 * Where one purchase stands now. The API brings each purchase up to date with
 * its seller before answering, so asking again is how the page learns that
 * the aggregator's confirmation has arrived.
 */
export async function purchaseStatus(purchaseId: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!UUID.test(purchaseId)) return fail(422, 'fields');
  if (session.who && session.who.kind !== 'learner') return fail(403, 'forbidden');
  const outcome = await withSession(session, ctx, (token) => call(ctx, 'GET', '/v1/open/purchases', token));
  if (isResult(outcome)) return outcome;
  const { response, cookies } = outcome;
  if (!response) return fail(502, 'unreachable', cookies);
  if (!response.ok) return fail(response.status === 403 ? 403 : 502, response.status === 403 ? 'forbidden' : 'server', cookies);
  const raw = await jsonOf(response);
  if (!Array.isArray(raw)) return fail(502, 'server', cookies);
  const found = raw.find((p) => (p as Record<string, unknown> | null)?.['id'] === purchaseId) as Record<string, unknown> | undefined;
  if (!found) return fail(404, 'learner', cookies);
  const status = (['pending', 'paid', 'failed', 'refunded'] as const).find((s) => s === found['status']) ?? 'pending';
  const result: PurchaseStatus = {
    id: purchaseId,
    status,
    access: found['access'] === true,
    invoiceNumber: str(found['invoiceNumber']),
  };
  return { status: 200, body: { purchase: result }, cookies };
}
