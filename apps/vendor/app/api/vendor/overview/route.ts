import { overview } from '../../../../src/vendor/bff';
import { contextOf, get, sessionOf } from '../../_kit';

/** The dashboard's read: KYC, orders and payouts, on one refresh. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = get((request) => overview(sessionOf(request), contextOf(request)));
