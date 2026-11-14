import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement as h } from 'react';
import { RouterProvider } from '@tanstack/react-router';

/**
 * The nav rail's links go somewhere.
 *
 * They rendered real hrefs from the day the shell was written and nothing
 * caught them: every one was a full page load back to the same screen, because
 * the app rendered one thing regardless of the address. These tests hold the
 * two halves of the fix - that every link in the rail resolves to a route, and
 * that the rail knows which of them the reader is on.
 */
const { makeRouter } = await import('../dist-test/app/router.js');
const { NAV_PATHS, landingFor } = await import('../dist-test/app/routes.js');
const { TenantProvider } = await import('../dist-test/shell/tenant-context.js');
import { tenant } from './fixture.mjs';

/** The href of the one rail link marked current. Attribute order is the router's business. */
function currentHref(html) {
  const link = html.match(/<a[^>]*aria-current="page"[^>]*>/);
  return link ? (link[0].match(/href="([^"]*)"/)?.[1] ?? null) : null;
}

async function at(path) {
  const router = makeRouter(path);
  await router.load();
  return renderToStaticMarkup(
    h(TenantProvider, { value: tenant() }, h(RouterProvider, { router })),
  );
}

// ------------------------------------------------------------- every link

test('every link in the nav rail resolves to a route', async () => {
  // The rail is the product's table of contents. A link in it that 404s is
  // worse than a missing section, because the reader concludes the software is
  // broken rather than unfinished.
  // Fourteen since Academic settings joined Governance: the classes, sections
  // and subjects a school runs are a section of the product with an address of
  // their own, not a tab inside Settings that nobody can link to.
  // Fifteen since Doubts & groups joined Academics beside Learning (S3-WEB-05).
  // Sixteen since Courses joined them, for a course's discussion (S3-WEB-08).
  // Seventeen since GST registration joined Money, for the GSTIN on every invoice (S3-WEB-09).
  // Eighteen since the School calendar joined Academics, for holidays and events (S3-WEB-11).
  // Nineteen since the Timetable joined them (S3-WEB-01).
  // Twenty since Author courses joined Courses, for building one (S3-WEB-06).
  // Twenty-one since the Library joined Operations (S4-WEB-03).
  // Twenty-two since Facilities & hostel joined Operations (S4-WEB-04).
  // Twenty-two since Events joined Academics (S4-WEB-05).
  // Twenty-six since the Platform pillar joined them (S4-PLT-05).
  // Twenty-eight since Teacher appraisal joined People (S4-WEB-07), on top of the one main gained.
  // Twenty-nine since Consent joined Governance (S4-WEB-11).
  // Thirty-one since the Claude add-on joined Governance and the Platform pillar (S4-WEB-12).
  // Thirty-two since Fee risk joined Money (S4-WEB-10).
  // Thirty-three since Alumni & donations joined Operations (S4-WEB-06).
  // Thirty-four since Benchmarking opened the Group pillar (S4-GRP-01).
  // Thirty-seven since Support, the Support desk and Adoption health joined (S4-PLT-02).
  // Thirty-eight since Consolidated finance joined the Group pillar (S4-GRP-02).
  // Thirty-nine since Shorts review joined the Platform pillar (S4-WEB-21).
  // Forty since Reviews & doubts joined it (S4-WEB-23).
  // Forty-one since Creators joined it (S4-WEB-14).
  // Forty-two since Marketplace joined it (S4-WEB-16).
  // Forty-four since Reported courses and Creator payouts joined it (S4-WEB-17).
  // Forty-five since White-label brands joined the Learn marketplace (S4-PLT-08).
  // Fifty-seven since the platform admin (owner, 2026-11-01): Plans, Claude usage,
  // Home, Billing, Audit trail, Platform team, Announcements, Feature flags, Data
  // requests (and the school's own), Integrations and System health.
  // Fifty-eight since Campuses joined Governance (owner, 2026-11-02).
  // Seventy-three since Sellers and pricing joined the Platform (S4-PLT-51).
  // Seventy-five since Promote a class joined People (S4-WEB-46), seventy-six with Careers (S4-WEB-50).
  // Seventy-seven since Careers oversight joined the Schools section (S4-PLT-04).
  // Seventy-nine since Inventory joined Operations (S4-WEB-36).
  // Eighty since AI readings to review joined Academics (S4-WEB-96).
  assert.equal(NAV_PATHS.length, 80, 'every destination in the rail');
  for (const path of NAV_PATHS) {
    const html = await at(path);
    assert.ok(!html.includes('No such page'), `${path} has no route`);
    assert.match(html, /class="rail"/, `${path} lost the shell`);
  }
});

test('a section that is not built says which item builds it', async () => {
  // One person builds this and the registry is the only memory the project
  // has. "Coming soon" is a sentence nobody can act on; an item id is one that
  // can be looked up in a command. Every rail destination is built now (the
  // last, /transport, by S4-WEB-13), so the placeholder is asserted directly.
  const { NotBuilt } = await import('../dist-test/app/routes.js');
  const html = renderToStaticMarkup(h(NotBuilt, { title: 'Later', item: 'S9-WEB-01' }));
  assert.match(html, /This screen is not built yet/);
  assert.match(html, /backlog\.mjs show S\d-[A-Z]+-\d+/);
});

test('transport is a screen, not a placeholder', async () => {
  const html = await at('/transport');
  assert.match(html, /data-screen="transport"/);
  assert.ok(!html.includes('This screen is not built yet'));
});

