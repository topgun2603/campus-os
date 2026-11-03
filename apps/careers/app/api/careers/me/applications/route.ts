import type { NextRequest } from 'next/server';
import { readApplications } from '../../../../../src/candidate-bff';
import { contextOf, respond, sessionOf } from '../../../_kit';

/** The signed-in candidate's applications, newest first, each with its status timeline. */
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  return respond(await readApplications(sessionOf(request), contextOf(request)));
}
