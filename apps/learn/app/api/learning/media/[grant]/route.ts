import type { NextRequest } from 'next/server';
import { media } from '../../../../../src/learning/bff';
import { contextOf } from '../../../_kit';

/**
 * The API's signed media route, served on this site so a <video> can load it.
 * The grant is the authority; ranges pass through so seeking works.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ grant: string }> }) {
  const { grant } = await params;
  return media(grant, request.headers.get('range'), contextOf(request));
}
