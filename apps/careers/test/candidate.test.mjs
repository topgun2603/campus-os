import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * The candidate's half and the pages around it: signed out is refused,
 * the demo session is only honoured in demo mode, applying is idempotent and
 * refuses a second live application, withdrawing follows the rules, and the
 * BFF maps the API's refusals to the page's own words. Then the structured
 * data, robots, and the job page's states rendered as HTML.
 */
const bff = await import('../dist-test/candidate-bff.js');
const auth = await import('../dist-test/auth/bff.js');
const { COOKIE } = await import('../dist-test/auth/session.js');
const seo = await import('../dist-test/seo.js');
const { robotsFor } = await import('../dist-test/sitemap.js');
const { loadJob } = await import('../dist-test/load.js');
const { JobView } = await import('../dist-test/views/job.js');

const demo = { demo: true };
const live = { demo: false, baseUrl: 'http://api.test' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function demoSession() {
  const r = auth.demoSignIn(demo);
  const refresh = r.cookies.find((c) => c.name === COOKIE.refresh).value;
  return { refresh, access: r.cookies.find((c) => c.name === COOKIE.access).value, who: { name: 'Ananya', kind: 'candidate' } };
}

const key = () => `k-${Math.random().toString(36).slice(2, 14)}`;
const body = (over = {}) => ({ coverNote: 'Hello', expectedMonthly: 70000, noticeDays: 30, answers: { demo: 'Equilibrium', notice: 'Within 30 days' }, idempotencyKey: key(), ...over });

test('signed out: every candidate read and write is refused with the cookies cleared', async () => {
  for (const r of [
    await bff.readMe({}, demo),
    await bff.readApplications({}, demo),
    await bff.apply('pgt-chemistry-jee-neet-jaipur-9', body(), {}, demo),
    await bff.withdraw('00000000-0000-4000-b000-000000000001', {}, demo),
  ]) {
    assert.equal(r.status, 401);
    assert.equal(r.body.error, 'expired');
    assert.ok(r.cookies.every((c) => c.options.maxAge === 0));
  }
});

test('a demo sign-in is refused outright unless the server is in demo mode', () => {
  assert.equal(auth.demoSignIn(live).status, 404);
  const r = auth.demoSignIn(demo);
  assert.equal(r.status, 200);
  assert.deepEqual(r.cookies.map((c) => c.name).sort(), [COOKIE.access, COOKIE.refresh, COOKIE.who].sort());
  assert.ok(r.cookies.every((c) => c.options.httpOnly && c.options.secure));
});

test('a demo cookie on a live server is no session, and never reaches the API', async () => {
  const s = demoSession();
  const r = await bff.readMe(s, { ...live, fetch: async () => assert.fail('must not call the API') });
  assert.equal(r.status, 401);
});

test('the demo candidate has a profile and four applications at four stages', async () => {
  const s = demoSession();
  const me = await bff.readMe(s, demo);
  assert.equal(me.status, 200);
  assert.equal(me.body.fullName, 'Ananya Krishnan');
  const apps = await bff.readApplications(s, demo);
  assert.equal(apps.body.items.length, 4);
  assert.deepEqual(new Set(apps.body.items.map((a) => a.status)), new Set(['interview', 'viewed', 'submitted', 'not_selected']));
});

test('applying: one application per key, a second live one refused, the questions enforced', async () => {
  const s = demoSession();
  const slug = 'pgt-chemistry-jee-neet-jaipur-9';
  const b = body();
  const first = await bff.apply(slug, b, s, demo);
  assert.equal(first.status, 200);
  assert.equal(first.body.status, 'submitted');
  const replay = await bff.apply(slug, b, s, demo);
  assert.equal(replay.status, 200, 'the same key again is the same application');
  assert.equal(replay.body.id, first.body.id);
  assert.equal(replay.body.replayed, true);
  const again = await bff.apply(slug, body(), s, demo);
  assert.equal(again.status, 409);
  assert.equal(again.body.error, 'conflict');
  const missing = await bff.apply(slug, body({ answers: { notice: 'Within 30 days' } }), s, demo);
  assert.equal(missing.status, 422);
  assert.equal(missing.body.field, 'answers.demo');
  const gone = await bff.apply('no-such-job', body(), s, demo);
  assert.equal(gone.status, 404);
  const apps = await bff.readApplications(s, demo);
  assert.equal(apps.body.items.length, 5);
});

test('withdrawing: while undecided only, once, and never someone else’s id', async () => {
  const s = demoSession();
  const apps = (await bff.readApplications(s, demo)).body.items;
  const open = apps.find((a) => a.status === 'interview');
  const closed = apps.find((a) => a.status === 'not_selected');
  const w = await bff.withdraw(open.id, s, demo);
  assert.equal(w.status, 200);
  assert.equal(w.body.status, 'withdrawn');
  assert.equal(w.body.interviewAt, null);
  assert.equal(w.body.timeline.at(-1).status, 'withdrawn');
  assert.equal((await bff.withdraw(open.id, s, demo)).status, 200, 'withdrawing twice is still withdrawn');
  assert.equal((await bff.withdraw(closed.id, s, demo)).status, 409);
  assert.equal((await bff.withdraw('00000000-0000-4000-b000-999999999999', s, demo)).status, 404);
  assert.equal((await bff.withdraw('../me', s, demo)).status, 404);
  // Another browser's demo store is its own.
  const other = demoSession();
  const theirs = (await bff.readApplications(other, demo)).body.items.find((a) => a.id === open.id);
  assert.equal(theirs.status, 'interview');
});

test('a profile save is checked before it is stored', async () => {
  const s = demoSession();
  const me = (await bff.readMe(s, demo)).body;
  const bad = await bff.saveProfile({ ...me, boards: ['ib'] }, s, demo);
  assert.equal(bad.status, 422);
  assert.equal(bad.body.field, 'boards');
  const good = await bff.saveProfile({ ...me, headline: 'TGT English' }, s, demo);
  assert.equal(good.body.headline, 'TGT English');
  assert.equal((await bff.readMe(s, demo)).body.headline, 'TGT English');
});

test('a resume must be a PDF or Word file under 5 MB', () => {
  assert.deepEqual(bff.checkResume(null), { ok: false, field: 'resume', why: 'missing' });
  assert.deepEqual(bff.checkResume({ name: 'cv.exe', type: 'application/pdf', size: 10 }), { ok: false, field: 'resume', why: 'type' });
  assert.deepEqual(bff.checkResume({ name: 'cv.pdf', type: 'image/png', size: 10 }), { ok: false, field: 'resume', why: 'type' });
  assert.deepEqual(bff.checkResume({ name: 'cv.pdf', type: 'application/pdf', size: 6 * 1024 * 1024 }), { ok: false, field: 'resume', why: 'size' });
  assert.deepEqual(bff.checkResume({ name: 'CV.PDF', type: 'application/pdf', size: 200_000 }), { ok: true });
});

test('live mode: the API is asked with the bearer, and its refusals become the page’s words', async () => {
  const exp = Math.floor(Date.now() / 1000) + 600;
  const access = `x.${Buffer.from(JSON.stringify({ exp, name: 'Ravi' })).toString('base64url')}.y`;
  const session = { refresh: 'r1', access, who: { name: 'Ravi', kind: 'candidate' } };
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
  const ended = await bff.readMe(session, { ...live, fetch: async (url) => (url.endsWith('/v1/auth/refresh') ? json({}, 401) : json({}, 401)) });
  assert.equal(ended.status, 401);
  assert.equal(ended.body.error, 'expired');
});

test('sign-in refuses a bad phone or code before the API is asked', async () => {
  const fetch = async () => assert.fail('no API call');
  assert.equal((await auth.requestCode({ phone: '12345' }, { ...live, fetch })).body.error, 'phone');
  assert.equal((await auth.signIn({ phone: '9876543210', code: '12' }, { ...live, fetch })).body.error, 'code');
  assert.equal((await auth.signInWithFirebase({ idToken: 'not-a-jwt' }, { ...live, fetch })).body.error, 'proof');
  const r = await auth.signInWithFirebase({ idToken: 'a.b.c' }, { ...live, fetch: async () => json({ reason: 'firebase_off' }, 503) });
  assert.equal(r.body.error, 'firebaseOff');
});

// --------------------------------------------------------- seo and pages

test('JobPosting carries the required fields, the salary band, and no script injection', async () => {
  const { job } = await loadJob('pgt-physics-lucknow-1', { demo: true });
  const ld = seo.jobPostingJsonLd(job.data);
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
  const ok = html(await loadJob('pgt-physics-lucknow-1', { demo: true }));
  assert.match(ok, /PGT Physics/);
  assert.match(ok, /application\/ld\+json/);
  assert.match(ok, /Apply now/);
  const now = Date.now();
  assert.match(html({ job: { kind: 'notFound' }, more: [], now }), /data-state="notFound"/);
  assert.match(html({ job: { kind: 'noPermission' }, more: [], now }), /data-state="noPermission"/);
  assert.match(html({ job: { kind: 'error', reason: 'unreachable' }, more: [], now }), /data-state="error"/);
  assert.match(html({ job: { kind: 'error', reason: 'busy' }, more: [], now }), /data-state="busy"/);
  const down = await loadJob('pgt-physics-lucknow-1', { demo: false, baseUrl: 'http://api.test', fetch: async () => { throw new Error('down'); } });
  assert.equal(down.job.kind, 'error');
});
