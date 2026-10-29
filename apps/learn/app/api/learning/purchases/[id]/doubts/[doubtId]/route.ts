import type { NextRequest } from 'next/server';
import { doubtThread } from '../../../../../../../src/doubts/bff';
import { contextOf, respond, sessionOf } from '../../../../../_kit';

/** One doubt and its comments (S4-PUB-21). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; doubtId: string }> }) {
  const { id, doubtId } = await params;
  return respond(await doubtThread(id, doubtId, sessionOf(request), contextOf(request)));
}
