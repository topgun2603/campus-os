import { NextResponse, type NextRequest } from 'next/server';
import { isResult } from '../../../../../../../src/auth/bff';
import { openPrintFile } from '../../../../../../../src/vendor/bff';
import { contextOf, respond, sessionOf, writeCookies } from '../../../../../_kit';

/** A buyer's file on its way to the shop that may print it. Passed along, never kept or cached. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; fileId: string }> }): Promise<NextResponse> {
  const { id, fileId } = await params;
  const opened = await openPrintFile(id, fileId, sessionOf(request), contextOf(request));
  if (isResult(opened)) return respond(opened);
  const headers = new Headers({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
  for (const name of ['content-type', 'content-length', 'content-disposition']) {
    const value = opened.response.headers.get(name);
    if (value) headers.set(name, value);
  }
  return writeCookies(new NextResponse(opened.response.body, { status: 200, headers }), opened.cookies);
}
