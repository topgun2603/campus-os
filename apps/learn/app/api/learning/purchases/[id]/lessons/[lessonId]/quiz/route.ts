import type { NextRequest } from 'next/server';
import { lessonQuiz } from '../../../../../../../../src/learning/bff';
import { contextOf, respond, sessionOf } from '../../../../../../_kit';

/** A quiz of a bought course, without its key (S4-PUB-15). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; lessonId: string }> }) {
  const { id, lessonId } = await params;
  return respond(await lessonQuiz(id, lessonId, sessionOf(request), contextOf(request)));
}
