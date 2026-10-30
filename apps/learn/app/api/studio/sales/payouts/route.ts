import type { NextRequest, NextResponse } from 'next/server';
import { payoutLines } from '../../../../../src/studio/sales-bff';
import { contextOf, respond, sessionOf } from '../../../_kit';

/** The payout lines, one page at a time, with counts per state (S4-PUB-23). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  return respond(await payoutLines(request.nextUrl.searchParams, sessionOf(request), contextOf(request)));
}
