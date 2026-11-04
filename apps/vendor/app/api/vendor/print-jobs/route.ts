import { printJobsPage } from '../../../../src/vendor/bff';
import { contextOf, get, sessionOf } from '../../_kit';

/** One page of the orders with a file to print. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = get((request) => printJobsPage(request.nextUrl.searchParams, sessionOf(request), contextOf(request)));
