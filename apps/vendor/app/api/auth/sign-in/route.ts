import { signIn } from '../../../../src/auth/bff';
import { contextOf, post } from '../../_kit';

/** A phone and its code, for the seller account the number holds. Writes the session cookies. */
export const runtime = 'nodejs';

export const POST = post((body, request) => signIn(body, contextOf(request)));
