import { NextResponse, type NextRequest } from 'next/server';
import { placesFor } from '../../../src/bff';
import { noStore } from '../_kit';

/** Suggestions for the location box, from this site's own list of places. */
export const runtime = 'nodejs';
export const GET = (request: NextRequest): NextResponse => NextResponse.json({ items: placesFor(request.nextUrl.searchParams.get('q') ?? '') }, { headers: noStore });
