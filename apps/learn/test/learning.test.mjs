import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * My learning and the player (S4-PUB-04), through the same server code the
 * route handlers run against a fake API, and the same views the pages draw.
 *
 * What must hold: a course that is not this account's refuses playback and
 * draws the no-permission state; an expired playback grant is renewed and the
 * lesson carries on; offline draws the offline state; progress survives a
 * failure and is never sent twice for one lesson; every screen state renders.
 */
const bff = await import('../dist-test/learning/bff.js');
const model = await import('../dist-test/learning/model.js');
const { LibraryView, LibrarySkeleton } = await import('../dist-test/learning/library.js');
const { PlayerView, PlayerSkeleton, Curriculum, StageFailure } = await import('../dist-test/learning/player.js');
const { learnStrings } = await import('../dist-test/learning/strings.js');

const s = learnStrings('en');
const html = (el) => renderToString(el);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => `${b64({ alg: 'EdDSA' })}.${b64(claims)}.sig`;
const fresh = () => jwt({ name: 'Priya Sharma', exp: Math.floor(Date.now() / 1000) + 900 });
const json = (body, status = 200) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    calls.push({ method: init.method ?? 'GET', path, body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers ?? {} });
    for (const [key, respond] of Object.entries(routes)) {
      const [method, pattern] = key.split(' ');
      if (method === (init.method ?? 'GET') && new RegExp(`^${pattern}$`).test(path)) return respond(init);
    }
    return json({ message: 'no route' }, 404);
  };
  return { ctx: { baseUrl: 'http://api.test', fetch }, calls };
}
const session = () => ({ access: fresh(), refresh: 'rt.1', who: { name: 'Priya', kind: 'learner' } });
const down = { baseUrl: 'http://api.test', fetch: async () => { throw new TypeError('fetch failed'); } };

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const KID = '33333333-3333-4333-8333-333333333333';
const L = (n) => `00000000-0000-4000-8000-00000000000${n}`;

const purchase = (over = {}) => ({
  id: P1, courseId: 'c-1', courseTitle: 'Physics for Class 9', sellerName: 'Meera Iyer', learnerId: null,
  status: 'paid', access: true, paidAt: '2026-10-20T10:00:00.000Z', watchedBp: 3800, createdAt: '2026-10-20T10:00:00.000Z', ...over,
});
const lesson = (n, over = {}) => ({
  contentItemId: L(n), position: n, sectionTitle: n <= 2 ? 'Motion' : 'Force', title: `Lesson ${n}`, description: null,
  kind: 'video', durationSeconds: 600, required: true, lockedUntilPreviousComplete: false, hasMedia: true, progress: null, ...over,
});
const done = (n) => ({ contentItemId: L(n), furthestPositionMs: 600000, watchedMs: 600000, firstOpenedAt: '2026-10-21T00:00:00Z', completedAt: '2026-10-21T00:10:00Z' });
const part = (n, ms) => ({ contentItemId: L(n), furthestPositionMs: ms, watchedMs: ms, firstOpenedAt: '2026-10-21T00:00:00Z', completedAt: null });

// ------------------------------------------------------------ playback

test('a course that is not this account\'s refuses playback, and the player says so', async () => {
  for (const status of [404, 402]) {
    const { ctx } = fakeApi({
      [`GET /v1/open/purchases/${P2}/lessons/${L(1)}/playback`]: () => json({ message: 'no' }, status),
      [`GET /v1/open/purchases/${P2}/lessons`]: () => json({ message: 'no' }, status),
    });
    const lessons = await bff.lessons(P2, session(), ctx);
    assert.equal(lessons.body.error, 'notOwned', `lessons on ${status}`);
    assert.ok(lessons.status === 403 || lessons.status === 404);
    const play = await bff.playback(P2, L(1), session(), ctx);
    assert.equal(play.status === 403 || play.status === 404, true);
    if (status === 402) assert.equal(play.body.error, 'notOwned');
    assert.equal(play.body.url, undefined, 'no link handed out');
  }
  const page = html(createElement(PlayerView, { s, state: { kind: 'failed', error: 'notOwned' }, currentId: null }));
  assert.match(page, /data-state="noPermission"/);
  assert.match(page, /not in your library/);
  const stage = html(createElement(StageFailure, { s, error: 'notOwned' }));
  assert.match(stage, /data-state="noPermission"/);
});

test('a malformed id is refused before the API is asked', async () => {
  const { ctx, calls } = fakeApi({});
  assert.equal((await bff.lessons('../../admin', session(), ctx)).body.error, 'notOwned');
  assert.equal((await bff.playback(P1, 'x', session(), ctx)).body.error, 'notOwned');
  assert.equal(calls.length, 0);
});

