import { connectKyc } from '../../../../../src/studio/bff';
import { contextOf, post, sessionOf } from '../../../_kit';

/** The creator sends the KYC details already on file on to Route. Nothing is typed or kept here. */
export const runtime = 'nodejs';

export const POST = post((_body, request) => connectKyc(sessionOf(request), contextOf(request)));
