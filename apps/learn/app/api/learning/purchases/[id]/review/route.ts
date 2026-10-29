import type { NextRequest } from 'next/server';
import { myReview, writeReview } from '../../../../../../src/reviews/bff';
import { bodyOf, contextOf, refuseForeign, respond, sessionOf } from '../../../../_kit';

/** A learner's review of a course they hold (S4-PUB-20): read it, or write and change it. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return respond(await myReview(id, sessionOf(request), contextOf(request)));
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { id } = await params;
  return respond(await writeReview(id, await bodyOf(request), sessionOf(request), contextOf(request)));
}
