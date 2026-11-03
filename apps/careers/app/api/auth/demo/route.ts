import { demoSignIn } from '../../../../src/auth/bff';
import { post } from '../../_kit';

/** The demo candidate's session (CAREERS_DEMO=1 only; a 404 otherwise). S4-API-49 removes it. */
export const runtime = 'nodejs';

export const POST = post(async () => demoSignIn());
