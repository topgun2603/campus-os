import { reupload } from '../../../../../../src/studio/shorts-bff';
import { contextOf, postWith, sessionOf, siteOriginOf } from '../../../../_kit';

/** A fresh single-use upload address for the short's clip. */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, _body, request) =>
  reupload(id, sessionOf(request), contextOf(request), { origin: siteOriginOf(request) }),
);
