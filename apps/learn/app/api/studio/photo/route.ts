import { NextResponse, type NextRequest } from 'next/server';
import { isResult } from '../../../../src/auth/bff';
import { photoOf, uploadPhoto } from '../../../../src/studio/bff';
import { contextOf, noStore, refuseForeign, respond, sessionOf, writeCookies } from '../../_kit';

/**
 * The creator's photograph (S4-PUB-09). POST takes one file as multipart and
 * passes it to the API; GET streams it back to the creator's own page. The
 * access token never reaches the browser, so the image goes through here.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const refused = refuseForeign(request);
  if (refused) return refused;
  let file: Blob | null = null;
  try {
    const form = await request.formData();
    const value = form.get('photo');
    file = value instanceof Blob ? value : null;
  } catch {
    file = null;
  }
  return respond(await uploadPhoto(file, sessionOf(request), contextOf(request)));
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const outcome = await photoOf(sessionOf(request), contextOf(request));
  if (isResult(outcome)) return respond(outcome);
  const { response, cookies } = outcome;
  if (!response || !response.ok || !response.body) {
    return writeCookies(new NextResponse(null, { status: response?.status === 404 ? 404 : 502, headers: noStore }), cookies);
  }
  const headers: Record<string, string> = {
    'content-type': response.headers.get('content-type') ?? 'application/octet-stream',
    'cache-control': 'private, max-age=300',
  };
  return writeCookies(new NextResponse(response.body, { status: 200, headers }), cookies);
}
