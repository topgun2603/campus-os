import { payouts } from '../../../../src/vendor/bff';
import { contextOf, get, sessionOf } from '../../_kit';

/** What the seller is owed and paid, by escrow state and school. Read-only. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = get((request) => payouts(sessionOf(request), contextOf(request)));
