import { addChild } from '../../../../src/auth/bff';
import { contextOf, post, sessionOf } from '../../_kit';

/** A signed-in parent adds a child, with their consent (S3-API-10). */
export const runtime = 'nodejs';

export const POST = post((body, request) => addChild(body, sessionOf(request), contextOf(request)));
