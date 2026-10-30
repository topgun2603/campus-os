import type { NextRequest, NextResponse } from 'next/server';
import { dayRange, studioSales } from '../../../../src/studio/sales-bff';
import { contextOf, respond, sessionOf } from '../../_kit';

/**
 * The studio's Sales page for one period (S4-PUB-07): sales per course,
 * the commission each course takes now, and payouts. A GET with no side
 * effect but a refreshed session, so no CSRF token.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const q = request.nextUrl.searchParams;
  return respond(await studioSales(q.get('period'), sessionOf(request), contextOf(request), new Date(), dayRange(q.get('from'), q.get('to'))));
}
