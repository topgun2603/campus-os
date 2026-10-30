import type { NextRequest, NextResponse } from 'next/server';
import { createCourse, listCourses } from '../../../../src/studio/courses-bff';
import { contextOf, post, respond, sessionOf } from '../../_kit';

/**
 * The creator's courses (S4-PUB-06): GET the list with each course's price and
 * review, POST a new one. The GET changes nothing but a refreshed session and
 * carries no CORS header, so only this site's page reads it.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  return respond(await listCourses(request.nextUrl.searchParams, sessionOf(request), contextOf(request)));
}

export const POST = post((body, request) => createCourse(body, sessionOf(request), contextOf(request)));
