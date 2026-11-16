import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * The creator studio, part two (S4-PUB-06): authoring a course, uploading its
 * lessons, pricing it and sending it for review - through the server code the
 * route handlers run, against a fake API, and the views the pages draw.
 *
 * What must hold: a course with no lessons is never sent (not even published);
 * a failed upload comes back with the lesson it made, so a retry does not make
 * a second; a reviewer's note reaches the page word for word and a resubmit
 * sends it back to pending; a price under Rs 99 or a split section is refused
 * before the API is asked; another creator's course is "missing", and a
 * learner account is refused without a call.
 */
const bff = await import('../dist-test/studio/courses-bff.js');
const model = await import('../dist-test/studio/course.js');
const views = await import('../dist-test/studio/course-views.js');
const { courseStrings } = await import('../dist-test/studio/course-strings.js');

const cs = courseStrings('en');
const html = (el) => renderToString(el);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fresh = () => `${b64({ alg: 'EdDSA' })}.${b64({ name: 'Meera', exp: Math.floor(Date.now() / 1000) + 900 })}.sig`;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const body = init.body instanceof FormData ? init.body : init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method ?? 'GET', path, body, headers: init.headers ?? {} });
    const respond = routes[`${init.method ?? 'GET'} ${path}`];
    return respond ? respond(body, init) : json({ message: 'no route' }, 404);
  };
  return { ctx: { baseUrl: 'http://api.test', fetch }, calls, sent: (m, p) => calls.filter((c) => c.method === m && c.path === p) };
}

const teacher = () => ({ access: fresh(), refresh: 'rt.1', who: { name: 'Meera', kind: 'teacher' } });
const learner = () => ({ access: fresh(), refresh: 'rt.1', who: { name: 'Asha', kind: 'learner' } });
const ID = '22222222-2222-4222-8222-222222222222';
const C1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const C2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const NEW = 'bbbbbbbb-0000-4000-8000-000000000009';
const site = { origin: 'https://learn.example' };

const entry = (contentItemId, position, sectionTitle, videoStatus = 'ready') => ({
  id: `e${position}`, contentItemId, position, title: `Lesson ${position}`, kind: 'video', durationSeconds: 300,
  isRequired: true, lockedUntilPreviousComplete: false, sectionTitle, videoStatus, videoFailureReason: null,
});
const course = (over = {}) => ({
  id: ID, branchId: '99999999-9999-4999-8999-999999999999', title: 'Quadratics', academicYear: '2026-27',
  summary: 'For Class 10 students preparing for boards, step by step.', language: 'en', categorySlug: 'school-subjects',
  status: 'draft', itemCount: 2, activeEnrolments: 0, items: [entry(C1, 1, 'Intro'), entry(C2, 2, 'Intro')], ...over,
});

// ---------------------------------------------------------------- submit

test('a course with no lessons is never sent for review - not even published', async () => {
  const api = fakeApi({
    [`GET /v1/learning/courses/${ID}`]: () => json(course({ items: [], itemCount: 0 })),
    [`GET /v1/learning/courses/${ID}/listing`]: () => json({ pricePaise: 49900 }),
  });
  const r = await bff.submitCourse(ID, teacher(), api.ctx);
  assert.equal(r.status, 422);
  assert.equal(r.body.error, 'noLessons');
  assert.equal(api.sent('POST', `/v1/learning/courses/${ID}/publish`).length, 0);
  assert.equal(api.sent('POST', `/v1/learning/courses/${ID}/listing/network`).length, 0);
});

test('submit stops at the first gap: a film still processing, no price, no category', async () => {
  const cases = [
    [course({ items: [entry(C1, 1, 'Intro', 'processing')] }), 49900, 'videos'],
    [course(), null, 'noPrice'],
    [course({ categorySlug: null }), 49900, 'noCategory'],
    [course({ summary: 'Too short' }), 49900, 'details'],
  ];
  for (const [c, price, error] of cases) {
    const api = fakeApi({
      [`GET /v1/learning/courses/${ID}`]: () => json(c),
      [`GET /v1/learning/courses/${ID}/listing`]: () => (price ? json({ pricePaise: price }) : json({}, 404)),
    });
    const r = await bff.submitCourse(ID, teacher(), api.ctx);
    assert.equal(r.body.error, error);
    assert.equal(api.sent('POST', `/v1/learning/courses/${ID}/listing/network`).length, 0, error);
  }
});

test("the API's KYC refusal reaches the page as its own error", async () => {
  const api = fakeApi({
    [`GET /v1/learning/courses/${ID}`]: () => json(course({ status: 'published' })),
    [`GET /v1/learning/courses/${ID}/listing`]: () => json({ pricePaise: 49900 }),
    [`POST /v1/learning/courses/${ID}/listing/network`]: () => json({ message: 'Needs your creator KYC to be active' }, 422),
  });
  const r = await bff.submitCourse(ID, teacher(), api.ctx);
  assert.equal(r.body.error, 'kyc');
  assert.equal(api.sent('POST', `/v1/learning/courses/${ID}/publish`).length, 0, 'already published');
});

