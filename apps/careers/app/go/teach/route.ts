import { NextResponse, type NextRequest } from 'next/server';
import { placementOf, teachTarget } from '../../../src/learn-promo';
import { noStore, siteOriginOf } from '../../api/_kit';

/**
 * A click on a Campus Learn promotion: noted by placement (no person, no
 * cookie) and sent on to Learn's teach page. Read at the click, so the
 * prebuilt pages never carry Learn's origin.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: NextRequest): NextResponse {
  const from = placementOf(request.nextUrl.searchParams.get('from'));
  const target = teachTarget(from);
  console.info(JSON.stringify({ event: 'careers.learn_promo_click', from: from ?? 'unknown', sent: target !== null }));
  const to = target ?? new URL('/', siteOriginOf(request));
  return NextResponse.redirect(to, { status: 302, headers: noStore });
}
