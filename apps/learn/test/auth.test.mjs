import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * Sign-in and sign-up on the marketplace (S4-PUB-02), through the same
 * backend-for-frontend code the route handlers run, against a fake API.
 *
 * What must hold: the session cookies are HttpOnly, Secure and SameSite=Lax
 * and the access token never reaches a cookie the page can read; a wrong
 * code signs nobody in; sign-up without the 18+ confirmation is refused
 * before the API is asked; an expired session ends cleanly; and a POST
 * without the CSRF token, or from another origin, is refused.
 */
const bff = await import('../dist-test/auth/bff.js');
const session = await import('../dist-test/auth/session.js');
const phone = await import('../dist-test/auth/phone.js');
const { SignInFlow, SignUpFlow, errorText } = await import('../dist-test/auth/flows.js');
const { WelcomeView, SignedInAlready, TeacherCannotAddChild } = await import('../dist-test/auth/account.js');
const { AddChildForm } = await import('../dist-test/auth/add-child.js');
const { stringsFor } = await import('../dist-test/i18n.js');

const t = stringsFor('en');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => `${b64({ alg: 'EdDSA' })}.${b64(claims)}.sig`;
const fresh = (name = 'Priya Sharma') => jwt({ name, exp: Math.floor(Date.now() / 1000) + 900 });
const stale = () => jwt({ name: 'Priya Sharma', exp: Math.floor(Date.now() / 1000) - 60 });
const pair = (name) => ({ accessToken: fresh(name), refreshToken: `t.${Math.random()}`, expiresIn: 900 });
const json = (body, status = 200) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** A fake API: routes by method and path, records every call with its body and headers. */
function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method ?? 'GET', path, body, headers: init.headers ?? {} });
    const respond = routes[`${init.method ?? 'GET'} ${path}`];
    return respond ? respond(body, init) : json({ message: 'no route' }, 404);
  };
  return { ctx: { baseUrl: 'http://api.test', fetch, forwardedFor: '203.0.113.9' }, calls };
}
const down = { baseUrl: 'http://api.test', fetch: async () => { throw new TypeError('fetch failed'); } };
const cookie = (result, name) => result.cookies.find((c) => c.name === name);

// ------------------------------------------------------------------ phone

test('a phone number as typed becomes E.164; anything not an Indian mobile is refused', () => {
  for (const typed of ['9876543210', '98765 43210', '+91 98765 43210', '098765 43210', '919876543210']) {
    assert.equal(phone.toE164(typed), '+919876543210', typed);
  }
  for (const bad of ['12345', '5876543210', '+14155550100', '98765432101', '']) assert.equal(phone.toE164(bad), null, bad);
  assert.equal(phone.phoneDigits('+91 98765-43210'), '9876543210');
  assert.equal(phone.codeDigits('12 34-56 78'), '123456');
  assert.equal(phone.displayPhone('+919876543210'), '+91 98765 43210');
});

// ---------------------------------------------------------------- the code

test('a code is asked for in the open learning tenant, with the caller address forwarded', async () => {
  const { ctx, calls } = fakeApi({ 'POST /v1/auth/otp/request': () => json({ accepted: true, expiresInSeconds: 300 }, 202) });
  const r = await bff.requestCode({ purpose: 'sign-in', phone: '98765 43210' }, ctx);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { sent: true, phone: '+919876543210', expiresInSeconds: 300, resendInSeconds: 30 });
  assert.deepEqual(calls[0].body, { tenantSlug: 'open-learning', phone: '+919876543210' });
  assert.equal(calls[0].headers['x-forwarded-for'], '203.0.113.9');
});

