import { signUp } from '../../../../src/auth/bff';
import { contextOf, post } from '../../_kit';

/**
 * An adult's sign-up: learner or parent, or teacher. Refused without the 18+
 * confirmation (ADR-0020 section 4). There is no child sign-up, here or
 * anywhere: a parent adds their children after signing up.
 */
export const runtime = 'nodejs';

export const POST = post((body, request) => signUp(body, contextOf(request)));
