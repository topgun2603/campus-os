import { getPlan } from '../../../../src/vendor/bff';
import { contextOf, get, sessionOf } from '../../_kit';

/** What this seller pays and where its month stands. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = get((request) => getPlan(sessionOf(request), contextOf(request)));
