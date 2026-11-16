import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * The marketplace pages, rendered signed out from what the API returns.
 *
 * The route files only fetch and hand over; these render the same views with
 * a fake fetch, so every screen state is exercised without a Next runtime:
 * the happy pages, an empty catalogue, a search with no match, the API down,
 * the API refusing, and the skeletons.
 */
const { loadHome, loadSearch, loadCourse } = await import('../dist-test/load.js');
const { HomeView, SearchView, CourseView, CreatorView, HomeSkeleton, SearchSkeleton, CourseSkeleton, CreatorSkeleton } =
  await import('../dist-test/views.js');
const { getCreator, parseSearch, apiSearchParams, searchHref, rupees, coverIndex, monogram } = await import('../dist-test/market.js');
const { courseJsonLd, jsonLdText, describe } = await import('../dist-test/seo.js');
const { stringsFor, pickLocale, LOCALES, LANGUAGE_NAMES } = await import('../dist-test/i18n.js');
const { safeReturnPath } = await import('../dist-test/site.js');
const { robotsFor, buildSitemap } = await import('../dist-test/sitemap.js');

const t = stringsFor('en');
const html = (el) => renderToString(el);

const course = (over = {}) => ({
  id: '00000000-0000-4000-8000-000000000001',
  slug: 'physics-class-9',
  title: 'Physics for Class 9',
  summary: 'Motion, force and energy, one short lesson at a time.',
  classLabel: 'Class 9',
  subjectLabel: 'Physics',
  categorySlug: 'school-subjects',
  language: 'en',
  lessonCount: 24,
  pricePaise: 49900,
  gstRateBp: 1800,
  taxPaise: 8982,
  totalPaise: 58882,
  seller: { name: 'Meera Iyer', slug: 'meera-iyer' },
  listedAt: '2026-10-20T10:00:00.000Z',
  ...over,
});

const categories = { items: [{ slug: 'school-subjects', name: 'School subjects', courseCount: 3 }, { slug: 'exam-preparation', name: 'Exam preparation', courseCount: 0 }] };

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** A fake API: routes by path, records what was asked. */
function fakeApi(routes) {
  const calls = [];
  const fetch = async (url) => {
    const u = new URL(url);
    calls.push(u.pathname + u.search);
    for (const [prefix, respond] of routes) if (u.pathname.startsWith(prefix)) return respond(u);
    return json({ message: 'no route' }, 404);
  };
  return { opts: { baseUrl: 'http://api.test', fetch }, calls };
}

const down = { baseUrl: 'http://api.test', fetch: async () => { throw new TypeError('fetch failed'); } };

// ------------------------------------------------------------- happy pages

test('the home page renders signed out: hero search, categories, newest courses, structured data', async () => {
  const { opts, calls } = fakeApi([
    ['/v1/market/categories', () => json(categories)],
    ['/v1/market/courses', () => json({ items: [course(), course({ id: 'x2', slug: 'chemistry-basics', title: 'Chemistry basics' })], nextCursor: null })],
  ]);
  const data = await loadHome(opts);
  const out = html(createElement(HomeView, { data, t }));
  assert.match(out, /Learn from teachers who know your syllabus/);
  assert.match(out, /action="\/search"/);
  assert.match(out, /Physics for Class 9/);
  assert.match(out, /href="\/courses\/physics-class-9"/);
  assert.match(out, /School subjects/);
  assert.doesNotMatch(out, /Exam preparation/, 'an empty category is not offered');
  assert.match(out, /"@type":"WebSite"/);
  assert.match(out, /"@type":"ItemList"/);
  assert.match(out, /₹588\.82/);
  // No token, no cookie: every call is a plain signed-out catalogue read.
  assert.ok(calls.every((c) => c.startsWith('/v1/market/')));
});

