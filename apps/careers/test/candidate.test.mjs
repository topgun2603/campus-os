import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * The candidate's half and the pages around it: signed out is refused,
 * applying checks the job's own questions and sends the API what it expects,
 * a profile that is not finished is sent to finish it, only adults sign in,
 * and the BFF maps the API's refusals to the page's own words. Then the
 * structured data, robots, and the job and school pages' states rendered as
 * HTML. The API is a fake fetch throughout.
 */
const bff = await import('../dist-test/candidate-bff.js');
const auth = await import('../dist-test/auth/bff.js');
const seo = await import('../dist-test/seo.js');
const { robotsFor } = await import('../dist-test/sitemap.js');
const { loadJob } = await import('../dist-test/load.js');
const { JobView } = await import('../dist-test/views/job.js');
const { SchoolView } = await import('../dist-test/views/school.js');

const live = { baseUrl: 'http://api.test' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const school = { slug: 'kaveri-international-bengaluru', name: 'Kaveri International', city: 'Bengaluru', state: 'Karnataka', board: 'cbse', crest: { initials: 'KI', palette: 2 } };
const JOB_SLUG = 'pgt-physics-kaveri-3f9a1c';
const job = {
  id: '00000000-0000-4000-a000-000000000001',
  slug: JOB_SLUG,
  title: 'PGT Physics',
  role: 'pgt',
  family: 'teaching',
  subject: 'Physics',
  level: 'Classes 11-12',
  school,
  type: 'full_time',
  salary: { minMonthly: 52000, maxMonthly: 68000 },
  experience: { minYears: 3, maxYears: 8 },
  openings: 1,
  postedAt: '2026-11-02T06:00:00.000Z',
  closesAt: null,
  perks: ['PF'],
  urgent: false,
  summary: 'Teach physics to Classes 11 and 12.',
  about: ['A school.'],
  responsibilities: ['Teach.'],
  requirements: ['M.Sc.'],
  benefits: ['PF'],
  hours: '8am to 3pm',
  startDate: 'January',
  questions: [
    { id: 'demo', label: 'Pick a topic for a demo class', kind: 'text', required: true },
    { id: 'notice', label: 'When can you join?', kind: 'choice', options: ['Immediately', 'Within 30 days'], required: true },
  ],
};

const exp = Math.floor(Date.now() / 1000) + 600;
const access = `x.${Buffer.from(JSON.stringify({ exp, name: 'Ravi' })).toString('base64url')}.y`;
const session = { refresh: 'r1', access, who: { name: 'Ravi', kind: 'candidate' } };

/** A fake API: serves the job, and answers an application, a withdrawal or anything else as told. */
function fakeApi({ apply = () => json({ id: 'a1', status: 'submitted' }), other = () => json({ id: 'c1', fullName: 'Ravi' }) } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ path: u.pathname, method: init.method ?? 'GET', init });
    if (u.pathname === `/v1/careers/jobs/${JOB_SLUG}`) return json(job);
    if (u.pathname.endsWith('/applications') && init.method === 'POST') return apply(init);
    if (u.pathname.startsWith('/v1/careers/jobs/')) return json({}, 404);
    return other(init);
  };
  return { ctx: { ...live, fetch }, calls };
}

const key = () => `k-${Math.random().toString(36).slice(2, 14)}`;
const body = (over = {}) => ({ coverNote: 'Hello', expectedMonthly: 70000, noticeDays: 30, answers: { demo: 'Equilibrium', notice: 'Within 30 days' }, idempotencyKey: key(), ...over });

test('signed out: every candidate read and write is refused with the cookies cleared', async () => {
  const { ctx, calls } = fakeApi();
  for (const r of [
    await bff.readMe({}, ctx),
    await bff.readApplications({}, ctx),
    await bff.apply(JOB_SLUG, body(), {}, ctx),
    await bff.withdraw('00000000-0000-4000-b000-000000000001', {}, ctx),
  ]) {
    assert.equal(r.status, 401);
    assert.equal(r.body.error, 'expired');
    assert.ok(r.cookies.every((c) => c.options.maxAge === 0));
  }
  assert.equal(calls.length, 0, 'the API is never asked for a visitor with no session');
});

