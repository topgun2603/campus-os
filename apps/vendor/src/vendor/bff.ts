/**
 * The portal's reads and writes, from this site's server to /v1/vendor/*
 * (S4-MKT-02) as the signed-in seller. The browser asks this site's own
 * /api/vendor routes; they call these, which carry the session.
 *
 * The API hands its lists over whole (a vendor's orders, its catalogue), so
 * the list contract (META-77) - a page, a search, filters, a date range, a
 * sort - is kept here: the browser is sent one page and the truth about the
 * total, exactly as a paged API would send it.
 *
 * The errors are a closed set the screens have words for. The API's own
 * messages are for this server and are never passed through.
 */
import type { BffContext, BffResult, SessionCookies } from '../auth/bff.ts';
import { call, fail, isResult, withSession } from '../auth/bff.ts';
import type { CookieWrite } from '../auth/session.ts';
import type { Category, OrderStatus, SellerCharge, VendorKyc, VendorOrder, VendorPayouts, VendorPlan, VendorShop, VendorSku } from './model.ts';
import { soldAt, CATEGORIES, GST_SLABS, dayOf, isAccountNumber, isIfsc, units } from './model.ts';

export type VendorError =
  | 'paymentsOff' // no payment keys on this deployment, so nothing can be charged yet
  | 'expired' // signed out: back to sign-in
  | 'forbidden' // not a vendor's account, or not allowed this
  | 'notFound' // not this vendor's
  | 'conflict' // not the next move, already that account, not in draft
  | 'invalid' // the API refused a value (a GSTIN that does not carry the PAN)
  | 'fields' // this server refused a value before asking
  | 'busy'
  | 'unreachable'
  | 'server';

const refuse = (status: number, error: VendorError, cookies: CookieWrite[] = [], extra: Record<string, unknown> = {}): BffResult => ({
  status,
  body: { error, ...extra },
  cookies,
});

/** Which field the API's 409 or 422 was about, read from its message's leading word. Never its words. */
async function fieldOf(response: Response): Promise<string | null> {
  try {
    const data = (await response.clone().json()) as { message?: unknown };
    const message = Array.isArray(data.message) ? data.message.join(' ') : String(data.message ?? '');
    const known = ['gstin', 'pan', 'bankIfsc', 'bankAccountNumber', 'legalName', 'categories', 'skuCode', 'hsn', 'category', 'unitPricePaise'];
    return known.find((k) => message.toLowerCase().includes(k.toLowerCase())) ?? null;
  } catch {
    return null;
  }
}

async function refusalOf(response: Response | null, cookies: CookieWrite[]): Promise<BffResult> {
  if (!response) return refuse(502, 'unreachable', cookies);
  switch (response.status) {
    case 400:
    case 422: {
      const field = await fieldOf(response);
      return refuse(422, 'invalid', cookies, field ? { field } : {});
    }
    case 403:
      return refuse(403, 'forbidden', cookies);
    case 404:
      return refuse(404, 'notFound', cookies);
    case 409: {
      const field = await fieldOf(response);
      return refuse(409, 'conflict', cookies, field ? { field } : {});
    }
    case 429:
      return refuse(429, 'busy', cookies);
    case 501:
      return refuse(501, 'paymentsOff', cookies);
    default:
      return refuse(502, 'server', cookies);
  }
}

