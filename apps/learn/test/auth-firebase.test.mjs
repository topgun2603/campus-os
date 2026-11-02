import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

/**
 * Google and email sign-in on the marketplace, beside the phone code
 * (S4-PUB-26), through the same backend-for-frontend code the route handlers
 * run, against a fake API; and the screens each state draws.
 *
 * What must hold: a proof the browser hands over goes to the API and nowhere
 * else, and a malformed one never leaves this server; each refusal comes back
 * as its own error - the sign-in could not be checked, no account, Firebase
 * off, closed account - so the page can say the right thing; a phone code
 * with a proof adds the email and says whether it did; a learner signs up
 * with Google with no phone but still only as an adult; a teacher's sign-up
 * keeps the phone code and carries the proof; and every new word has Hindi.
 */
const bff = await import('../dist-test/auth/bff.js');
const fb = await import('../dist-test/auth/firebase.js');
const { SignInFlow, SignUpFlow, errorText } = await import('../dist-test/auth/flows.js');
const ways = await import('../dist-test/auth/ways.js');
const { stringsFor } = await import('../dist-test/i18n.js');

const t = stringsFor('en');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => `${b64({ alg: 'RS256' })}.${b64(claims)}.c2ln`;
const fresh = (name = 'Priya Sharma') => jwt({ name, exp: Math.floor(Date.now() / 1000) + 900 });
const pair = (name, extra = {}) => ({ accessToken: fresh(name), refreshToken: `t.${Math.random()}`, expiresIn: 900, ...extra });
const json = (body, status = 200) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ID_TOKEN = jwt({ email: 'priya@example.com', email_verified: true });

function fakeApi(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method ?? 'GET', path, body });
    const respond = routes[`${init.method ?? 'GET'} ${path}`];
    return respond ? respond(body) : json({ message: 'no route' }, 404);
  };
  return { ctx: { baseUrl: 'http://api.test', fetch }, calls };
}
const cookie = (result, name) => result.cookies.find((c) => c.name === name);

// ------------------------------------------------------------------ the BFF

test('a Google or email proof signs in to the account its email holds, with the session cookies', async () => {
  const { ctx, calls } = fakeApi({ 'POST /v1/creator/signin/firebase': () => json(pair('Meera Krishnan', { account: 'creator' })) });
  const r = await bff.signInWithFirebase({ idToken: ID_TOKEN, as: 'teacher' }, ctx);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { signedIn: true, name: 'Meera', kind: 'teacher' });
  assert.deepEqual(calls[0].body, { idToken: ID_TOKEN, prefer: 'creator' });
  assert.equal(cookie(r, 'learn_at').options.httpOnly, true);

  const strict = await bff.signInWithFirebase({ idToken: ID_TOKEN, as: 'learner', strict: true }, ctx);
  assert.equal(strict.status, 200);
  assert.deepEqual(calls[1].body, { idToken: ID_TOKEN, prefer: 'learner', strict: true });
});

test('each refusal comes back as its own error, and writes no cookie', async () => {
  const cases = [
    [json({ reason: 'no_account' }, 404), 404, 'noAccount'],
    [json({ reason: 'firebase_token' }, 401), 401, 'proof'],
    [json({ reason: 'firebase_off' }, 503), 503, 'firebaseOff'],
    [json({ reason: 'disabled' }, 403), 403, 'disabled'],
    [json({ message: 'slow down' }, 429), 429, 'busy'],
    [json({}, 500), 502, 'server'],
  ];
  for (const [response, status, error] of cases) {
    const { ctx } = fakeApi({ 'POST /v1/creator/signin/firebase': () => response });
    const r = await bff.signInWithFirebase({ idToken: ID_TOKEN }, ctx);
    assert.deepEqual([r.status, r.body.error], [status, error], error);
    assert.equal(r.cookies.length, 0);
  }
  const down = await bff.signInWithFirebase({ idToken: ID_TOKEN }, { baseUrl: 'http://api.test', fetch: async () => { throw new TypeError('fetch failed'); } });
  assert.equal(down.body.error, 'unreachable');
});

