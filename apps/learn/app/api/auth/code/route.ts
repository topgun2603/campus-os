import { requestCode } from '../../../../src/auth/bff';
import { contextOf, post } from '../../_kit';

/** Send a one-time code to a phone: to sign in, to sign up, or to sign up to teach. */
export const runtime = 'nodejs';

export const POST = post((body, request) => requestCode(body, contextOf(request)));
