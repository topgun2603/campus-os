import { apply } from '../../../../../../src/candidate-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** Applies to a job. The idempotency key in the body makes a retry one application, not two. */
export const runtime = 'nodejs';

export const POST = postWith<{ slug: string }>((params, body, request) => apply(params.slug, body, sessionOf(request), contextOf(request)));
