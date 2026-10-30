import type { NextRequest, NextResponse } from 'next/server';
import { purchaseStatus } from '../../../../src/checkout/bff';
import { contextOf, respond, sessionOf } from '../../_kit';

/** Where one purchase stands, asked again after Razorpay's sheet closes (S4-PUB-03). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await params;
  return respond(await purchaseStatus(id, sessionOf(request), contextOf(request)));
}