test('a malformed proof never reaches the API', async () => {
  const { ctx, calls } = fakeApi({});
  for (const bad of [undefined, '', 'not-a-token', 'a.b', 42, `${'a'.repeat(4100)}.b.c`, 'a.b.c d']) {
    const r = await bff.signInWithFirebase({ idToken: bad }, ctx);
    assert.deepEqual([r.status, r.body.error], [401, 'proof'], String(bad).slice(0, 20));
  }
  const linked = await bff.signIn({ phone: '9876543210', code: '123456', idToken: 'nope' }, ctx);
  assert.equal(linked.body.error, 'proof');
  const up = await bff.signUp({ kind: 'learner', idToken: 'nope', fullName: 'Priya', adultConfirmed: true }, ctx);
  assert.equal(up.body.error, 'proof');
  assert.equal(calls.length, 0);
});

test('a phone code with a proof adds the email, and says whether it could', async () => {
  const { ctx, calls } = fakeApi({
    'POST /v1/creator/signin': (body) =>
      json(pair('Divya Gowtham', { account: 'learner', linkedEmail: body.firebaseIdToken ? 'priya@example.com' : undefined })),
  });
  const r = await bff.signIn({ phone: '9000000001', code: '123456', as: 'learner', idToken: ID_TOKEN }, ctx);
  assert.equal(r.status, 200);
  assert.equal(r.body.linkedEmail, 'priya@example.com');
  assert.deepEqual(calls[0].body, { phone: '+919000000001', code: '123456', prefer: 'learner', firebaseIdToken: ID_TOKEN });

  const taken = fakeApi({ 'POST /v1/creator/signin': () => json(pair('Divya', { account: 'learner', linkedEmail: null })) });
  const r2 = await bff.signIn({ phone: '9000000001', code: '123456', idToken: ID_TOKEN }, taken.ctx);
  assert.equal(r2.body.linkedEmail, null);

  // Without a proof the answer is as it always was: no linkedEmail at all.
  const plain = await bff.signIn({ phone: '9000000001', code: '123456' }, ctx);
  assert.equal('linkedEmail' in plain.body, false);

  // A proof that expired while the code was typed: its own error, not "wrong code".
  const expired = fakeApi({ 'POST /v1/creator/signin': () => json({ reason: 'firebase_token' }, 401) });
  assert.equal((await bff.signIn({ phone: '9000000001', code: '123456', idToken: ID_TOKEN }, expired.ctx)).body.error, 'proof');
  const wrong = fakeApi({ 'POST /v1/creator/signin': () => json({ message: 'That code is not valid.' }, 401) });
  assert.equal((await bff.signIn({ phone: '9000000001', code: '123456', idToken: ID_TOKEN }, wrong.ctx)).body.error, 'code');
});

test('a learner signs up with Google: no phone, no code, still only as an adult', async () => {
  const { ctx, calls } = fakeApi({ 'POST /v1/open/signup/firebase': () => json(pair('Priya Sharma', { familyId: 'f', created: true })) });
  const r = await bff.signUp({ kind: 'learner', idToken: ID_TOKEN, fullName: '  Priya   Sharma ', adultConfirmed: true }, ctx);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { signedUp: true, kind: 'learner', created: true, name: 'Priya' });
  assert.deepEqual(calls[0].body, { idToken: ID_TOKEN, fullName: 'Priya Sharma', adultConfirmed: true });

  for (const adultConfirmed of [false, 'true', undefined]) {
    const refused = await bff.signUp({ kind: 'learner', idToken: ID_TOKEN, fullName: 'A Child', adultConfirmed }, ctx);
    assert.equal(refused.body.error, 'adult');
  }
  const noName = await bff.signUp({ kind: 'learner', idToken: ID_TOKEN, fullName: ' ', adultConfirmed: true }, ctx);
  assert.equal(noName.body.field, 'fullName');
  assert.equal(calls.length, 1);
});

test('a teacher signs up with the proof and a phone code; the proof rides along', async () => {
  const { ctx, calls } = fakeApi({ 'POST /v1/creator/signup': () => json(pair('Ravi Kumar', { created: true, linkedEmail: 'ravi@example.com' })) });
  const r = await bff.signUp(
    { kind: 'teacher', idToken: ID_TOKEN, phone: '9000000005', code: '123456', fullName: 'Ravi Kumar', stateCode: '33', adultConfirmed: true },
    ctx,
  );
  assert.equal(r.status, 200);
  assert.equal(r.body.linkedEmail, 'ravi@example.com');
  assert.equal(calls[0].body.firebaseIdToken, ID_TOKEN);
  assert.equal(calls[0].body.phone, '+919000000005');
  // A teacher with a proof but no code is still refused before the API.
  const noCode = await bff.signUp({ kind: 'teacher', idToken: ID_TOKEN, phone: '9000000005', fullName: 'R', stateCode: '33', adultConfirmed: true }, ctx);
  assert.equal(noCode.body.error, 'code');
});

