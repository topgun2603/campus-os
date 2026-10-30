import type { NextRequest } from 'next/server';
import { removeReview } from '../../../../../../../src/reviews/bff';
import { contextOf, refuseForeign, respond, sessionOf } from '../../../../../_kit';

/** Takes a learner's review down (S4-PUB-20). */
export const runtime = 'nodejs';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { id } = await params;
  return respond(await removeReview(id, sessionOf(request), contextOf(request)));
}
