import { demoSignIn } from '../../../../src/bff';
import { post } from '../../_kit';

/** A sample school buyer or parent (MARKET_DEMO=1 only; a 404 otherwise). S4-MKT-06 removes it. */
export const runtime = 'nodejs';
export const POST = post((body) => demoSignIn(body));