test("a reviewer's note reaches the page word for word, and a resubmit sends it back to pending", async () => {
  let review = { courseId: ID, listingId: 'l1', reviewState: 'rejected', revision: 2, reviewNote: 'Replace the music in lesson 2.1 - it is copyrighted.', submittedAt: '2026-10-25T09:00:00Z', reviewedAt: '2026-10-27T06:30:00Z' };
  const api = fakeApi({
    [`GET /v1/learning/courses/${ID}`]: () => json(course({ status: 'published' })),
    [`GET /v1/learning/courses/${ID}/listing`]: () => json({ pricePaise: 49900 }),
    [`GET /v1/learning/courses/${ID}/listing/network`]: () => json(review),
    'GET /v1/creator/kyc': () => json({ state: 'active', canSell: true, revision: 1 }),
    'GET /v1/market/categories': () => json({ items: [{ slug: 'school-subjects', name: 'School subjects', courseCount: 1 }] }),
    [`POST /v1/learning/courses/${ID}/listing/network`]: () => {
      review = { ...review, reviewState: 'pending', reviewNote: null, revision: 3, submittedAt: '2026-10-28T10:00:00Z', reviewedAt: null };
      return json(review);
    },
  });
  const read = await bff.getCourse(ID, teacher(), api.ctx);
  assert.equal(read.status, 200);
  const c = read.body.course;
  assert.equal(c.review.state, 'rejected');
  assert.equal(c.review.note, 'Replace the music in lesson 2.1 - it is copyrighted.');
  assert.equal(c.canSell, true);
  assert.ok(model.canSubmitFrom(c.review.state));
  const page = html(h(views.ReviewStatusCard, { cs, review: c.review }));
  assert.match(page, /data-review="rejected"/);
  assert.match(page, /Replace the music in lesson 2\.1 - it is copyrighted\./);
  assert.match(page, /Changes requested/);

  const sent = await bff.submitCourse(ID, teacher(), api.ctx);
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(sent.body.review.state, 'pending');
  assert.equal(sent.body.review.note, null);
  const after = html(h(views.ReviewStatusCard, { cs, review: sent.body.review }));
  assert.match(after, /data-review="pending"/);
  assert.doesNotMatch(after, /data-review-note/);
  assert.equal(model.canWithdrawFrom('pending'), true);
});

// --------------------------------------------------------------- uploads

test('a lesson is made, then given an upload address made for this site', async () => {
  const api = fakeApi({
    [`GET /v1/learning/courses/${ID}`]: () => json(course({ language: 'hi' })),
    'POST /v1/learning/content': () => json({ id: NEW }, 201),
    [`POST /v1/learning/content/${NEW}/video-upload`]: () => json({ uploadUrl: 'https://storage.mux.example/u/1', status: 'awaiting_upload' }, 201),
  });
  const r = await bff.startLesson(ID, { title: '  Factorising ', durationSeconds: 612.4 }, teacher(), api.ctx, site);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(r.body, { contentItemId: NEW, uploadUrl: 'https://storage.mux.example/u/1' });
  const made = api.sent('POST', '/v1/learning/content')[0].body;
  assert.equal(made.kind, 'video');
  assert.equal(made.title, 'Factorising');
  assert.equal(made.durationSeconds, 612);
  assert.equal(made.language, 'hi');
  assert.equal(api.sent('POST', `/v1/learning/content/${NEW}/video-upload`)[0].headers.origin, 'https://learn.example');
});

test('an upload that fails keeps the lesson it made, and a retry asks only for a fresh address', async () => {
  const down = fakeApi({
    [`GET /v1/learning/courses/${ID}`]: () => json(course()),
    'POST /v1/learning/content': () => json({ id: NEW }, 201),
    [`POST /v1/learning/content/${NEW}/video-upload`]: () => json({ message: 'Video is not configured' }, 503),
  });
  const r = await bff.startLesson(ID, { title: 'Factorising', durationSeconds: 60 }, teacher(), down.ctx, site);
  assert.equal(r.status, 503);
  assert.equal(r.body.error, 'videoDown');
  assert.equal(r.body.contentItemId, NEW);

  const back = fakeApi({ [`POST /v1/learning/content/${NEW}/video-upload`]: () => json({ uploadUrl: 'https://storage.mux.example/u/2' }, 201) });
  const again = await bff.retryUpload(NEW, teacher(), back.ctx, site);
  assert.equal(again.status, 200);
  assert.equal(again.body.uploadUrl, 'https://storage.mux.example/u/2');
  assert.equal(back.sent('POST', '/v1/learning/content').length, 0, 'no second lesson');

  // Only an https address is handed to the browser to send a file to.
  const odd = fakeApi({ [`POST /v1/learning/content/${NEW}/video-upload`]: () => json({ uploadUrl: 'http://evil.example/x' }, 201) });
  assert.equal((await bff.retryUpload(NEW, teacher(), odd.ctx, site)).status, 502);
});

