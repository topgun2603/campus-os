/**
 * What a school's pages know about the school.
 *
 * Almost nothing, yet, and that is recorded rather than papered over.
 *
 * There is no public endpoint that returns a school's name, crest,
 * address or prospectus. The API's only open door is
 * `POST /v1/public/admissions/enquiry`, which is a write and tells a
 * caller nothing. Everything else needs a token, and a parent reading an
 * admissions page has none.
 *
 * So these pages render what the request itself carries - the slug from
 * the subdomain - and say plainly what is missing. The alternative was to
 * invent an endpoint and code against a contract nobody has agreed, which
 * is how a console ends up calling a route that never ships.
 *
 * `titleCase` is not a substitute for the school's name. It is a legible
 * stand-in for the slug, marked as such wherever it is drawn.
 */
export interface School {
  /** The subdomain, which is the API's `tenantSlug`. */
  slug: string;
  /** A legible rendering of the slug. NOT the school's own name. */
  provisionalName: string;
}

export function schoolFromSlug(slug: string): School {
  return { slug, provisionalName: titleCase(slug) };
}

/** "greenwood-public" -> "Greenwood Public". */
export function titleCase(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

