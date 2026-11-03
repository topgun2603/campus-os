import { saveProfile } from '../../../../../src/candidate-bff';
import { contextOf, post, sessionOf } from '../../../_kit';

/** Saves the candidate's profile. */
export const runtime = 'nodejs';

export const POST = post((body, request) => saveProfile(body, sessionOf(request), contextOf(request)));
