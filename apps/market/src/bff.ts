/**
 * What this site's route handlers do, apart from Next.js so the tests reach
 * it: sign in (a school with its console account, a parent with a phone code,
 * or a demo buyer), sign out, and place an order.
 *
 * Every API call goes from this server with the buyer's access token; the
 * browser never holds one. In MARKET_DEMO=1 the demo session's orders live in
 * this process's memory (./demo-store), priced by the same fixture arithmetic.
 */
import type { Buyer, Order } from './market-api.ts';
import { WRITE_PATHS, apiBase, isDemo } from './market-api.ts';
import type { BuyerKind, CookieWrite, TokenPair, Who } from './auth/session.ts';
import { clearedCookies, demoKindOf, firstName, newDemoToken, sessionCookies } from './auth/session.ts';
import { parseCheckout, PAYMENT_LABEL, type FieldErrors } from './checkout.ts';
import { buildOrder, fixtureBuyer } from './fixtures/index.ts';
import { demoStore } from './demo-store.ts';
import { PIN_RE } from './delivery.ts';
import { COD_LIMIT_PAISE, DEMO_FEE, PICKUP_ONLINE_ONLY, PRINT_ONLINE_ONLY, feeLabel, formatINR } from './cart.ts';
import { LOCATION_COOKIE, LOCATION_MAX_AGE, encodeLocation, inIndia, type BuyerLocation } from './geo.ts';
import { nearestPlace, placeLabel, searchPlaces } from './places.ts';

export interface BffResult {
  status: number;
  body: Record<string, unknown>;
  cookies: CookieWrite[];
}

export interface Session {
  access: string | undefined;
  refresh: string | undefined;
}

export interface BffOptions {
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  baseUrl?: string;
  demo?: boolean;
  now?: number;
}

const result = (status: number, body: Record<string, unknown>, cookies: CookieWrite[] = []): BffResult => ({ status, body, cookies });

