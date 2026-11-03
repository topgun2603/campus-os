import { proposeBankChange } from '../../../../src/vendor/bff';
import { contextOf, post, sessionOf } from '../../_kit';

/** Propose a new payout account. Two platform operators act before it takes effect. */
export const runtime = 'nodejs';

export const POST = post((body, request) => proposeBankChange(body, sessionOf(request), contextOf(request)));
