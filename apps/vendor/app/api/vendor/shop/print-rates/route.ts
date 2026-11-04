import { savePrintRates } from '../../../../../src/vendor/bff';
import { contextOf, post, sessionOf } from '../../../_kit';

/** A shop's rate card: save it, or stop taking print jobs. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = post((body, request) => savePrintRates(body, sessionOf(request), contextOf(request)));
