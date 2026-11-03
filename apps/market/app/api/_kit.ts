import { NextResponse, type NextRequest } from 'next/server';
import type { BffResult, Session } from '../../src/bff';
import { COOKIE, sameOrigin } from '../../src/auth/session';
import { configuredOrigin } from '../../src/site';

/**
 * What every route handler shares: the same-origin check, the session from
 * the cookies, and turning a BffResult into a response. The logic itself is in
 * src/bff.ts, where the tests reach it.
 */
export const noStore = { 'cache-control': 'no-store' } as const;

export function sessionOf(request: NextRequest): Session {
  return { access: request.cookies.get(COOKIE.access)?.value, refresh: request.cookies.get(COOKIE.refresh)?.value };
}

function refuseForeign(request: NextRequest): NextResponse | null {
  const ok = sameOrigin({
    origin: request.headers.get('origin'),
    fetchSite: request.headers.get('sec-fetch-site'),
    contentType: request.headers.get('content-type'),
    // Behind the load balancer the request's own origin is the container's.
    expectedOrigin: configuredOrigin()?.origin ?? request.nextUrl.origin,
  });
  return ok ? null : NextResponse.json({ error: 'csrf' }, { status: 403, headers: noStore });
}

export function respond(result: BffResult): NextResponse {
  const response = NextResponse.json(result.body, { status: result.status, headers: noStore });
  for (const c of result.cookies) response.cookies.set(c.name, c.value, c.options);
  return response;
}

/** A POST route: the origin first, then the JSON body, then the work. */
export function post(work: (body: unknown, request: NextRequest) => Promise<BffResult> | BffResult) {
  return async (request: NextRequest): Promise<NextResponse> => {
    const refused = refuseForeign(request);
    if (refused) return refused;
    let body: unknown = null;
    try {
      body = await request.json();
    } catch {
      body = null;
    }
    return respond(await work(body, request));
  };
}