test('the course page renders price with GST, the seller, and Course structured data', async () => {
  const { opts } = fakeApi([
    ['/v1/market/courses/physics-class-9', () => json(course())],
    ['/v1/market/creators/meera-iyer', () => json({ name: 'Meera Iyer', slug: 'meera-iyer', courseCount: 2, courses: [course(), course({ id: 'x3', slug: 'force-and-laws', title: 'Force and laws' })] })],
    ['/v1/market/categories', () => json(categories)],
  ]);
  const data = await loadCourse('physics-class-9', opts);
  assert.equal(data.more.length, 1, 'the course itself is not in "more from"');
  assert.equal(data.categoryName, 'School subjects');
  const out = html(createElement(CourseView, { data, t }));
  assert.match(out, /<h1[^>]*>Physics for Class 9<\/h1>/);
  assert.match(out, /href="\/creators\/meera-iyer"/);
  assert.match(out, /₹499/);
  assert.match(out, /GST \(18%\)/);
  assert.match(out, /₹89\.82/);
  assert.match(out, /Force and laws/);
  assert.match(out, /"@type":"Course"/);
  assert.match(out, /"@type":"BreadcrumbList"/);
});

test('the creator page lists their courses', async () => {
  const { opts } = fakeApi([['/v1/market/creators/meera-iyer', () => json({ name: 'Meera Iyer', slug: 'meera-iyer', courseCount: 1, courses: [course()] })]]);
  const out = html(createElement(CreatorView, { data: await getCreator('meera-iyer', opts), t }));
  assert.match(out, /Meera Iyer/);
  assert.match(out, /1 course on sale/);
  assert.match(out, /Physics for Class 9/);
  // No profile written yet: the monogram, no photo and no "About" card.
  assert.doesNotMatch(out, /\/creators\/meera-iyer\/photo/);
  assert.doesNotMatch(out, /About Meera Iyer/);
});

test('the creator page shows the teacher\'s photo, subjects and bio when they wrote them', async () => {
  const { opts } = fakeApi([
    [
      '/v1/market/creators/meera-iyer',
      () =>
        json({
          name: 'Meera Iyer',
          slug: 'meera-iyer',
          courseCount: 1,
          courses: [course()],
          bio: 'Fifteen years of CBSE physics.',
          subjects: ['Physics', 'Class 9 Science'],
          photoVersion: '2026-10-28T10:00:00.000Z',
        }),
    ],
  ]);
  const out = html(createElement(CreatorView, { data: await getCreator('meera-iyer', opts), t }));
  assert.match(out, /src="\/creators\/meera-iyer\/photo\?v=2026-10-28T10%3A00%3A00.000Z"/);
  assert.match(out, /About Meera Iyer/);
  assert.match(out, /Fifteen years of CBSE physics/);
  assert.match(out, /Class 9 Science/);
});

// ------------------------------------------------------------ empty states

test('an empty catalogue shows the empty state, not an empty grid', async () => {
  const { opts } = fakeApi([
    ['/v1/market/categories', () => json({ items: [] })],
    ['/v1/market/courses', () => json({ items: [], nextCursor: null })],
  ]);
  const out = html(createElement(HomeView, { data: await loadHome(opts), t }));
  assert.match(out, /data-state="empty"/);
  assert.match(out, /No courses yet/);
  assert.doesNotMatch(out, /course-card/);
});

test('a search with no match says so and offers to clear the filters', async () => {
  const { opts, calls } = fakeApi([
    ['/v1/market/categories', () => json(categories)],
    ['/v1/market/courses', () => json({ items: [], nextCursor: null })],
  ]);
  const data = await loadSearch({ q: 'zzzz', price: 'free' }, opts);
  const out = html(createElement(SearchView, { data, t }));
  assert.match(out, /data-state="noMatch"/);
  assert.match(out, /Nothing matches/);
  assert.match(out, /href="\/search"[^>]*>Clear search and filters/);
  const asked = calls.find((c) => c.startsWith('/v1/market/courses'));
  assert.match(asked, /q=zzzz/);
  assert.match(asked, /maxPricePaise=0/);
});

