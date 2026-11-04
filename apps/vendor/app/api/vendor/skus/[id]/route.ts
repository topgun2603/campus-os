import type { NextRequest } from 'next/server';
import { updateSku } from '../../../../../src/vendor/bff';
import { getSku } from '../../../../../src/vendor/sku-bff';
import { contextOf, postWith, respond, sessionOf } from '../../../_kit';

/** One SKU with its detail; edit it, or retire it. There is no delete: orders that name it keep it. */
export const runtime = 'nodejs';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return respond(await getSku(id, sessionOf(request), contextOf(request)));
}

export const POST = postWith<{ id: string }>(({ id }, body, request) => updateSku(id, body, sessionOf(request), contextOf(request)));
