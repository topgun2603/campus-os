import type { NextRequest } from 'next/server';
import { library } from '../../../../src/learning/bff';
import { contextOf, respond, sessionOf } from '../../_kit';

/** My learning: the account's courses and the children they were bought for (S4-PUB-04). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return respond(await library(sessionOf(request), contextOf(request)));
}
