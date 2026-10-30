import { attachLesson } from '../../../../../../../../src/studio/courses-bff';
import { contextOf, postWith, sessionOf } from '../../../../../../_kit';

/** The video is sent: the lesson joins the course (S4-PUB-06). */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string; contentId: string }>(({ id, contentId }, body, request) =>
  attachLesson(id, contentId, body, sessionOf(request), contextOf(request)),
);