async function call(path: string, init: { method: 'POST' | 'GET'; body?: unknown; bearer?: string | undefined }, opts: BffOptions): Promise<Response | null> {
  const doFetch = opts.fetch ?? ((i: string, n?: RequestInit) => fetch(i, n));
  const headers: Record<string, string> = { accept: 'application/json' };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.bearer) headers['authorization'] = `Bearer ${init.bearer}`;
  try {
    return await doFetch(`${opts.baseUrl ?? apiBase()}${path}`, {
      method: init.method,
      headers,
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return null;
  }
}

/** An API refusal as the error a form shows. */
export function refusal(response: Response | null): BffResult {
  if (!response) return result(503, { error: 'unreachable' });
  if (response.status === 401) return result(401, { error: 'signed-out' }, clearedCookies());
  if (response.status === 403) return result(403, { error: 'forbidden' });
  if (response.status === 409) return result(409, { error: 'conflict' });
  if (response.status === 429) return result(429, { error: 'busy' });
  if (response.status === 400 || response.status === 422) return result(422, { error: 'invalid' });
  return result(502, { error: 'server' });
}

async function tokensFrom(response: Response): Promise<TokenPair | null> {
  try {
    const t = (await response.json()) as Partial<TokenPair>;
    return typeof t.accessToken === 'string' && typeof t.refreshToken === 'string' && typeof t.expiresIn === 'number' ? (t as TokenPair) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- sign in

const SCHOOL_CODE_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

/** A school buyer, with the console account (POST /v1/auth/password). */
export async function signInSchool(body: unknown, opts: BffOptions = {}): Promise<BffResult> {
  const b = (body ?? {}) as Record<string, unknown>;
  const tenantSlug = typeof b['school'] === 'string' ? b['school'].trim().toLowerCase() : '';
  const email = typeof b['email'] === 'string' ? b['email'].trim() : '';
  const password = typeof b['password'] === 'string' ? b['password'] : '';
  const errors: FieldErrors = {};
  if (!SCHOOL_CODE_RE.test(tenantSlug) || tenantSlug.length > 60) errors['school'] = 'Enter your school code, as on the console sign-in.';
  if (!EMAIL_RE.test(email)) errors['email'] = 'Enter your work email.';
  if (password.length < 10 || password.length > 200) errors['password'] = 'Your password is at least 10 characters.';
  if (Object.keys(errors).length) return result(422, { error: 'invalid', fields: errors });
  const response = await call('/v1/auth/password', { method: 'POST', body: { tenantSlug, email, password } }, opts);
  if (!response || !response.ok) {
    if (response?.status === 401) return result(401, { error: 'wrong-credentials' });
    return refusal(response);
  }
  const tokens = await tokensFrom(response);
  if (!tokens) return result(502, { error: 'server' });
  return result(200, { ok: true }, sessionCookies(tokens, { name: email.split('@')[0] ?? '', kind: 'school' }));
}

/** A parent: a code to their phone, then the code (POST /v1/auth/otp/*). */
export async function requestParentCode(body: unknown, opts: BffOptions = {}): Promise<BffResult> {
  const b = (body ?? {}) as Record<string, unknown>;
  const tenantSlug = typeof b['school'] === 'string' ? b['school'].trim().toLowerCase() : '';
  const phone = typeof b['phone'] === 'string' ? b['phone'].replace(/[\s-]/g, '') : '';
  const e164 = /^[6-9][0-9]{9}$/.test(phone) ? `+91${phone}` : /^\+91[6-9][0-9]{9}$/.test(phone) ? phone : null;
  if (!SCHOOL_CODE_RE.test(tenantSlug) || !e164) return result(422, { error: 'invalid' });
  const response = await call('/v1/auth/otp/request', { method: 'POST', body: { tenantSlug, phone: e164 } }, opts);
  if (!response || !response.ok) return refusal(response);
  return result(200, { ok: true, phone: e164 });
}

export async function verifyParentCode(body: unknown, opts: BffOptions = {}): Promise<BffResult> {
  const b = (body ?? {}) as Record<string, unknown>;
  const tenantSlug = typeof b['school'] === 'string' ? b['school'].trim().toLowerCase() : '';
  const phone = typeof b['phone'] === 'string' ? b['phone'] : '';
  const code = typeof b['code'] === 'string' ? b['code'].trim() : '';
  if (!SCHOOL_CODE_RE.test(tenantSlug) || !/^\+91[6-9][0-9]{9}$/.test(phone) || !/^[0-9]{6}$/.test(code)) return result(422, { error: 'invalid' });
  const response = await call('/v1/auth/otp/verify', { method: 'POST', body: { tenantSlug, phone, code } }, opts);
  if (!response || !response.ok) {
    if (response?.status === 401) return result(401, { error: 'wrong-code' });
    return refusal(response);
  }
  const tokens = await tokensFrom(response);
  if (!tokens) return result(502, { error: 'server' });
  return result(200, { ok: true }, sessionCookies(tokens, { name: '', kind: 'parent' }));
}

/** A buyer's file, on to the API, which reads and scans it. A slow upload is not an unreachable API, so it has its own deadline. */
export async function uploadPrintFile(form: FormData, session: Session, opts: BffOptions = {}): Promise<BffResult> {
  if (!session.access) return result(401, { error: 'signed-out' });
  const file = form.get('file');
  if (!(file instanceof Blob) || file.size === 0) return result(422, { error: 'invalid', message: 'Choose a file to print.' });
  const out = new FormData();
  out.append('file', file, file instanceof File ? file.name : 'file');
  const doFetch = opts.fetch ?? ((i: string, n?: RequestInit) => fetch(i, n));
  let response: Response;
  try {
    response = await doFetch(`${opts.baseUrl ?? apiBase()}/v1/market/print-files`, { method: 'POST', headers: { accept: 'application/json', authorization: `Bearer ${session.access}` }, body: out, cache: 'no-store', signal: AbortSignal.timeout(120_000) });
  } catch {
    return result(503, { error: 'unreachable', message: 'We could not send that file. Check your connection and try again.' });
  }
  const said = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (response.ok) return result(201, said);
  if (response.status === 401) return result(401, { error: 'signed-out' });
  if (response.status === 413) return result(422, { error: 'invalid', message: 'That file is over 50 MB. Compress it, or take it to the shop on a pen drive.' });
  return result(response.status === 403 ? 403 : 422, { error: 'invalid', message: typeof said['message'] === 'string' ? said['message'] : 'That file could not be sent. Try again.' });
}

const PHONE_E164 = (raw: unknown): string | null => {
  const phone = typeof raw === 'string' ? raw.replace(/[\s-]/g, '') : '';
  return /^[6-9][0-9]{9}$/.test(phone) ? `+91${phone}` : /^\+91[6-9][0-9]{9}$/.test(phone) ? phone : null;
};

/** Anyone: a code to their phone (POST /v1/open/signup/otp, the open tenant's own sign-up). */
export async function requestShopperCode(body: unknown, opts: BffOptions = {}): Promise<BffResult> {
  const phone = PHONE_E164((body as { phone?: unknown } | null)?.phone);
  if (!phone) return result(422, { error: 'invalid' });
  const response = await call('/v1/open/signup/otp', { method: 'POST', body: { phone } }, opts);
  if (!response || !response.ok) return refusal(response);
  return result(200, { ok: true, phone });
}

/**
 * The code, their name, and their word that they are an adult: children do not
 * sign up here (ADR-0031). A second time with the same phone signs in to the account
 * it already has, the one the Learn app uses too.
 */
export async function verifyShopperCode(body: unknown, opts: BffOptions = {}): Promise<BffResult> {
  const b = (body ?? {}) as Record<string, unknown>;
  const phone = PHONE_E164(b['phone']);
  const code = typeof b['code'] === 'string' ? b['code'].trim() : '';
  const fullName = typeof b['name'] === 'string' ? b['name'].trim() : '';
  if (!phone || !/^[0-9]{6}$/.test(code) || fullName.length < 2 || fullName.length > 80) return result(422, { error: 'invalid' });
  if (b['adult'] !== true) return result(422, { error: 'adult' });
  const response = await call('/v1/open/signup', { method: 'POST', body: { phone, code, fullName, adultConfirmed: true } }, opts);
  if (!response || !response.ok) {
    if (response?.status === 401) return result(401, { error: 'wrong-code' });
    return refusal(response);
  }
  const tokens = await tokensFrom(response);
  if (!tokens) return result(502, { error: 'server' });
  // A phone that already has an account signs in to it: the name is the account's, not what was typed.
  const me = await call('/v1/market/me', { method: 'GET', bearer: tokens.accessToken }, opts);
  const known = me?.ok ? ((await me.json().catch(() => ({}))) as { name?: unknown }).name : null;
  return result(200, { ok: true }, sessionCookies(tokens, { name: typeof known === 'string' && known ? known : fullName, kind: 'shopper' }));
}

/** A sample buyer's session (MARKET_DEMO=1 only; a 404 otherwise). */
export function demoSignIn(body: unknown, opts: BffOptions = {}): BffResult {
  if (!isDemo(opts)) return result(404, { error: 'not-found' });
  const as = (body as { as?: unknown } | null)?.as;
  const kind: BuyerKind | null = as === 'parent' || as === 'school' || as === 'shopper' ? as : null;
  if (!kind) return result(422, { error: 'invalid' });
  const buyer = fixtureBuyer(kind);
  const token = newDemoToken(kind);
  const who: Who = { name: firstName(buyer.name), kind };
  return result(200, { ok: true, kind }, sessionCookies({ accessToken: token, refreshToken: token, expiresIn: 12 * 3600 }, who));
}

/** The places matching what a buyer typed, from this site's own list. */
export const placesFor = (q: string) => searchPlaces(q.slice(0, 60)).map((p) => ({ label: placeLabel(p), pin: p.pin, state: p.state }));

export async function signOut(session: Session, opts: BffOptions = {}): Promise<BffResult> {
  if (session.refresh && !demoKindOf(session.refresh)) {
    // Best effort: the cookies go whatever the API says.
    await call('/v1/auth/logout', { method: 'POST', body: { refreshToken: session.refresh } }, opts);
  }
  return result(200, { ok: true }, clearedCookies());
}

// ------------------------------------------------------------ the location

const locationCookie = (value: string, maxAge: number): CookieWrite => ({ name: LOCATION_COOKIE, value, options: { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge } });

/**
 * Where the buyer is: a point from their browser, a place they picked by PIN,
 * or nothing, to forget it. A point is named after the locality it falls in,
 * so the header can say "Whitefield" rather than a pair of numbers.
 */
export function setLocation(body: unknown): BffResult {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b['clear'] === true) return result(200, { ok: true }, [locationCookie('', 0)]);
  if (typeof b['pin'] === 'string') {
    const place = /^[1-9][0-9]{5}$/.test(b['pin']) ? searchPlaces(b['pin'], 1)[0] : undefined;
    if (!place) return result(404, { error: 'unknown-place' });
    const location: BuyerLocation = { lat: place.lat, lng: place.lng, label: placeLabel(place), pin: place.pin, source: 'search' };
    return result(200, { ok: true, location }, [locationCookie(encodeLocation(location), LOCATION_MAX_AGE)]);
  }
  const lat = b['lat'];
  const lng = b['lng'];
  if (typeof lat !== 'number' || typeof lng !== 'number') return result(422, { error: 'invalid' });
  if (!inIndia({ lat, lng })) return result(422, { error: 'outside-india' });
  const place = nearestPlace({ lat, lng });
  const location: BuyerLocation = { lat, lng, label: place ? placeLabel(place) : 'Your location', pin: place?.pin ?? null, source: 'gps' };
  return result(200, { ok: true, location }, [locationCookie(encodeLocation(location), LOCATION_MAX_AGE)]);
}

// ------------------------------------------------------------ the buyer

/** The signed-in buyer, from the API or the demo fixture. */
export async function buyerOf(session: Session, opts: BffOptions = {}): Promise<Buyer | null> {
  const demoKind = demoKindOf(session.refresh);
  if (isDemo(opts)) return demoKind ? fixtureBuyer(demoKind) : null;
  if (!session.access) return null;
  const response = await call('/v1/market/me', { method: 'GET', bearer: session.access }, opts);
  if (!response?.ok) return null;
  try {
    return (await response.json()) as Buyer;
  } catch {
    return null;
  }
}

// --------------------------------------------------------------- the order

const DAY_PAD = (n: number) => String(n).padStart(2, '0');

/**
 * Places an order, or a quote request for a school whose basket has a line
 * over its quote threshold. Idempotent on the key: a retry after a dropped
 * connection returns the first order, never a second one.
 */
export async function placeOrder(body: unknown, session: Session, opts: BffOptions = {}): Promise<BffResult> {
  const buyer = await buyerOf(session, opts);
  if (!buyer) return result(401, { error: 'signed-out' });
  const parsed = parseCheckout(body, buyer);
  if (!parsed.ok) {
    if (parsed.errors['permission']) return result(403, { error: 'forbidden', message: parsed.errors['permission'] });
    return result(422, { error: 'invalid', fields: parsed.errors });
  }
  const input = parsed.value;
  // The fee the buyer was shown: if it has moved, they are asked again rather than charged more (ADR-0032).
  const shown = (body as { expectedFeeBp?: unknown } | null)?.expectedFeeBp;
  const expectedFeeBp = Number.isInteger(shown) ? (shown as number) : undefined;

  if (!isDemo(opts)) {
    const path = input.kind === 'school' && input.asQuote ? WRITE_PATHS.quotes : WRITE_PATHS.orders;
    // Reaches S4-MKT-07's checks: cash limit, stock per seller, a pick-up code.
    const response = await call(path, { method: 'POST', body: { ...input, expectedFeeBp }, bearer: session.access }, opts);
    if (response && (response.status === 422 || response.status === 409 || response.status === 503)) {
      // The API's own words, on the field they are about: stock gone, a campus with no address.
      const said = (await response.clone().json().catch(() => ({}))) as { message?: unknown; field?: unknown };
      const message = typeof said.message === 'string' ? said.message : '';
      if (message && typeof said.field === 'string') return result(422, { error: 'invalid', fields: { [said.field]: message } });
      if (message) return result(response.status === 503 ? 503 : 409, { error: response.status === 503 ? 'unreachable' : 'conflict', message });
    }
    if (!response || !response.ok) return refusal(response);
    try {
      const order = (await response.json()) as Order;
      return result(201, { ok: true, id: order.id });
    } catch {
      return result(502, { error: 'server' });
    }
  }

  const store = demoStore();
  const token = session.refresh!;
  const seen = store.byKey(token, input.idempotencyKey);
  if (seen) return result(200, { ok: true, id: seen.id, replay: true });
  const now = opts.now ?? Date.now();
  const d = new Date(now);
  const seq = store.count() + 1;
  const id = `ord_${d.getUTCFullYear()}${DAY_PAD(d.getUTCMonth() + 1)}${DAY_PAD(d.getUTCDate())}_${seq}_${input.idempotencyKey.slice(0, 6)}`;
  const number = `MK-26-${input.kind === 'school' ? 5 : input.kind === 'parent' ? 8 : 9}${String(3000 + seq).padStart(5, '0')}`;
  let shipTo: Order['shipTo'];
  let forChild: Order['forChild'] = null;
  if (input.kind === 'school' && buyer.kind === 'school') {
    const c = buyer.campuses.find((x) => x.id === input.campusId)!;
    shipTo = { name: input.contactName, phone: input.contactPhone, address: `${c.address}, ${c.city}`, pincode: c.pin, campusName: c.name };
  } else if (input.kind === 'parent' && buyer.kind === 'parent') {
    const child = buyer.children.find((x) => x.id === input.childId)!;
    forChild = { name: child.name, className: child.className };
    const c = buyer.campuses.find((x) => x.id === child.campusId) ?? buyer.campuses[0]!;
    shipTo =
      input.deliverTo === 'school'
        ? { name: input.contactName, phone: input.contactPhone, address: `To be collected at ${c.name}, ${c.city}`, pincode: c.pin, campusName: c.name }
        : { name: input.contactName, phone: input.contactPhone, address: input.address, pincode: PIN_RE.test(input.pincode) ? input.pincode : c.pin, campusName: null };
  } else if (input.kind === 'shopper') {
    shipTo = { name: input.contactName, phone: input.contactPhone, address: input.address || 'Collected from the shop', pincode: PIN_RE.test(input.pincode) ? input.pincode : '', campusName: null };
  } else {
    return result(403, { error: 'forbidden' });
  }
  if (expectedFeeBp !== undefined && expectedFeeBp !== DEMO_FEE.rateBp) {
    return result(422, { error: 'invalid', fields: { fee: `The platform fee is now ${feeLabel(DEMO_FEE)}. Check the new total and place the order again.` } });
  }
  const cash = input.payment === 'cod' && !(input.kind === 'school' && input.asQuote);
  // The shop opens a buyer's file only once the job is paid (ADR-0032). The page says so first; the server decides.
  if (cash && input.lines.some((l) => l.print)) {
    return result(422, { error: 'invalid', fields: { payment: PRINT_ONLINE_ONLY } });
  }
  if (cash && Object.values(input.methods ?? {}).includes('pickup')) {
    return result(422, { error: 'invalid', fields: { payment: PICKUP_ONLINE_ONLY } });
  }
  const order = buildOrder({
    id,
    number,
    buyer,
    placedAt: d.toISOString(),
    isQuote: input.kind === 'school' && input.asQuote,
    poNumber: input.kind === 'school' ? input.poNumber : null,
    forChild,
    shipTo,
    lines: input.lines,
    paymentMethod: PAYMENT_LABEL[input.payment],
    // NEFT against the invoice is not money yet: the order waits for it, and
    // nothing is in escrow until it lands.
    ...(input.kind === 'school' && !input.asQuote && input.payment === 'escrow-neft' ? { status: 'pending_payment' as const } : {}),
    methods: input.methods,
    cash,
    now,
  });
  if ('error' in order) {
    const [why, slug] = order.error.split(':');
    if (why === 'stock') return result(409, { error: 'stock', slug });
    if (why === 'not-offered') return result(403, { error: 'forbidden', slug });
    return result(422, { error: 'invalid', fields: { lines: 'One of the lines in your basket is no longer available.' } });
  }
  // Cash has no escrow behind it, so it has a ceiling; the page says so first, the server decides.
  if (cash && order.parts.some((p) => p.totalPaise + p.feePaise + p.feeGstPaise > COD_LIMIT_PAISE)) {
    return result(422, { error: 'invalid', fields: { payment: `Cash is available up to ${formatINR(COD_LIMIT_PAISE)} per seller. Choose an online payment for this order.` } });
  }
  store.add(token, input.idempotencyKey, order);
  return result(201, { ok: true, id: order.id });
}

// ------------------------------------------------------- an unpaid order

const ORDER_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Opens the payment. A 501 means this deployment has no payment keys: the page says so, nothing is charged. */
export async function payOrder(id: string, session: Session, opts: BffOptions = {}): Promise<BffResult> {
  if (!ORDER_ID_RE.test(id)) return result(404, { error: 'not-found' });
  if (!session.access) return result(401, { error: 'signed-out' });
  const response = await call(`/v1/market/orders/${id}/pay`, { method: 'POST', body: {}, bearer: session.access }, opts);
  if (response?.status === 501) return result(501, { error: 'not-set-up' });
  if (response?.status === 404) return result(404, { error: 'not-found' });
  if (!response || !response.ok) return refusal(response);
  try {
    return result(200, (await response.json()) as Record<string, unknown>);
  } catch {
    return result(502, { error: 'server' });
  }
}

export async function cancelOrder(id: string, session: Session, opts: BffOptions = {}): Promise<BffResult> {
  if (!ORDER_ID_RE.test(id)) return result(404, { error: 'not-found' });
  if (!session.access) return result(401, { error: 'signed-out' });
  const response = await call(`/v1/market/orders/${id}/cancel`, { method: 'POST', body: {}, bearer: session.access }, opts);
  if (response?.status === 404) return result(404, { error: 'not-found' });
  if (!response || !response.ok) return refusal(response);
  return result(200, { ok: true });
}
