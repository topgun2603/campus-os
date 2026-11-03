import { payoutLegs } from '../../../../../src/vendor/bff';
import { contextOf, get, sessionOf } from '../../../_kit';

/** One page of payout legs: an order each, by escrow state. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = get((request) => payoutLegs(request.nextUrl.searchParams, sessionOf(request), contextOf(request)));
