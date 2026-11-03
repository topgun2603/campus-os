import { requestCode } from '../../../../src/auth/bff';
import { contextOf, post } from '../../_kit';

/** Send a one-time code to a candidate's phone. */
export const runtime = 'nodejs';

export const POST = post((body, request) => requestCode(body, contextOf(request)));
