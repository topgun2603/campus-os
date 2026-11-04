import { NextResponse, type NextRequest } from 'next/server';
import { skuImage } from '../../../../../../../src/vendor/sku-bff';
import { contextOf, respond, sessionOf, writeCookies } from '../../../../../_kit';

/** A seller's own photograph, private until the product is on sale. */
export const runtime = 'nodejs';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; imageId: string }> }) {
  const { id, imageId } = await params;
  const got = await skuImage(id, imageId, sessionOf(request), contextOf(request));
  if (!('response' in got)) return respond(got);
  const headers = new Headers({ 'cache-control': 'private, max-age=300' });
  const type = got.response.headers.get('content-type');
  if (type) headers.set('content-type', type);
  return writeCookies(new NextResponse(got.response.body, { status: 200, headers }), got.cookies);
}