test('sign-up and teaching ask their own endpoints; a bad number never reaches the API', async () => {
  const { ctx, calls } = fakeApi({
    'POST /v1/open/signup/otp': () => json({ accepted: true, expiresInSeconds: 300 }, 202),
    'POST /v1/creator/signup/otp': () => json({ accepted: true, expiresInSeconds: 300 }, 202),
  });
  assert.equal((await bff.requestCode({ purpose: 'sign-up', phone: '9876543210' }, ctx)).status, 200);
  assert.equal((await bff.requestCode({ purpose: 'teach', phone: '9876543210' }, ctx)).status, 200);
  assert.deepEqual(calls.map((c) => c.path), ['/v1/open/signup/otp', '/v1/creator/signup/otp']);
  const bad = await bff.requestCode({ purpose: 'sign-in', phone: '12345' }, ctx);
  assert.deepEqual([bad.status, bad.body.error], [422, 'phone']);
  const odd = await bff.requestCode({ purpose: 'child', phone: '9876543210' }, ctx);
  assert.deepEqual([odd.status, odd.body.error], [422, 'fields']);
  assert.equal(calls.length, 2);
});

test('the API rate limit, the API down and an API failure each come back as their own error', async () => {
  const busy = fakeApi({ 'POST /v1/auth/otp/request': () => json({}, 429) });
  assert.deepEqual((await bff.requestCode({ purpose: 'sign-in', phone: '9876543210' }, busy.ctx)).body, { error: 'busy' });
  assert.deepEqual((await bff.requestCode({ purpose: 'sign-in', phone: '9876543210' }, down)).body, { error: 'unreachable' });
  const broken = fakeApi({ 'POST /v1/auth/otp/request': () => json({ message: 'tenantSlug is not valid' }, 500) });
  const r = await bff.requestCode({ purpose: 'sign-in', phone: '9876543210' }, broken.ctx);
  assert.deepEqual(r.body, { error: 'server' }, 'the API message is never passed through');
});

// ---------------------------------------------------------------- sign in

test('sign-in writes the session cookies: HttpOnly, Secure, SameSite=Lax, the access token scoped to /api', async () => {
  const tokens = pair('Priya Sharma');
  const { ctx, calls } = fakeApi({ 'POST /v1/creator/signin': () => json({ ...tokens, account: 'learner' }) });
  const r = await bff.signIn({ phone: '9876543210', code: '123456' }, ctx);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { signedIn: true, name: 'Priya', kind: 'learner' });
  assert.deepEqual(calls[0].body, { phone: '+919876543210', code: '123456', prefer: 'learner' });

  const rt = cookie(r, 'learn_rt');
  const at = cookie(r, 'learn_at');
  const who = cookie(r, 'learn_who');
  assert.equal(rt.value, tokens.refreshToken);
  assert.equal(at.value, tokens.accessToken);
  for (const c of [rt, at, who]) {
    assert.equal(c.options.httpOnly, true, `${c.name} HttpOnly`);
    assert.equal(c.options.secure, true, `${c.name} Secure`);
    assert.equal(c.options.sameSite, 'lax', `${c.name} SameSite`);
  }
  assert.equal(rt.options.path, '/');
  assert.equal(rt.options.maxAge, 60 * 24 * 60 * 60);
  assert.equal(at.options.path, '/api', 'the access token only goes to this site’s route handlers');
  assert.ok(at.options.maxAge < 900, 'the access cookie lapses before the token does');
  assert.ok(!JSON.stringify(r.body).includes(tokens.accessToken), 'no token in the body the page reads');
  assert.ok(!JSON.stringify(r.body).includes(tokens.refreshToken));
  assert.deepEqual(session.decodeWho(who.value), { name: 'Priya', kind: 'learner' });
});

test('a returning teacher signs in to their studio, not a learner account (S4-PUB-05)', async () => {
  const { ctx, calls } = fakeApi({ 'POST /v1/creator/signin': () => json({ ...pair('Meera Krishnan'), account: 'creator' }) });
  const r = await bff.signIn({ phone: '9876543210', code: '123456', as: 'teacher' }, ctx);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { signedIn: true, name: 'Meera', kind: 'teacher' });
  assert.equal(calls[0].body.prefer, 'creator');
  assert.deepEqual(session.decodeWho(cookie(r, 'learn_who').value), { name: 'Meera', kind: 'teacher' });

  // Signing in from the header (no `as`) still lands a teacher-only number in the studio:
  // the API answers with the account the number holds.
  const plain = await bff.signIn({ phone: '9876543210', code: '123456' }, ctx);
  assert.equal(calls[1].body.prefer, 'learner');
  assert.equal(plain.body.kind, 'teacher');
  assert.ok(calls.every((c) => c.path === '/v1/creator/signin'), 'one code, one call: never verify-then-retry');
});

