import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Which school a request is asking for.
 *
 * This is the whole of the per-tenant routing, and it is the one piece of
 * the public sites that reads attacker-controlled input: a request can
 * carry any Host header it likes. What it returns is a *request* for a
 * school and never proof that one exists - a page still asks the API -
 * but it must never let a crafted Host steer the router somewhere the
 * router was not meant to go.
 */
const { schoolFromHost, siteDomains, titleCase, schoolFromSlug } = await import(
  '../dist-test/host.js'
).then(async (host) => ({ ...host, ...(await import('../dist-test/school.js')) }));

const DOMAINS = ['campus-sites.lurasoftwaresolutions.com'];

// ------------------------------------------------------------ the ordinary

test('a school subdomain is the school', () => {
  assert.equal(schoolFromHost('greenwood-public.campus-sites.lurasoftwaresolutions.com', DOMAINS), 'greenwood-public');
});

test('the port is not part of the name, because development always has one', () => {
  assert.equal(schoolFromHost('greenwood.campus-sites.lurasoftwaresolutions.com:3100', DOMAINS), 'greenwood');
});

test('case is not part of it either', () => {
  // Host headers arrive however a client typed them, and DNS does not care.
  assert.equal(schoolFromHost('GreenWood.Campus-Sites.LuraSoftwareSolutions.COM', DOMAINS), 'greenwood');
});

// -------------------------------------------------------- what is not a school

test('the apex is not a school', () => {
  // Somebody typing the bare domain is looking for us, not for one of our
  // customers. Routing them to a school called "" would 404 the one
  // address most likely to be typed by hand.
  assert.equal(schoolFromHost('campus-sites.lurasoftwaresolutions.com', DOMAINS), null);
});

test('www and api are ours, not a school’s', () => {
  assert.equal(schoolFromHost('www.campus-sites.lurasoftwaresolutions.com', DOMAINS), null);
  assert.equal(schoolFromHost('api.campus-sites.lurasoftwaresolutions.com', DOMAINS), null);
  assert.equal(schoolFromHost('console.campus-sites.lurasoftwaresolutions.com', DOMAINS), null);
});

test('a second label is not a school', () => {
  /*
   * "a.b.campus-sites.lurasoftwaresolutions.com" is a mistake or somebody probing. Treating it as
   * the school "a.b" would send the API a request for a slug that cannot
   * exist, and would mean a Host header choosing how many path segments
   * the rewrite produces.
   */
  assert.equal(schoolFromHost('a.b.campus-sites.lurasoftwaresolutions.com', DOMAINS), null);
});

test('another domain entirely is not a school', () => {
  // A request carrying someone else's Host must not be routed as though
  // the subdomain in front of it were one of ours.
  assert.equal(schoolFromHost('greenwood.evil.example', DOMAINS), null);
  assert.equal(schoolFromHost('campus-sites.lurasoftwaresolutions.com.evil.example', DOMAINS), null);
});

test('a domain that merely ends in ours is not ours', () => {
  // "notcampus-sites.lurasoftwaresolutions.com" ends with "campus-sites.lurasoftwaresolutions.com" as a string. The check is on
  // the dotted boundary, not on the characters.
  assert.equal(schoolFromHost('greenwood.notcampus-sites.lurasoftwaresolutions.com', DOMAINS), null);
});

test('localhost and a bare IP are not schools', () => {
  assert.equal(schoolFromHost('localhost:3100', DOMAINS), null);
  assert.equal(schoolFromHost('127.0.0.1:3100', DOMAINS), null);
});

test('an empty or absent host is not a school', () => {
  assert.equal(schoolFromHost('', DOMAINS), null);
  assert.equal(schoolFromHost(':3100', DOMAINS), null);
});

// ---------------------------------------------------------------- the shape

test('a label that is not a slug is refused, whatever it contains', () => {
  /*
   * The same pattern the API's own tenantSlug accepts, and no looser. A
   * label with a slash or a dot in it is the case that matters: the slug
   * is interpolated into a pathname, and one that could carry a path
   * separator would be a Host header choosing a route.
   */
  assert.equal(schoolFromHost('green%2fwood.campus-sites.lurasoftwaresolutions.com', DOMAINS), null);
  assert.equal(schoolFromHost('green_wood.campus-sites.lurasoftwaresolutions.com', DOMAINS), null);
  assert.equal(schoolFromHost('-greenwood.campus-sites.lurasoftwaresolutions.com', DOMAINS), null);
  assert.equal(schoolFromHost('g.campus-sites.lurasoftwaresolutions.com', DOMAINS), null, 'one character is too short');
  assert.equal(schoolFromHost(`${'g'.repeat(64)}.campus-sites.lurasoftwaresolutions.com`, DOMAINS), null, 'too long');
});

test('digits and hyphens are fine, because school slugs have them', () => {
  assert.equal(schoolFromHost('dav-42.campus-sites.lurasoftwaresolutions.com', DOMAINS), 'dav-42');
});

// --------------------------------------------------------------- the domains

test('the domains are configured, so staging is not routed to the marketing page', () => {
  // The same build serves production, staging and whatever a preview
  // deployment is called. A list that only knew production would send
  // every staging subdomain to the apex.
  const domains = siteDomains({ NEXT_PUBLIC_SITE_DOMAINS: 'campus-sites.lurasoftwaresolutions.com, staging.campus-sites.lurasoftwaresolutions.com' });
  // Longest first, whatever order they were written in. The shorter one
  // matching first turns "greenwood.staging.campus-sites.lurasoftwaresolutions.com" into the
  // two-label "greenwood.staging", which is refused - so every staging
  // subdomain fell through to the marketing page.
  assert.deepEqual(domains, ['staging.campus-sites.lurasoftwaresolutions.com', 'campus-sites.lurasoftwaresolutions.com']);
  assert.equal(schoolFromHost('greenwood.staging.campus-sites.lurasoftwaresolutions.com', domains), 'greenwood');
  assert.equal(schoolFromHost('greenwood.campus-sites.lurasoftwaresolutions.com', domains), 'greenwood');
});

test('with nothing configured it is the production domain', () => {
  assert.deepEqual(siteDomains({}), ['campus-sites.lurasoftwaresolutions.com']);
});

// ----------------------------------------------------------------- the name

test('the provisional name is legible, and is not the school’s name', () => {
  /*
   * There is no public endpoint returning a school's name, so the pages
   * render this - marked as a stand-in wherever it is drawn, and the
   * reason the pages are served noindex. Putting a made-up name for a
   * real school into search results is worse than not being there.
   */
  assert.equal(titleCase('greenwood-public'), 'Greenwood Public');
  assert.equal(schoolFromSlug('dav-42').provisionalName, 'Dav 42');
  assert.equal(schoolFromSlug('dav-42').slug, 'dav-42');
});
