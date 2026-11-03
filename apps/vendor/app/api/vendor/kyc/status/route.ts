import { moveKyc } from '../../../../../src/vendor/bff';
import { contextOf, post, sessionOf } from '../../../_kit';

/** Submit the KYC for review, or withdraw a submission to edit it. */
export const runtime = 'nodejs';

export const POST = post((body, request) => moveKyc(body, sessionOf(request), contextOf(request)));
