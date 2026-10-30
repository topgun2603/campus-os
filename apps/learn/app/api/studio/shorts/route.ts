import type { NextRequest, NextResponse } from 'next/server';
import { listShorts, startShort } from '../../../../src/studio/shorts-bff';
import { contextOf, post, respond, sessionOf, siteOriginOf } from '../../_kit';

/** The creator's shorts (S4-PUB-10): GET the list, POST a new one with its upload address. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  return respond(await listShorts(request.nextUrl.searchParams, sessionOf(request), contextOf(request)));
}

export const POST = post((body, request) => startShort(body, sessionOf(request), contextOf(request), { origin: siteOriginOf(request) }));