test('applying: the job’s questions are enforced, then the API gets the application', async () => {
  const { ctx, calls } = fakeApi();
  const b = body();
  const sent = await bff.apply(JOB_SLUG, b, session, ctx);
  assert.equal(sent.status, 200);
  const post = calls.find((c) => c.method === 'POST');
  assert.equal(post.path, `/v1/careers/jobs/${JOB_SLUG}/applications`);
  assert.deepEqual(JSON.parse(post.init.body), b, 'the idempotency key goes to the API');
  const missing = await bff.apply(JOB_SLUG, body({ answers: { notice: 'Within 30 days' } }), session, ctx);
  assert.equal(missing.status, 422);
  assert.equal(missing.body.field, 'answers.demo');
  assert.equal((await bff.apply('no-such-job', body(), session, ctx)).status, 404);
  assert.equal(calls.filter((c) => c.method === 'POST').length, 1, 'a refused application never reaches the API');
  const taken = fakeApi({ apply: () => json({ message: 'already' }, 409) });
  const again = await bff.apply(JOB_SLUG, body(), session, taken.ctx);
  assert.equal(again.status, 409);
  assert.equal(again.body.error, 'conflict');
});

test('applying before a profile is finished: profile_incomplete is its own message, not a generic error', async () => {
  const { ctx } = fakeApi({ apply: () => json({ statusCode: 422, reason: 'profile_incomplete' }, 422) });
  const r = await bff.apply(JOB_SLUG, body(), session, ctx);
  assert.equal(r.status, 422);
  assert.equal(r.body.error, 'profileIncomplete');
  // A 422 for another reason is still the plain 'fields' refusal.
  const other = fakeApi({ apply: () => json({ statusCode: 422, message: 'not one of its choices' }, 422) });
  assert.equal((await bff.apply(JOB_SLUG, body(), session, other.ctx)).body.error, 'fields');
});

test('reporting a job: signed out is refused, a bad reason never reaches the API, a good one does', async () => {
  const calls = [];
  const reply = (status) => async (url, init = {}) => {
    calls.push({ path: new URL(url).pathname, method: init.method, init });
    return json(status === 201 ? { id: 'r1' } : {}, status);
  };
  const out = await bff.reportJob(JOB_SLUG, { reason: 'fake_job' }, {}, { ...live, fetch: reply(201) });
  assert.equal(out.status, 401);
  assert.equal(out.body.error, 'expired');
  assert.equal(calls.length, 0, 'the API is never asked for a visitor with no session');

  const ctx = { ...live, fetch: reply(201) };
  assert.equal((await bff.reportJob(JOB_SLUG, { reason: 'spam' }, session, ctx)).body.field, 'reason');
  assert.equal((await bff.reportJob(JOB_SLUG, {}, session, ctx)).status, 422);
  const long = await bff.reportJob(JOB_SLUG, { reason: 'other', details: 'x'.repeat(1001) }, session, ctx);
  assert.equal(long.body.field, 'details');
  assert.equal(calls.length, 0, 'nothing refused reaches the API');

  const sent = await bff.reportJob(JOB_SLUG, { reason: 'asks_for_money', details: '  They ask for a fee.  ', extra: 'ignored' }, session, ctx);
  assert.equal(sent.status, 200);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].path, `/v1/careers/jobs/${JOB_SLUG}/reports`);
  assert.equal(calls[0].init.headers.authorization, `Bearer ${access}`);
  assert.deepEqual(JSON.parse(calls[0].init.body), { reason: 'asks_for_money', details: 'They ask for a fee.' }, 'only the reason and details are sent');
  await bff.reportJob(JOB_SLUG, { reason: 'other' }, session, ctx);
  assert.deepEqual(JSON.parse(calls[1].init.body), { reason: 'other' }, 'no empty details');
});

test('reporting a job: already reported, too many and gone are each their own answer', async () => {
  for (const [status, error] of [[409, 'conflict'], [429, 'busy'], [404, 'notFound']]) {
    const r = await bff.reportJob(JOB_SLUG, { reason: 'misleading' }, session, { ...live, fetch: async () => json({}, status) });
    assert.equal(r.status, status);
    assert.equal(r.body.error, error);
  }
});

test('withdrawing goes to the API by id, and never by a path that is not one', async () => {
  const { ctx, calls } = fakeApi();
  const id = '00000000-0000-4000-b000-000000000001';
  assert.equal((await bff.withdraw(id, session, ctx)).status, 200);
  assert.equal(calls[0].path, `/v1/careers/me/applications/${id}/withdraw`);
  assert.equal((await bff.withdraw('../me', session, ctx)).status, 404);
  const closed = fakeApi({ other: () => json({}, 409) });
  assert.equal((await bff.withdraw(id, session, closed.ctx)).status, 409);
});

