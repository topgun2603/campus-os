import type { NextRequest } from 'next/server';
import { studioCommentOnDoubt } from '../../../../../../src/doubts/bff';
import { bodyOf, contextOf, refuseForeign, respond, sessionOf } from '../../../../_kit';

/** The creator's write on a doubt (S4-PUB-21). */
export const runtime = 'nodejs';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { id } = await params;
  return respond(await studioCommentOnDoubt(id, await bodyOf(request), sessionOf(request), contextOf(request)));
}
