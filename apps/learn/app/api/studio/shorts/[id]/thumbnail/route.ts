import { NextResponse, type NextRequest } from 'next/server';
import { isResult } from '../../../../../../src/auth/bff';
import { thumbnailOf } from '../../../../../../src/studio/shorts-bff';
import { contextOf, noStore, respond, sessionOf, writeCookies } from '../../../../_kit';

/**
 * The short's thumbnail for its creator: an uploaded image streamed through,
 * or a redirect to the video service's signed frame (five minutes).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await params;
  const outcome = await thumbnailOf(id, sessionOf(request), contextOf(request));
  if (isResult(outcome)) return respond(outcome);
  const { response, cookies } = outcome;
  const location = response?.headers.get('location');
  if (response && response.status >= 300 && response.status < 400 && location) {
    return writeCookies(NextResponse.redirect(location, { status: 302, headers: { 'cache-control': 'private, max-age=240' } }), cookies);
  }
  if (!response?.ok || !response.body) {
    return writeCookies(new NextResponse(null, { status: response?.status === 404 ? 404 : 502, headers: noStore }), cookies);
  }
  return writeCookies(
    new NextResponse(response.body, {
      status: 200,
      headers: { 'content-type': response.headers.get('content-type') ?? 'image/jpeg', 'cache-control': 'private, max-age=3600' },
    }),
    cookies,
  );
}