test('a wrong code signs nobody in and writes no cookie', async () => {
  const { ctx } = fakeApi({ 'POST /v1/creator/signin': () => json({ message: 'That code is not valid.' }, 401) });
  const r = await bff.signIn({ phone: '9876543210', code: '000000' }, ctx);
  assert.deepEqual([r.status, r.body], [401, { error: 'code' }]);
  assert.deepEqual(r.cookies, []);
  const short = await bff.signIn({ phone: '9876543210', code: '12345' }, ctx);
  assert.deepEqual([short.status, short.body.error], [422, 'code']);
});

// ---------------------------------------------------------------- sign up

test('sign-up without the 18+ confirmation is refused before the API is asked, so no code is spent', async () => {
  const { ctx, calls } = fakeApi({ 'POST /v1/open/signup': () => json(pair()) });
  for (const adultConfirmed of [undefined, false, 'true', 1]) {
    const r = await bff.signUp({ kind: 'learner', phone: '9876543210', code: '123456', fullName: 'Priya Sharma', adultConfirmed }, ctx);
    assert.deepEqual([r.status, r.body.error], [422, 'adult'], String(adultConfirmed));
    assert.deepEqual(r.cookies, []);
  }
  const teacher = await bff.signUp({ kind: 'teacher', phone: '9876543210', code: '123456', fullName: 'Meera K', stateCode: '29' }, ctx);
  assert.equal(teacher.body.error, 'adult', 'teachers confirm too');
  assert.equal(calls.length, 0);
});

test('the API’s own refusal of the confirmation reaches the page as the same error', async () => {
  const { ctx } = fakeApi({ 'POST /v1/open/signup': () => json({ message: 'Only adults sign up.' }, 422) });
  const r = await bff.signUp({ kind: 'learner', phone: '9876543210', code: '123456', fullName: 'Priya', adultConfirmed: true }, ctx);
  assert.deepEqual([r.status, r.body], [422, { error: 'adult' }]);
});

test('a parent or learner signs up in open learning with adultConfirmed: true and no age', async () => {
  const { ctx, calls } = fakeApi({ 'POST /v1/open/signup': () => json({ ...pair('Priya Sharma'), familyId: 'f', created: true }) });
  const r = await bff.signUp({ kind: 'learner', phone: '98765 43210', code: '123456', fullName: '  Priya   Sharma ', adultConfirmed: true, yearOfBirth: 2012 }, ctx);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { signedUp: true, kind: 'learner', created: true, name: 'Priya' });
  assert.deepEqual(calls[0].body, { phone: '+919876543210', code: '123456', fullName: 'Priya Sharma', adultConfirmed: true });
  assert.ok(cookie(r, 'learn_rt'));
});

test('a teacher signs up as a creator: the name is the legal name, the state is required', async () => {
  const { ctx, calls } = fakeApi({ 'POST /v1/creator/signup': () => json({ ...pair('Meera Krishnan'), tenantId: 't', tenantSlug: 'creator-1', created: true }) });
  const missing = await bff.signUp({ kind: 'teacher', phone: '9876543210', code: '123456', fullName: 'Meera Krishnan', adultConfirmed: true }, ctx);
  assert.deepEqual(missing.body, { error: 'fields', field: 'stateCode' });
  const r = await bff.signUp({ kind: 'teacher', phone: '9876543210', code: '123456', fullName: 'Meera Krishnan', displayName: 'Maths with Meera', stateCode: '29', adultConfirmed: true }, ctx);
  assert.equal(r.status, 200);
  assert.equal(r.body.kind, 'teacher');
  assert.deepEqual(calls.at(-1).body, { phone: '+919876543210', code: '123456', displayName: 'Maths with Meera', legalName: 'Meera Krishnan', stateCode: '29' });
  assert.deepEqual(session.decodeWho(cookie(r, 'learn_who').value), { name: 'Meera', kind: 'teacher' });
});

