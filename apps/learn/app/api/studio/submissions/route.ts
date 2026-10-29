import type { NextRequest, NextResponse } from 'next/server';
import { listSubmissions } from '../../../../src/studio/courses-bff';
import { contextOf, respond, sessionOf } from '../../_kit';

/** The teacher's assignment inbox (S4-PUB-16). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  return respond(await listSubmissions(request.nextUrl.searchParams.get('state'), sessionOf(request), contextOf(request)));
}
