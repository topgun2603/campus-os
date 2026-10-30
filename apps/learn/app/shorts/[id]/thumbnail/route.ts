import { NextResponse, type NextRequest } from 'next/server';
import { apiBase } from '../../../../src/market';

/**
 * A short's thumbnail on the feed (S4-PUB-11): an uploaded cover streamed
 * through, or the API's redirect to a signed frame passed on. The page asks
 * with the thumbnail version, so a change is a new address.
 */
export const runtime = 'nodejs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await params;
  if (!UUID.test(id)) return new NextResponse(null, { status: 404 });
  let upstream: Response;
  try {
    upstream = await fetch(`${apiBase()}/v1/market/shorts/${id}/thumbnail`, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
  const location = upstream.headers.get('location');
  if (upstream.status >= 300 && upstream.status < 400 && location) {
    return NextResponse.redirect(location, { status: 302, headers: { 'cache-control': 'public, max-age=240' } });
  }
  if (!upstream.ok || !upstream.body) return new NextResponse(null, { status: upstream.status === 404 ? 404 : 502 });
  return new NextResponse(upstream.body, {
    status: 200,
    headers: {
      'content-type': upstream.headers.get('content-type') ?? 'image/jpeg',
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    },
  });
}
