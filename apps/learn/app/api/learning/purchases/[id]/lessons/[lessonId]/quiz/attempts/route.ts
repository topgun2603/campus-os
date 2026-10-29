import { submitQuiz } from '../../../../../../../../../src/learning/bff';
import { contextOf, postWith, sessionOf } from '../../../../../../../_kit';

/** Hands in an attempt at a quiz of a bought course (S4-PUB-15). */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string; lessonId: string }>(({ id, lessonId }, body, request) =>
  submitQuiz(id, lessonId, body, sessionOf(request), contextOf(request)),
);