test('search results show the count, keep the facets, and page with the cursor', async () => {
  const { opts } = fakeApi([
    ['/v1/market/categories', () => json(categories)],
    ['/v1/market/courses', () => json({ items: [course()], nextCursor: 'bzI0' })],
  ]);
  const out = html(createElement(SearchView, { data: await loadSearch({ q: 'physics', category: 'school-subjects' }, opts), t }));
  assert.match(out, /Results for “physics”/);
  assert.match(out, /1\+ courses/);
  assert.match(out, /href="\/search\?q=physics&amp;category=school-subjects&amp;cursor=bzI0"/);
  // Each filter is a link to its own result page, the chosen one marked.
  assert.match(out, /href="\/search\?q=physics&amp;category=school-subjects" aria-current="true"/);
  assert.match(out, /href="\/search\?q=physics&amp;category=school-subjects&amp;price=free"/);
  // The active category can be removed on its own, keeping the words.
  assert.match(out, /href="\/search\?q=physics" aria-label="Remove filter: School subjects"/);
});

test('the site is light whatever the operating system prefers', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../app/globals.css', import.meta.url), 'utf8');
  const layout = await readFile(new URL('../app/layout.tsx', import.meta.url), 'utf8');
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(code, /prefers-color-scheme/, 'dark tokens are never applied by the media query');
  assert.match(code, /@custom-variant dark \(&:where\(\[data-theme='dark'\]/, 'dark: follows the attribute, not the OS');
  assert.match(code, /\[data-theme='dark'\] \{/, 'the dark values are kept for an explicit toggle');
  assert.match(layout, /data-theme="light"/);
  assert.doesNotMatch(layout.replace(/\/\/.*$/gm, ''), /prefers-color-scheme/);
});

// ------------------------------------------------------------ error states

test('the API down shows the error state on every page, never a crash', async () => {
  const home = html(createElement(HomeView, { data: await loadHome(down), t }));
  assert.match(home, /data-state="error"/);
  assert.match(home, /role="alert"/);
  assert.match(home, /Could not load the courses/);
  assert.match(home, /action="\/search"/, 'the hero search still works');

  const search = html(createElement(SearchView, { data: await loadSearch({ q: 'maths' }, down), t }));
  assert.match(search, /data-state="error"/);

  const page = html(createElement(CourseView, { data: await loadCourse('physics-class-9', down), t }));
  assert.match(page, /data-state="error"/);
  assert.match(page, /Try again/);

  const creator = html(createElement(CreatorView, { data: await getCreator('meera-iyer', down), t }));
  assert.match(creator, /data-state="error"/);
});

test('a 500, a 429 and a 403 each draw their own state', async () => {
  const status = (s) => fakeApi([['/', () => json({}, s)]]).opts;
  assert.match(html(createElement(SearchView, { data: await loadSearch({}, status(500)), t })), /data-state="error"/);
  assert.match(html(createElement(SearchView, { data: await loadSearch({}, status(429)), t })), /data-state="busy"/);
  assert.match(html(createElement(SearchView, { data: await loadSearch({}, status(403)), t })), /data-state="noPermission"/);
});

test('a course not on sale is not found, without asking the API for a bad slug', async () => {
  const { opts, calls } = fakeApi([]);
  assert.equal((await loadCourse('physics-class-9', opts)).course.kind, 'notFound');
  assert.equal((await loadCourse('../../admin', opts)).course.kind, 'notFound');
  assert.equal(calls.length, 1);
});

test('the skeletons render the same frame the pages fill', () => {
  for (const S of [HomeSkeleton, SearchSkeleton, CourseSkeleton, CreatorSkeleton]) {
    const out = html(createElement(S, { t }));
    assert.match(out, /aria-busy="true"/);
  }
  assert.match(html(createElement(HomeSkeleton, { t })), /course-grid/);
  assert.match(html(createElement(CourseSkeleton, { t })), /buy-card/);
});

// ---------------------------------------------------------------- the rest

test('search parameters are made safe before they reach the API', () => {
  const q = parseSearch({ q: '  fractions   class 6 ', category: 'Bad Slug!', language: 'fr', price: 'free', sort: 'relevance', cursor: '<x>' });
  assert.deepEqual(q, { q: 'fractions class 6', category: null, language: null, price: 'free', sort: 'relevance', cursor: null });
  assert.equal(parseSearch({ sort: 'relevance' }).sort, null, 'relevance needs words');
  const api = apiSearchParams({ ...q, price: '500to2000' });
  assert.equal(api.get('minPricePaise'), '50000');
  assert.equal(api.get('maxPricePaise'), '200000');
  assert.equal(searchHref(q, { price: null }), '/search?q=fractions+class+6&sort=relevance');
});

test('structured data cannot be broken out of by a seller', () => {
  const text = jsonLdText(courseJsonLd(course({ title: '</script><script>alert(1)</script>' })));
  assert.doesNotMatch(text, /<\/script>/);
  assert.equal(JSON.parse(text).name, '</script><script>alert(1)</script>');
  const ld = courseJsonLd(course());
  assert.equal(ld.offers.price, '588.82');
  assert.equal(ld.offers.priceCurrency, 'INR');
  assert.equal(ld.hasCourseInstance.courseMode, 'Online');
  assert.equal(courseJsonLd(course({ totalPaise: 0 })).offers.category, 'Free');
});

test('the language switch only ever returns to this site', () => {
  const origin = 'https://learn.example';
  assert.equal(safeReturnPath('https://learn.example/courses/a?x=1', origin), '/courses/a?x=1');
  assert.equal(safeReturnPath('https://evil.example/', origin), '/');
  assert.equal(safeReturnPath('https://learn.example//evil.example', origin), '/');
  assert.equal(safeReturnPath(null, origin), '/');
  assert.equal(pickLocale('ta'), 'ta');
  assert.equal(pickLocale('xx'), 'en');
  assert.equal(stringsFor('ta').searchHint, 'பாடங்களைத் தேடு');
  assert.equal(stringsFor('hi').showMore, t.showMore, 'an untranslated string falls back to English');
});

test('the language switch lists English, Tamil, Hindi, each in its own script', () => {
  assert.deepEqual([...LOCALES], ['en', 'ta', 'hi']);
  assert.deepEqual(LOCALES.map((l) => LANGUAGE_NAMES[l]), ['English', 'தமிழ்', 'हिन्दी']);
});

test('Tamil has every word Hindi has, and the rest falls back to English', () => {
  const en = stringsFor('en');
  const ta = stringsFor('ta');
  const hi = stringsFor('hi');
  const hindiKeys = Object.keys(hi).filter((k) => typeof hi[k] === 'string' && hi[k] !== en[k]);
  assert.ok(hindiKeys.length > 100, String(hindiKeys.length));
  for (const k of hindiKeys) {
    assert.notEqual(ta[k], en[k], `${k} is English in Tamil`);
    assert.match(ta[k], /[஀-௿]/, `${k} has no Tamil letters`);
  }
  for (const k of Object.keys(ta)) {
    if (typeof ta[k] === 'string') assert.doesNotMatch(ta[k], /[ऀ-ॿ]/, `${k} is in Hindi`);
  }
  assert.equal(ta.showMore, en.showMore, 'a word not yet in Tamil falls back to English');
  assert.equal(ta.retry, 'மீண்டும் முயல்க');
});

test('robots refuses crawling until the origin is configured', () => {
  assert.deepEqual(robotsFor(null).rules, [{ userAgent: '*', disallow: '/' }]);
  assert.equal(robotsFor(new URL('https://learn.example')).sitemap, 'https://learn.example/sitemap.xml');
});

test('the sitemap lists courses and sellers, and survives the API being down', async () => {
  const { opts } = fakeApi([
    ['/v1/market/categories', () => json(categories)],
    ['/v1/market/courses', () => json({ items: [course()], nextCursor: null })],
  ]);
  const urls = (await buildSitemap(opts)).map((e) => new URL(e.url).pathname + new URL(e.url).search);
  assert.ok(urls.includes('/courses/physics-class-9'));
  assert.ok(urls.includes('/creators/meera-iyer'));
  assert.ok(urls.includes('/search?category=school-subjects'));
  assert.ok(urls.includes('/teach'));
  assert.equal((await buildSitemap(down)).length, 3);
});

test('formatting: rupees, covers and monograms', () => {
  assert.equal(rupees(58882), '₹588.82');
  assert.equal(rupees(1_00_000_00), '₹1,00,000');
  assert.equal(coverIndex('physics-class-9'), coverIndex('physics-class-9'));
  assert.ok(coverIndex('a') >= 0 && coverIndex('a') < 6);
  assert.equal(monogram('Physics for Class 9'), 'PC');
  assert.equal(describe('word '.repeat(60)).length <= 160, true);
});
