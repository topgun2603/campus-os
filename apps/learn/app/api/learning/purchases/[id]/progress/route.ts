import type { NextRequest } from 'next/server';
import { progress } from '../../../../../../src/learning/bff';
import { bodyOf, contextOf, refuseForeign, respond, sessionOf } from '../../../../_kit';

/** Watch progress from the player: idempotent, clamped, never rewinds. CSRF-checked like every POST. */
export const runtime = 'nodejs';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const refused = refuseForeign(request);
  if (refused) return refused;
  const { id } = await params;
  return respond(await progress(id, await bodyOf(request), sessionOf(request), contextOf(request)));
}
