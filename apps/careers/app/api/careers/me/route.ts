import type { NextRequest } from 'next/server';
import { readMe } from '../../../../src/candidate-bff';
import { contextOf, respond, sessionOf } from '../../_kit';

/** The signed-in candidate's profile. */
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  return respond(await readMe(sessionOf(request), contextOf(request)));
}