test('the pages ask the API which ways it offers; when it cannot be asked, the buttons stay', async () => {
  const off = fakeApi({ 'GET /v1/creator/sign-in-methods': () => json({ phone: true, google: false, emailLink: false }) });
  assert.deepEqual(await bff.signInMethods(off.ctx), { google: false, emailLink: false });
  const on = fakeApi({ 'GET /v1/creator/sign-in-methods': () => json({ phone: true, google: true, emailLink: true }) });
  assert.deepEqual(await bff.signInMethods(on.ctx), { google: true, emailLink: true });
  const broken = fakeApi({ 'GET /v1/creator/sign-in-methods': () => json({}, 500) });
  assert.deepEqual(await bff.signInMethods(broken.ctx), { google: true, emailLink: true });
});

// --------------------------------------------------------- the browser half

test('Firebase errors become the page’s own few', () => {
  assert.equal(fb.failureOf('auth/popup-closed-by-user'), 'closed');
  assert.equal(fb.failureOf('auth/cancelled-popup-request'), 'closed');
  assert.equal(fb.failureOf('auth/popup-blocked'), 'blocked');
  assert.equal(fb.failureOf('auth/network-request-failed'), 'offline');
  assert.equal(fb.failureOf('auth/operation-not-allowed'), 'unavailable');
  assert.equal(fb.failureOf('auth/unauthorized-domain'), 'unavailable');
  assert.equal(fb.failureOf('auth/too-many-requests'), 'busy');
  assert.equal(fb.failureOf('auth/invalid-email', 'send'), 'invalidEmail');
  assert.equal(fb.failureOf('auth/invalid-email', 'complete'), 'wrongEmail');
  assert.equal(fb.failureOf('auth/invalid-action-code', 'complete'), 'expired');
  assert.equal(fb.failureOf('auth/expired-action-code', 'complete'), 'expired');
  assert.equal(fb.failureOf('auth/something-new'), 'failed');
  assert.equal(fb.failureOf(undefined), 'failed');
});

test('an email is checked before Firebase is asked, and remembered for the link’s return', () => {
  for (const ok of ['a@b.co', ' Priya.Rao@Example.com ']) assert.equal(fb.looksLikeEmail(ok), true, ok);
  for (const bad of ['', 'priya', 'priya@', '@x.com', 'a b@c.com', 'a@b']) assert.equal(fb.looksLikeEmail(bad), false, bad);
  const map = new Map();
  const store = { setItem: (k, v) => map.set(k, v), getItem: (k) => map.get(k) ?? null, removeItem: (k) => map.delete(k) };
  fb.rememberPending(' Priya@Example.com ', store);
  assert.equal(fb.pendingEmail(store), 'priya@example.com');
  fb.forgetPending(store);
  assert.equal(fb.pendingEmail(store), null);
  map.set(fb.PENDING_KEY, '{not json');
  assert.equal(fb.pendingEmail(store), null);
  // A private window that throws on storage: nothing breaks, the page asks for the address.
  const throwing = { setItem: () => { throw new Error('quota'); }, getItem: () => { throw new Error('denied'); } };
  fb.rememberPending('a@b.co', throwing);
  assert.equal(fb.pendingEmail(throwing), null);
});

test('the link brings the visitor back to what they came for', () => {
  assert.equal(fb.continueUrlFor('https://learn.example', 'sign-in', 'learner', '/'), 'https://learn.example/sign-in/email?intent=sign-in');
  assert.equal(
    fb.continueUrlFor('https://learn.example', 'sign-up', 'teacher', '/courses/x'),
    'https://learn.example/sign-in/email?intent=sign-up&as=teacher&next=%2Fcourses%2Fx',
  );
});

// ---------------------------------------------------------------- screens

