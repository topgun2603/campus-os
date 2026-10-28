import { withdrawShort } from '../../../../../../src/studio/shorts-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** Take a short out of review or off the feed. */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, _body, request) => withdrawShort(id, sessionOf(request), contextOf(request)));
