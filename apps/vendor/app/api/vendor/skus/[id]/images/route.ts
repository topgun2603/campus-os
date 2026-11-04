import { NextResponse, type NextRequest } from 'next/server';
import { uploadSkuImage } from '../../../../../../src/vendor/sku-bff';
import { contextOf, noStore, refuseForeign, respond, sessionOf } from '../../../../_kit';

/** A photograph's upload: multipart, so it does not go through the JSON helper. */
export const runtime = 'nodejs';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { id } = await params;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: 'fields', field: 'image' }, { status: 422, headers: noStore });
  }
  return respond(await uploadSkuImage(id, form, sessionOf(request), contextOf(request)));
}
