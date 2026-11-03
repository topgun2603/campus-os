import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE, csrfCookie, newCsrfToken } from '../../../../src/auth/session';
import { noStore, writeCookies } from '../../_kit';

/**
 * The CSRF token for this browser: set as an HttpOnly cookie and returned in
 * the body, which only this site's own script can read (this route sends no
 * CORS headers). A token already set is handed back, so two tabs agree.
 */
export const runtime = 'nodejs';

export function GET(request: NextRequest): NextResponse {
  const existing = request.cookies.get(COOKIE.csrf)?.value;
  const token = existing && existing.length >= 32 ? existing : newCsrfToken();
  return writeCookies(NextResponse.json({ token }, { headers: noStore }), [csrfCookie(token)]);
}