test('a profile save is checked before the API is asked', async () => {
  const { ctx, calls } = fakeApi();
  const good = { fullName: 'Ravi', headline: 'TGT English', city: 'Pune', subjects: ['English'], boards: ['cbse'], about: '', expectedMonthly: null, noticeDays: 30, education: [], training: [], experience: [], gender: null, dateOfBirth: null, languages: [], skills: [], preferences: { roles: [], jobTypes: [], cities: [], willingToRelocate: false }, currentMonthly: null };
  const bad = await bff.saveProfile({ ...good, boards: ['ib'] }, session, ctx);
  assert.equal(bad.status, 422);
  assert.equal(bad.body.field, 'boards');
  assert.equal(calls.length, 0);
  assert.equal((await bff.saveProfile(good, session, ctx)).status, 200);
  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].path, '/v1/careers/me/profile');
});

test('a resume must be a PDF or Word file under 5 MB', () => {
  assert.deepEqual(bff.checkResume(null), { ok: false, field: 'resume', why: 'missing' });
  assert.deepEqual(bff.checkResume({ name: 'cv.exe', type: 'application/pdf', size: 10 }), { ok: false, field: 'resume', why: 'type' });
  assert.deepEqual(bff.checkResume({ name: 'cv.pdf', type: 'image/png', size: 10 }), { ok: false, field: 'resume', why: 'type' });
  assert.deepEqual(bff.checkResume({ name: 'cv.pdf', type: 'application/pdf', size: 6 * 1024 * 1024 }), { ok: false, field: 'resume', why: 'size' });
  assert.deepEqual(bff.checkResume({ name: 'CV.PDF', type: 'application/pdf', size: 200_000 }), { ok: true });
});

test('a photo is a JPEG, PNG or WebP under 8 MB; a picture the API cannot read is the same refusal', async () => {
  assert.deepEqual(bff.checkPhoto(null), { ok: false, field: 'photo', why: 'missing' });
  assert.deepEqual(bff.checkPhoto({ type: 'image/svg+xml', size: 10 }), { ok: false, field: 'photo', why: 'type' });
  assert.deepEqual(bff.checkPhoto({ type: 'image/heic', size: 10 }), { ok: false, field: 'photo', why: 'type' });
  assert.deepEqual(bff.checkPhoto({ type: 'image/jpeg', size: 9 * 1024 * 1024 }), { ok: false, field: 'photo', why: 'size' });
  assert.deepEqual(bff.checkPhoto({ type: 'image/webp', size: 300_000 }), { ok: true });

  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ path: new URL(url).pathname, method: init.method, body: init.body });
    return json({}, 415);
  };
  const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'me.jpg', { type: 'image/jpeg' });
  const r = await bff.uploadPhoto(file, session, { ...live, fetch });
  assert.deepEqual([r.status, r.body.error], [422, 'fields'], 'a picture the API cannot read is the same refusal as a wrong type');
  assert.deepEqual([calls[0].method, calls[0].path], ['POST', '/v1/careers/me/photo']);
  assert.ok(calls[0].body instanceof FormData);

  await bff.removePhoto(session, { ...live, fetch: async (url, init) => (calls.push({ path: new URL(url).pathname, method: init.method }), json({ photo: null })) });
  assert.deepEqual([calls[1].method, calls[1].path], ['DELETE', '/v1/careers/me/photo']);
});

test('the photo is read as bytes, and nothing but an image is passed on as one', async () => {
  const picture = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
  const got = await bff.readPhoto(session, { ...live, fetch: async (_url, init) => (assert.equal(init.headers.accept, 'image/*'), new Response(picture, { headers: { 'content-type': 'image/jpeg' } })) });
  assert.equal(got.kind, 'photo');
  assert.equal(got.contentType, 'image/jpeg');
  assert.deepEqual(new Uint8Array(got.bytes), picture);
  const html = await bff.readPhoto(session, { ...live, fetch: async () => new Response('<script>', { headers: { 'content-type': 'text/html' } }) });
  assert.deepEqual([html.kind, html.result.status], ['refused', 502]);
  const none = await bff.readPhoto(session, { ...live, fetch: async () => json({}, 404) });
  assert.deepEqual([none.kind, none.result.body.error], ['refused', 'notFound']);
});

