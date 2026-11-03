import { updateSku } from '../../../../../src/vendor/bff';
import { contextOf, postWith, sessionOf } from '../../../_kit';

/** Edit a SKU, or retire it. There is no delete: orders that name it keep it. */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, body, request) => updateSku(id, body, sessionOf(request), contextOf(request)));
