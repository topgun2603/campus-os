import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * The public Shorts feed (S4-PUB-11): the first render of the feed and the
 * home page's rail, and reporting a short through this site's server.
 */
const { ShortsFeed } = await import('../dist-test/shorts/feed.js');
const { ShortsRail } = await import('../dist-test/views.js');
const { reportShort } = await import('../dist-test/shorts/bff.js');
const { stringsFor } = await import('../dist-test/i18n.js');

const t = stringsFor('en');
const ID = '0193f0a1-7c2e-7b1a-9d4e-1a2b3c4d5e6f';
const short = (over = {}) => ({
  id: ID,
  caption: 'The discriminant in 90 seconds',
  durationSeconds: 87,
  width: 1080,
  height: 1920,
  seller: { name: 'Meera Iyer', slug: 'meera-iyer-abc123', photoVersion: '2026-10-28T10:00:00.000Z' },
  course: { slug: 'quadratics-abc123', title: 'Quadratics made easy', totalPaise: 58882 },
  listedAt: '2026-10-28T10:00:00.000Z',
  thumbnailVersion: 'c123',
  ...over,
});

test('the feed draws each short with its teacher, caption, thumbnail and course', () => {
  const out = renderToString(createElement(ShortsFeed, { initial: { items: [short()], nextCursor: null }, locale: 'en', signedIn: false }));
  assert.match(out, /data-short="0193f0a1/);
  assert.match(out, /Meera Iyer/);
  assert.match(out, /The discriminant in 90 seconds/);
  assert.match(out, /\/shorts\/0193f0a1-7c2e-7b1a-9d4e-1a2b3c4d5e6f\/thumbnail\?v=c123/);
  assert.match(out, /href="\/courses\/quadratics-abc123"/);
  assert.match(out, /₹588\.82/);
  assert.match(out, /href="\/creators\/meera-iyer-abc123"/);
});

test('a short with no course and a teacher with no page draws without either', () => {
  const out = renderToString(
    createElement(ShortsFeed, { initial: { items: [short({ course: null, seller: { name: 'New Teacher', slug: null, photoVersion: null } })], nextCursor: null }, locale: 'en', signedIn: false }),
  );
  assert.doesNotMatch(out, /data-action="view-course"/);
  assert.doesNotMatch(out, /\/creators\//);
});

test('the home rail opens the feed on the short tapped', () => {
  const out = renderToString(createElement(ShortsRail, { shorts: [short()], t }));
  assert.match(out, /href="\/shorts\?start=0193f0a1-7c2e-7b1a-9d4e-1a2b3c4d5e6f"/);
  assert.match(out, /href="\/shorts"/);
});

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fresh = () => `${b64({ alg: 'EdDSA' })}.${b64({ name: 'Priya', exp: Math.floor(Date.now() / 1000) + 900 })}.sig`;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('a signed-in adult reports a short once; a visitor and a teacher are refused before the API', async () => {
  const calls = [];
  const ctx = {
    baseUrl: 'http://api.test',
    fetch: async (url, init) => {
      calls.push(JSON.parse(init.body));
      return calls.length === 1 ? json({ id: 'r1' }, 201) : json({ message: 'already' }, 409);
    },
  };
  const adult = { access: fresh(), refresh: 'rt', who: { name: 'Priya', kind: 'learner' } };
  assert.equal((await reportShort(ID, { reason: 'spam' }, adult, ctx)).status, 201);
  assert.deepEqual(calls[0], { reason: 'spam' });
  assert.equal((await reportShort(ID, { reason: 'spam' }, adult, ctx)).body.error, 'conflict');
  assert.equal((await reportShort(ID, { reason: 'bogus' }, adult, ctx)).status, 422);
  assert.equal((await reportShort(ID, { reason: 'spam' }, { who: null }, ctx)).status, 401);
  assert.equal((await reportShort(ID, { reason: 'spam' }, { ...adult, who: { name: 'Meera', kind: 'teacher' } }, ctx)).status, 403);
  assert.equal(calls.length, 2);
});
