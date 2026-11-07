import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { schoolFromHost } from '../../../src/host';
import { problemsWith, toE164 } from '../../../src/enquiry';

/**
 * The enquiry, forwarded to the API from this server.
 *
 * Not posted from the browser, and that is not a preference. The API has
 * no CORS, so a page on `greenwood.campus-sites.lurasoftwaresolutions.com` cannot post to
 * `campus-api.lurasoftwaresolutions.com` at all - the browser refuses before the request is
 * sent. Keeping the form on one origin is also what the console does, for
 * the same reason.
 *
 * Two things this has to get right, and both were wrong in the obvious
 * version.
 *
 * **The school comes from the Host header, never from the form.** The
 * API's `tenantSlug` decides which school's pipeline the application
 * lands in. Reading it from the posted body would let anybody file an
 * application at any school by editing a hidden field - an open form
 * writing into a stranger's admissions queue.
 *
 * **The caller's address is forwarded.** The API throttles enquiries per
 * address, and without this every family on the planet shares this
 * server's. `S2-API-08` is the other half: the API only believes the
 * header as far as its configured hop count, so appending here is
 * appending one more hop rather than handing a client the pen.
 */
export const runtime = 'nodejs';

/** Where the API is. Server-side only; it is never sent to a browser. */
const apiUrl = (): string => process.env['API_URL'] ?? 'http://127.0.0.1:3000';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const school = schoolFromHost(request.headers.get('host') ?? '');
  if (!school) {
    // The apex has no admissions queue to file into. This is not a
    // validation failure - it is a request that makes no sense.
    return NextResponse.json({ error: 'not_a_school' }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }

  const enquiry = readEnquiry(body);
  if (!enquiry) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  const problems = problemsWith(enquiry);
  if (Object.keys(problems).length) {
    return NextResponse.json({ problems }, { status: 422 });
  }

  const phone = toE164(enquiry.guardianPhone);
  if (!phone) return NextResponse.json({ problems: { guardianPhone: 'bad' } }, { status: 422 });

  const response = await fetch(`${apiUrl()}/v1/public/admissions/enquiry`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      /*
       * Appended, not replaced.
       *
       * Whatever reached this server already has a chain; adding our
       * caller to the end of it keeps it honest. The API counts hops
       * from the right against a number it was configured with, so
       * nothing here can promote a client's own claim.
       */
      ...forwardedFor(request),
    },
    body: JSON.stringify({
      // From the subdomain. Never from the form.
      tenantSlug: school,
      fullName: enquiry.fullName.trim(),
      guardianName: enquiry.guardianName.trim(),
      guardianPhone: phone,
      ...(enquiry.guardianEmail?.trim() ? { guardianEmail: enquiry.guardianEmail.trim() } : {}),
      ...(enquiry.dateOfBirth?.trim() ? { dateOfBirth: enquiry.dateOfBirth.trim() } : {}),
      // Constrained by the API to a known set. A public form may not
      // invent its own attribution or the conversion report becomes
      // whatever an automated submitter decided to type.
      source: 'website',
    }),
  }).catch(() => null);

  if (!response) {
    // The API is unreachable. Said as a failure of ours rather than as
    // something the family did wrong.
    return NextResponse.json({ error: 'unreachable' }, { status: 502 });
  }

  if (response.status === 429) {
    return NextResponse.json({ error: 'too_many' }, { status: 429 });
  }

  if (response.status === 422) {
    /*
     * The school exists and is not set up to receive applications - it
     * has no campus. Found by running it: this used to fall into the
     * branch below and reach the family as "we could not send that",
     * which is a lie about whose problem it is. Nothing is broken and
     * retrying will not help; telephoning will.
     */
    return NextResponse.json({ error: 'not_open' }, { status: 409 });
  }

  if (!response.ok) {
    /*
     * Deliberately not forwarded verbatim.
     *
     * A 400 from the API is a message written for whoever is calling it,
     * and here that is us rather than the parent. Handing it through
     * would put "tenantSlug is not a school address" on a school's
     * admissions page.
     */
    return NextResponse.json({ error: 'refused' }, { status: 502 });
  }

  const accepted = (await response.json()) as { reference?: string; stage?: string };
  return NextResponse.json(
    { reference: accepted.reference ?? '', stage: accepted.stage ?? 'enquiry' },
    { status: 201 },
  );
}

/**
 * The client's address, appended to whatever chain is already there.
 *
 * `request.headers` is what reached this server; on Vercel or behind an
 * ALB that already includes the caller. Where there is no chain at all -
 * a direct connection - there is nothing to append and nothing is sent,
 * rather than a header claiming an address we did not observe.
 */
function forwardedFor(request: NextRequest): Record<string, string> {
  const existing = request.headers.get('x-forwarded-for');
  return existing ? { 'x-forwarded-for': existing } : {};
}

/** The posted body, as a shape, or nothing. */
function readEnquiry(body: unknown): import('../../../src/enquiry').Enquiry | null {
  if (typeof body !== 'object' || body === null) return null;
  const raw = body as Record<string, unknown>;

  const text = (key: string): string | undefined =>
    typeof raw[key] === 'string' ? raw[key] : undefined;

  const fullName = text('fullName');
  const guardianName = text('guardianName');
  const guardianPhone = text('guardianPhone');
  if (fullName === undefined || guardianName === undefined || guardianPhone === undefined) {
    return null;
  }

  return {
    fullName,
    guardianName,
    guardianPhone,
    guardianEmail: text('guardianEmail'),
    dateOfBirth: text('dateOfBirth'),
  };
}
