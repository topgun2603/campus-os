import { signOut } from '../../../../src/auth/bff';
import { contextOf, post, sessionOf } from '../../_kit';

/** Revokes the session at the API and clears every session cookie. */
export const runtime = 'nodejs';

export const POST = post((_body, request) => signOut(sessionOf(request), contextOf(request)));
