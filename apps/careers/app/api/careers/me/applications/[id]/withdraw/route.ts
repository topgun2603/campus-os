import { withdraw } from '../../../../../../../src/candidate-bff';
import { contextOf, postWith, sessionOf } from '../../../../../_kit';

/** Takes an application back, while the school has not yet decided. */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>((params, _body, request) => withdraw(params.id, sessionOf(request), contextOf(request)));
