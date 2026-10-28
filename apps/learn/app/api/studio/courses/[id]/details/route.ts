import { saveDetails } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** Title, summary, language and category (S4-PUB-06). */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, body, request) => saveDetails(id, body, sessionOf(request), contextOf(request)));
