import { createSku, skusPage } from '../../../../src/vendor/bff';
import { contextOf, get, post, sessionOf } from '../../_kit';

/** The catalogue: one page of SKUs, and listing a new one (S4-PUB-28). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = get((request) => skusPage(request.nextUrl.searchParams, sessionOf(request), contextOf(request)));
export const POST = post((body, request) => createSku(body, sessionOf(request), contextOf(request)));
