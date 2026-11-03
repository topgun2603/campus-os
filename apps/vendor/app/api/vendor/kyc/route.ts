import { getKyc, saveKyc } from '../../../../src/vendor/bff';
import { contextOf, get, post, sessionOf } from '../../_kit';

/** The seller's own KYC: read it, or save the draft. The API keeps the account number as its last four digits. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = get((request) => getKyc(sessionOf(request), contextOf(request)));
export const POST = post((body, request) => saveKyc(body, sessionOf(request), contextOf(request)));
