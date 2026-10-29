import type { NextRequest } from 'next/server';
import { replyToReview } from '../../../../../../src/reviews/bff';
import { bodyOf, contextOf, refuseForeign, respond, sessionOf } from '../../../../_kit';

/** The creator's public reply to a review (S4-PUB-20). */
export const runtime = 'nodejs';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { id } = await params;
  return respond(await replyToReview(id, await bodyOf(request), sessionOf(request), contextOf(request)));
}
