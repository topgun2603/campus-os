import { NextResponse, type NextRequest } from 'next/server';
import { uploadResume } from '../../../../../src/candidate-bff';
import { contextOf, noStore, refuseForeign, respond, sessionOf } from '../../../_kit';

/** A resume, PDF or Word, up to 5 MB. Multipart, with the CSRF header like every POST. */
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
    return NextResponse.json({ error: 'fields', field: 'resume', why: 'missing' }, { status: 422, headers: noStore });
  }
  return respond(await uploadResume(file, sessionOf(request), contextOf(request)));
}
