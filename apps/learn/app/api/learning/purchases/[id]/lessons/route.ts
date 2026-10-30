import type { NextRequest } from 'next/server';
import { lessons } from '../../../../../../src/learning/bff';
import { contextOf, respond, sessionOf } from '../../../../_kit';

/** A bought course's lessons, with how far the learner got. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return respond(await lessons(id, sessionOf(request), contextOf(request)));
}
