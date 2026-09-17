/**
 * Which school a request is asking for, from the Host header.
 *
 * Pulled out of the middleware and exported because it is the part with
 * the decisions in it, and because the middleware itself cannot be tested
 * without a Next runtime.
 *
 * The Host header is attacker-controlled. Whatever comes back from here is
 * a *request* for a school and never proof that one exists - the page
 * still asks the API. What this must guarantee is that nothing it returns
 * can steer the router somewhere it was not meant to go, so the slug is
 * matched against the same shape the API's own `tenantSlug` uses rather
 * than being sliced out and trusted.
 */

/**
 * The domains a school's subdomain can hang off.
 *
 * Configured rather than hardcoded, because the same build serves
 * production, a staging domain and whatever a preview deployment is
 * called - and a list that only knew about production would route every
 * staging subdomain to the marketing page.
 */
export function siteDomains(env: Record<string, string | undefined> = process.env): string[] {
  const raw = env['NEXT_PUBLIC_SITE_DOMAINS'] ?? 'aischool.in';
  return (
    raw
      .split(',')
      .map((domain) => domain.trim().toLowerCase())
      .filter(Boolean)
      /*
       * Longest first, so the most specific domain wins.
       *
       * With "aischool.in" and "staging.aischool.in" both configured,
       * `greenwood.staging.aischool.in` matches the shorter one first and
       * yields the label "greenwood.staging" - two labels, which is
       * refused - so every staging subdomain fell through to the
       * marketing page. Found by the test, not by reading it.
       */
      .sort((a, b) => b.length - a.length)
  );
}

/** The same shape the API's EnquiryIntake accepts, and no looser. */
const SLUG = /^[a-z0-9][a-z0-9-]{1,62}$/;

/**
 * Reserved subdomains, which are ours and not a school's.
 *
 * `www.aischool.in` is the marketing site and `api.aischool.in` is the
 * API. Without this, the first is routed to a school called "www" - a 404
 * on the one page most likely to be typed by hand.
 */
const OURS = new Set(['www', 'api', 'app', 'admin', 'console', 'static', 'assets', 'mail']);

export function schoolFromHost(
  host: string,
  domains: string[] = siteDomains(),
): string | null {
  // Port and case are not part of the name. A Host of "greenwood.aischool.in:3100"
  // is the same school as without it, and development always has a port.
  const name = host.toLowerCase().split(':')[0] ?? '';
  if (!name) return null;

  for (const domain of domains) {
    if (!name.endsWith(`.${domain}`)) continue;

    const label = name.slice(0, -(domain.length + 1));
    // One label only. "a.b.aischool.in" is not a school - it is either a
    // mistake or somebody probing, and treating it as the school "a.b"
    // would send a request for a school whose slug cannot exist.
    if (label.includes('.')) return null;
    if (OURS.has(label)) return null;
    if (!SLUG.test(label)) return null;
    return label;
  }

  return null;
}