test('a teacher account cannot use the player', async () => {
  const { ctx, calls } = fakeApi({});
  const r = await bff.library({ ...session(), who: { name: 'Meera', kind: 'teacher' } }, ctx);
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'forbidden');
  assert.equal(calls.length, 0);
});

test('the grant\'s own media route is served through this site; Mux passes; anything else is refused', async () => {
  assert.equal(bff.playableUrl('/v1/learning/media/eyJ0IjoiLi4uIn0.Zm9vYmFy'), '/api/learning/media/eyJ0IjoiLi4uIn0.Zm9vYmFy');
  assert.equal(bff.playableUrl('https://stream.mux.com/abc.m3u8?token=x'), 'https://stream.mux.com/abc.m3u8?token=x');
  assert.equal(bff.playableUrl('https://evil.example/x.m3u8'), null);
  assert.equal(bff.playableUrl('http://stream.mux.com/abc.m3u8'), null);
  assert.equal(bff.playableUrl('/v1/learning/media/../../admin'), null);
  assert.equal(bff.playableUrl('javascript:alert(1)'), null);

  const { ctx, calls } = fakeApi({
    [`GET /v1/open/purchases/${P1}/lessons/${L(1)}/playback`]: () =>
      json({ contentItemId: L(1), url: '/v1/learning/media/abcdefgh.ijkl', expiresAt: '2030-01-01T00:00:00Z', expiresInSeconds: 600, contentType: 'video/mp4', provider: 'file' }),
  });
  const r = await bff.playback(P1, L(1), session(), ctx);
  assert.equal(r.status, 200);
  assert.equal(r.body.url, '/api/learning/media/abcdefgh.ijkl');
  assert.match(calls[0].headers.authorization, /^Bearer /);
});