test('the API is asked with the bearer, and its refusals become the page’s words', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return json({ id: 'c1', fullName: 'Ravi' });
  };
  const ok = await bff.readMe(session, { ...live, fetch });
  assert.equal(ok.status, 200);
  assert.equal(calls[0].init.headers.authorization, `Bearer ${access}`);
  assert.equal(new URL(calls[0].url).pathname, '/v1/careers/me');
  for (const [status, error] of [[403, 'forbidden'], [404, 'notFound'], [409, 'conflict'], [429, 'busy'], [500, 'server']]) {
    const r = await bff.readMe(session, { ...live, fetch: async () => json({}, status) });
    assert.equal(r.body.error, error, `status ${status}`);
  }
  const down = await bff.readMe(session, { ...live, fetch: async () => { throw new Error('down'); } });
  assert.equal(down.body.error, 'unreachable');
  // A 401 gets one refresh; a refused refresh ends the session.
  const ended = await bff.readMe(session, { ...live, fetch: async () => json({}, 401) });
  assert.equal(ended.status, 401);
  assert.equal(ended.body.error, 'expired');
});

test('sign-in refuses a bad phone or code before the API is asked', async () => {
  const fetch = async () => assert.fail('no API call');
  assert.equal((await auth.requestCode({ phone: '12345' }, { ...live, fetch })).body.error, 'phone');
  assert.equal((await auth.signIn({ phone: '9876543210', code: '12', adultConfirmed: true }, { ...live, fetch })).body.error, 'code');
  assert.equal((await auth.signInWithFirebase({ idToken: 'not-a-jwt', adultConfirmed: true }, { ...live, fetch })).body.error, 'proof');
  const r = await auth.signInWithFirebase({ idToken: 'a.b.c', adultConfirmed: true }, { ...live, fetch: async () => json({ reason: 'firebase_off' }, 503) });
  assert.equal(r.body.error, 'firebaseOff');
});

test('only adults sign in: anything but adultConfirmed true is refused before the API is asked', async () => {
  const fetch = async () => assert.fail('no API call');
  const phone = { phone: '9876543210', code: '123456' };
  const proof = { idToken: 'a.b.c' };
  for (const adult of [undefined, false, 'true', 1, null]) {
    const extra = adult === undefined ? {} : { adultConfirmed: adult };
    for (const r of [await auth.signIn({ ...phone, ...extra }, { ...live, fetch }), await auth.signInWithFirebase({ ...proof, ...extra }, { ...live, fetch })]) {
      assert.equal(r.status, 422, String(adult));
      assert.equal(r.body.error, 'fields');
      assert.equal(r.body.field, 'adultConfirmed');
      assert.deepEqual(r.cookies, []);
    }
  }
});

test('with the confirmation, both ways in send it to the API and start a session', async () => {
  const seen = [];
  const tokens = { accessToken: access, refreshToken: 'r9', expiresIn: 900, created: true };
  const fetch = async (url, init) => {
    seen.push({ path: new URL(url).pathname, body: JSON.parse(init.body) });
    return json(tokens);
  };
  const byPhone = await auth.signIn({ phone: '9876543210', code: '123456', adultConfirmed: true }, { ...live, fetch });
  const byProof = await auth.signInWithFirebase({ idToken: 'a.b.c', adultConfirmed: true }, { ...live, fetch });
  for (const r of [byPhone, byProof]) {
    assert.equal(r.status, 200);
    assert.equal(r.body.created, true);
    assert.equal(r.cookies.length, 3);
  }
  assert.deepEqual(seen[0], { path: '/v1/careers/auth/signin', body: { phone: '+919876543210', code: '123456', adultConfirmed: true } });
  assert.deepEqual(seen[1], { path: '/v1/careers/auth/signin/firebase', body: { idToken: 'a.b.c', adultConfirmed: true } });
});

// --------------------------------------------------------- seo and pages

test('JobPosting carries the required fields, the salary band, and no script injection', () => {
  const ld = seo.jobPostingJsonLd(job);
  assert.equal(ld['@type'], 'JobPosting');
  for (const k of ['title', 'description', 'datePosted', 'hiringOrganization', 'jobLocation', 'baseSalary', 'employmentType']) assert.ok(ld[k], k);
  assert.equal(ld.baseSalary.currency, 'INR');
  assert.equal(ld.baseSalary.value.unitText, 'MONTH');
  assert.equal(ld.jobLocation.address.addressCountry, 'IN');
  const text = seo.jsonLdText({ title: '</script><script>alert(1)</script>' });
  assert.ok(!text.includes('</script>'));
});