test('a lesson without a readable video length is refused before anything is made', async () => {
  const api = fakeApi({});
  for (const input of [{ title: 'x' }, { title: 'x', durationSeconds: Number.NaN }, { title: '', durationSeconds: 60 }]) {
    const r = await bff.startLesson(ID, input, teacher(), api.ctx, site);
    assert.equal(r.status, 422);
  }
  assert.equal(api.calls.length, 0);
});

test('a sent film is approved by its author and placed; an approval met again is done', async () => {
  const api = fakeApi({
    [`POST /v1/learning/content/${NEW}/review`]: () => json({ message: 'already' }, 409),
    [`PUT /v1/learning/courses/${ID}/playlist`]: () => json(course()),
  });
  const lessons = [
    { contentItemId: C1, sectionTitle: 'Intro' },
    { contentItemId: NEW, sectionTitle: 'Intro' },
  ];
  const r = await bff.attachLesson(ID, NEW, { lessons }, teacher(), api.ctx);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(api.sent('POST', `/v1/learning/content/${NEW}/review`)[0].body, { decision: 'approve' });
  assert.deepEqual(api.sent('PUT', `/v1/learning/courses/${ID}/playlist`)[0].body.items.map((i) => i.contentItemId), [C1, NEW]);
  // The lesson being attached must be in the list sent.
  assert.equal((await bff.attachLesson(ID, NEW, { lessons: [lessons[0]] }, teacher(), api.ctx)).status, 422);
});

// --------------------------------------------------------- playlist, price

test('a section split in two is refused before the API is asked', async () => {
  const api = fakeApi({});
  const r = await bff.savePlaylist(ID, { lessons: [
    { contentItemId: C1, sectionTitle: 'A' },
    { contentItemId: C2, sectionTitle: 'B' },
    { contentItemId: NEW, sectionTitle: 'A' },
  ] }, teacher(), api.ctx);
  assert.equal(r.status, 422);
  assert.equal(r.body.error, 'split');
  assert.equal(r.body.section, 'A');
  assert.equal(api.calls.length, 0);
});

test('a price under Rs 99 is refused on its field; a good one is an exempt line by the creator', async () => {
  const none = fakeApi({});
  for (const [price, problem] of [['50', 'min'], ['abc', 'format'], ['', 'empty'], ['0', 'min'], ['20,00,000', 'max']]) {
    const r = await bff.setPrice(ID, { price }, teacher(), none.ctx);
    assert.deepEqual(r.body.fields, { price: problem }, price);
  }
  assert.equal(none.calls.length, 0);

  const api = fakeApi({
    'GET /v1/me/context': () => json({ user: { id: '88888888-8888-4888-8888-888888888888' }, branches: [] }),
    [`PUT /v1/learning/courses/${ID}/listing`]: () => json({ pricePaise: 49900 }),
  });
  const r = await bff.setPrice(ID, { price: '₹499' }, teacher(), api.ctx);
  assert.equal(r.status, 200);
  const sent = api.sent('PUT', `/v1/learning/courses/${ID}/listing`)[0].body;
  assert.equal(sent.pricePaise, 49900);
  assert.equal(sent.gstRateBp, 0);
  assert.equal(sent.creatorUserId, '88888888-8888-4888-8888-888888888888');
});

test('the fee preview: no GST for the learner, the fee and its GST off the price', () => {
  const p = model.feePreview(49900);
  assert.deepEqual(p, { learnerPays: 49900, gst: 0, fee: 14970, feeGst: 2695, youReceive: 32235 });
  const card = html(h(views.FeePreviewCard, { cs, pricePaise: 49900 }));
  assert.match(card, /₹322\.35/);
  assert.match(card, /bill of supply/);
});

// ------------------------------------------------------------ who may

test("another creator's course is missing, and a learner account is refused without a call", async () => {
  const api = fakeApi({ [`GET /v1/learning/courses/${ID}`]: () => json({ message: 'No such course.' }, 404) });
  const r = await bff.getCourse(ID, teacher(), api.ctx);
  assert.equal(r.status, 404);
  assert.equal(r.body.error, 'missing');

  const none = fakeApi({});
  for (const run of [
    () => bff.listCourses(new URLSearchParams(), learner(), none.ctx),
    () => bff.getCourse(ID, learner(), none.ctx),
    () => bff.submitCourse(ID, learner(), none.ctx),
  ]) {
    assert.equal((await run()).status, 403);
  }
  assert.equal(none.calls.length, 0);
  assert.equal((await bff.getCourse('not-a-uuid', teacher(), none.ctx)).body.error, 'missing');
});

