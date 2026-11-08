import { NextResponse, type NextRequest } from 'next/server';
import { readPhoto, uploadPhoto } from '../../../../../src/candidate-bff';
import { contextOf, noStore, refuseForeign, respond, sessionOf, writeCookies } from '../../../_kit';

/**
 * The candidate's photo. POST: a JPEG, PNG or WebP up to 8 MB, multipart, with
 * the CSRF header like every POST. GET: the stored picture, for the profile's
 * img; private, and keyed by ?v=updatedAt so a new photo is a new URL.
 */
export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const refused = refuseForeign(request);
  if (refused) return refused;
  let file: File | null = null;
  try {
    const form = await request.formData();
    const value = form.get('file');
    file = value instanceof File ? value : null;
  } catch {
    return NextResponse.json({ error: 'fields', field: 'photo', why: 'missing' }, { status: 422, headers: noStore });
  }
  return respond(await uploadPhoto(file, sessionOf(request), contextOf(request)));
}

export async function GET(request: NextRequest) {
  const read = await readPhoto(sessionOf(request), contextOf(request));
  if (read.kind === 'refused') return respond(read.result);
  const response = new NextResponse(read.bytes, {
    status: 200,
    headers: {
      'content-type': read.contentType,
      'cache-control': 'private, max-age=300',
      'x-content-type-options': 'nosniff',
    },
  });
  return writeCookies(response, read.cookies);
}
