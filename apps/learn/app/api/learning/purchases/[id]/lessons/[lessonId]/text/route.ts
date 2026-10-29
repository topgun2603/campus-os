import type { NextRequest } from 'next/server';
import { lessonText } from '../../../../../../../../src/learning/bff';
import { contextOf, respond, sessionOf } from '../../../../../../_kit';

/** A text lesson's body and its pictures' short-lived links (S4-PUB-14). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; lessonId: string }> }) {
  const { id, lessonId } = await params;
  return respond(await lessonText(id, lessonId, sessionOf(request), contextOf(request)));
}
