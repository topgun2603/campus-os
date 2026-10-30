import type { NextRequest } from 'next/server';
import { playback } from '../../../../../../../../src/learning/bff';
import { contextOf, respond, sessionOf } from '../../../../../../_kit';

/** A ten-minute playback link for one lesson; the player asks again when it runs out. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; lessonId: string }> }) {
  const { id, lessonId } = await params;
  return respond(await playback(id, lessonId, sessionOf(request), contextOf(request)));
}
