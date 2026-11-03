import { signOut } from '../../../../src/bff';
import { post, sessionOf } from '../../_kit';

export const runtime = 'nodejs';
export const POST = post((_body, request) => signOut(sessionOf(request)));