test('robots: nothing without an origin; never the candidate’s own pages', () => {
  assert.deepEqual(robotsFor(null), { rules: [{ userAgent: '*', disallow: '/' }] });
  const r = robotsFor(new URL('https://careers.example'));
  assert.ok(r.rules[0].disallow.includes('/me'));
  assert.ok(r.rules[0].disallow.includes('/api/'));
  assert.equal(r.sitemap, 'https://careers.example/sitemap.xml');
});

test('the job page draws each state', async () => {
  const html = (data) => renderToString(createElement(JobView, { data }));
  const { ctx } = fakeApi({ other: () => json({ ...school, jobs: [] }) });
  const ok = html(await loadJob(JOB_SLUG, ctx));
  assert.match(ok, /PGT Physics/);
  assert.match(ok, /application\/ld\+json/);
  assert.match(ok, /Apply now/);
  assert.match(ok, /Report this job/);
  assert.doesNotMatch(ok, /data-part="report-form"/, 'the form opens only when asked for');
  const now = Date.now();
  assert.match(html({ job: { kind: 'notFound' }, more: [], now }), /data-state="notFound"/);
  assert.match(html({ job: { kind: 'noPermission' }, more: [], now }), /data-state="noPermission"/);
  assert.match(html({ job: { kind: 'error', reason: 'unreachable' }, more: [], now }), /data-state="error"/);
  assert.match(html({ job: { kind: 'error', reason: 'busy' }, more: [], now }), /data-state="busy"/);
  const down = await loadJob(JOB_SLUG, { ...live, fetch: async () => { throw new Error('down'); } });
  assert.equal(down.job.kind, 'error');
});

test('the school page draws what the school states, and no "null" for what it left out', () => {
  const html = (over) => renderToString(createElement(SchoolView, { data: { school: { kind: 'ok', data: { ...school, tagline: 'Learning', about: ['About us.'], classes: '1-12', address: '1 Lake Road', facts: [], jobs: [], founded: 1987, students: 1200, staff: 80, ...over } }, now: Date.now() } }));
  const full = html({});
  assert.match(full, /1,200/);
  assert.match(full, />Founded</);
  assert.match(full, /1987/);
  const none = html({ founded: null, students: null, staff: null });
  assert.doesNotMatch(none, /null/);
  assert.doesNotMatch(none, />Students</);
  assert.doesNotMatch(none, />Staff</);
  assert.doesNotMatch(none, />Founded</);
  assert.doesNotMatch(none, /NaN|undefined/);
  assert.match(none, />Classes</, 'what it did state is still there');
  const some = html({ founded: null, students: 0 });
  assert.match(some, />Students</, 'a stated zero is a fact, not a gap');
  assert.doesNotMatch(some, />Founded</);
  assert.doesNotMatch(renderToString(createElement('div', null, JSON.stringify(seo.schoolJsonLd({ ...school, founded: null, address: 'x' })))), /foundingDate/);
});

test('an application whose job Campus OS took down says so and links nowhere (S4-API-54)', async () => {
  const { ApplicationCard } = await import('../dist-test/candidate/applications.js');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const application = (over) => ({
    id: '00000000-0000-4000-a000-0000000000a1',
    job: { ...job, school },
    status: 'shortlisted',
    submittedAt: '2026-11-03T06:00:00.000Z',
    timeline: [{ status: 'submitted', at: '2026-11-03T06:00:00.000Z', note: null }],
    interviewAt: null,
    coverNote: '',
    postingRemovedAt: null,
    ...over,
  });
  const render = (a) => renderToString(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(ApplicationCard, { application: a })));
  const up = render(application());
  assert.ok(!up.includes('data-part="posting-removed"'));
  assert.ok(up.includes(`href="/jobs/${JOB_SLUG}"`));
  const removed = render(application({ postingRemovedAt: '2026-11-07T06:00:00.000Z' }));
  assert.ok(removed.includes('data-part="posting-removed"'));
  assert.match(removed, /took this job off the board/);
  assert.ok(!removed.includes(`href="/jobs/${JOB_SLUG}"`), 'its page is gone, so nothing links there');
  assert.match(removed, /Withdraw/, 'it can still be withdrawn');
});