/** One API call as the seller: the JSON on success, or the refusal in the page's terms. */
export async function asVendor<T>(
  session: SessionCookies,
  ctx: BffContext,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<{ ok: true; data: T; cookies: CookieWrite[] } | { ok: false; result: BffResult }> {
  const outcome = await withSession(session, ctx, (token) => call(ctx, method, path, body, token));
  if (isResult(outcome)) return { ok: false, result: outcome };
  const { response, cookies } = outcome;
  if (!response || !response.ok) return { ok: false, result: await refusalOf(response, cookies) };
  try {
    return { ok: true, data: (await response.json()) as T, cookies };
  } catch {
    return { ok: false, result: refuse(502, 'server', cookies) };
  }
}

const ok = (body: unknown, cookies: CookieWrite[]): BffResult => ({ status: 200, body: body as Record<string, unknown>, cookies });

/**
 * A session whose access token is good for the next few calls, refreshed
 * once here if it is not. Reads that go out side by side must not each
 * refresh: a refresh token is single use, and the API ends every session of
 * a user who presents one twice.
 */
export async function freshSession(
  session: SessionCookies,
  ctx: BffContext,
): Promise<{ session: SessionCookies; cookies: CookieWrite[] } | BffResult> {
  let access: string | undefined;
  const outcome = await withSession(session, ctx, async (token) => {
    access = token;
    return new Response(null, { status: 204 });
  });
  if (isResult(outcome)) return outcome;
  return { session: { ...session, access }, cookies: outcome.cookies };
}

/** Several reads at once, on one refresh; the cookies are the refresh's. */
async function together<A, B>(
  session: SessionCookies,
  ctx: BffContext,
  a: [string],
  b: [string],
): Promise<{ ok: false; result: BffResult } | { ok: true; a: Awaited<ReturnType<typeof asVendor<A>>>; b: Awaited<ReturnType<typeof asVendor<B>>>; cookies: CookieWrite[] }> {
  const fresh = await freshSession(session, ctx);
  if (isResult(fresh)) return { ok: false, result: fresh };
  const [ra, rb] = await Promise.all([asVendor<A>(fresh.session, ctx, 'GET', a[0]), asVendor<B>(fresh.session, ctx, 'GET', b[0])]);
  const cookies = [...fresh.cookies, ...(ra.ok ? ra.cookies : ra.result.cookies), ...(rb.ok ? rb.cookies : rb.result.cookies)];
  return { ok: true, a: ra, b: rb, cookies: dedupe(cookies) };
}

/** The last write of each cookie wins, as a browser would keep it. */
const dedupe = (cookies: CookieWrite[]): CookieWrite[] => [...new Map(cookies.map((c) => [`${c.name}|${c.options.path}`, c])).values()];

// -------------------------------------------------------------- overview

/**
 * The dashboard's one read: KYC, orders and payouts together. KYC decides
 * whether the account is a vendor's at all; orders and payouts that fail
 * on their own leave the dashboard drawn with that card in its error state.
 */
export async function overview(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const fresh = await freshSession(session, ctx);
  if (isResult(fresh)) return fresh;
  const [kyc, orders, pays] = await Promise.all([
    asVendor<VendorKyc>(fresh.session, ctx, 'GET', '/v1/vendor/kyc'),
    asVendor<VendorOrder[]>(fresh.session, ctx, 'GET', '/v1/vendor/orders'),
    asVendor<VendorPayouts>(fresh.session, ctx, 'GET', '/v1/vendor/payouts'),
  ]);
  if (!kyc.ok) return { ...kyc.result, cookies: dedupe([...fresh.cookies, ...kyc.result.cookies]) };
  return ok(
    {
      kyc: kyc.data,
      orders: orders.ok ? orders.data : null,
      payouts: pays.ok ? pays.data : null,
      problems: {
        orders: orders.ok ? null : (orders.result.body['error'] ?? 'server'),
        payouts: pays.ok ? null : (pays.result.body['error'] ?? 'server'),
      },
    },
    dedupe([...fresh.cookies, ...kyc.cookies]),
  );
}

// ------------------------------------------------------------ list pages

export interface ListQuery {
  page: number;
  pageSize: number;
  q: string;
  sort: string | null;
  filters: Record<string, string[]>;
  from: string | null;
  to: string | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The browser's query, rebuilt from known keys, each one checked; anything else dropped. */
export function readQuery(params: URLSearchParams, sorts: readonly string[], filters: Record<string, readonly string[]>): ListQuery {
  const page = Number(params.get('page'));
  const size = Number(params.get('pageSize'));
  const sort = params.get('sort');
  const out: Record<string, string[]> = {};
  for (const [name, allowed] of Object.entries(filters)) {
    const values = (params.get(name) ?? '').split(',').filter((v) => allowed.includes(v));
    if (values.length) out[name] = [...new Set(values)];
  }
  const from = params.get('from');
  const to = params.get('to');
  return {
    page: Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
    pageSize: Number.isInteger(size) && size >= 1 && size <= 100 ? size : 10,
    q: (params.get('q') ?? '').trim().slice(0, 100).toLowerCase(),
    sort: sort && sorts.includes(sort) ? sort : null,
    filters: out,
    from: from && DAY.test(from) ? from : null,
    to: to && DAY.test(to) ? to : null,
  };
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<string, Record<string, number>>;
}

/** Filter, search, sort and page a whole list, and count each facet over what the search left. */
export function pageOf<T>(
  all: T[],
  q: ListQuery,
  opts: {
    text: (row: T) => string;
    facet: Record<string, (row: T) => string>;
    day?: (row: T) => string | null;
    sorts: Record<string, (a: T, b: T) => number>;
    defaultSort: string;
  },
): Paged<T> {
  const searched = all.filter((row) => {
    if (q.q && !opts.text(row).toLowerCase().includes(q.q)) return false;
    if (opts.day && (q.from || q.to)) {
      const d = opts.day(row);
      if (!d) return false;
      if (q.from && d < q.from) return false;
      if (q.to && d > q.to) return false;
    }
    return true;
  });
  const counts: Paged<T>['counts'] = {};
  for (const [name, of] of Object.entries(opts.facet)) {
    // Each facet counted with every other facet applied, so a count says what choosing it would leave.
    const others = searched.filter((row) => Object.entries(q.filters).every(([n, vs]) => n === name || vs.includes(opts.facet[n]!(row))));
    counts[name] = {};
    for (const row of others) counts[name][of(row)] = (counts[name][of(row)] ?? 0) + 1;
  }
  const filtered = searched.filter((row) => Object.entries(q.filters).every(([n, vs]) => vs.includes(opts.facet[n]?.(row) ?? '')));
  const compare = opts.sorts[q.sort ?? opts.defaultSort] ?? opts.sorts[opts.defaultSort]!;
  const sorted = [...filtered].sort(compare);
  const last = Math.max(1, Math.ceil(sorted.length / q.pageSize));
  const page = Math.min(q.page, last);
  return { items: sorted.slice((page - 1) * q.pageSize, page * q.pageSize), total: sorted.length, page, pageSize: q.pageSize, counts };
}

const byText = (a: string, b: string) => a.localeCompare(b, 'en-IN');

// ---------------------------------------------------------------- orders

export const ORDER_SORTS = ['newest', 'oldest', 'highest', 'lowest', 'school'] as const;
export const ORDER_FILTERS = {
  status: ['placed', 'paid', 'accepted', 'shipped', 'delivered', 'ready_for_pickup', 'collected', 'cancelled', 'refunded'],
  escrow: ['held', 'released', 'settled', 'reversed', 'cash'],
} as const;

export async function ordersPage(params: URLSearchParams, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const r = await asVendor<VendorOrder[]>(session, ctx, 'GET', '/v1/vendor/orders');
  if (!r.ok) return r.result;
  const q = readQuery(params, ORDER_SORTS, ORDER_FILTERS);
  const page = pageOf(r.data, q, {
    text: (o) => `${o.id} ${o.schoolName ?? ''} ${o.shipTo.name} ${o.shipTo.pincode} ${o.lines.map((l) => `${l.skuCode} ${l.description}`).join(' ')}`,
    facet: { status: (o) => o.status, escrow: (o) => o.escrowState },
    day: (o) => {
      const at = soldAt(o);
      return at ? dayOf(at) : null;
    },
    sorts: {
      newest: (a, b) => (soldAt(b) ?? '').localeCompare(soldAt(a) ?? ''),
      oldest: (a, b) => (soldAt(a) ?? '').localeCompare(soldAt(b) ?? ''),
      highest: (a, b) => b.totalPaise - a.totalPaise,
      lowest: (a, b) => a.totalPaise - b.totalPaise,
      school: (a, b) => byText(a.schoolName ?? '', b.schoolName ?? ''),
    },
    defaultSort: 'newest',
  });
  const summary = {
    toAccept: r.data.filter((o) => o.status === 'paid' || o.status === 'placed').length,
    toShip: r.data.filter((o) => o.status === 'accepted').length,
    inTransit: r.data.filter((o) => o.status === 'shipped').length,
    toCollect: r.data.filter((o) => o.status === 'ready_for_pickup').length,
    units: r.data.reduce((n, o) => n + units(o), 0),
  };
  return ok({ ...page, summary }, r.cookies);
}

const MOVES = ['accepted', 'shipped', 'delivered', 'ready_for_pickup', 'collected', 'cancelled'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Move one order, with the buyer's code to hand over or a reason to call off; the API decides whether it is the next move. */
export async function moveOrder(id: string, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const { to, code, reason } = (input ?? {}) as { to?: unknown; code?: unknown; reason?: unknown };
  if (!UUID.test(id) || !(MOVES as readonly unknown[]).includes(to)) return refuse(422, 'fields');
  if (to === 'collected' && (typeof code !== 'string' || !/^[0-9]{6}$/.test(code))) return refuse(422, 'fields');
  if (to === 'cancelled' && (typeof reason !== 'string' || !reason.trim())) return refuse(422, 'fields');
  const body = { to, ...(to === 'collected' ? { code } : {}), ...(to === 'cancelled' ? { reason: (reason as string).trim().slice(0, 300) } : {}) };
  const r = await asVendor<VendorOrder>(session, ctx, 'POST', `/v1/vendor/orders/${id}/status`, body);
  return r.ok ? ok(r.data, r.cookies) : r.result;
}

// ------------------------------------------------------------------ print jobs

const PRINT_FILTERS = { status: ORDER_FILTERS.status } as const;

/** The orders with a file to print, as one page, and how many wait at each step. */
export async function printJobsPage(params: URLSearchParams, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const r = await asVendor<VendorOrder[]>(session, ctx, 'GET', '/v1/vendor/orders');
  if (!r.ok) return r.result;
  const jobs = r.data.filter((o) => o.lines.some((l) => l.print));
  const page = pageOf(jobs, readQuery(params, ['newest', 'oldest'], PRINT_FILTERS), {
    text: (o) => `${o.id} ${o.shipTo.name} ${o.lines.map((l) => l.print?.fileName ?? '').join(' ')}`,
    facet: { status: (o) => o.status },
    day: (o) => {
      const at = soldAt(o);
      return at ? dayOf(at) : null;
    },
    sorts: {
      newest: (a, b) => (soldAt(b) ?? '').localeCompare(soldAt(a) ?? ''),
      oldest: (a, b) => (soldAt(a) ?? '').localeCompare(soldAt(b) ?? ''),
    },
    defaultSort: 'newest',
  });
  const summary = {
    toAccept: jobs.filter((o) => o.status === 'paid').length,
    toPrint: jobs.filter((o) => o.status === 'accepted').length,
    toCollect: jobs.filter((o) => o.status === 'ready_for_pickup').length,
  };
  return ok({ ...page, summary }, r.cookies);
}

/** A rate card, or null to stop taking jobs. The API picks out its own keys and checks every figure. */
export async function savePrintRates(input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const rates = (input as { rates?: unknown } | null)?.rates;
  if (rates === undefined || (rates !== null && (typeof rates !== 'object' || Array.isArray(rates)))) return refuse(422, 'fields');
  const r = await asVendor<VendorShop>(session, ctx, 'PUT', '/v1/vendor/shop/print-rates', { rates });
  return r.ok ? ok(r.data, r.cookies) : r.result;
}

/** A big file over a slow line is not an API that is down, so it has its own deadline. */
const FILE_TIMEOUT_MS = 120_000;

/**
 * A buyer's file, as the API's own stream, for the route to pass on and keep nothing. The
 * API decides whether this shop may open it, and every other answer is the same refusal.
 */
export async function openPrintFile(orderId: string, fileId: string, session: SessionCookies, ctx: BffContext): Promise<{ response: Response; cookies: CookieWrite[] } | BffResult> {
  if (!UUID.test(orderId) || !UUID.test(fileId)) return refuse(404, 'notFound');
  const long = { ...ctx, timeoutMs: FILE_TIMEOUT_MS };
  const outcome = await withSession(session, long, (token) => call(long, 'GET', `/v1/vendor/orders/${orderId}/print-files/${fileId}`, undefined, token));
  if (isResult(outcome)) return outcome;
  if (!outcome.response || !outcome.response.ok) return refusalOf(outcome.response, outcome.cookies);
  return { response: outcome.response, cookies: outcome.cookies };
}

// ------------------------------------------------------------------ what a seller pays

export async function getPlan(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const r = await asVendor<VendorPlan>(session, ctx, 'GET', '/v1/vendor/plan');
  return r.ok ? ok(r.data, r.cookies) : r.result;
}

export const CHARGE_SORTS = ['newest', 'oldest'] as const;

/** One page of a seller's monthly charges. */
export async function chargesPage(params: URLSearchParams, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const r = await asVendor<VendorPlan>(session, ctx, 'GET', '/v1/vendor/plan');
  if (!r.ok) return r.result;
  const q = readQuery(params, CHARGE_SORTS, { state: ['due', 'paid', 'nil'] });
  const page = pageOf<SellerCharge>(r.data.charges, q, {
    text: (c) => c.month,
    facet: { state: (c) => c.state },
    sorts: { newest: (a, b) => b.month.localeCompare(a.month), oldest: (a, b) => a.month.localeCompare(b.month) },
    defaultSort: 'newest',
  });
  return ok(page, r.cookies);
}

/** Opens a payment. A 501 means no keys on this deployment, and it says so rather than pretending. */
export async function payCharge(id: string, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!UUID.test(id)) return refuse(422, 'fields');
  const r = await asVendor<{ orderId: string; amountPaise: number; currency: string; keyId: string }>(session, ctx, 'POST', `/v1/vendor/plan/charges/${id}/pay`, {});
  return r.ok ? ok(r.data, r.cookies) : r.result;
}

// ------------------------------------------------------------------ the shop

export async function getShop(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const r = await asVendor<VendorShop>(session, ctx, 'GET', '/v1/vendor/shop');
  return r.ok ? ok(r.data, r.cookies) : r.result;
}

const SHOP_KEYS = ['kind', 'address', 'area', 'city', 'pin', 'lat', 'lng', 'opensMin', 'closesMin', 'closedOn', 'readyMinutes', 'offersDelivery', 'offersPickup', 'offersCod'] as const;

/** Only the API's own keys go on, so nothing else the form held can ride along. */
export async function saveShop(input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const body: Record<string, unknown> = {};
  for (const k of SHOP_KEYS) if (raw[k] !== undefined) body[k] = raw[k];
  if (Object.keys(body).length !== SHOP_KEYS.length) return refuse(422, 'fields');
  const r = await asVendor<VendorShop>(session, ctx, 'PUT', '/v1/vendor/shop', body);
  return r.ok ? ok(r.data, r.cookies) : r.result;
}

// ------------------------------------------------------------- catalogue

export const SKU_SORTS = ['name', 'newest', 'highest', 'lowest', 'code'] as const;
export const SKU_FILTERS = { category: CATEGORIES, state: ['active', 'retired'] } as const;

export async function skusPage(params: URLSearchParams, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const both = await together<VendorSku[], VendorKyc>(session, ctx, ['/v1/vendor/skus'], ['/v1/vendor/kyc']);
  if (!both.ok) return both.result;
  const { a: skus, b: kyc } = both;
  if (!skus.ok) return { ...skus.result, cookies: both.cookies };
  const q = readQuery(params, SKU_SORTS, SKU_FILTERS);
  const page = pageOf(skus.data, q, {
    text: (s) => `${s.skuCode} ${s.name} ${s.variant ?? ''} ${s.hsn}`,
    facet: { category: (s) => s.category, state: (s) => s.state },
    day: (s) => dayOf(s.updatedAt),
    sorts: {
      name: (a, b) => byText(a.name, b.name) || byText(a.variant ?? '', b.variant ?? ''),
      newest: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      highest: (a, b) => b.unitTotalPaise - a.unitTotalPaise,
      lowest: (a, b) => a.unitTotalPaise - b.unitTotalPaise,
      code: (a, b) => byText(a.skuCode, b.skuCode),
    },
    defaultSort: 'name',
  });
  return ok(
    {
      ...page,
      categories: kyc.ok ? kyc.data.categories : [],
      kycState: kyc.ok ? kyc.data.kycState : null,
      summary: { active: skus.data.filter((s) => s.state === 'active').length, retired: skus.data.filter((s) => s.state === 'retired').length },
    },
    both.cookies,
  );
}

const SKU_CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const HSN = /^[0-9]{4}([0-9]{2}){0,2}$/;

/** A SKU as the form sends it, checked field by field: the first bad one is named. */
export function skuBody(input: unknown, partial: boolean): { ok: true; body: Record<string, unknown> } | { ok: false; field: string } {
  const raw = (input ?? {}) as Record<string, unknown>;
  const body: Record<string, unknown> = {};
  const has = (k: string) => raw[k] !== undefined;
  if (!partial || has('skuCode')) {
    if (partial) return { ok: false, field: 'skuCode' }; // a code never changes
    if (typeof raw['skuCode'] !== 'string' || !SKU_CODE.test(raw['skuCode'])) return { ok: false, field: 'skuCode' };
    body['skuCode'] = raw['skuCode'];
  }
  if (!partial || has('name')) {
    const name = typeof raw['name'] === 'string' ? raw['name'].trim() : '';
    if (!name || name.length > 160) return { ok: false, field: 'name' };
    body['name'] = name;
  }
  if (!partial || has('category')) {
    if (partial) return { ok: false, field: 'category' };
    if (!(CATEGORIES as readonly unknown[]).includes(raw['category'])) return { ok: false, field: 'category' };
    body['category'] = raw['category'] as Category;
  }
  if (has('variant') || !partial) {
    const v = raw['variant'];
    if (v === null || v === undefined || v === '') body['variant'] = null;
    else if (typeof v === 'string' && v.trim().length <= 80) body['variant'] = v.trim();
    else return { ok: false, field: 'variant' };
  }
  if (!partial || has('hsn')) {
    if (typeof raw['hsn'] !== 'string' || !HSN.test(raw['hsn'])) return { ok: false, field: 'hsn' };
    body['hsn'] = raw['hsn'];
  }
  if (!partial || has('gstRateBp')) {
    if (!(GST_SLABS as readonly unknown[]).includes(raw['gstRateBp'])) return { ok: false, field: 'gstRateBp' };
    body['gstRateBp'] = raw['gstRateBp'];
  }
  if (!partial || has('unitPricePaise')) {
    const p = raw['unitPricePaise'];
    if (typeof p !== 'number' || !Number.isInteger(p) || p < 1 || p > 10_000_000) return { ok: false, field: 'unitPricePaise' };
    body['unitPricePaise'] = p;
  }
  if (partial && has('state')) {
    if (raw['state'] !== 'active' && raw['state'] !== 'retired') return { ok: false, field: 'state' };
    body['state'] = raw['state'];
  }
  return { ok: true, body };
}

export async function createSku(input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const checked = skuBody(input, false);
  if (!checked.ok) return refuse(422, 'fields', [], { field: checked.field });
  const r = await asVendor<VendorSku>(session, ctx, 'POST', '/v1/vendor/skus', checked.body);
  return r.ok ? { status: 201, body: r.data as unknown as Record<string, unknown>, cookies: r.cookies } : r.result;
}

export async function updateSku(id: string, input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  if (!UUID.test(id)) return refuse(404, 'notFound');
  const checked = skuBody(input, true);
  if (!checked.ok) return refuse(422, 'fields', [], { field: checked.field });
  if (Object.keys(checked.body).length === 0) return refuse(422, 'fields');
  const r = await asVendor<VendorSku>(session, ctx, 'PATCH', `/v1/vendor/skus/${id}`, checked.body);
  return r.ok ? ok(r.data, r.cookies) : r.result;
}

// ------------------------------------------------------------------- KYC

export async function getKyc(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const r = await asVendor<VendorKyc>(session, ctx, 'GET', '/v1/vendor/kyc');
  return r.ok ? ok(r.data, r.cookies) : r.result;
}

const KYC_KEYS = ['legalName', 'categories', 'gstin', 'pan', 'bankAccountHolder', 'bankIfsc', 'bankAccountNumber'] as const;

/** Save the draft: only the API's own keys go on, so nothing else the form held can ride along. */
export async function saveKyc(input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const body: Record<string, unknown> = {};
  for (const k of KYC_KEYS) if (raw[k] !== undefined) body[k] = raw[k];
  if (Object.keys(body).length === 0) return refuse(422, 'fields');
  const r = await asVendor<VendorKyc>(session, ctx, 'PUT', '/v1/vendor/kyc', body);
  return r.ok ? ok(r.data, r.cookies) : r.result;
}

/** Submit for review, or withdraw a submission to edit it again. */
export async function moveKyc(input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const to = (input as { to?: unknown } | null)?.to;
  if (to !== 'submitted' && to !== 'draft') return refuse(422, 'fields');
  const r = await asVendor<VendorKyc>(session, ctx, 'POST', '/v1/vendor/kyc/status', { to });
  return r.ok ? ok(r.data, r.cookies) : r.result;
}

// --------------------------------------------------------------- payouts

export async function payouts(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const both = await together<VendorPayouts, VendorOrder[]>(session, ctx, ['/v1/vendor/payouts'], ['/v1/vendor/orders']);
  if (!both.ok) return both.result;
  const { a: p, b: orders } = both;
  if (!p.ok) return { ...p.result, cookies: both.cookies };
  return ok({ ...p.data, orders: orders.ok ? orders.data : null }, both.cookies);
}

/** The payout legs as a paged list: one row per order, by escrow state. */
export async function payoutLegs(params: URLSearchParams, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const r = await asVendor<VendorOrder[]>(session, ctx, 'GET', '/v1/vendor/orders');
  if (!r.ok) return r.result;
  const q = readQuery(params, ORDER_SORTS, { escrow: ORDER_FILTERS.escrow });
  return ok(
    pageOf(r.data, q, {
      text: (o) => `${o.id} ${o.schoolName ?? ''}`,
      facet: { escrow: (o) => o.escrowState },
      day: (o) => {
        const at = soldAt(o);
        return at ? dayOf(at) : null;
      },
      sorts: {
        newest: (a, b) => (soldAt(b) ?? '').localeCompare(soldAt(a) ?? ''),
        oldest: (a, b) => (soldAt(a) ?? '').localeCompare(soldAt(b) ?? ''),
        highest: (a, b) => b.vendorLegPaise - a.vendorLegPaise,
        lowest: (a, b) => a.vendorLegPaise - b.vendorLegPaise,
        school: (a, b) => byText(a.schoolName ?? '', b.schoolName ?? ''),
      },
      defaultSort: 'newest',
    }),
    r.cookies,
  );
}

/**
 * Propose a new payout account. Nothing changes until the platform records
 * the new linked account and a second operator approves it (two people).
 */
export async function proposeBankChange(input: unknown, session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  const holder = typeof raw['bankAccountHolder'] === 'string' ? raw['bankAccountHolder'].trim() : '';
  if (!holder || holder.length > 160) return refuse(422, 'fields', [], { field: 'bankAccountHolder' });
  const ifsc = typeof raw['bankIfsc'] === 'string' ? raw['bankIfsc'] : '';
  if (!isIfsc(ifsc)) return refuse(422, 'fields', [], { field: 'bankIfsc' });
  const account = typeof raw['bankAccountNumber'] === 'string' ? raw['bankAccountNumber'] : '';
  if (!isAccountNumber(account)) return refuse(422, 'fields', [], { field: 'bankAccountNumber' });
  const r = await asVendor(session, ctx, 'POST', '/v1/vendor/bank-change', { bankAccountHolder: holder, bankIfsc: ifsc, bankAccountNumber: account });
  return r.ok ? { status: 201, body: r.data as Record<string, unknown>, cookies: r.cookies } : r.result;
}

export async function withdrawBankChange(session: SessionCookies, ctx: BffContext): Promise<BffResult> {
  const r = await asVendor(session, ctx, 'POST', '/v1/vendor/bank-change/withdraw');
  return r.ok ? ok(r.data, r.cookies) : r.result;
}

export type { OrderStatus };
export { fail };
