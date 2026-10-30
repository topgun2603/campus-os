import type { NextRequest, NextResponse } from 'next/server';
import { handInAssignment } from '../../../../../../../../../src/learning/bff';
import { contextOf, refuseForeign, respond, sessionOf } from '../../../../../../../_kit';

/** Hands in work - words and files, as multipart - for an assignment of a bought course (S4-PUB-16). */
export const runtime = 'nodejs';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; lessonId: string }> }): Promise<NextResponse> {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { id, lessonId } = await params;
  let body: string | null = null;
  let key = '';
  const files: { blob: Blob; name: string }[] = [];
  try {
    const form = await request.formData();
    const b = form.get('body');
    body = typeof b === 'string' ? b : null;
    const k = form.get('idempotencyKey');
    key = typeof k === 'string' ? k : '';
    for (const f of form.getAll('files')) if (f instanceof File) files.push({ blob: f, name: f.name });
  } catch {
    // An unreadable form is an empty hand-in, which is refused below.
  }
  return respond(await handInAssignment(id, lessonId, { body, files, idempotencyKey: key }, sessionOf(request), contextOf(request)));
}
