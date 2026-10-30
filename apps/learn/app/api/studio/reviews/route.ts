import type { NextRequest } from 'next/server';
import { studioReviews } from '../../../../src/reviews/bff';
import { contextOf, respond, sessionOf } from '../../_kit';

/** The studio's Reviews table, one page at a time (S4-PUB-20). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return respond(await studioReviews(request.nextUrl.searchParams, sessionOf(request), contextOf(request)));
}
