import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * Reviews on the website (S4-PUB-20): the course page's list, a learner's own
 * review, and the studio's table - through the server code the route handlers
 * run, against a fake API, and the views the pages draw.
 *
 * What must hold: a query reaches the API only in known, checked keys; bad
 * stars or too many words are refused before the API is asked; a teacher
 * cannot write a learner's review, nor a learner read the studio's list; a
 * refunded purchase says so; nothing the page does not draw is passed on.
 */
const bff = await import('../dist-test/reviews/bff.js');
const { ReviewItem } = await import('../dist-test/reviews/course-reviews.js');
const { RatingBars, Stars } = await import('../dist-test/reviews/stars.js');
const { reviewStrings } = await import('../dist-test/reviews/strings.js');
const { averageOf, readPublicPage } = await import('../dist-test/reviews/model.js');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fresh = () => `${b64({ alg: 'EdDSA' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 900 })}.sig`;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const as = (kind) => ({ access: fresh(), refresh: 'rt.1', who: { name: 'Meera', kind } });

function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ method: init.method ?? 'GET', path: u.pathname, query: u.searchParams.toString(), body: init.body ? JSON.parse(init.body) : undefined });
    const respond = routes[`${init.method ?? 'GET'} ${u.pathname}`];
    return respond ? respond(u) : json({ message: 'no route' }, 404);
  };
  return { ctx: { baseUrl: 'http://api.test', fetch }, calls };
}

const P = '11111111-1111-4111-8111-111111111111';
const R = '22222222-2222-4222-8222-222222222222';
const review = (over = {}) => ({
  id: R,
  stars: 4,
  body: 'Clear and patient.',
  reviewerName: 'Meena',
  createdAt: '2026-10-28T10:00:00Z',
  editedAt: null,
  reply: null,
  status: 'visible',
  buyerPhone: '+919800000000',
  ...over,
});

test('the course page: only known, checked keys reach the API, and only drawn fields come back', async () => {
  const api = fakeApi({
    'GET /v1/market/courses/algebra-101/reviews': () =>
      json({ items: [review()], total: 1, page: 1, pageSize: 10, summary: { average: 4, count: 1, byStars: [0, 0, 0, 1, 0] }, internal: 'x' }),
  });
  const r = await bff.courseReviews('algebra-101', new URLSearchParams('page=2&pageSize=10&sort=highest&stars=4,5,9,4&withWords=true&evil=1&q=%20slow%20'), api.ctx);
  assert.equal(r.status, 200);
  assert.equal(api.calls[0].query, 'page=2&pageSize=10&sort=highest&q=slow&stars=4%2C5&withWords=true');
  assert.doesNotMatch(JSON.stringify(r.body), /9800000000|internal/);
  assert.deepEqual(r.body.summary.byStars, [0, 0, 0, 1, 0]);

  const bad = await bff.courseReviews('NOT A SLUG', new URLSearchParams(), api.ctx);
  assert.equal(bad.status, 404);
  assert.equal(api.calls.length, 1, 'a bad slug never reaches the API');
});

test('a learner writes a review: checked here first, sent as the API takes it, refunded said plainly', async () => {
  const quiet = fakeApi({});
  for (const [input, field] of [
    [{ stars: 0 }, 'stars'],
    [{ stars: 6 }, 'stars'],
    [{ stars: 2.5 }, 'stars'],
    [{ stars: 3, body: 'x'.repeat(2001) }, 'body'],
    [{ stars: 3, body: 7 }, 'body'],
  ]) {
    const r = await bff.writeReview(P, input, as('learner'), quiet.ctx);
    assert.deepEqual([r.status, r.body.field], [422, field], JSON.stringify(input));
  }
  assert.equal(quiet.calls.length, 0);
  assert.equal((await bff.writeReview(P, { stars: 5 }, as('teacher'), quiet.ctx)).status, 403);
  assert.equal((await bff.writeReview('nope', { stars: 5 }, as('learner'), quiet.ctx)).status, 404);

  const api = fakeApi({ [`PUT /v1/open/purchases/${P}/review`]: () => json(review({ stars: 5, body: 'Great' })) });
  const ok = await bff.writeReview(P, { stars: 5, body: '  Great  ' }, as('learner'), api.ctx);
  assert.equal(ok.status, 200);
  assert.deepEqual(api.calls[0].body, { stars: 5, body: 'Great' });
  assert.equal(ok.body.review.stars, 5);
  assert.doesNotMatch(JSON.stringify(ok.body), /9800000000/);

  const blank = fakeApi({ [`PUT /v1/open/purchases/${P}/review`]: () => json(review()) });
  await bff.writeReview(P, { stars: 3, body: '   ' }, as('learner'), blank.ctx);
  assert.equal(blank.calls[0].body.body, null, 'empty words are no words');

  const refunded = fakeApi({ [`PUT /v1/open/purchases/${P}/review`]: () => json({ message: 'refunded' }, 409) });
  assert.deepEqual((await bff.writeReview(P, { stars: 3 }, as('learner'), refunded.ctx)).body, { error: 'refunded' });
});

