import type { NextRequest } from 'next/server';
import { markDoubtAnswer } from '../../../../../../../../src/doubts/bff';
import { bodyOf, contextOf, refuseForeign, respond, sessionOf } from '../../../../../../_kit';

/** A buyer's write on a doubt (S4-PUB-21). CSRF-checked like every POST. */
export const runtime = 'nodejs';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; doubtId: string }> }) {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { id, doubtId } = await params;
  return respond(await markDoubtAnswer(id, doubtId, await bodyOf(request), sessionOf(request), contextOf(request)));
}