test('a new course is made in the creator branch, in this academic year, with its language', async () => {
  const api = fakeApi({
    'GET /v1/me/context': () => json({ user: { id: 'u' }, branches: [{ id: '99999999-9999-4999-8999-999999999999' }] }),
    'POST /v1/learning/courses': () => json(course(), 201),
  });
  const r = await bff.createCourse({ title: 'Quadratics', language: 'ta', categorySlug: 'school-subjects' }, teacher(), api.ctx, new Date('2027-02-01'));
  assert.equal(r.status, 201);
  const sent = api.sent('POST', '/v1/learning/courses')[0].body;
  assert.equal(sent.academicYear, '2026-27');
  assert.equal(sent.language, 'ta');
  assert.equal((await bff.createCourse({ title: 'x', language: 'xx' }, teacher(), fakeApi({}).ctx)).body.fields.language, 'language');
});

// --------------------------------------------------------- what is drawn

test('the checklist says what is missing, and is ready only when all six are done', () => {
  const base = { title: 'Q', summary: 'x'.repeat(40), categorySlug: 'a', pricePaise: 9900, canSell: true, lessons: model.readLessons([entry(C1, 1, 'A')]) };
  assert.equal(model.readiness(base).ready, true);
  const notYet = model.readiness({ ...base, lessons: model.readLessons([entry(C1, 1, 'A', 'errored')]), canSell: false });
  assert.deepEqual(notYet.checks.filter((c) => !c.done).map((c) => c.key), ['videos', 'kyc']);
  const page = html(h(views.ChecklistCard, { cs, checks: notYet.checks }));
  assert.match(page, /4 of 6 steps done/);
  assert.match(page, /data-check="kyc" data-done="false"/);
});

test('every screen state draws: loading, empty, and the list', () => {
  assert.match(html(h(views.CoursesSkeleton, { cs })), /data-state="loading"/);
  assert.match(html(h(views.BuilderSkeleton, { cs })), /data-state="loading"/);
  const empty = html(h(views.CoursesEmpty, { cs, action: null }));
  assert.match(empty, /data-state="empty"/);
  assert.match(empty, /Your first course starts here/);
  const list = html(h(views.CoursesGrid, { cs, categories: [{ slug: 'languages', name: 'Languages' }], courses: [
    { id: ID, title: 'Spoken Hindi', status: 'draft', lessonCount: 3, categorySlug: 'languages', language: 'hi', pricePaise: 29900, review: 'approved' },
  ] }));
  assert.match(list, /data-badge="live"/);
  assert.match(list, /₹299/);
  assert.match(list, /Hindi/);
  assert.match(list, /Languages/);
});

// ----------------------------------------------------------- file lessons

const PDF = 'application/pdf';
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

test('a file lesson is made as notes and its file passed through as multipart (S4-PUB-13)', async () => {
  const api = fakeApi({
    [`GET /v1/learning/courses/${ID}`]: () => json(course({ language: 'ta' })),
    'POST /v1/learning/content': () => json({ id: NEW }, 201),
    [`POST /v1/learning/content/${NEW}/media`]: () => json({ id: NEW, hasMedia: true }, 201),
  });
  const file = new Blob([new Uint8Array(2048)], { type: '' });
  const r = await bff.startFileLesson(ID, ' Worksheet 4 ', file, 'worksheet.pptx', teacher(), api.ctx);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(r.body, { contentItemId: NEW, contentType: PPTX }, 'the type from the extension when the browser gives none');
  const made = api.sent('POST', '/v1/learning/content')[0].body;
  assert.deepEqual([made.kind, made.title, made.language], ['notes', 'Worksheet 4', 'ta']);
  const sent = api.sent('POST', `/v1/learning/content/${NEW}/media`)[0].body;
  assert.ok(sent instanceof FormData);
  const media = sent.get('media');
  assert.equal(media.type, PPTX);
  assert.equal(media.name, 'worksheet.pptx');
  assert.equal(media.size, 2048);
});

test('a file that cannot be a lesson is refused before the API is asked', async () => {
  const api = fakeApi({});
  const cases = [
    [new Blob(['x'], { type: 'text/html' }), 'page.html', 'type'],
    [new Blob(['x'], { type: 'application/zip' }), 'bundle.zip', 'type'],
    [new Blob([new Uint8Array(0)], { type: PDF }), 'empty.pdf', 'size'],
    [null, '', 'type'],
  ];
  for (const [file, name, why] of cases) {
    const r = await bff.startFileLesson(ID, 'Notes', file, name, teacher(), api.ctx);
    assert.equal(r.status, 422, name);
    assert.equal(r.body.fields.file, why, name);
  }
  const untitled = await bff.startFileLesson(ID, '  ', new Blob(['%PDF'], { type: PDF }), 'n.pdf', teacher(), api.ctx);
  assert.equal(untitled.body.fields.title, 'required');
  assert.equal(api.calls.length, 0);
});

