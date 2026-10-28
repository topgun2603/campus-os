import { setPrice } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** The course's price, from Rs 99 (S4-PUB-06). */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, body, request) => setPrice(id, body, sessionOf(request), contextOf(request)));
