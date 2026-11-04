import { setLocation } from '../../../src/bff';
import { post } from '../_kit';

/** Where the buyer is, for distances: a browser fix, a PIN they picked, or nothing to forget it. */
export const runtime = 'nodejs';
export const POST = post((body) => setLocation(body));
