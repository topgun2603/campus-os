import { startLesson } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, sessionOf, siteOriginOf } from '../../../../_kit';

/** A new lesson and the one-time address its video is sent to (S4-PUB-06). */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, body, request) =>
  startLesson(id, body, sessionOf(request), contextOf(request), { origin: siteOriginOf(request) }),
);
