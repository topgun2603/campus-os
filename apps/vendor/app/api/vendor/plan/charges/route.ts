import { chargesPage } from '../../../../../src/vendor/bff';
import { contextOf, get, sessionOf } from '../../../_kit';

/** One page of this seller's monthly charges. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = get((request) => chargesPage(request.nextUrl.searchParams, sessionOf(request), contextOf(request)));
