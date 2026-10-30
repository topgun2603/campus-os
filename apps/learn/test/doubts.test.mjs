import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * Doubts on the website (S4-PUB-21): the learner's on their purchase and the
 * creator's in the studio, through the server code the route handlers run,
 * against a fake API, and the card a doubt is drawn as.
 *
 * What must hold: nothing reaches the API without its checks (ids, lengths,
 * the replay key); a query goes in known keys only; a teacher cannot write
 * as a learner nor a learner as the teacher; nothing the page does not draw
 * is passed on.
 */
const bff = await import('../dist-test/doubts/bff.js');
const { DoubtCard } = await import('../dist-test/doubts/player-doubts.js');
const { doubtStrings } = await import('../dist-test/doubts/strings.js');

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
    return respond ? respond() : json({ message: 'no route' }, 404);
  };
  return { ctx: { baseUrl: 'http://api.test', fetch }, calls };
}

const P = '11111111-1111-4111-8111-111111111111';
const D = '22222222-2222-4222-8222-222222222222';
const L = '33333333-3333-4333-8333-333333333333';
const doubt = (over = {}) => ({
  id: D,
  title: 'Why 2a?',
  body: 'Where does $2a$ come from?',
  authorName: 'Asha',
  mine: false,
  lessonId: L,
  lessonTitle: 'The formula',
  commentCount: 2,
  answered: true,
  status: 'visible',
  createdAt: '2026-10-29T10:00:00Z',
  lastActivityAt: '2026-10-29T11:00:00Z',
  phone: '+919800000000',
  ...over,
});
const thread = () => ({
  ...doubt(),
  comments: [{ id: 'c1', authorKind: 'creator', authorName: 'Meera teaches', mine: false, body: 'From completing the square.', isAnswer: true, createdAt: '2026-10-29T11:00:00Z' }],
  answeredCommentId: 'c1',
  mayMarkAnswer: false,
});

test('the learner list: known, checked keys only, and only what the page draws', async () => {
  const api = fakeApi({ [`GET /v1/open/purchases/${P}/doubts`]: () => json({ items: [doubt()], total: 9, page: 1, pageSize: 10, facets: { answered: 4, unanswered: 5 } }) });
  const r = await bff.listDoubts(P, new URLSearchParams(`page=1&pageSize=10&sort=most_comments&lessonId=${L}&answered=false&mine=true&evil=1&q=%20two%20`), as('learner'), api.ctx);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(api.calls[0].query, `page=1&pageSize=10&sort=most_comments&q=two&lessonId=${L}&answered=false&mine=true`);
  assert.deepEqual(r.body.facets, { answered: 4, unanswered: 5 });
  assert.doesNotMatch(JSON.stringify(r.body), /9800000000/);
  assert.equal((await bff.listDoubts('nope', new URLSearchParams(), as('learner'), api.ctx)).status, 404);
  assert.equal((await bff.listDoubts(P, new URLSearchParams(), as('teacher'), api.ctx)).status, 403);
});

