import { NextResponse, type NextRequest } from 'next/server';
import { sameOrigin } from '../../../src/auth/session';
import { uploadPrintFile } from '../../../src/bff';
import { configuredOrigin } from '../../../src/site';
import { respond, sessionOf } from '../_kit';

/**
 * A buyer's file on its way to a shop. Multipart, so the content type is not JSON; a form
 * from another site still carries that site's origin and is refused by it.
 */
export const runtime = 'nodejs';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const ok = sameOrigin({
    origin: request.headers.get('origin'),
    fetchSite: request.headers.get('sec-fetch-site'),
    contentType: 'application/json',
    expectedOrigin: configuredOrigin()?.origin ?? request.nextUrl.origin,
  });
  if (!ok) return NextResponse.json({ error: 'csrf' }, { status: 403 });
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: 'invalid', message: 'That file could not be read. Try again.' }, { status: 422 });
  }
  return respond(await uploadPrintFile(form, sessionOf(request)));
}