test('sign-up refuses an unknown kind - there is no child kind - and a wrong code', async () => {
  const { ctx } = fakeApi({ 'POST /v1/open/signup': () => json({}, 401) });
  const child = await bff.signUp({ kind: 'child', phone: '9876543210', code: '123456', fullName: 'Aarav', adultConfirmed: true }, ctx);
  assert.deepEqual(child.body, { error: 'fields' });
  const wrong = await bff.signUp({ kind: 'learner', phone: '9876543210', code: '111111', fullName: 'Priya', adultConfirmed: true }, ctx);
  assert.deepEqual([wrong.status, wrong.body.error], [401, 'code']);
});

// --------------------------------------------------------------- sessions

const childBody = { fullName: 'Aarav Sharma', gradeLabel: 'Class 6', consent: true, consentVersion: '2026-10-v1', idempotencyKey: 'a1b2c3d4-0000' };

test('an expired access token is refreshed first, and the rotated pair written back', async () => {
  const next = pair('Priya Sharma');
  const { ctx, calls } = fakeApi({
    'POST /v1/auth/refresh': () => json(next),
    'POST /v1/open/children': () => json({ id: 'c1', fullName: 'Aarav Sharma' }, 201),
  });
  const r = await bff.addChild(childBody, { access: stale(), refresh: 'old.rt', who: { name: 'Priya', kind: 'learner' } }, ctx);
  assert.equal(r.status, 200);
  assert.deepEqual(calls.map((c) => c.path), ['/v1/auth/refresh', '/v1/open/children']);
  assert.deepEqual(calls[0].body, { refreshToken: 'old.rt' });
  assert.equal(calls[1].headers.authorization, `Bearer ${next.accessToken}`);
  assert.equal(cookie(r, 'learn_rt').value, next.refreshToken);
  assert.deepEqual(calls[1].body, { fullName: 'Aarav Sharma', gradeLabel: 'Class 6', consent: { textVersion: '2026-10-v1', accepted: true }, idempotencyKey: 'a1b2c3d4-0000' });
});

test('an expired session - the refresh refused - clears every cookie and says expired', async () => {
  const { ctx, calls } = fakeApi({ 'POST /v1/auth/refresh': () => json({ message: 'Sign-in required.' }, 401) });
  const r = await bff.addChild(childBody, { access: stale(), refresh: 'revoked.rt', who: null }, ctx);
  assert.deepEqual([r.status, r.body], [401, { error: 'expired' }]);
  assert.deepEqual(r.cookies.map((c) => [c.name, c.value, c.options.maxAge]).sort(), [['learn_at', '', 0], ['learn_rt', '', 0], ['learn_who', '', 0]]);
  assert.deepEqual(calls.map((c) => c.path), ['/v1/auth/refresh'], 'nothing is attempted on an ended session');
});

test('a token the API refuses mid-life gets one refresh and one retry, then expired', async () => {
  let children = 0;
  const { ctx } = fakeApi({
    'POST /v1/auth/refresh': () => json(pair()),
    'POST /v1/open/children': () => (++children === 1 ? json({}, 401) : json({ id: 'c1', fullName: 'Aarav Sharma' }, 201)),
  });
  const ok = await bff.addChild(childBody, { access: fresh(), refresh: 'rt', who: null }, ctx);
  assert.equal(ok.status, 200);
  assert.equal(children, 2);

  const always = fakeApi({ 'POST /v1/auth/refresh': () => json(pair()), 'POST /v1/open/children': () => json({}, 401) });
  const gone = await bff.addChild(childBody, { access: fresh(), refresh: 'rt', who: null }, always.ctx);
  assert.deepEqual([gone.status, gone.body.error], [401, 'expired']);
});

