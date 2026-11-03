import { signIn } from '../../../../src/auth/bff';
import { contextOf, post } from '../../_kit';

/** A phone and its code: signs a candidate in, or creates them. Writes the session cookies. */
export const runtime = 'nodejs';

export const POST = post((body, request) => signIn(body, contextOf(request)));
