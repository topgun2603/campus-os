import { signInWithFirebase } from '../../../../src/auth/bff';
import { contextOf, post } from '../../_kit';

/** A Google or email-link proof from the browser, for whichever account its email holds (S4-PUB-26). Writes the session cookies. */
export const runtime = 'nodejs';

export const POST = post((body, request) => signInWithFirebase(body, contextOf(request)));
