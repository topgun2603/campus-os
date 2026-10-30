import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * The studio's Shorts (S4-PUB-10): the route handlers' logic against a fake
 * API, and the list's first render. A clip that cannot be a short never
 * reaches the API; the API's refusals reach the page in the studio's words.
 */
const bff = await import('../dist-test/studio/shorts-bff.js');
const { ShortsApp, ShortDetailApp, StateChip } = await import('../dist-test/studio/shorts-app.js');
const { shortsStrings } = await import('../dist-test/studio/shorts-strings.js');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fresh = () => `${b64({ alg: 'EdDSA' })}.${b64({ name: 'Meera', exp: Math.floor(Date.now() / 1000) + 900 })}.sig`;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const teacher = () => ({ access: fresh(), refresh: 'rt.1', who: { name: 'Meera', kind: 'teacher' } });
const learner = () => ({ access: fresh(), refresh: 'rt.1', who: { name: 'Priya', kind: 'learner' } });
const SITE = { origin: 'https://learn.example' };
const ID = '0193f0a1-7c2e-7b1a-9d4e-1a2b3c4d5e6f';

function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method ?? 'GET', path, body, headers: init.headers ?? {} });
    const respond = routes[`${init.method ?? 'GET'} ${path}`];
    return respond ? respond(body) : json({ message: 'no route' }, 404);
  };
  return { ctx: { baseUrl: 'http://api.test', fetch }, calls };
}

const apiShort = (over = {}) => ({
  id: ID,
  caption: 'The discriminant in 90 seconds',
  courseId: null,
  courseTitle: null,
  state: 'ready',
  problem: null,
  reviewNote: null,
  durationSeconds: 43,
  width: 1080,
  height: 1920,
  submittedAt: null,
  createdAt: '2026-10-28T10:00:00.000Z',
  thumbnailSeconds: 1,
  hasCover: false,
  thumbnailVersion: 'f1-abcdef',
  ...over,
});

test('a new short is created and its upload address opened, for this site’s origin', async () => {
  const { ctx, calls } = fakeApi({
    'POST /v1/creator/shorts': () => json(apiShort({ state: 'awaiting_upload' }), 201),
    [`POST /v1/creator/shorts/${ID}/upload`]: () => json({ shortId: ID, uploadUrl: 'https://upload.mux.test/abc', expiresAt: 'x' }, 201),
  });
  const r = await bff.startShort({ caption: '  The discriminant  ', durationSeconds: 42.6 }, teacher(), ctx, SITE);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.uploadUrl, 'https://upload.mux.test/abc');
  assert.deepEqual(calls[0].body, { caption: 'The discriminant', durationSeconds: 43 });
  assert.equal(calls[1].headers.origin, 'https://learn.example');
});

test('a clip over two minutes, no caption or a bad course never reach the API', async () => {
  const { ctx, calls } = fakeApi({});
  assert.equal((await bff.startShort({ caption: 'x', durationSeconds: 121 }, teacher(), ctx, SITE)).body.fields.file, 'tooLong');
  assert.equal((await bff.startShort({ caption: ' ', durationSeconds: 30 }, teacher(), ctx, SITE)).body.fields.caption, 'required');
  assert.equal((await bff.startShort({ caption: 'x', durationSeconds: 30, courseId: 'nope' }, teacher(), ctx, SITE)).body.fields.courseId, 'missing');
  assert.equal((await bff.startShort({ caption: 'x' }, teacher(), ctx, SITE)).body.fields.file, 'video');
  assert.equal(calls.length, 0);
});

test('a learner account has no studio shorts', async () => {
  const { ctx, calls } = fakeApi({});
  assert.equal((await bff.listShorts(new URLSearchParams(), learner(), ctx)).status, 403);
  assert.equal(calls.length, 0);
});

test('a locked short keeps the API’s reason; an unready one says what is missing', async () => {
  const { ctx } = fakeApi({
    [`POST /v1/creator/shorts/${ID}/submit`]: () => json({ message: 'This short is already in review.' }, 409),
    [`PATCH /v1/creator/shorts/${ID}`]: () => json({ message: 'Withdraw the short before changing it.' }, 409),
  });
  const sent = await bff.submitShort(ID, teacher(), ctx);
  assert.equal(sent.status, 409);
  assert.equal(sent.body.message, 'This short is already in review.');
  const changed = await bff.updateShort(ID, { caption: 'New' }, teacher(), ctx);
  assert.equal(changed.body.error, 'locked');
  assert.equal((await bff.updateShort(ID, { caption: '  ' }, teacher(), ctx)).body.fields.caption, 'required');
  assert.equal((await bff.updateShort('not-an-id', { caption: 'x' }, teacher(), ctx)).status, 404);
});

test('only the fields sent are changed, and the thumbnail time is rounded', async () => {
  const { ctx, calls } = fakeApi({ [`PATCH /v1/creator/shorts/${ID}`]: (body) => json(apiShort({ thumbnailSeconds: body.thumbnailSeconds ?? 1 })) });
  const r = await bff.updateShort(ID, { thumbnailSeconds: 12.3456 }, teacher(), ctx);
  assert.equal(r.status, 200);
  assert.deepEqual(calls[0].body, { thumbnailSeconds: 12.35 });
  await bff.updateShort(ID, { courseId: '' }, teacher(), ctx);
  assert.deepEqual(calls[1].body, { courseId: null });
});

test('a cover must be an image under 2 MB before it is sent', async () => {
  const { ctx, calls } = fakeApi({});
  assert.equal((await bff.setCover(ID, new Blob(['%PDF'], { type: 'application/pdf' }), teacher(), ctx)).status, 415);
  assert.equal((await bff.setCover(ID, new Blob([new Uint8Array(2 * 1024 * 1024 + 1)], { type: 'image/png' }), teacher(), ctx)).status, 413);
  assert.equal((await bff.setCover(ID, null, teacher(), ctx)).status, 422);
  assert.equal(calls.length, 0);
});

test('the API’s short is read field by field; something else is not a short', () => {
  assert.equal(bff.readShort({ id: ID, state: 'live' }).state, 'live');
  assert.equal(bff.readShort({ id: ID, state: 'bogus' }), null);
  assert.equal(bff.readShort(null), null);
});

test('the list and a short draw their loading state first; every state has words', () => {
  assert.match(renderToString(createElement(ShortsApp)), /data-state="loading"/);
  assert.match(renderToString(createElement(ShortDetailApp, { id: ID })), /data-state="loading"/);
  const ss = shortsStrings();
  for (const state of ['awaiting_upload', 'processing', 'needs_fixing', 'ready', 'in_review', 'live', 'rejected', 'withdrawn', 'delisted']) {
    const out = renderToString(createElement(StateChip, { ss, state }));
    assert.match(out, new RegExp(`data-state-chip="${state}"`));
    assert.ok(ss.stateLabel[state], state);
  }
});
