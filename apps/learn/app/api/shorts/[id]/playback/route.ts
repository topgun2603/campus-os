import { NextResponse, type NextRequest } from 'next/server';
import { apiBase } from '../../../../../src/market';

/**
 * A short-lived playback URL for one short on the feed (S4-PUB-11). Never
 * cached: the token in it is the point, and a short taken off the feed must
 * stop getting new ones at once.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: 'notFound' }, { status: 404 });
  try {
    const r = await fetch(`${apiBase()}/v1/market/shorts/${id}/playback`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!r.ok) return NextResponse.json({ error: r.status === 404 ? 'notFound' : 'server' }, { status: r.status === 404 ? 404 : 502 });
    const body = (await r.json()) as { url?: unknown; expiresAt?: unknown };
    if (typeof body.url !== 'string') return NextResponse.json({ error: 'server' }, { status: 502 });
    return NextResponse.json({ url: body.url, expiresAt: body.expiresAt }, { headers: { 'cache-control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'unreachable' }, { status: 502 });
  }
}
