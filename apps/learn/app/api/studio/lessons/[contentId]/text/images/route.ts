import type { NextRequest, NextResponse } from 'next/server';
import { uploadTextImage } from '../../../../../../../src/studio/courses-bff';
import { contextOf, refuseForeign, respond, sessionOf } from '../../../../../_kit';

/** A picture for a text lesson's body, as multipart (S4-PUB-14). */
export const runtime = 'nodejs';

export async function POST(request: NextRequest, { params }: { params: Promise<{ contentId: string }> }): Promise<NextResponse> {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { contentId } = await params;
  let file: Blob | null = null;
  let name = '';
  try {
    const form = await request.formData();
    const value = form.get('image');
    file = value instanceof Blob ? value : null;
    name = value instanceof File ? value.name : '';
  } catch {
    file = null;
  }
  return respond(await uploadTextImage(contentId, file, name, sessionOf(request), contextOf(request)));
}
