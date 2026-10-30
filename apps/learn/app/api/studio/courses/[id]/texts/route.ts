import { startTextLesson } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** A new text lesson with its title and nothing written yet (S4-PUB-14). */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, body, request) =>
  startTextLesson(id, (body as { title?: unknown } | null)?.title, sessionOf(request), contextOf(request)),
);
