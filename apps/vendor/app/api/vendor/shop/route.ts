import { getShop, saveShop } from '../../../../src/vendor/bff';
import { contextOf, get, post, sessionOf } from '../../_kit';

/** The seller's place, hours and services: read them, or save them. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = get((request) => getShop(sessionOf(request), contextOf(request)));
export const POST = post((body, request) => saveShop(body, sessionOf(request), contextOf(request)));
