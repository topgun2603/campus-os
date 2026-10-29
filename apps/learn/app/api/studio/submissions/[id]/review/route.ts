import { reviewSubmission } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** A review of handed-in work: passed, or needs work (S4-PUB-16). */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, body, request) => reviewSubmission(id, body, sessionOf(request), contextOf(request)));