test('the API refusing the file comes back on the file, with the lesson it made', async () => {
  const api = fakeApi({
    [`GET /v1/learning/courses/${ID}`]: () => json(course()),
    'POST /v1/learning/content': () => json({ id: NEW }, 201),
    [`POST /v1/learning/content/${NEW}/media`]: () => json({ message: 'A file lesson takes a PDF...' }, 422),
  });
  const r = await bff.startFileLesson(ID, 'Notes', new Blob(['%PDF'], { type: PDF }), 'n.pdf', teacher(), api.ctx);
  assert.equal(r.status, 422);
  assert.equal(r.body.fields.file, 'type');
  const learnerTry = await bff.startFileLesson(ID, 'Notes', new Blob(['%PDF'], { type: PDF }), 'n.pdf', learner(), fakeApi({}).ctx);
  assert.equal(learnerTry.status, 403);
});

// ----------------------------------------------------------- text lessons (S4-PUB-14)

const TEXT_ID = 'bbbbbbbb-0000-4000-8000-000000000001';
const IMG = 'cccccccc-0000-4000-8000-000000000001';

test('a text lesson is made with its title and nothing written yet', async () => {
  const api = fakeApi({
    [`GET /v1/learning/courses/${ID}`]: () => json(course({ language: 'hi' })),
    'POST /v1/learning/content': () => json({ id: TEXT_ID }, 201),
  });
  const r = await bff.startTextLesson(ID, ' The discriminant ', teacher(), api.ctx);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(r.body, { contentItemId: TEXT_ID });
  const made = api.sent('POST', '/v1/learning/content')[0].body;
  assert.deepEqual([made.kind, made.title, made.language], ['text', 'The discriminant', 'hi']);
  const untitled = await bff.startTextLesson(ID, '  ', teacher(), fakeApi({}).ctx);
  assert.equal(untitled.body.fields.title, 'required');
});

test('saving a text lesson sends the body, approves it for the studio, and says what was removed', async () => {
  const api = fakeApi({
    [`PUT /v1/learning/content/${TEXT_ID}/text`]: () =>
      json({ contentItemId: TEXT_ID, body: '# Hi', version: 3, wordCount: 1, images: [{ id: IMG, url: '/v1/learning/media/g.1' }], removed: { html: 2, images: 0, links: 1 } }),
    [`POST /v1/learning/content/${TEXT_ID}/review`]: () => json({ message: 'already approved' }, 409),
  });
  const r = await bff.saveTextLesson(TEXT_ID, { body: '# Hi <script>x</script>' }, teacher(), api.ctx);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.text.version, 3);
  assert.deepEqual(r.body.text.images, { [IMG]: '/api/learning/media/g.1' }, 'served through this site');
  assert.deepEqual(r.body.removed, { html: 2, images: 0, links: 1 });
  assert.equal(api.sent('PUT', `/v1/learning/content/${TEXT_ID}/text`)[0].body.body, '# Hi <script>x</script>');
  assert.equal(api.sent('POST', `/v1/learning/content/${TEXT_ID}/review`)[0].body.decision, 'approve');
});

test('an empty or oversized body is refused before the API is asked; the API emptying it is said so', async () => {
  const quiet = fakeApi({});
  assert.equal((await bff.saveTextLesson(TEXT_ID, { body: '   ' }, teacher(), quiet.ctx)).body.fields.body, 'required');
  assert.equal((await bff.saveTextLesson(TEXT_ID, { body: 'x'.repeat(100001) }, teacher(), quiet.ctx)).body.fields.body, 'long');
  assert.equal(quiet.calls.length, 0);
  const emptied = fakeApi({ [`PUT /v1/learning/content/${TEXT_ID}/text`]: () => json({ message: 'A text lesson needs some words.' }, 422) });
  const r = await bff.saveTextLesson(TEXT_ID, { body: '<script></script>' }, teacher(), emptied.ctx);
  assert.equal(r.status, 422);
  assert.equal(r.body.fields.body, 'empty');
});

