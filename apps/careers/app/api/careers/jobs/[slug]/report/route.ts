import { reportJob } from '../../../../../../src/candidate-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** A candidate reports a job to Campus OS. The school is never told who. */
export const runtime = 'nodejs';

export const POST = postWith<{ slug: string }>((params, body, request) => reportJob(params.slug, body, sessionOf(request), contextOf(request)));
