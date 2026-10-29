import type { NextRequest, NextResponse } from 'next/server';
import { getAssignmentLesson, saveAssignmentLesson } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, respond, sessionOf } from '../../../../_kit';

/** An assignment's brief for its editor: GET, and POST to save (S4-PUB-16). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ contentId: string }> }): Promise<NextResponse> {
  const { contentId } = await params;
  return respond(await getAssignmentLesson(contentId, sessionOf(request), contextOf(request)));
}

export const POST = postWith<{ contentId: string }>(({ contentId }, body, request) =>
  saveAssignmentLesson(contentId, body, sessionOf(request), contextOf(request)),
);
