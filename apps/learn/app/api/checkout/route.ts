import { startCheckout } from '../../../src/checkout/bff';
import { contextOf, post, sessionOf } from '../_kit';

/** Opens the order for a course, for the buyer or a child in their family (S4-PUB-03). */
export const runtime = 'nodejs';

export const POST = post((body, request) => startCheckout(body, sessionOf(request), contextOf(request)));
