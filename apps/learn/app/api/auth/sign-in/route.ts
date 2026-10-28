import { signIn } from '../../../../src/auth/bff';
import { contextOf, post } from '../../_kit';

/** A phone and its code, for a learner or parent account. Writes the session cookies. */
export const runtime = 'nodejs';

export const POST = post((body, request) => signIn(body, contextOf(request)));