test('the exam studio is at the handoff’s address, and /exams goes there', async () => {
  // The screen map says /exams/studio. The rail points there, and the old
  // address redirects rather than 404ing for anybody who typed it.
  const html = await at('/exams/studio');
  assert.match(html, /data-screen="exam-studio"/);
  assert.match(html, /AI Exam Studio/);
  assert.ok(NAV_PATHS.includes('/exams/studio'));
  assert.ok(!NAV_PATHS.includes('/exams'));

  // Asked of the route rather than of a rendered router: in node the router
  // runs as a server and hands a redirect back instead of following it.
  const { routeTree } = await import('../dist-test/app/routes.js');
  const old = routeTree.children.find((r) => r.options.path === '/exams');
  assert.ok(old, '/exams still answers');
  assert.throws(() => old.options.beforeLoad(), (thrown) => thrown.options?.to === '/exams/studio');
});

test('an address nothing answers to says so, inside the shell', async () => {
  // Still the shell, so the reader can get out with one click rather than the
  // back button.
  const html = await at('/no-such-thing');
  assert.match(html, /No such page/);
  assert.match(html, /class="rail"/);
});

// ------------------------------------------------------------ the screens

test('the student list is at /students', async () => {
  const html = await at('/students');
  assert.match(html, /Student records/);
  assert.match(html, /Search name or admission number/);
});

test('a student row lands on the profile rather than 404ing', async () => {
  // The profile is S4-WEB-94: rendered on the server it is still reading the
  // record, so it draws its header skeleton inside the shell.
  const html = await at('/students/student-003');
  assert.match(html, /data-screen="student-profile"/);
  assert.match(html, /data-state="loading"/);
  assert.ok(!html.includes('This screen is not built yet'));
});

test('the profile tab is in the address, and an unknown one falls back to Overview', async () => {
  const { routeTree } = await import('../dist-test/app/routes.js');
  const route = routeTree.children.find((r) => r.options.path === '/students/$studentId');
  assert.deepEqual(route.options.validateSearch({ tab: 'fees' }), { tab: 'fees' });
  assert.deepEqual(route.options.validateSearch({ tab: 'overview' }), {});
  assert.deepEqual(route.options.validateSearch({ tab: 'nonsense' }), {});
  assert.deepEqual(route.options.validateSearch({}), {});
});

test('the gallery is reachable but is not a section of the product', async () => {
  const html = await at('/gallery');
  assert.match(html, /Components/);
  // Not in the rail: it is a development page, and a rail that lists our own
  // scaffolding is a rail that has stopped being the product's contents.
  assert.ok(!NAV_PATHS.includes('/gallery'));
});

test('academic settings has an address of its own', async () => {
  /*
   * It was a tab inside Settings first, which meant it had no address: the one
   * screen somebody gets sent to ("add 11-C before Monday") was the one screen
   * nobody could link to.
   */
  const html = await at('/settings/academic');
  assert.match(html, /Academic/);
  assert.match(html, /class="rail"/);
  // And it is the academic screen rather than the lists, which share a prefix.
  assert.ok(
    !html.includes('The lists your school picks from'),
    '/settings/academic must not render the lookup lists screen',
  );
});

// ------------------------------------------------------- which one is current

test('a path under /settings lights its own rail entry, not Settings', async () => {
  // The hazard of nesting the path: a prefix match would light both, and a rail
  // claiming the reader is in two sections at once is worse than one that is
  // wrong, because there is nothing to correct it against.
  const html = await at('/settings/academic');
  assert.equal(currentHref(html), '/settings/academic');
  assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1);
});

test('the rail marks the section the reader is actually on', async () => {
  // This is the half that was quietly broken. The rail read
  // window.location.pathname once at render, so under client navigation the
  // pathname the browser had loaded never changed and the highlight stayed
  // wherever the last full page load had put it.
  assert.ok(currentHref(await at('/students')) === '/students');
  assert.ok(currentHref(await at('/fees')) === '/fees');

  const fees = await at('/fees');
  // And only one at a time.
  assert.equal((fees.match(/aria-current="page"/g) ?? []).length, 1);
});

test('the dashboard is current only at the dashboard', async () => {
  // "/" is a prefix of every other path, so a prefix match makes the whole
  // rail permanently current. Dashboard has to match exactly.
  const dash = await at('/');
  assert.equal((dash.match(/aria-current="page"/g) ?? []).length, 1);
  assert.equal(currentHref(dash), '/');

  // "/" is a prefix of "/students", so a prefix match would light both.
  assert.equal(currentHref(await at('/students')), '/students');
});

test('a student profile keeps the Students section lit', async () => {
  // The reader has not left People by opening one of them, and a rail that
  // goes dark says they have.
  assert.equal(currentHref(await at('/students/student-003')), '/students');
});

test('signing in lands the platform team on its home, not on a school dashboard it cannot open', () => {
  assert.equal(landingFor(new Set(['platform_tenants', 'support'])), '/platform/home');
  assert.equal(landingFor(new Set(['student_records', 'platform_tenants'])), null, 'whoever can open the dashboard stays on it');
  assert.equal(landingFor(null), null, 'nobody has said: the dashboard, as before');
});

test('anybody else who cannot open the dashboard lands on the first screen the rail offers them', () => {
  const to = landingFor(new Set(['attendance']));
  assert.ok(to && to !== '/' && NAV_PATHS.includes(to), `landed on ${to}`);
  assert.equal(landingFor(new Set()), null, 'nothing to open: the refusal, which is the truth');
});
