import type { NextRequest, NextResponse } from 'next/server';
import { getSubmission } from '../../../../../src/studio/courses-bff';
import { contextOf, respond, sessionOf } from '../../../_kit';

/** One piece of handed-in work (S4-PUB-16). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await params;
  return respond(await getSubmission(id, sessionOf(request), contextOf(request)));
}
