import { withdrawBankChange } from '../../../../../src/vendor/bff';
import { contextOf, post, sessionOf } from '../../../_kit';

/** Take back the pending bank change. */
export const runtime = 'nodejs';

export const POST = post((_body, request) => withdrawBankChange(sessionOf(request), contextOf(request)));
