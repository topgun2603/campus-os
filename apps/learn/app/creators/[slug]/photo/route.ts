import { NextResponse, type NextRequest } from 'next/server';
import { apiBase } from '../../../../src/market';

/**
 * A teacher's photograph on their public page (S4-API-25), from the API's
 * public route. Through this site so the page needs only one origin; cached
 * for an hour, and the page asks with the photo version, so a new photograph
 * is a new address.
 */
export const runtime = 'nodejs';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }): Promise<NextResponse> {
  const { slug } = await params;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return new NextResponse(null, { status: 404 });
  let upstream: Response;
  try {
    upstream = await fetch(`${apiBase()}/v1/market/creators/${slug}/photo`, { signal: AbortSignal.timeout(8000) });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
  if (!upstream.ok || !upstream.body) return new NextResponse(null, { status: upstream.status === 404 ? 404 : 502 });
  return new NextResponse(upstream.body, {
    status: 200,
    headers: {
      'content-type': upstream.headers.get('content-type') ?? 'application/octet-stream',
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    },
  });
}
