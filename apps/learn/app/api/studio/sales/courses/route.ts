import type { NextRequest, NextResponse } from 'next/server';
import { salesCourses } from '../../../../../src/studio/sales-bff';
import { contextOf, respond, sessionOf } from '../../../_kit';

/** Sales per course in a period, one page at a time (S4-PUB-23). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  return respond(await salesCourses(request.nextUrl.searchParams, sessionOf(request), contextOf(request)));
}
