import { submitShort } from '../../../../../../src/studio/shorts-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** Send a short for the platform's review. */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, _body, request) => submitShort(id, sessionOf(request), contextOf(request)));
