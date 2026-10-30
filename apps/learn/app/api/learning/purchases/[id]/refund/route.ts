import type { NextRequest } from 'next/server';
import { askRefund } from '../../../../../../src/learning/bff';
import { bodyOf, contextOf, refuseForeign, respond, sessionOf } from '../../../../_kit';

/** Ask for the money back on a course this account bought (S4-PUB-25). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { id } = await params;
  return respond(await askRefund(id, await bodyOf(request), sessionOf(request), contextOf(request)));
}