// ---------------------------------------------------- the ways in (S4-PUB-37)

test('sign-in offers Google, email and password, and a phone code, and no email link', async () => {
  const { SignInFlow } = await import('../dist-test/auth/sign-in.js');
  const html = renderToString(createElement(SignInFlow, { next: '/me', methods: { google: true, password: true } }));
  assert.match(html, /Continue with Google/);
  assert.match(html, /Continue with email and password/);
  assert.match(html, /Send me a code/);
  assert.ok(!/sign-in link/i.test(html), 'the email link is gone');
  const off = renderToString(createElement(SignInFlow, { next: '/me', methods: { google: false, password: false } }));
  assert.ok(!off.includes('Continue with email and password'));
  assert.match(off, /Your mobile number works/);
});

test('Firebase’s password refusals read as the page’s own, and a short password is caught first', async () => {
  const fb = await import('../dist-test/auth/firebase.js');
  for (const code of ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-login-credentials']) {
    assert.equal(fb.failureOf(code), 'wrongPassword', code);
  }
  assert.equal(fb.failureOf('auth/weak-password'), 'weakPassword');
  assert.equal(fb.failureOf('auth/email-already-in-use'), 'emailTaken');
  assert.equal(fb.failureOf('auth/operation-not-allowed'), 'unavailable', 'the provider not switched on in Firebase');
  assert.equal(fb.passwordProblem('short'), 'weakPassword');
  assert.equal(fb.passwordProblem('long enough'), null);
  assert.equal(fb.continueUrlFor('https://careers.example', '/jobs/x/apply'), 'https://careers.example/sign-in?next=%2Fjobs%2Fx%2Fapply');
  assert.equal(fb.continueUrlFor('https://careers.example', '/'), 'https://careers.example/sign-in');
  // Nothing goes to Firebase that it would only refuse.
  assert.deepEqual(await fb.createWithPassword('not an email', 'long enough', 'https://x'), { ok: false, reason: 'invalidEmail' });
  assert.deepEqual(await fb.createWithPassword('a@b.in', 'short', 'https://x'), { ok: false, reason: 'weakPassword' });
  assert.deepEqual(await fb.proveWithPassword('a@b.in', '', 'https://x'), { ok: false, reason: 'wrongPassword' });
  const { errorText } = await import('../dist-test/auth/sign-in.js');
  for (const reason of ['wrongPassword', 'weakPassword', 'emailTaken', 'unverified']) {
    assert.ok(!errorText(reason).startsWith('Something went wrong'), `${reason} has its own words`);
  }
});

test('the BFF reads password, not emailLink, from the API', async () => {
  const methods = await auth.signInMethods({ ...live, fetch: async () => json({ phone: true, google: true, password: false }) });
  assert.deepEqual(methods, { google: true, password: false });
});

test('a profile the API refuses keeps its field and reason; an old API\'s candidate is read with empty lists', async () => {
  const good = { fullName: 'Ravi', headline: 'TGT English', city: 'Pune', subjects: ['English'], boards: ['cbse'], about: '', expectedMonthly: null, noticeDays: 30, education: [], training: [], experience: [], gender: null, dateOfBirth: null, languages: [], skills: [], preferences: { roles: [], jobTypes: [], cities: [], willingToRelocate: false }, currentMonthly: null };
  const refused = fakeApi({ other: () => json({ message: 'A job cannot start in the future.', field: 'experience.1' }, 422) });
  const r = await bff.saveProfile(good, session, refused.ctx);
  assert.equal(r.status, 422);
  assert.equal(r.body.field, 'experience.1');
  assert.equal(r.body.message, 'A job cannot start in the future.');
  const old = fakeApi({ other: () => json({ id: 'c1', fullName: 'Ravi' }) });
  const me = await bff.readMe(session, old.ctx);
  assert.equal(me.status, 200);
  assert.deepEqual(me.body.preferences, { roles: [], jobTypes: [], cities: [], willingToRelocate: false });
  assert.deepEqual(me.body.education, []);
});

// ------------------------------------------------------- the header's who (S4-API-58)

const sessionLib = await import('../dist-test/auth/session.js');
const whoWritten = (r) => {
  const c = r.cookies.find((w) => w.name === 'careers_who');
  return c ? sessionLib.decodeWho(c.value) : undefined;
};

