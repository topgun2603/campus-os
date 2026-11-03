import { signInSchool } from '../../../../src/bff';
import { post } from '../../_kit';

/** A school buyer signs in with the console account: school code, email, password. */
export const runtime = 'nodejs';
export const POST = post((body) => signInSchool(body));
