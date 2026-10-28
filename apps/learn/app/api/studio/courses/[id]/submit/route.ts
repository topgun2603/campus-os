import { submitCourse } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** Sends the course to the platform's review (S4-PUB-06). */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, _body, request) => submitCourse(id, sessionOf(request), contextOf(request)));
