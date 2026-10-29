import type { NextRequest } from 'next/server';
import { askDoubt, listDoubts } from '../../../../../../src/doubts/bff';
import { bodyOf, contextOf, refuseForeign, respond, sessionOf } from '../../../../_kit';

/** A course's doubts for a buyer, and asking one (S4-PUB-21). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return respond(await listDoubts(id, request.nextUrl.searchParams, sessionOf(request), contextOf(request)));
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { id } = await params;
  return respond(await askDoubt(id, await bodyOf(request), sessionOf(request), contextOf(request)));
}
