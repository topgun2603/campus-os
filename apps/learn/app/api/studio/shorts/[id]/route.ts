import type { NextRequest, NextResponse } from 'next/server';
import { getShort, updateShort } from '../../../../../src/studio/shorts-bff';
import { contextOf, postWith, respond, sessionOf } from '../../../_kit';

/** One short: GET it, POST a change to its caption, course or thumbnail time. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await params;
  return respond(await getShort(id, sessionOf(request), contextOf(request)));
}

export const POST = postWith<{ id: string }>(({ id }, body, request) => updateShort(id, body, sessionOf(request), contextOf(request)));
