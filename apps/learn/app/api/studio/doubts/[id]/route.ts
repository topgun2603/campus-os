import type { NextRequest } from 'next/server';
import { studioDoubtThread } from '../../../../../src/doubts/bff';
import { contextOf, respond, sessionOf } from '../../../_kit';

/** One doubt on the creator's course, with its comments (S4-PUB-21). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return respond(await studioDoubtThread(id, sessionOf(request), contextOf(request)));
}
