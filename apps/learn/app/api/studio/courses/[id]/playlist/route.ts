import { savePlaylist } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** The curriculum as the creator arranged it, replaced whole (S4-PUB-06). */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, body, request) => savePlaylist(id, body, sessionOf(request), contextOf(request)));
