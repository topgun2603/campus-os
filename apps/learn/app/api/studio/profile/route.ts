import { updateProfile } from '../../../../src/studio/bff';
import { contextOf, post, sessionOf } from '../../_kit';

/** The creator saves their display name, bio and subjects (S4-PUB-09). */
export const runtime = 'nodejs';

export const POST = post((body, request) => updateProfile(body, sessionOf(request), contextOf(request)));