test('sign-in offers Google and email above the phone number', () => {
  const html = renderToString(createElement(SignInFlow, { locale: 'en', next: '/', methods: { google: true, emailLink: true } }));
  assert.match(html, /Continue with Google/);
  assert.match(html, /Continue with email/);
  assert.match(html, /or use your mobile number/);
  assert.match(html, /type="tel"/);
  assert.ok(html.indexOf('Continue with Google') < html.indexOf('type="tel"'));
});

test('with Firebase off on the server, the page says so and keeps the phone code', () => {
  for (const Flow of [SignInFlow, SignUpFlow]) {
    const html = renderToString(createElement(Flow, { locale: 'en', next: '/', methods: { google: false, emailLink: false } }));
    assert.match(html, /data-state="waysOff"/);
    assert.match(html, /Your mobile number works as always/);
    assert.doesNotMatch(html, /Continue with Google/);
    assert.match(html, /type="tel"/);
  }
});

test('sign-up offers the three ways under the choice of who is joining, adults only still', () => {
  const html = renderToString(createElement(SignUpFlow, { locale: 'en', next: '/' }));
  assert.ok(html.indexOf('I am joining as') < html.indexOf('Continue with Google'));
  assert.match(html, /name="adultConfirmed"/);
  assert.doesNotMatch(html, /date of birth|under 18/i);
});

test('the email steps: the address, then check your inbox with send-again on a countdown', () => {
  const email = renderToString(createElement(ways.EmailStep, { t, continueUrl: () => 'x', onBack: () => {}, onSent: () => {} }));
  assert.match(email, /type="email"/);
  assert.match(email, /Email me a sign-in link/);
  const sent = renderToString(createElement(ways.LinkSentStep, { t, email: 'priya@example.com', continueUrl: () => 'x', onChangeEmail: () => {} }));
  assert.match(sent, /data-state="linkSent"/);
  assert.match(sent, /priya@example\.com/);
  assert.match(sent, /Send again in 0:30/);
  assert.match(sent, /Use a different email/);
});

test('a proved email with no account: create one with it, or add it with the phone code', () => {
  const proof = { idToken: ID_TOKEN, email: 'priya@example.com', name: 'Priya', provider: 'google' };
  const html = renderToString(createElement(ways.NoAccountStep, { t, proof, onCreate: () => {}, onPhone: () => {}, onBack: () => {} }));
  assert.match(html, /No account with this email yet/);
  assert.match(html, /Create an account with this email/);
  assert.match(html, /I joined with my mobile number/);
  const chip = renderToString(createElement(ways.IdentityChip, { t, proof, onChange: () => {} }));
  assert.match(chip, /priya@example\.com/);
  assert.match(chip, /Use another account/);
});

test('every failure has words, and a closed Google window is a quiet note, not an error', () => {
  for (const reason of ['closed', 'blocked', 'offline', 'unavailable', 'busy', 'invalidEmail', 'wrongEmail', 'expired', 'failed']) {
    assert.ok(ways.failureText(t, reason, 'google').text.length > 10, reason);
  }
  assert.equal(ways.failureText(t, 'closed', 'google').tone, 'info');
  assert.equal(ways.failureText(t, 'offline', 'email').tone, 'offline');
  assert.notEqual(ways.failureText(t, 'unavailable', 'google').text, ways.failureText(t, 'unavailable', 'email').text);
  for (const e of ['proof', 'noAccount', 'firebaseOff', 'disabled']) assert.notEqual(errorText(t, e), t.errServer, e);
});

test('every word added for Google and email has Hindi, and so does the rest of sign-in', () => {
  const hi = stringsFor('hi');
  const keys = [
    'continueGoogle', 'continueEmail', 'orPhone', 'waysOff', 'googleClosed', 'googleBlocked', 'googleUnavailable',
    'emailUnavailable', 'errProof', 'errNoAccount', 'errDisabled', 'emailLabel', 'sendLink', 'linkSentTitle',
    'linkExpiredTitle', 'confirmEmailTitle', 'noAccountTitle', 'noAccountCreate', 'noAccountPhone', 'linkTitle',
    'finishTitle', 'createMyAccount', 'signInTitle', 'sendCode', 'adultConfirm', 'verify',
  ];
  for (const k of keys) {
    assert.notEqual(hi[k], t[k], k);
    assert.match(String(hi[k]), /[ऀ-ॿ]/, k);
  }
  assert.match(hi.linkedNot('a@b.co'), /a@b\.co/);
});