test('a learner reads and removes their review', async () => {
  const api = fakeApi({
    [`GET /v1/open/purchases/${P}/review`]: () => json({ courseTitle: 'Algebra', mayReview: true, review: review({ status: 'hidden' }) }),
    [`DELETE /v1/open/purchases/${P}/review`]: () => new Response(null, { status: 204 }),
  });
  const mine = await bff.myReview(P, as('learner'), api.ctx);
  assert.equal(mine.body.review.status, 'hidden');
  assert.equal(mine.body.mayReview, true);
  const gone = await bff.removeReview(P, as('learner'), api.ctx);
  assert.deepEqual([gone.status, gone.body.removed], [200, true]);
  assert.equal(api.calls.at(-1).method, 'DELETE');
});

test('the studio: a teacher’s list with its facets; a learner is refused; a reply is checked and sent', async () => {
  const api = fakeApi({
    'GET /v1/creator/reviews': () =>
      json({ items: [{ ...review(), entryId: P, courseTitle: 'Algebra' }], total: 31, page: 2, pageSize: 20, facets: { stars: [1, 2, 3, 4, 21], replied: 10, unreplied: 21 } }),
    [`PUT /v1/creator/reviews/${R}/reply`]: () => json({ ...review({ reply: { body: 'Thanks', sellerName: 'Asha', repliedAt: '2026-10-29T10:00:00Z' } }), entryId: P, courseTitle: 'Algebra' }),
  });
  const list = await bff.studioReviews(new URLSearchParams('page=2&replied=false&from=2026-10-01&to=bad&entryId=x&stars=1'), as('teacher'), api.ctx);
  assert.equal(list.status, 200);
  assert.equal(api.calls[0].query, 'page=2&stars=1&replied=false&from=2026-10-01');
  assert.deepEqual(list.body.facets, { stars: [1, 2, 3, 4, 21], replied: 10, unreplied: 21 });
  assert.equal(list.body.items[0].courseTitle, 'Algebra');

  assert.equal((await bff.studioReviews(new URLSearchParams(), as('learner'), api.ctx)).status, 403);
  assert.equal((await bff.replyToReview(R, { body: '   ' }, as('teacher'), api.ctx)).status, 422);
  assert.equal((await bff.replyToReview('nope', { body: 'Hi' }, as('teacher'), api.ctx)).status, 404);
  const replied = await bff.replyToReview(R, { body: ' Thanks ' }, as('teacher'), api.ctx);
  assert.equal(replied.status, 200);
  assert.deepEqual(api.calls.at(-1).body, { body: 'Thanks' });
  assert.equal(replied.body.review.reply.sellerName, 'Asha');
});

test('the pieces a page draws: a review with its reply, the bars, the stars', () => {
  const s = reviewStrings('en');
  const page = readPublicPage({ items: [review({ reply: { body: 'Thank you!', sellerName: 'Asha', repliedAt: '2026-10-29T00:00:00Z' }, editedAt: '2026-10-29T00:00:00Z' })], total: 1, page: 1, pageSize: 10, summary: { average: 4, count: 1, byStars: [0, 0, 0, 1, 0] } });
  const item = renderToString(createElement(ReviewItem, { r: page.items[0], s, locale: 'en' }));
  assert.match(item, /Meena/);
  assert.match(item, /Reply from Asha/);
  assert.match(item, /edited/);
  assert.match(item, /4 of 5 stars/);

  const bars = renderToString(createElement(RatingBars, { average: 4.3, byStars: [1, 0, 2, 5, 9], countLabel: s.ratingCount(17), picked: [5], onPick: () => undefined }));
  assert.match(bars, /4\.3/);
  assert.match(bars, /17 ratings/);
  assert.match(bars, /data-bar="5"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-bar="5"/);
  assert.equal(averageOf([1, 0, 2, 5, 9]), 4.2);
  assert.equal(averageOf([0, 0, 0, 0, 0]), null);

  const ta = reviewStrings('ta');
  assert.notEqual(ta.reviewsTitle, s.reviewsTitle, 'Tamil has its own words');
  assert.match(renderToString(createElement(Stars, { value: 3.5, label: 'x' })), /width:50%/, 'a half star is drawn half');
});
