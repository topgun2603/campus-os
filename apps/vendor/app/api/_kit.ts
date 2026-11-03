import { NextResponse, type NextRequest } from 'next/server';
import type { BffContext, BffResult, SessionCookies } from '../../src/auth/bff';
import type { CookieWrite } from '../../src/auth/session';
import { COOKIE, CSRF_HEADER, csrfOk, decodeWho } from '../../src/auth/session';
import { configuredOrigin } from '../../src/site';

/**
 * What every auth route handler shares: the CSRF check, the context for the
 * API call, and turning a BffResult into a response. The logic itself is in
 * src/auth/bff.ts, where the tests reach it.
 */
export const noStore = { 'cache-control': 'no-store' } as const;

export function siteOriginOf(request: NextRequest): string {
  // Behind the load balancer the request's own origin is the container's.
  return configuredOrigin()?.origin ?? request.nextUrl.origin;
}

export function contextOf(request: NextRequest): BffContext {
  return {
    forwardedFor: request.headers.get('x-forwarded-for'),
    userAgent: request.headers.get('user-agent'),
  };
}

export function sessionOf(request: NextRequest): SessionCookies {
  return {
    access: request.cookies.get(COOKIE.access)?.value,
    refresh: request.cookies.get(COOKIE.refresh)?.value,
    who: decodeWho(request.cookies.get(COOKIE.who)?.value),
  };
}

/** Null when the POST is this site's own; the 403 to send otherwise. */
export function refuseForeign(request: NextRequest): NextResponse | null {
  const ok = csrfOk({
    cookie: request.cookies.get(COOKIE.csrf)?.value,
    header: request.headers.get(CSRF_HEADER),
    origin: request.headers.get('origin'),
    fetchSite: request.headers.get('sec-fetch-site'),
    expectedOrigin: siteOriginOf(request),
  });
  return ok ? null : NextResponse.json({ error: 'csrf' }, { status: 403, headers: noStore });
}

export async function bodyOf(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function writeCookies(response: NextResponse, cookies: CookieWrite[]): NextResponse {
  for (const c of cookies) response.cookies.set(c.name, c.value, c.options);
  return response;
}

export function respond(result: BffResult): NextResponse {
  return writeCookies(NextResponse.json(result.body, { status: result.status, headers: noStore }), result.cookies);
}

/** A GET route: the work, then the result. No CSRF: a GET changes nothing but a refreshed session. */
export function get(work: (request: NextRequest) => Promise<BffResult>) {
  return async (request: NextRequest): Promise<NextResponse> => respond(await work(request));
}

/** A POST route on a dynamic path: CSRF first, then the path's params and the body, then the work. */
export function postWith<P>(work: (params: P, body: unknown, request: NextRequest) => Promise<BffResult>) {
  return async (request: NextRequest, { params }: { params: Promise<P> }): Promise<NextResponse> => {
    const refused = refuseForeign(request);
    if (refused) return refused;
    return respond(await work(await params, await bodyOf(request), request));
  };
}

/** A POST route: CSRF first, then the body, then the work. */
export function post(work: (body: unknown, request: NextRequest) => Promise<BffResult>) {
  return async (request: NextRequest): Promise<NextResponse> => {
    const refused = refuseForeign(request);
    if (refused) return refused;
    return respond(await work(await bodyOf(request), request));
  };
}
