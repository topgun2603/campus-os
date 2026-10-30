import { startQuizLesson } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** A new quiz lesson with its title and no questions yet (S4-PUB-15). */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, body, request) =>
  startQuizLesson(id, (body as { title?: unknown } | null)?.title, sessionOf(request), contextOf(request)),
);