test('the media proxy passes the byte range and only a player\'s headers', async () => {
  let asked;
  const ctx = {
    baseUrl: 'http://api.test',
    fetch: async (url, init) => {
      asked = { url, range: init.headers.range };
      return new Response('abc', { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-2/10', 'set-cookie': 'x=1' } });
    },
  };
  const r = await bff.media('abcdefgh.ijkl', 'bytes=0-2', ctx);
  assert.equal(r.status, 206);
  assert.equal(asked.url, 'http://api.test/v1/learning/media/abcdefgh.ijkl');
  assert.equal(asked.range, 'bytes=0-2');
  assert.equal(r.headers.get('content-range'), 'bytes 0-2/10');
  assert.equal(r.headers.get('set-cookie'), null);
  assert.equal((await bff.media('../x', null, ctx)).status, 404);
});

test('an expired grant is renewed and the lesson carries on; a fresh one that fails is not retried', async () => {
  let clock = Date.parse('2026-10-28T10:00:00Z');
  let n = 0;
  const grant = (minutes) => ({
    contentItemId: L(1), url: `/api/learning/media/g${++n}xxxxxxx`, expiresAt: new Date(clock + minutes * 60000).toISOString(),
    expiresInSeconds: minutes * 60, contentType: 'video/mp4', provider: 'file',
  });
  const keeper = new model.GrantKeeper(async () => ({ ok: true, grant: grant(10) }), () => clock);
  const first = await keeper.current();
  assert.ok(first.ok);
  assert.equal(await keeper.afterError(), null, 'a failure inside the ten minutes is a real failure');
  assert.equal(n, 1);

  clock += 11 * 60000; // the lesson outlived its link
  const again = await keeper.afterError();
  assert.ok(again?.ok);
  assert.notEqual(again.grant.url, first.grant.url);
  assert.equal(keeper.renewals, 1);
  assert.equal(n, 2);

  // and within five seconds of the end counts as gone, so a request in flight does not land after it
  clock += 10 * 60000 - 4000;
  assert.equal(keeper.expired(), true);
});

// ------------------------------------------------------------ progress

test('progress is checked, then sent; a malformed batch never reaches the API', async () => {
  const { ctx, calls } = fakeApi({
    [`POST /v1/open/purchases/${P1}/progress`]: () => json({ records: [part(1, 5000)], watchedBp: 900 }),
  });
  const packet = { contentItemId: L(1), furthestPositionMs: 5000, watchedMs: 5000, completed: false, clientTs: new Date().toISOString(), idempotencyKey: 'k1' };
  const ok = await bff.progress(P1, { packets: [packet] }, session(), ctx);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.watchedBp, 900);
  assert.equal(ok.body.records[0].furthestPositionMs, 5000);
  for (const bad of [{}, { packets: [] }, { packets: [packet, packet] }, { packets: [{ ...packet, furthestPositionMs: -1 }] }, { packets: [{ ...packet, contentItemId: 'x' }] }]) {
    assert.equal((await bff.progress(P1, bad, session(), ctx)).body.error, 'fields');
  }
  assert.equal(calls.length, 1);
});

test('the progress queue keeps one packet per lesson, survives a failure, drops a refusal, and never rewinds', async () => {
  const sent = [];
  let answer = { ok: false, status: 0 };
  const store = model.memoryStore();
  const q = new model.ProgressQueue(P1, async (packets) => {
    sent.push(packets);
    return answer;
  }, store);
  q.seed(lesson(1, { progress: part(1, 60000) }));
  q.note(L(1), 30000, 1000); // a seek back: the high-water mark stays
  q.note(L(1), 70000, 1000);
  q.note(L(1), 71000, 1000);
  assert.equal(q.waiting, 1, 'one packet per lesson');
  assert.equal(store.load().length, 1, 'kept in the store, for a reload');

  assert.equal((await q.flush()).result, 'failed');
  assert.equal(q.waiting, 1, 'a failure keeps the packet');
  const key = sent[0][0].idempotencyKey;
  answer = { ok: true, result: { records: [part(1, 71000)], watchedBp: 1200 } };
  assert.equal((await q.flush()).result, 'saved');
  assert.equal(sent[1][0].idempotencyKey, key, 'the retry is the same packet');
  assert.equal(sent[1][0].furthestPositionMs, 71000);
  assert.ok(sent[1][0].watchedMs >= 62000, 'the tally adds to what was on file');
  assert.equal(q.waiting, 0);
  assert.equal(store.load().length, 0);
  assert.equal((await q.flush()).result, 'idle');

  q.note(L(2), 1000, 1000, true);
  answer = { ok: false, status: 403 };
  assert.equal((await q.flush()).result, 'refused');
  assert.equal(q.waiting, 0, 'a refusal is dropped, not retried forever');

  const reloaded = new model.ProgressQueue(P1, async () => answer, model.memoryStore());
  assert.equal(reloaded.waiting, 0);
});

test('progress made offline is still there after a reload', () => {
  const store = model.memoryStore();
  const a = new model.ProgressQueue(P1, async () => ({ ok: false, status: 0 }), store);
  a.note(L(3), 9000, 9000);
  const b = new model.ProgressQueue(P1, async () => ({ ok: false, status: 0 }), store);
  assert.equal(b.waiting, 1);
});

// --------------------------------------------------------------- model

test('continue, next and locks follow the course', () => {
  const lessons = [lesson(1, { progress: done(1) }), lesson(2, { progress: part(2, 120000) }), lesson(3), lesson(4, { lockedUntilPreviousComplete: true })];
  assert.equal(model.continueLesson(lessons)?.contentItemId, L(2), 'the started lesson');
  assert.equal(model.continueLesson(lessons, L(3))?.contentItemId, L(3), 'the one last opened on this device');
  assert.equal(model.continueLesson(lessons, L(1))?.contentItemId, L(2), 'not a finished one');
  assert.equal(model.continueLesson(lessons, L(4))?.contentItemId, L(2), 'not a locked one');
  assert.equal(model.isLocked(lessons, 3), true);
  assert.equal(model.lessonState(lessons, 0), 'done');
  assert.equal(model.lessonState(lessons, 1), 'started');
  assert.equal(model.lessonState(lessons, 3), 'locked');
  assert.equal(model.nextLesson(lessons, L(2))?.contentItemId, L(3));
  assert.equal(model.nextLesson(lessons, L(4)), null);
  assert.equal(model.previousLesson(lessons, L(1)), null);
  assert.equal(model.resumeAt(part(2, 120000)), 115000);
  assert.equal(model.resumeAt(done(1)), 0);
  const groups = model.sections(lessons);
  assert.deepEqual(groups.map((g) => [g.title, g.items.length, g.done]), [['Motion', 2, 1], ['Force', 2, 0]]);
  const all = lessons.map((l) => ({ ...l, progress: done(Number(l.contentItemId.slice(-1))) }));
  assert.equal(model.continueLesson(all)?.contentItemId, L(1), 'all done: from the top');
});

test('the learner switch: the account holder, then each child; failed payments never show', () => {
  const library = {
    purchases: [purchase(), purchase({ id: P2, learnerId: KID, watchedBp: 0 }), purchase({ id: 'f', status: 'failed' })],
    children: [{ id: KID, fullName: 'Aarav Sharma', gradeLabel: 'Class 6' }],
  };
  assert.deepEqual(model.learnerTabs(library, 'Priya').map((t) => [t.id, t.count]), [['self', 1], [KID, 1]]);
  assert.equal(model.defaultLearner(library, KID), KID);
  assert.equal(model.defaultLearner(library, 'gone'), 'self');
  assert.equal(model.defaultLearner({ ...library, purchases: [library.purchases[1]] }, null), KID);
  const recent = { [P2]: { lessonId: L(1), at: 5 } };
  assert.equal(model.pickContinue(library.purchases, recent)?.id, P2);
  assert.equal(model.pickContinue(library.purchases)?.id, P1, 'furthest along when nothing was opened here');
  assert.equal(model.stageOf(purchase({ watchedBp: 10000 })), 'complete');
  assert.equal(model.stageOf(purchase({ status: 'refunded', access: false })), 'refunded');
});

test('the library reads purchases and the family with one session use', async () => {
  const { ctx, calls } = fakeApi({
    'GET /v1/open/purchases': () => json([purchase(), { junk: true }]),
    'GET /v1/open/family': () => json({ id: 'f', displayName: 'Sharma', children: [{ id: KID, fullName: 'Aarav Sharma', gradeLabel: null, consentId: 'c' }] }),
  });
  const stale = { ...session(), access: jwt({ exp: 1 }) };
  const refresh = () => json({ accessToken: fresh(), refreshToken: 'rt.2', expiresIn: 900 });
  ctx.fetch = ((inner) => async (url, init = {}) => (new URL(url).pathname === '/v1/auth/refresh' ? (calls.push({ path: 'refresh' }), refresh()) : inner(url, init)))(ctx.fetch);
  const r = await bff.library(stale, ctx);
  assert.equal(r.status, 200);
  assert.equal(r.body.purchases.length, 1, 'a malformed row is dropped');
  assert.equal(r.body.children[0].fullName, 'Aarav Sharma');
  assert.equal(calls.filter((c) => c.path === 'refresh').length, 1, 'one refresh, not one per call');
  assert.ok(r.cookies.some((c) => c.name === 'learn_rt' && c.value === 'rt.2'));
});

test('the API down is unreachable, and a refused refresh ends the session', async () => {
  assert.equal((await bff.library(session(), down)).body.error, 'unreachable');
  const { ctx } = fakeApi({ 'POST /v1/auth/refresh': () => json({}, 401) });
  const r = await bff.library({ ...session(), access: undefined }, ctx);
  assert.equal(r.body.error, 'expired');
  assert.ok(r.cookies.every((c) => c.options.maxAge === 0));
});

// -------------------------------------------------------------- states

test('My learning draws all five states', () => {
  const ready = { kind: 'ready', library: { purchases: [purchase(), purchase({ id: P2, status: 'pending', access: false })], children: [{ id: KID, fullName: 'Aarav', gradeLabel: null }] } };
  const page = html(createElement(LibraryView, { s, state: ready, selfName: 'Priya', learner: 'self', cont: { purchase: purchase(), lesson: lesson(2), index: 1, total: 4, secondsLeft: 1500 } }));
  assert.match(page, /data-state="ready"/);
  assert.match(page, /Continue where you left off/);
  assert.match(page, /Lesson 2 of 4/);
  assert.match(page, /38% complete/);
  assert.match(page, /Payment pending/);
  assert.match(page, /Aarav/);
  assert.match(page, new RegExp(`/learn/${P1}`));

  assert.match(html(createElement(LibraryView, { s, state: { kind: 'loading' }, selfName: 'Priya', learner: 'self', cont: null })), /data-state="loading"/);
  assert.match(html(createElement(LibrarySkeleton, { label: 'x' })), /aria-busy="true"/);
  const empty = html(createElement(LibraryView, { s, state: { kind: 'ready', library: { purchases: [], children: [] } }, selfName: 'Priya', learner: 'self', cont: null }));
  assert.match(empty, /data-state="empty"/);
  assert.match(empty, /\/family\/add/);
  const kidEmpty = html(createElement(LibraryView, { s, state: { kind: 'ready', library: { purchases: [purchase()], children: [{ id: KID, fullName: 'Aarav', gradeLabel: null }] } }, selfName: 'Priya', learner: KID, cont: null }));
  assert.match(kidEmpty, /Nothing for Aarav yet/);
  const offline = html(createElement(LibraryView, { s, state: { kind: 'failed', error: 'offline' }, selfName: 'Priya', learner: 'self', cont: null }));
  assert.match(offline, /data-state="offline"/);
  assert.match(offline, /You are offline/);
  assert.match(html(createElement(LibraryView, { s, state: { kind: 'failed', error: 'server' }, selfName: 'P', learner: 'self', cont: null })), /data-state="error"/);
  assert.match(html(createElement(LibraryView, { s, state: { kind: 'failed', error: 'forbidden' }, selfName: 'P', learner: 'self', cont: null })), /data-state="noPermission"/);
});

test('the player draws all five states, with ticks in the curriculum', () => {
  const course = { purchaseId: P1, courseTitle: 'Physics for Class 9', sellerName: 'Meera Iyer', watchedBp: 3800, lessons: [lesson(1, { progress: done(1) }), lesson(2, { progress: part(2, 60000) }), lesson(3), lesson(4, { lockedUntilPreviousComplete: true })] };
  const page = html(createElement(PlayerView, { s, state: { kind: 'ready', course }, currentId: L(2) }));
  assert.match(page, /data-state="ready"/);
  assert.match(page, /Lesson 2 of 4/);
  assert.match(page, /1 of 4 done/);
  assert.match(page, /Course content/);
  assert.match(page, /data-lesson-state="done"/);
  assert.match(page, /data-lesson-state="locked"/);
  assert.match(page, /aria-current="true"/);
  assert.match(page, /Next lesson/);

  assert.match(html(createElement(PlayerView, { s, state: { kind: 'loading' }, currentId: null })), /data-state="loading"/);
  assert.match(html(createElement(PlayerSkeleton, { label: 'x' })), /aria-busy="true"/);
  assert.match(html(createElement(PlayerView, { s, state: { kind: 'ready', course: { ...course, lessons: [] } }, currentId: null })), /data-state="empty"/);
  const offline = html(createElement(PlayerView, { s, state: { kind: 'failed', error: 'offline' }, currentId: null }));
  assert.match(offline, /data-state="offline"/);
  assert.match(html(createElement(StageFailure, { s, error: 'offline' })), /data-state="offline"/);
  assert.match(html(createElement(PlayerView, { s, state: { kind: 'failed', error: 'server' }, currentId: null })), /data-state="error"/);
  assert.match(html(createElement(StageFailure, { s, error: 'processing' })), /being prepared/);
  assert.match(html(createElement(Curriculum, { s, lessons: course.lessons, currentId: L(1) })), /2 of 4|1 of 4 done/);
});

test('numbers read well', () => {
  assert.equal(model.clock(3725000), '1:02:05');
  assert.equal(model.clock(65000), '1:05');
  assert.equal(model.minutes(4500), '1 hr 15 min');
  assert.equal(model.minutes(null), null);
  assert.equal(model.percent(1250), 13);
  assert.equal(model.percent(20000), 100);
});

// ------------------------------------------------------- vertical lessons (S4-PUB-12)

test('a lesson’s shape comes through from the API, and anything else reads as unknown', async () => {
  const { ctx } = fakeApi({
    [`GET /v1/open/purchases/${P2}/lessons`]: () =>
      json({
        purchaseId: P2,
        courseTitle: 'Physics',
        sellerName: 'Meera Iyer',
        watchedBp: 0,
        lessons: [lesson(1, { orientation: 'vertical' }), lesson(2, { orientation: 'horizontal' }), lesson(3, { orientation: 'sideways' }), lesson(4)],
      }),
  });
  const r = await bff.lessons(P2, session(), ctx);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(
    r.body.lessons.map((l) => l.orientation),
    ['vertical', 'horizontal', null, null],
  );
});

// -------------------------------------------------------- file lessons (S4-PUB-13)

const { FileStage } = await import('../dist-test/learning/player.js');
const fileGrant = (contentType) => ({
  contentItemId: 'c1',
  url: '/api/learning/media/g1',
  expiresAt: '2026-10-29T10:00:00Z',
  expiresInSeconds: 600,
  contentType,
  durationSeconds: null,
  provider: 'file',
});

test('a PDF lesson reads inline, with open and download', () => {
  const out = html(createElement(FileStage, { s: learnStrings('en'), title: 'Worksheet 4', grant: fileGrant('application/pdf') }));
  assert.match(out, /data-file="pdf"/);
  assert.match(out, /<iframe[^>]*src="\/api\/learning\/media\/g1"/);
  assert.match(out, /download="Worksheet 4\.pdf"/);
  assert.match(out, /Open in a new tab/);
});

test('a picture shows; slides and documents are a download card', () => {
  const img = html(createElement(FileStage, { s: learnStrings('en'), title: 'Diagram', grant: fileGrant('image/png') }));
  assert.match(img, /data-file="image"/);
  assert.match(img, /<img[^>]*alt="Diagram"/);
  const pptx = html(createElement(FileStage, { s: learnStrings('en'), title: 'Slides: week 1', grant: fileGrant('application/vnd.openxmlformats-officedocument.presentationml.presentation') }));
  assert.match(pptx, /data-state="file"/);
  assert.match(pptx, /A PPTX file to read/);
  assert.match(pptx, /download="Slides {1,2}week 1\.pptx"/, 'the colon a file name cannot hold is gone');
  assert.doesNotMatch(pptx, /<iframe/);
});

// -------------------------------------------------------- text lessons (S4-PUB-14)

const { LessonText } = await import('../dist-test/learning/lesson-text.js');
const PIC = 'cccccccc-0000-4000-8000-000000000001';

test('a text lesson is typeset: headings, a table, formulas by KaTeX, its own picture, no HTML', () => {
  const body = [
    '# Roots',
    'For $b^2 - 4ac < 0$ there are none.',
    '| a | b |\n| --- | --- |\n| 1 | 2 |',
    `![Graph](image:${PIC})`,
    '<script>alert(1)</script>',
    '[NCERT](https://ncert.nic.in)',
  ].join('\n\n');
  const out = html(createElement(LessonText, { body, images: { [PIC]: '/v1/learning/media/g.9' } }));
  assert.match(out, /<h1[^>]*>Roots<\/h1>/);
  assert.match(out, /class="katex"/, 'the formula is drawn by KaTeX');
  assert.match(out, /<table/);
  assert.match(out, /<img[^>]*src="\/api\/learning\/media\/g\.9"[^>]*alt="Graph"|<img[^>]*alt="Graph"[^>]*src="\/api\/learning\/media\/g\.9"/);
  assert.doesNotMatch(out, /<script/);
  assert.match(out, /href="https:\/\/ncert\.nic\.in"[^>]*target="_blank"|target="_blank"[^>]*href="https:\/\/ncert\.nic\.in"/);
});

test('a picture with no link is left out, not drawn broken', () => {
  const out = html(createElement(LessonText, { body: `![Lost](image:${PIC})`, images: {} }));
  assert.doesNotMatch(out, /<img/);
});

test('the learner\'s text lesson comes through with its pictures served by this site', async () => {
  const purchase = 'dddddddd-0000-4000-8000-000000000001';
  const lesson = 'eeeeeeee-0000-4000-8000-000000000001';
  const ctx = {
    baseUrl: 'http://api.test',
    fetch: async (url) => {
      assert.equal(new URL(url).pathname, `/v1/open/purchases/${purchase}/lessons/${lesson}/text`);
      return new Response(JSON.stringify({ contentItemId: lesson, body: '# Hi', version: 2, wordCount: 1, images: [{ id: PIC, url: '/v1/learning/media/eyJ0IjoiYSJ9.c2lnbmF0dXJlX3NpZ25hdHVyZQ' }], secret: 'x' }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  };
  const session = { access: `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 900 })).toString('base64url')}.s`, refresh: 'r', who: { name: 'Asha', kind: 'learner' } };
  const r = await bff.lessonText(purchase, lesson, session, ctx);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body, { body: '# Hi', version: 2, wordCount: 1, images: { [PIC]: '/api/learning/media/eyJ0IjoiYSJ9.c2lnbmF0dXJlX3NpZ25hdHVyZQ' } });
});

// -------------------------------------------------------- quizzes (S4-PUB-15)

const { QuizQuestions, QuizResultView } = await import('../dist-test/learning/quiz-view.js');
const qs = [
  { id: 'q1', kind: 'single', prompt: 'Pick one', options: [{ id: 'a', text: 'One' }, { id: 'b', text: 'Two' }], points: 1 },
  { id: 'q2', kind: 'multiple', prompt: 'Pick some', options: [{ id: 'a', text: 'Red' }, { id: 'b', text: 'Blue' }], points: 2 },
  { id: 'q3', kind: 'true_false', prompt: 'Sky is blue', options: [], points: 1 },
  { id: 'q4', kind: 'short', prompt: 'Name it', options: [], points: 1 },
];

test('a quiz draws every kind, the chosen answers checked, and nothing of a key', () => {
  const out = html(createElement(QuizQuestions, { t: learnStrings('en'), questions: qs, answers: { q1: 'b', q2: ['a'], q3: false, q4: 'x' } }));
  assert.match(out, /Question 1 of 4/);
  assert.match(out, /role="radio" aria-checked="true" data-option="b"/);
  assert.match(out, /role="checkbox" aria-checked="true" data-option="a"/);
  assert.match(out, /aria-checked="true" data-option="false"/);
  assert.match(out, /value="x"/);
  assert.match(out, /Choose every right answer/);
});

test('the result says the score, each question right or wrong, the key and the explanation', () => {
  const result = {
    attemptId: 'a1',
    scorePct: 40,
    earned: 2,
    total: 5,
    passed: false,
    attemptsLeft: 1,
    questions: [
      { id: 'q1', right: false, yourAnswer: 'b', correctOptions: ['a'], correctAnswer: null, acceptedAnswers: [], explanation: 'Because one.' },
      { id: 'q2', right: true, yourAnswer: ['a'], correctOptions: ['a'], correctAnswer: null, acceptedAnswers: [], explanation: null },
      { id: 'q3', right: false, yourAnswer: null, correctOptions: [], correctAnswer: true, acceptedAnswers: [], explanation: null },
      { id: 'q4', right: false, yourAnswer: 'y', correctOptions: [], correctAnswer: null, acceptedAnswers: ['Name', 'the name'], explanation: null },
    ],
  };
  const out = html(createElement(QuizResultView, { t: learnStrings('en'), questions: qs, result, passMarkPct: 60, onRetry: () => {} }));
  assert.match(out, /You scored 40%/);
  assert.match(out, /Not passed yet. 60% passes/);
  assert.match(out, /1 attempt left/);
  assert.match(out, /data-reveal="q1" data-right="false"/);
  assert.match(out, /Right answer:[^]*?One/);
  assert.match(out, /Because one\./);
  assert.match(out, /No answer/);
  assert.match(out, /Name \/ the name/);
  assert.match(out, /Try again/);
});

test('the learner quiz and a hand-in go through the BFF; out of attempts is said so', async () => {
  const purchase = 'dddddddd-0000-4000-8000-000000000001';
  const lesson = 'eeeeeeee-0000-4000-8000-000000000002';
  const exp = Math.floor(Date.now() / 1000) + 900;
  const session = { access: `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.s`, refresh: 'r', who: { name: 'Asha', kind: 'learner' } };
  const sent = [];
  const ctx = (status, body) => ({
    baseUrl: 'http://api.test',
    fetch: async (url, init = {}) => {
      sent.push({ path: new URL(url).pathname, body: init.body ? JSON.parse(init.body) : null });
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    },
  });
  const quiz = await bff.lessonQuiz(purchase, lesson, session, ctx(200, { version: 1, passMarkPct: 60, maxAttempts: null, attemptsUsed: 0, attemptsLeft: null, best: null, questions: qs }));
  assert.equal(quiz.status, 200);
  assert.equal(quiz.body.questions.length, 4);
  assert.equal(sent.at(-1).path, `/v1/open/purchases/${purchase}/lessons/${lesson}/quiz`);

  const noKey = await bff.submitQuiz(purchase, lesson, { answers: {} }, session, ctx(200, {}));
  assert.equal(noKey.status, 422, 'an attempt needs its key');
  const done = await bff.submitQuiz(purchase, lesson, { answers: { q1: 'a' }, idempotencyKey: 'k-1' }, session, ctx(200, { attemptId: 'x', scorePct: 100, earned: 1, total: 1, passed: true, attemptsLeft: null, questions: [] }));
  assert.equal(done.status, 200);
  assert.deepEqual(sent.at(-1).body, { answers: { q1: 'a' }, idempotencyKey: 'k-1' });
  const none = await bff.submitQuiz(purchase, lesson, { answers: {}, idempotencyKey: 'k-2' }, session, ctx(409, { message: 'used' }));
  assert.deepEqual([none.status, none.body.error], [409, 'noAttempts']);
});

// -------------------------------------------------------- assignments (S4-PUB-16)

test('handing in: checked here, passed through as multipart, a passed assignment refused', async () => {
  const purchase = 'dddddddd-0000-4000-8000-000000000001';
  const lesson = 'eeeeeeee-0000-4000-8000-000000000003';
  const exp = Math.floor(Date.now() / 1000) + 900;
  const session = { access: `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.s`, refresh: 'r', who: { name: 'Asha', kind: 'learner' } };
  const sent = [];
  const ctx = (status, body) => ({
    baseUrl: 'http://api.test',
    fetch: async (url, init = {}) => {
      sent.push({ path: new URL(url).pathname, body: init.body, headers: init.headers });
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    },
  });
  const pdf = new Blob(['%PDF'], { type: '' });
  const quiet = ctx(200, {});
  const cases = [
    [{ body: ' ', files: [], idempotencyKey: 'k' }, 'empty'],
    [{ body: null, files: [{ blob: new Blob(['x'], { type: 'text/html' }), name: 'x.html' }], idempotencyKey: 'k' }, 'type'],
    [{ body: null, files: Array.from({ length: 6 }, (_, i) => ({ blob: pdf, name: `${i}.pdf` })), idempotencyKey: 'k' }, 'tooMany'],
  ];
  for (const [input, field] of cases) {
    const r = await bff.handInAssignment(purchase, lesson, input, session, quiet);
    assert.deepEqual([r.status, r.body.field], [422, field]);
  }
  assert.equal(sent.length, 0, 'nothing sent for a refusal');

  const ok = await bff.handInAssignment(purchase, lesson, { body: ' x = 3 ', files: [{ blob: pdf, name: 'work.pdf' }], idempotencyKey: 'k-1' }, session, ctx(201, { brief: 'Do', state: 'submitted', rounds: [{ id: 'r1', round: 1, state: 'submitted', body: 'x = 3', files: [{ id: 'f', name: 'work.pdf', contentType: 'application/pdf', size: 4, url: '/v1/learning/media/g.5' }], submittedAt: '2026-10-29T10:00:00Z' }] }));
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const last = sent.at(-1);
  assert.equal(last.path, `/v1/open/purchases/${purchase}/lessons/${lesson}/assignment/submissions`);
  assert.ok(last.body instanceof FormData);
  assert.equal(last.body.get('body'), 'x = 3');
  assert.equal(last.body.get('idempotencyKey'), 'k-1');
  assert.equal(last.body.get('files').type, 'application/pdf', 'the type from the extension');
  assert.equal(last.headers['content-type'], undefined, 'the form sets its own boundary');
  assert.equal(ok.body.rounds[0].files[0].url, '/api/learning/media/g.5');

  const done = await bff.handInAssignment(purchase, lesson, { body: 'more', files: [], idempotencyKey: 'k-2' }, session, ctx(409, { message: 'passed' }));
  assert.deepEqual([done.status, done.body.error], [409, 'passed']);
});

// ------------------------------------------------------------- a refund (S4-PUB-25)

test('a refund: which way it would go, read from the purchase, and one request per purchase', async () => {
  const read = (over) => model.refundOffer({ ...purchase(), refundable: false, refundableUntil: null, refundRefusal: null, refundRequestStatus: null, totalPaise: 49900, ...over });
  assert.deepEqual(read({ refundable: true }), { kind: 'ask', route: 'policy' });
  assert.deepEqual(read({ refundRefusal: 'window_closed' }), { kind: 'ask', route: 'dispute' });
  assert.deepEqual(read({ refundRequestStatus: 'open' }), { kind: 'asked', status: 'open' });
  assert.deepEqual(read({ status: 'pending', access: false }), { kind: 'none' });

  // The library passes the refund fields through, and only the known words.
  const { ctx } = fakeApi({
    'GET /v1/open/purchases': () => json([purchase({ refundable: true, refundableUntil: '2026-10-27T10:00:00.000Z', totalPaise: 49900, refundRefusal: 'nonsense', refundRequestStatus: 'open' })]),
    'GET /v1/open/family': () => json({ children: [] }),
  });
  const lib = await bff.library(session(), ctx);
  const p = lib.body.purchases[0];
  assert.equal(p.refundable, true);
  assert.equal(p.totalPaise, 49900);
  assert.equal(p.refundRefusal, null);
  assert.equal(p.refundRequestStatus, 'open');
});

test('asking for a refund: the reason is checked here, sent once, and each refusal has its own word', async () => {
  const sent = [];
  const { ctx, calls } = fakeApi({
    [`POST /v1/open/purchases/${P1}/refund`]: (init) => {
      sent.push(JSON.parse(init.body));
      return json({ id: 'r1', status: 'refunding', route: 'policy', purchaseId: P1 }, 201);
    },
  });
  const short = await bff.askRefund(P1, { reason: ' a ' }, session(), ctx);
  assert.equal(short.body.error, 'fields');
  assert.equal(calls.length, 0, 'nothing sent for a reason that is too short');
  assert.equal((await bff.askRefund('not-a-uuid', { reason: 'Not as described' }, session(), ctx)).body.error, 'notOwned');

  const ok = await bff.askRefund(P1, { reason: '  Not as described  ' }, session(), ctx);
  assert.equal(ok.status, 201);
  assert.deepEqual(ok.body.request, { status: 'refunding', route: 'policy' });
  assert.deepEqual(sent, [{ reason: 'Not as described' }]);

  for (const [status, error] of [[409, 'already'], [422, 'notPaid'], [502, 'gateway'], [503, 'gateway'], [404, 'notOwned'], [500, 'server']]) {
    const { ctx: c } = fakeApi({ [`POST /v1/open/purchases/${P1}/refund`]: () => json({ message: 'no' }, status) });
    assert.equal((await bff.askRefund(P1, { reason: 'Not as described' }, session(), c)).body.error, error, `on ${status}`);
  }
  assert.equal((await bff.askRefund(P1, { reason: 'Not as described' }, session(), down)).body.error, 'unreachable');
  const teacher = { ...session(), who: { name: 'T', kind: 'creator' } };
  assert.equal((await bff.askRefund(P1, { reason: 'Not as described' }, teacher, ctx)).body.error, 'forbidden');
});

test('My learning offers a refund on a paid course, and shows where an asked one stands', () => {
  const extra = { refundable: true, refundableUntil: null, refundRefusal: null, totalPaise: 49900 };
  const ready = {
    kind: 'ready',
    library: {
      purchases: [
        purchase({ ...extra, refundRequestStatus: null }),
        purchase({ ...extra, id: P2, courseId: 'c-2', courseTitle: 'Chemistry', refundRequestStatus: 'open' }),
      ],
      children: [],
    },
  };
  const page = html(createElement(LibraryView, { s, state: ready, selfName: 'Priya', learner: 'self', cont: null, onRefundAsked: () => undefined }));
  assert.equal((page.match(/data-action="course-menu"/g) ?? []).length, 1, 'only the course with no request yet');
  assert.match(page, /data-refund="open"/);
  assert.match(page, /Refund requested/);
  assert.match(page, /Realtime Schools is looking at it/);
  // Without a handler the page offers nothing, so a view in a test or a preview cannot send.
  assert.doesNotMatch(html(createElement(LibraryView, { s, state: ready, selfName: 'Priya', learner: 'self', cont: null })), /course-menu/);
});