test('asking and replying are checked here before the API is asked, and carry their replay key', async () => {
  const quiet = fakeApi({});
  for (const [input, field] of [
    [{ title: 'ab', body: 'x', idempotencyKey: 'k-12345678' }, 'title'],
    [{ title: 'Why 2a?', body: '   ', idempotencyKey: 'k-12345678' }, 'body'],
    [{ title: 'Why 2a?', body: 'x'.repeat(5001), idempotencyKey: 'k-12345678' }, 'body'],
    [{ title: 'Why 2a?', body: 'x', lessonId: 'lesson-1', idempotencyKey: 'k-12345678' }, 'lessonId'],
    [{ title: 'Why 2a?', body: 'x', idempotencyKey: 'short' }, 'idempotencyKey'],
  ]) {
    const r = await bff.askDoubt(P, input, as('learner'), quiet.ctx);
    assert.deepEqual([r.status, r.body.field], [422, field], JSON.stringify(input));
  }
  assert.equal((await bff.commentOnDoubt(P, D, { body: ' ', idempotencyKey: 'k-12345678' }, as('learner'), quiet.ctx)).status, 422);
  assert.equal((await bff.markDoubtAnswer(P, D, { commentId: 'c1' }, as('learner'), quiet.ctx)).status, 422);
  assert.equal((await bff.reportDoubt(P, D, { reason: 'rude' }, as('learner'), quiet.ctx)).status, 422);
  assert.equal(quiet.calls.length, 0);

  const api = fakeApi({
    [`POST /v1/open/purchases/${P}/doubts`]: () => json(thread(), 201),
    [`POST /v1/open/purchases/${P}/doubts/${D}/comments`]: () => json(thread(), 201),
    [`POST /v1/open/purchases/${P}/doubts/${D}/reports`]: () => json({ message: 'already' }, 409),
  });
  const asked = await bff.askDoubt(P, { title: '  Why 2a? ', body: ' Where? ', lessonId: L, idempotencyKey: 'k-12345678' }, as('learner'), api.ctx);
  assert.equal(asked.status, 201);
  assert.deepEqual(api.calls[0].body, { title: 'Why 2a?', body: 'Where?', lessonId: L, idempotencyKey: 'k-12345678' });
  assert.equal(asked.body.thread.comments[0].authorKind, 'creator');
  await bff.commentOnDoubt(P, D, { body: ' Thanks! ', idempotencyKey: 'k-87654321' }, as('learner'), api.ctx);
  assert.deepEqual(api.calls[1].body, { body: 'Thanks!', idempotencyKey: 'k-87654321' });
  const malformed = await bff.reportDoubt(P, D, { reason: 'spam', commentId: 'c1' }, as('learner'), api.ctx);
  assert.equal(malformed.status, 422, 'a malformed comment id is refused, not sent');
  const again = await bff.reportDoubt(P, D, { reason: 'spam' }, as('learner'), api.ctx);
  assert.deepEqual([again.status, again.body.error], [409, 'reported']);
});

test('the studio: a teacher list in checked keys; replies and the answer mark; a learner is refused', async () => {
  const api = fakeApi({
    'GET /v1/creator/doubts': () => json({ items: [{ ...doubt(), entryId: P, courseTitle: 'Quadratics' }], total: 1, page: 1, pageSize: 20, facets: { answered: 1, unanswered: 0 } }),
    [`POST /v1/creator/doubts/${D}/comments`]: () => json(thread(), 201),
    [`POST /v1/creator/doubts/${D}/answer`]: () => json(thread()),
  });
  const list = await bff.studioDoubts(new URLSearchParams(`answered=true&from=2026-10-01&to=never&entryId=${P}&sort=active`), as('teacher'), api.ctx);
  assert.equal(list.status, 200);
  assert.equal(api.calls[0].query, `sort=active&entryId=${P}&answered=true&from=2026-10-01`);
  assert.equal(list.body.items[0].courseTitle, 'Quadratics');
  assert.equal((await bff.studioDoubts(new URLSearchParams(), as('learner'), api.ctx)).status, 403);
  assert.equal((await bff.studioCommentOnDoubt(D, { body: 'Yes.', idempotencyKey: 'k-12345678' }, as('teacher'), api.ctx)).status, 200);
  const unmarked = await bff.studioMarkAnswer(D, { commentId: null }, as('teacher'), api.ctx);
  assert.equal(unmarked.status, 200);
  assert.deepEqual(api.calls.at(-1).body, { commentId: null });
});

test('a doubt card: who, when, replies, the lesson, answered', () => {
  const s = doubtStrings('en');
  const html = renderToString(createElement(DoubtCard, { d: { ...doubt(), mine: true }, s, onOpen: () => undefined }));
  assert.match(html, /Why 2a\?/);
  assert.match(html, /You/);
  assert.match(html, /2 replies/);
  assert.match(html, /About: The formula/);
  assert.match(html, /Answered/);
  assert.doesNotMatch(html, /\$2a\$/, 'the preview drops the maths markers');
  assert.notEqual(doubtStrings('hi').title, s.title);
});
