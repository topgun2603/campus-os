import { NextResponse, type NextRequest } from 'next/server';
import { LOCALE_COOKIE, pickLocale } from '../../src/i18n';
import { configuredOrigin, safeReturnPath } from '../../src/site';

/**
 * The language switch: sets the cookie and goes back to the page the visitor
 * was on. Only a same-origin path is honoured, so `/lang` is never an open
 * redirect.
 */
export function GET(request: NextRequest) {
  const locale = pickLocale(request.nextUrl.searchParams.get('to') ?? undefined);
  // Behind the load balancer the request's own origin is the container's.
  const origin = configuredOrigin()?.origin ?? request.nextUrl.origin;
  const back = safeReturnPath(request.headers.get('referer'), origin);
  const response = NextResponse.redirect(new URL(back, origin), 303);
  response.cookies.set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    secure: origin.startsWith('https:'),
    httpOnly: true,
  });
  return response;
}
