import { NextResponse, type NextRequest } from 'next/server';
import { listShorts } from '../../../src/market';

/** The next page of the Shorts feed, for the browser's infinite scroll (S4-PUB-11). */
export const runtime = 'nodejs';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const r = await listShorts(request.nextUrl.searchParams.get('cursor'));
  if (r.kind === 'ok') return NextResponse.json(r.data, { headers: { 'cache-control': 'public, max-age=30' } });
  return NextResponse.json({ error: r.kind === 'error' ? r.reason : r.kind }, { status: r.kind === 'notFound' ? 404 : 502 });
}
