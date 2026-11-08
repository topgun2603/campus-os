import { removePhoto } from '../../../../../../src/candidate-bff';
import { contextOf, post, sessionOf } from '../../../../_kit';

/** The profile stops carrying a photo. A POST, so it carries the CSRF header; the API's verb is DELETE. */
export const POST = post((_body, request) => removePhoto(sessionOf(request), contextOf(request)));
