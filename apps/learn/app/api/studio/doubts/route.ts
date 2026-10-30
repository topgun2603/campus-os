import type { NextRequest } from 'next/server';
import { studioDoubts } from '../../../../src/doubts/bff';
import { contextOf, respond, sessionOf } from '../../_kit';

/** The studio's Doubts table, one page at a time (S4-PUB-21). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return respond(await studioDoubts(request.nextUrl.searchParams, sessionOf(request), contextOf(request)));
}
