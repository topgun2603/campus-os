import type { NextRequest } from 'next/server';
import { lessonAssignment } from '../../../../../../../../src/learning/bff';
import { contextOf, respond, sessionOf } from '../../../../../../_kit';

/** An assignment of a bought course: the brief and the learner's rounds (S4-PUB-16). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; lessonId: string }> }) {
  const { id, lessonId } = await params;
  return respond(await lessonAssignment(id, lessonId, sessionOf(request), contextOf(request)));
}
