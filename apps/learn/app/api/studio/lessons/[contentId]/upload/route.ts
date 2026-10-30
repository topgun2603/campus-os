import { retryUpload } from '../../../../../../src/studio/courses-bff';
import { contextOf, postWith, sessionOf, siteOriginOf } from '../../../../_kit';

/** A fresh upload address for a lesson whose upload failed (S4-PUB-06). Each is single use. */
export const runtime = 'nodejs';

export const POST = postWith<{ contentId: string }>(({ contentId }, _body, request) =>
  retryUpload(contentId, sessionOf(request), contextOf(request), { origin: siteOriginOf(request) }),
);
