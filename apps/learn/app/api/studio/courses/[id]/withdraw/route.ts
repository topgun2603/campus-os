import { withdrawCourse } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** Takes the course off review or off sale (S4-PUB-06). */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, _body, request) => withdrawCourse(id, sessionOf(request), contextOf(request)));
