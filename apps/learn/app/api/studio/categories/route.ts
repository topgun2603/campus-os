import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { categories } from '../../../../src/studio/courses-bff';
import { contextOf } from '../../_kit';

/** The marketplace's categories, for the studio's course filter and the new-course form (S4-PUB-22). Public data. */
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  return NextResponse.json({ categories: await categories(contextOf(request)) }, { headers: { 'cache-control': 'private, max-age=300' } });
}