test('a picture for the body: checked here, passed through, answered with its Markdown', async () => {
  const api = fakeApi({ [`POST /v1/learning/content/${TEXT_ID}/text/images`]: () => json({ id: IMG, url: '/v1/learning/media/g.2', markdown: 'x' }, 201) });
  const r = await bff.uploadTextImage(TEXT_ID, new Blob([new Uint8Array(10)], { type: 'image/png' }), 'graph.png', teacher(), api.ctx);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(r.body, { id: IMG, url: '/api/learning/media/g.2', markdown: `![](image:${IMG})` });
  assert.equal(api.sent('POST', `/v1/learning/content/${TEXT_ID}/text/images`)[0].body.get('image').type, 'image/png');
  const svg = await bff.uploadTextImage(TEXT_ID, new Blob(['<svg/>'], { type: 'image/svg+xml' }), 'x.svg', teacher(), fakeApi({}).ctx);
  assert.equal(svg.body.fields.image, 'type');
  const big = await bff.uploadTextImage(TEXT_ID, new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/png' }), 'big.png', teacher(), fakeApi({}).ctx);
  assert.equal(big.body.fields.image, 'size');
});

test('the builder keeps every lesson kind, so saving the playlist never drops a text lesson or a quiz', () => {
  const lessons = model.readLessons(
    [
      { contentItemId: C1, position: 1, title: 'Film', kind: 'video', isRequired: true, lockedUntilPreviousComplete: false, durationSeconds: 60 },
      { contentItemId: C2, position: 2, title: 'Reading', kind: 'text', isRequired: true, lockedUntilPreviousComplete: false },
      { contentItemId: TEXT_ID, position: 3, title: 'Check', kind: 'quiz', isRequired: true, lockedUntilPreviousComplete: false },
    ],
  );
  assert.deepEqual(lessons.map((l) => l.kind), ['video', 'text', 'quiz']);
});

// ------------------------------------------------------------- quiz lessons (S4-PUB-15)

const quizModel = await import('../dist-test/learning/quiz-model.js');
const QUIZ_ID = 'bbbbbbbb-0000-4000-8000-000000000002';
const goodQuiz = () => ({
  passMarkPct: 60,
  maxAttempts: 3,
  shuffle: false,
  questions: [
    { id: 'q1', kind: 'single', prompt: 'The discriminant of x² - 5x + 6?', explanation: '25 - 24', options: ['1', '25'], correctOptions: [0], correctAnswer: null, acceptedAnswers: [], points: 1 },
    { id: 'q2', kind: 'short', prompt: 'Name it.', explanation: '', options: [], correctOptions: [], correctAnswer: null, acceptedAnswers: ['Discriminant', ' '], points: 2 },
  ],
});

test('a quiz lesson is made as kind quiz', async () => {
  const api = fakeApi({
    [`GET /v1/learning/courses/${ID}`]: () => json(course()),
    'POST /v1/learning/content': () => json({ id: QUIZ_ID }, 201),
  });
  const r = await bff.startQuizLesson(ID, 'Check yourself', teacher(), api.ctx);
  assert.equal(r.status, 201);
  assert.equal(api.sent('POST', '/v1/learning/content')[0].body.kind, 'quiz');
});

test('a quiz with a faulty question is refused here, the question named, before the API is asked', async () => {
  const api = fakeApi({});
  const bad = goodQuiz();
  bad.questions[0].correctOptions = [];
  const r = await bff.saveQuizLesson(QUIZ_ID, bad, teacher(), api.ctx);
  assert.equal(r.status, 422);
  assert.deepEqual(r.body.faults, { 0: 'noRight' });
  assert.equal(api.calls.length, 0);
  assert.equal((await bff.saveQuizLesson(QUIZ_ID, { ...goodQuiz(), questions: [] }, teacher(), api.ctx)).body.fields.questions, 'none');
});

test('saving sends the API its shape, trims, self-approves, and returns the saved quiz', async () => {
  const api = fakeApi({
    [`PUT /v1/learning/content/${QUIZ_ID}/quiz`]: (body) => json({ contentItemId: QUIZ_ID, version: 4, ...body }),
    [`POST /v1/learning/content/${QUIZ_ID}/review`]: () => json({}, 201),
  });
  const r = await bff.saveQuizLesson(QUIZ_ID, goodQuiz(), teacher(), api.ctx);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const sent = api.sent('PUT', `/v1/learning/content/${QUIZ_ID}/quiz`)[0].body;
  assert.deepEqual(sent.questions[1].acceptedAnswers, ['Discriminant'], 'empty accepted answers dropped');
  assert.equal(sent.questions[0].acceptedAnswers, undefined, 'a choice question sends no accepted answers');
  assert.equal(sent.questions[1].explanation, null);
  assert.equal(r.body.quiz.version, 4);
  assert.equal(api.sent('POST', `/v1/learning/content/${QUIZ_ID}/review`).length, 1);
});

test('the API refusing a quiz comes back with its words', async () => {
  const api = fakeApi({ [`PUT /v1/learning/content/${QUIZ_ID}/quiz`]: () => json({ message: 'Question 2: mark the right answer.' }, 422) });
  const r = await bff.saveQuizLesson(QUIZ_ID, goodQuiz(), teacher(), api.ctx);
  assert.equal(r.status, 422);
  assert.equal(r.body.message, 'Question 2: mark the right answer.');
});

test('the quiz model: each problem has its name, and a retype keeps what still fits', () => {
  const q = quizModel.blankQuestion('single');
  assert.equal(quizModel.questionProblem(q), 'prompt');
  q.prompt = 'x';
  assert.equal(quizModel.questionProblem(q), 'options');
  q.options = ['a', 'b'];
  assert.equal(quizModel.questionProblem(q), 'noRight');
  q.correctOptions = [0, 1];
  assert.equal(quizModel.questionProblem(q), 'oneRight');
  const multi = quizModel.retype(q, 'multiple');
  assert.deepEqual([multi.prompt, multi.options, multi.correctOptions], ['x', ['a', 'b'], [0, 1]]);
  assert.equal(quizModel.questionProblem(multi), null);
  const back = quizModel.retype(multi, 'single');
  assert.deepEqual(back.correctOptions, [0], 'one answer keeps the first');
  const tf = quizModel.retype(q, 'true_false');
  assert.deepEqual([tf.options, tf.correctAnswer], [[], true]);
  const short = quizModel.retype(q, 'short');
  assert.equal(quizModel.questionProblem(short), 'accepted');
});

// ------------------------------------------------------- assignment lessons (S4-PUB-16)

const ASSIGN_ID = 'bbbbbbbb-0000-4000-8000-000000000003';
const SUB_ID = 'cccccccc-0000-4000-8000-000000000009';

test('an assignment lesson is made as kind assignment, and the builder keeps it', async () => {
  const api = fakeApi({
    [`GET /v1/learning/courses/${ID}`]: () => json(course()),
    'POST /v1/learning/content': () => json({ id: ASSIGN_ID }, 201),
  });
  const r = await bff.startAssignmentLesson(ID, 'Your turn', teacher(), api.ctx);
  assert.equal(r.status, 201);
  assert.equal(api.sent('POST', '/v1/learning/content')[0].body.kind, 'assignment');
  const kept = model.readLessons([{ contentItemId: ASSIGN_ID, position: 1, title: 'Your turn', kind: 'assignment', isRequired: true, lockedUntilPreviousComplete: false }]);
  assert.equal(kept[0].kind, 'assignment');
});

test('saving a brief: checked here, sent with what it takes, self-approved', async () => {
  const quiet = fakeApi({});
  assert.equal((await bff.saveAssignmentLesson(ASSIGN_ID, { body: '  ' }, teacher(), quiet.ctx)).body.fields.body, 'required');
  assert.equal((await bff.saveAssignmentLesson(ASSIGN_ID, { body: 'Do it', acceptsText: false, acceptsFiles: false }, teacher(), quiet.ctx)).body.fields.settings, 'nothing');
  assert.equal(quiet.calls.length, 0);

  const api = fakeApi({
    [`PUT /v1/learning/content/${ASSIGN_ID}/assignment`]: (body) => json({ contentItemId: ASSIGN_ID, version: 2, ...body, images: [{ id: 'img1', url: '/v1/learning/media/g.1' }] }),
    [`POST /v1/learning/content/${ASSIGN_ID}/review`]: () => json({}, 201),
  });
  const r = await bff.saveAssignmentLesson(ASSIGN_ID, { body: '# Solve', acceptsText: true, acceptsFiles: false, suggestedDays: 3 }, teacher(), api.ctx);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(api.sent('PUT', `/v1/learning/content/${ASSIGN_ID}/assignment`)[0].body, { brief: '# Solve', acceptsText: true, acceptsFiles: false, suggestedDays: 3 });
  assert.deepEqual(r.body.settings, { acceptsText: true, acceptsFiles: false, suggestedDays: 3 });
  assert.equal(r.body.text.images.img1, '/api/learning/media/g.1');
  assert.equal(api.sent('POST', `/v1/learning/content/${ASSIGN_ID}/review`).length, 1);
});

test('the inbox and a submission come through with only the fields drawn', async () => {
  const item = { id: SUB_ID, source: 'network', assignmentId: ASSIGN_ID, assignmentTitle: 'Your turn', learner: 'Buyer NB-7Q2K', round: 1, state: 'submitted', fileCount: 1, submittedAt: '2026-10-29T10:00:00Z', reviewedAt: null, buyerPhone: '+919800000000' };
  const api = fakeApi({
    'GET /v1/learning/assignments/submissions': () =>
      json({ items: [item], total: 41, page: 3, pageSize: 20, facets: { state: { submitted: 1, needs_work: 4, passed: 36 }, source: { school: 0, network: 41 } } }),
    [`GET /v1/learning/assignments/submissions/${SUB_ID}`]: () => json({ ...item, brief: 'Do it', body: 'Done', files: [{ id: 'f1', name: 'w.pdf', contentType: 'application/pdf', size: 10, url: '/v1/learning/media/g.2' }], feedback: null, scorePct: null, reviewedBy: null }),
  });
  const list = await bff.listSubmissions(new URLSearchParams('page=3'), teacher(), api.ctx);
  assert.equal(list.status, 200);
  assert.deepEqual([list.body.total, list.body.page, list.body.pageSize], [41, 3, 20]);
  assert.deepEqual(list.body.facets, { state: { submitted: 1, needs_work: 4, passed: 36 }, source: { school: 0, network: 41 } });
  assert.equal(list.body.items[0].learner, 'Buyer NB-7Q2K');
  assert.doesNotMatch(JSON.stringify(list.body), /9800000000/, 'nothing the page does not draw is passed on');
  const one = await bff.getSubmission(SUB_ID, teacher(), api.ctx);
  assert.equal(one.body.submission.files[0].url, '/api/learning/media/g.2');
});

test('a review: needs work says what, before the API is asked; a second review is refused', async () => {
  const quiet = fakeApi({});
  assert.equal((await bff.reviewSubmission(SUB_ID, { decision: 'needs_work', feedback: ' ' }, teacher(), quiet.ctx)).body.fields.feedback, 'required');
  assert.equal((await bff.reviewSubmission(SUB_ID, { decision: 'maybe' }, teacher(), quiet.ctx)).body.fields.decision, 'required');
  assert.equal(quiet.calls.length, 0);
  const api = fakeApi({ [`POST /v1/learning/assignments/submissions/${SUB_ID}/review`]: () => json({ message: 'reviewed' }, 409) });
  const again = await bff.reviewSubmission(SUB_ID, { decision: 'passed', scorePct: 80 }, teacher(), api.ctx);
  assert.equal(again.status, 409);
  assert.deepEqual(api.sent('POST', `/v1/learning/assignments/submissions/${SUB_ID}/review`)[0].body, { decision: 'passed', scorePct: 80 });
});

// ------------------------------------------------------- the studio's tables (S4-PUB-22)

test('the tables ask the API only in known, checked keys', () => {
  const inbox = bff.inboxQuery(new URLSearchParams('page=2&pageSize=50&sort=newest&q=%20roots%20&states=submitted,passed,submitted&source=network&from=2026-10-01&to=nope&evil=1&state=waiting'));
  assert.equal(inbox.toString(), 'page=2&pageSize=50&sort=newest&q=roots&state=waiting&states=submitted%2Cpassed&source=network&from=2026-10-01');
  assert.equal(bff.inboxQuery(new URLSearchParams('states=submitted,lost&source=moon&pageSize=500&sort=price')).toString(), '');
  const courses = bff.courseListQuery(new URLSearchParams('sort=title_desc&statuses=draft,published&language=ta&categorySlug=school-subjects&q=algebra'));
  assert.equal(courses.toString(), 'sort=title_desc&q=algebra&statuses=draft%2Cpublished&language=ta&categorySlug=school-subjects');
  assert.equal(bff.courseListQuery(new URLSearchParams('statuses=gone&language=English&categorySlug=Bad Slug')).toString(), '');
});

test('the courses table: one page from the API, each course with its price and review, and the status counts', async () => {
  const seen = [];
  const api = fakeApi({
    'GET /v1/learning/courses': (_b, init) => {
      seen.push(init);
      return json({ items: [course({ itemCount: 3 })], total: 23, page: 2, pageSize: 20, facets: { status: { draft: 5, published: 17, archived: 1 } } });
    },
    [`GET /v1/learning/courses/${ID}/listing`]: () => json({ pricePaise: 49900 }),
    [`GET /v1/learning/courses/${ID}/listing/network`]: () => json({ decision: 'approved' }),
    'GET /v1/market/categories': () => json({ items: [{ slug: 'languages', name: 'Languages', courseCount: 1 }] }),
  });
  const r = await bff.listCourses(new URLSearchParams('page=2&statuses=published'), teacher(), api.ctx);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.total, r.body.page, r.body.pageSize], [23, 2, 20]);
  assert.deepEqual(r.body.facets.status, { draft: 5, published: 17, archived: 1 });
  assert.equal(r.body.items[0].pricePaise, 49900);
  assert.equal(r.body.items[0].lessonCount, 3);
  assert.equal(r.body.categories[0].slug, 'languages');
});

test('a course’s language list opens English, Tamil, Hindi', () => {
  assert.deepEqual(model.LANGUAGES.slice(0, 3).map((l) => l.code), ['en', 'ta', 'hi']);
  assert.equal(new Set(model.LANGUAGES.map((l) => l.code)).size, model.LANGUAGES.length);
});
