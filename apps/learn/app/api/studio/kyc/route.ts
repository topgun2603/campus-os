import { submitKyc } from '../../../../src/studio/bff';
import { contextOf, post, sessionOf } from '../../_kit';

/** The creator submits PAN, bank and contact for KYC (S4-PAY-01). Nothing typed is kept here. */
export const runtime = 'nodejs';

export const POST = post((body, request) => submitKyc(body, sessionOf(request), contextOf(request)));