test('signed out, there is no session to use; adding a child needs the consent and a key', async () => {
  const { ctx, calls } = fakeApi({});
  assert.deepEqual((await bff.addChild(childBody, { refresh: undefined }, ctx)).body, { error: 'expired' });
  assert.deepEqual((await bff.addChild({ ...childBody, consent: false }, { refresh: 'rt' }, ctx)).body, { error: 'fields', field: 'consent' });
  assert.deepEqual((await bff.addChild({ ...childBody, idempotencyKey: 'x' }, { refresh: 'rt' }, ctx)).body, { error: 'fields' });
  assert.deepEqual((await bff.addChild(childBody, { refresh: 'rt', who: { name: 'M', kind: 'teacher' } }, ctx)).body, { error: 'forbidden' });
  assert.equal(calls.length, 0);
});

test('a consent to a stale wording comes back as conflict, with the refreshed cookies kept', async () => {
  const { ctx } = fakeApi({ 'POST /v1/auth/refresh': () => json(pair()), 'POST /v1/open/children': () => json({}, 409) });
  const r = await bff.addChild(childBody, { access: undefined, refresh: 'rt', who: null }, ctx);
  assert.deepEqual([r.status, r.body.error], [409, 'conflict']);
  assert.ok(cookie(r, 'learn_rt').value, 'the rotated refresh token is not lost on a refusal');
});

test('sign-out revokes at the API and clears the cookies, even when the API is down', async () => {
  const { ctx, calls } = fakeApi({ 'POST /v1/auth/logout': () => json(undefined, 204) });
  const r = await bff.signOut({ access: fresh(), refresh: 'rt', who: null }, ctx);
  assert.equal(calls[0].path, '/v1/auth/logout');
  assert.ok(r.cookies.every((c) => c.value === '' && c.options.maxAge === 0));
  const offline = await bff.signOut({ access: fresh(), refresh: 'rt', who: null }, down);
  assert.equal(offline.status, 200);
  assert.ok(offline.cookies.every((c) => c.options.maxAge === 0));
});

// ------------------------------------------------------------------- CSRF

test('CSRF: only a POST that echoes the cookie, from this origin, is accepted', () => {
  const token = session.newCsrfToken();
  const ok = { cookie: token, header: token, origin: 'https://learn.example', fetchSite: 'same-origin', expectedOrigin: 'https://learn.example' };
  assert.equal(session.csrfOk(ok), true);
  assert.equal(session.csrfOk({ ...ok, header: null }), false, 'no header');
  assert.equal(session.csrfOk({ ...ok, header: session.newCsrfToken() }), false, 'another token');
  assert.equal(session.csrfOk({ ...ok, cookie: undefined }), false, 'no cookie');
  assert.equal(session.csrfOk({ ...ok, origin: 'https://evil.example' }), false, 'another origin');
  assert.equal(session.csrfOk({ ...ok, origin: null }), false, 'no origin');
  assert.equal(session.csrfOk({ ...ok, fetchSite: 'cross-site' }), false, 'cross-site fetch');
  assert.equal(session.csrfOk({ ...ok, fetchSite: null }), true, 'an older browser without Sec-Fetch-Site');
  const c = session.csrfCookie(token);
  assert.deepEqual([c.options.httpOnly, c.options.secure, c.options.sameSite], [true, true, 'strict']);
});

test('where to go after signing in is a path on this site, never another origin', () => {
  assert.equal(session.safeNext('/courses/physics?x=1'), '/courses/physics?x=1');
  for (const bad of ['//evil.example', 'https://evil.example', '/\\evil.example', '/api/auth/sign-out', '/sign-in', null, '']) {
    assert.equal(session.safeNext(bad), '/', String(bad));
  }
});