test('the header learns the saved name and photo; the placeholder name is never shown', async () => {
  assert.equal(sessionLib.firstName('New candidate'), '', 'what the API calls an unnamed account is not a name');
  assert.equal(sessionLib.firstName('  Priya  Sharma '), 'Priya');
  const signedUp = { ...session, who: { name: '', kind: 'candidate' } };
  const named = await bff.readMe(signedUp, { ...live, fetch: async () => json({ id: 'c1', fullName: 'Gowtham Kumar', photo: { updatedAt: '2026-11-08T10:00:00.000Z' } }) });
  assert.deepEqual(whoWritten(named), { name: 'Gowtham', kind: 'candidate', photo: '2026-11-08T10:00:00.000Z' });

  const unchanged = await bff.readMe({ ...session, who: { name: 'Ravi', kind: 'candidate' } }, { ...live, fetch: async () => json({ id: 'c1', fullName: 'Ravi' }) });
  assert.equal(whoWritten(unchanged), undefined, 'no cookie written when nothing changed');

  const removed = await bff.readMe({ ...session, who: { name: 'Ravi', kind: 'candidate', photo: 'v1' } }, { ...live, fetch: async () => json({ id: 'c1', fullName: 'Ravi', photo: null }) });
  assert.deepEqual(whoWritten(removed), { name: 'Ravi', kind: 'candidate' }, 'a removed photo leaves the header too');

  assert.equal(sessionLib.decodeWho(sessionLib.encodeWho({ name: 'A', kind: 'candidate', photo: 'x'.repeat(41) }))?.photo, 'x'.repeat(40), 'the version is bounded');
});

// ------------------------------------------------- Campus Learn promotions

const promo = await import('../dist-test/learn-promo.js');
const api = await import('../dist-test/careers-api.js');
const { LearnFeature, LearnNote } = await import('../dist-test/ui/learn-promo.js');

test('a Learn promotion leads to Learn’s teach page, tagged by placement, and never to localhost in production', () => {
  const t = promo.teachTarget('board', { LEARN_ORIGIN: 'https://learn.example/anything', NODE_ENV: 'production' });
  assert.equal(t.origin, 'https://learn.example');
  assert.equal(t.pathname, '/teach');
  assert.equal(t.searchParams.get('utm_source'), 'careers');
  assert.equal(t.searchParams.get('utm_content'), 'board');
  assert.equal(promo.teachTarget('job', { NODE_ENV: 'production' }), null);
  assert.equal(promo.teachTarget('job', { LEARN_ORIGIN: 'javascript:alert(1)', NODE_ENV: 'production' }), null);
  assert.equal(promo.teachTarget('job', {}).origin, 'http://localhost:3200');
  assert.equal(promo.teachTarget(null, {}).searchParams.get('utm_content'), null);
  assert.equal(promo.placementOf('home'), 'home');
  assert.equal(promo.placementOf('https://evil.example'), null);
  assert.equal(promo.placementOf(null), null);
  assert.equal(promo.promoHref('board-empty'), '/go/teach?from=board-empty');
  assert.ok(robotsFor(new URL('https://careers.example')).rules[0].disallow.includes('/go/'));
});

test('the board places one Learn promotion a page, after the fourth opening or the last', () => {
  assert.equal(promo.promoAfter(12), 3);
  assert.equal(promo.promoAfter(4), 3);
  assert.equal(promo.promoAfter(2), 1);
  assert.equal(promo.promoAfter(0), -1);
  const feature = renderToString(createElement(LearnFeature, { from: 'board' }));
  assert.match(feature, /href="\/go\/teach\?from=board"/);
  assert.match(feature, /Free to start/);
  assert.doesNotMatch(feature, /₹|per month|lakh/, 'a promotion promises no income');
  const note = renderToString(createElement(LearnNote, { from: 'board-empty', title: 'T', body: 'B' }));
  assert.match(note, /href="\/go\/teach\?from=board-empty"/);
  assert.match(note, /target="_blank"/);
  assert.match(note, /rel="noopener nofollow"/);
  assert.match(feature, /target="_blank"/);
});

test('the job page carries the small Learn promotion', async () => {
  const { ctx } = fakeApi({ other: () => json({ ...school, jobs: [] }) });
  const html = renderToString(createElement(JobView, { data: await loadJob(JOB_SLUG, ctx) }));
  assert.match(html, /Teaching from home, too\?/);
  assert.match(html, /href="\/go\/teach\?from=job"/);
});
