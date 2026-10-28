import type { NextRequest, NextResponse } from 'next/server';
import { studioOverview } from '../../../../src/studio/bff';
import { contextOf, respond, sessionOf } from '../../_kit';

/**
 * The studio's first read: the signed-in creator's profile and KYC, masked.
 * A GET with no side effect but a refreshed session, so no CSRF token; the
 * answer carries no CORS header, so only this site's own page can read it.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  return respond(await studioOverview(sessionOf(request), contextOf(request)));
}
