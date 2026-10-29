import type { NextRequest } from 'next/server';
import { courseReviews } from '../../../../../../src/reviews/bff';
import { contextOf, respond } from '../../../../_kit';

/** A course's reviews and rating summary for its page (S4-PUB-20). Public, as the course page is. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return respond(await courseReviews(slug, request.nextUrl.searchParams, contextOf(request)));
}
