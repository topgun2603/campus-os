import type { NextRequest, NextResponse } from 'next/server';
import { getTextLesson, saveTextLesson } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, respond, sessionOf } from '../../../../_kit';

/** A text lesson's body: GET for the editor, POST to save it (S4-PUB-14). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ contentId: string }> }): Promise<NextResponse> {
  const { contentId } = await params;
  return respond(await getTextLesson(contentId, sessionOf(request), contextOf(request)));
}

export const POST = postWith<{ contentId: string }>(({ contentId }, body, request) =>
  saveTextLesson(contentId, body, sessionOf(request), contextOf(request)),
);
