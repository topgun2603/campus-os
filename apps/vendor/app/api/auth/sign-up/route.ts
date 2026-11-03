import { signUp } from '../../../../src/auth/bff';
import { contextOf, post } from '../../_kit';

/** A seller signs up (S4-API-48). The API's route is not there yet; this answers `signupClosed` until it is. */
export const runtime = 'nodejs';

export const POST = post((body, request) => signUp(body, contextOf(request)));
