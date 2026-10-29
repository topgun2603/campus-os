import type { NextRequest, NextResponse } from 'next/server';
import { getQuizLesson, saveQuizLesson } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, respond, sessionOf } from '../../../../_kit';

/** A quiz for its builder: GET with the key and results, POST to save (S4-PUB-15). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ contentId: string }> }): Promise<NextResponse> {
  const { contentId } = await params;
  return respond(await getQuizLesson(contentId, sessionOf(request), contextOf(request)));
}

export const POST = postWith<{ contentId: string }>(({ contentId }, body, request) =>
  saveQuizLesson(contentId, body, sessionOf(request), contextOf(request)),
);
