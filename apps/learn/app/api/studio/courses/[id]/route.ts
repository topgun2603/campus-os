import type { NextRequest, NextResponse } from 'next/server';
import { getCourse } from '../../../../../src/studio/courses-bff';
import { contextOf, respond, sessionOf } from '../../../_kit';

/** One course for the builder, with its price, its review and the creator's KYC (S4-PUB-06). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await params;
  return respond(await getCourse(id, sessionOf(request), contextOf(request)));
}
