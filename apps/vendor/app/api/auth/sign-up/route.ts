import { signUp } from '../../../../src/auth/bff';
import { contextOf, post } from '../../_kit';

/** A seller signs up (S4-API-48). An API with no such route answers `signupClosed`. */
export const runtime = 'nodejs';

export const POST = post((body, request) => signUp(body, contextOf(request)));
