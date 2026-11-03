import { moveOrder } from '../../../../../../src/vendor/bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** Accept, dispatch or deliver an order. The API audits it in the school's own trail. */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, body, request) => moveOrder(id, body, sessionOf(request), contextOf(request)));
