import type { NextRequest, NextResponse } from 'next/server';
import { removeCover, setCover } from '../../../../../../src/studio/shorts-bff';
import { contextOf, refuseForeign, respond, sessionOf } from '../../../../_kit';

/** The short's thumbnail image: POST one (multipart, field "cover"), DELETE to go back to a frame. */
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Ctx): Promise<NextResponse> {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { id } = await params;
  let file: Blob | null = null;
  try {
    const value = (await request.formData()).get('cover');
    file = value instanceof Blob ? value : null;
  } catch {
    file = null;
  }
  return respond(await setCover(id, file, sessionOf(request), contextOf(request)));
}

export async function DELETE(request: NextRequest, { params }: Ctx): Promise<NextResponse> {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { id } = await params;
  return respond(await removeCover(id, sessionOf(request), contextOf(request)));
}
