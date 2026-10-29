import type { NextRequest, NextResponse } from 'next/server';
import { startFileLesson } from '../../../../../../src/studio/courses-bff';
import { contextOf, refuseForeign, respond, sessionOf } from '../../../../_kit';

/**
 * A new file lesson (S4-PUB-13): the title and one file as multipart, passed
 * through to the API, which keeps it. Its bytes are held here only for the
 * length of the request.
 */
export const runtime = 'nodejs';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { id } = await params;
  let file: Blob | null = null;
  let name = '';
  let title: unknown = null;
  try {
    const form = await request.formData();
    const value = form.get('file');
    file = value instanceof Blob ? value : null;
    name = value instanceof File ? value.name : '';
    title = form.get('title');
  } catch {
    file = null;
  }
  return respond(await startFileLesson(id, title, file, name, sessionOf(request), contextOf(request)));
}
