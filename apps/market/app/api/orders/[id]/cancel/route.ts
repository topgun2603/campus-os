import type { NextRequest } from 'next/server';
import { cancelOrder } from '../../../../../src/bff';
import { post, sessionOf } from '../../../_kit';

export const runtime = 'nodejs';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return post((_body, r) => cancelOrder(id, sessionOf(r)))(request);
}
