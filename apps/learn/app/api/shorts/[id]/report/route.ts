import { reportShort } from '../../../../../src/shorts/bff';
import { contextOf, postWith, sessionOf } from '../../../_kit';

/** A signed-in adult reports a short (S4-PUB-11). */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, body, request) => reportShort(id, body, sessionOf(request), contextOf(request)));
