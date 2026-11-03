import { ordersPage } from '../../../../src/vendor/bff';
import { contextOf, get, sessionOf } from '../../_kit';

/** One page of the seller's paid orders, at every school (S4-PUB-28). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = get((request) => ordersPage(request.nextUrl.searchParams, sessionOf(request), contextOf(request)));
