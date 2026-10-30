import { startAssignmentLesson } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** A new assignment lesson with its title and no brief yet (S4-PUB-16). */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, body, request) =>
  startAssignmentLesson(id, (body as { title?: unknown } | null)?.title, sessionOf(request), contextOf(request)),
);