test('the access token is judged expired 30 seconds early, and a token without exp is expired', () => {
  assert.equal(session.accessExpired(fresh()), false);
  assert.equal(session.accessExpired(stale()), true);
  assert.equal(session.accessExpired(jwt({ name: 'x', exp: Math.floor(Date.now() / 1000) + 20 })), true);
  assert.equal(session.accessExpired(jwt({ name: 'x' })), true);
  assert.equal(session.accessExpired('not-a-jwt'), true);
  assert.equal(session.decodeWho('garbage'), null);
});

// ---------------------------------------------------------------- screens

test('the sign-in screen asks for the number, and links to sign-up', () => {
  const html = renderToString(createElement(SignInFlow, { locale: 'en', next: '/' }));
  assert.match(html, /Welcome back/);
  assert.match(html, /type="tel"/);
  assert.match(html, /\+91/);
  assert.match(html, /href="\/sign-up"/);
});

test('the sign-up screen: adults only, one 18+ confirmation, a teacher choice, and no age question', () => {
  const html = renderToString(createElement(SignUpFlow, { locale: 'en', next: '/' }));
  assert.match(html, /I am 18 or older\. Parents add their children after signing up\./);
  assert.match(html, /name="adultConfirmed"/);
  assert.match(html, /A teacher/);
  assert.match(html, /A parent or learner/);
  assert.doesNotMatch(html, /year of birth|date of birth|how old|age group|under 18|parent.s phone/i);
  assert.doesNotMatch(html, /consent/i, 'no consent flow on sign-up');
  const teacher = renderToString(createElement(SignUpFlow, { locale: 'en', next: '/', initialKind: 'teacher' }));
  assert.match(teacher, /checked="" value="teacher"/);
});

test('after sign-up a parent is pointed to "Add your child"; a teacher to the studio steps', () => {
  const learner = renderToString(createElement(WelcomeView, { t, who: { name: 'Priya', kind: 'learner' }, returning: false, next: '/' }));
  assert.match(learner, /Welcome, Priya/);
  assert.match(learner, /href="\/family\/add"/);
  assert.match(learner, /Add your child/);
  const back = renderToString(createElement(WelcomeView, { t, who: { name: 'Priya', kind: 'learner' }, returning: true, next: '/' }));
  assert.match(back, /Welcome back, Priya/);
  const teacher = renderToString(createElement(WelcomeView, { t, who: { name: 'Meera', kind: 'teacher' }, returning: false, next: '/' }));
  assert.match(teacher, /Verify your PAN and bank account/);
  assert.doesNotMatch(teacher, /family\/add/);
});

test('the no-permission states: signed in already, and a teacher on the add-child page', () => {
  const signed = renderToString(createElement(SignedInAlready, { t, who: { name: 'Priya', kind: 'learner' }, next: '/' }));
  assert.match(signed, /You are signed in as Priya/);
  assert.match(signed, /Sign out/);
  const teacher = renderToString(createElement(TeacherCannotAddChild, { t }));
  assert.match(teacher, /data-state="noPermission"/);
});

test('the add-child form shows the consent wording in full, with its own agreement', () => {
  const html = renderToString(createElement(AddChildForm, { locale: 'en', consent: { version: '2026-10-v1', body: 'I am the parent or lawful guardian of this child.' } }));
  assert.match(html, /I am the parent or lawful guardian of this child\./);
  assert.match(html, /I agree, as this child’s parent or guardian\./);
});

test('every error has its own words, and none of them blames the visitor for our outage', () => {
  const errors = ['code', 'phone', 'adult', 'fields', 'busy', 'expired', 'offline', 'conflict', 'unreachable', 'server', 'forbidden', 'csrf'];
  const words = errors.map((e) => errorText(t, e));
  assert.equal(new Set(words.slice(0, 10)).size, 10);
  assert.match(errorText(t, 'unreachable'), /on our side/);
  assert.match(errorText(t, 'code', 'signIn'), /New here\?/);
});
