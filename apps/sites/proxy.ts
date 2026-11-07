import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { schoolFromHost } from './src/host';

/**
 * One deployment, a school per subdomain.
 *
 * `greenwood.campus-sites.lurasoftwaresolutions.com` and `stmarys.campus-sites.lurasoftwaresolutions.com` are the same build.
 * This reads the Host header, works out which school is being asked for,
 * and rewrites the path to `/s/<slug>/...` so every page below can take
 * the school as an ordinary route parameter.
 *
 * A rewrite rather than a redirect, and that distinction is the point:
 * the address bar keeps saying `greenwood.campus-sites.lurasoftwaresolutions.com/admissions`, which
 * is the URL the school prints on a banner and the one Google indexes. A
 * redirect to `/s/greenwood/admissions` would put our URL structure in
 * front of their parents and split every page's ranking across two
 * addresses.
 *
 * Nothing here trusts the Host header for anything but routing. It is
 * attacker-controlled - a request can carry any Host it likes - so the
 * slug it produces is a *request* for a school, and a page still has to
 * ask the API whether that school exists. What this must never do is let
 * a crafted Host reach a path the router did not intend, which is why
 * `schoolFromHost` matches a strict pattern rather than slicing a label
 * out and trusting it.
 *
 * Called `proxy.ts` rather than `middleware.ts` because Next 16 renamed
 * the convention; it is the same file doing the same job.
 */
export default function proxy(request: NextRequest): NextResponse {
  const host = request.headers.get('host') ?? '';
  const school = schoolFromHost(host);

  // No school in the host: the apex, an IP, a preview URL, localhost.
  // That is the marketing site's territory and is left alone rather than
  // guessed at.
  if (!school) return NextResponse.next();

  const url = request.nextUrl.clone();

  // Already inside a school's tree, which is what a rewrite looks like on
  // its way back through. Rewriting again would give /s/x/s/x.
  if (url.pathname.startsWith('/s/')) return NextResponse.next();

  url.pathname = `/s/${school}${url.pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  /*
   * Everything but the things that are not pages.
   *
   * _next is the build's own assets and api is ours; rewriting either
   * under a school would mean a separate copy of every chunk per
   * subdomain - a cache with one entry per school for files that are
   * byte-identical.
   */
  matcher: ['/((?!_next/|api/|favicon.ico|robots.txt|sitemap.xml).*)'],
};
