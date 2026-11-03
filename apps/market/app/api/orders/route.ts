import { placeOrder } from '../../../src/bff';
import { post, sessionOf } from '../_kit';

/** Places an order (or a school's quote request). Idempotent on the body's idempotencyKey. */
export const runtime = 'nodejs';
export const POST = post((body, request) => placeOrder(body, sessionOf(request)));
