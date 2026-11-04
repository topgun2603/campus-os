import { payCharge } from '../../../../../../../src/vendor/bff';
import { contextOf, postWith, sessionOf } from '../../../../../_kit';

/** Opens a payment for one charge. Only a signed capture of the right amount marks it paid. */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, _body, request) => payCharge(id, sessionOf(request), contextOf(request)));
