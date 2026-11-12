import test from 'node:test';
import assert from 'node:assert/strict';
import { click, h, mount, settle, type } from './platform-harness.mjs';

/**
 * The platform team's own door (S4-PLT-53): which address is which, the team's
 * sign-in with no school field, and the schools' sign-in turning the platform
 * code away before anything is sent.
 */
const portal = await import('../dist-test/auth/portal.js');
const { PlatformSignInScreen } = await import('../dist-test/auth/PlatformSignInScreen.js');
const { SignInScreen } = await import('../dist-test/auth/SignInScreen.js');
const session = await import('../dist-test/auth/session.js');

const reply = (status, body = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** fetch, answered per path, with every call kept. */
const answering = (routes) => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const path = String(url);
    calls.push([path, JSON.parse(init.body)]);
    return routes[path]?.() ?? reply(404);
  };
  return calls;
};

const team = async (routes) => {
  const calls = answering(routes);
  let opened = 0;
  const m = await mount(h(PlatformSignInScreen, { onSignedIn: () => (opened += 1), locale: 'en', schoolsHref: 'https://campus-erp.example' }));
  const signIn = async (email = 'ops@campus.example', password = 'right horse') => {
    await type(m.q('[data-field="email"]'), email);
    await type(m.q('[data-field="password"]'), password);
    await click(m.q('[data-action="sign-in"]'));
    await settle();
  };
  return { ...m, calls, signIn, opened: () => opened };
};

// ------------------------------------------------------------ the addresses

test('the team’s address is campus-admin, or admin.localhost in development, and nothing else', () => {
  assert.equal(portal.isPlatformHost('campus-admin.lurasoftwaresolutions.com'), true);
  assert.equal(portal.isPlatformHost('ADMIN.localhost'), true);
  assert.equal(portal.isPlatformHost('campus-erp.lurasoftwaresolutions.com'), false);
  assert.equal(portal.isPlatformHost('localhost'), false);
  assert.equal(portal.isPlatformHost('campus-admin.lurasoftwaresolutions.com.evil.example'), false);
  assert.deepEqual(portal.platformHosts(' ops.example.in , Team.Example.in '), ['ops.example.in', 'team.example.in']);
  assert.equal(portal.isPlatformHost('campus-admin.lurasoftwaresolutions.com', portal.platformHosts('ops.example.in')), false, 'a listed host replaces the defaults');
});

test('each door links to the other, keeping the scheme and the dev port', () => {
  assert.equal(portal.schoolsAddress({ protocol: 'https:', host: 'campus-admin.lurasoftwaresolutions.com' }), 'https://campus-erp.lurasoftwaresolutions.com');
  assert.equal(portal.platformAddress({ protocol: 'https:', host: 'campus-erp.lurasoftwaresolutions.com' }), 'https://campus-admin.lurasoftwaresolutions.com');
  assert.equal(portal.schoolsAddress({ protocol: 'http:', host: 'admin.localhost:5173' }), 'http://localhost:5173');
  assert.equal(portal.platformAddress({ protocol: 'http:', host: 'localhost:5173' }), 'http://admin.localhost:5173');
  assert.equal(portal.isPlatformSlug('  Platform '), true);
  assert.equal(portal.isPlatformSlug('platform-school'), false);
});

// ------------------------------------------------------- the team's sign-in

test('the team’s sign-in asks for no school, and sends the platform’s own code', async () => {
  const pair = { accessToken: 'a', refreshToken: 'r', expiresIn: 900 };
  const m = await team({ '/v1/auth/password': () => reply(200, pair) });
  assert.equal(m.container.querySelector('input[placeholder="greenwood-public"]'), null, 'a school field');
  assert.equal(m.q('[data-field="phone"]'), null);
  assert.match(m.q('[data-part="badge"]').textContent, /Platform team/);
  await m.signIn();
  assert.deepEqual(m.calls, [['/v1/auth/password', { tenantSlug: 'platform', email: 'ops@campus.example', password: 'right horse' }]]);
  assert.equal(m.opened(), 1);
  assert.equal(session.storedSlug(), 'platform');
  await m.unmount();
  session.clearSession();
});

test('a wrong password names no school, and a login with no platform role is a refusal', async () => {
  let status = 401;
  const m = await team({ '/v1/auth/password': () => reply(status) });
  await m.signIn();
  assert.match(m.q('[role="alert"]').textContent, /That email and password do not go together/);
  assert.doesNotMatch(m.q('[role="alert"]').textContent, /school/i);
  status = 403;
  await m.signIn();
  assert.match(m.q('[data-state="no-permission"]').textContent, /no platform role/);
  status = 503;
  await m.signIn();
  assert.match(m.q('[role="alert"]').textContent, /Something on our side/, 'our fault stays ours');
  assert.equal(m.opened(), 0);
  await m.unmount();
});

test('the second step every operator owes is asked for on this page too', async () => {
  const m = await team({ '/v1/auth/password': () => reply(401, { reason: 'two_factor', stage: 'enter', challenge: 'c' }) });
  await m.signIn();
  assert.ok(m.q('[data-field="two-factor-code"]'), 'no two-factor step');
  assert.equal(m.opened(), 0);
  await click(m.q('[data-action="two-factor-back"]'));
  assert.equal(m.q('[data-field="password"]').value, '', 'the password is not kept after going back');
  await m.unmount();
});

test('school staff who came to this door are sent to theirs', async () => {
  const m = await team({});
  assert.equal(m.q('[data-action="schools"]').getAttribute('href'), 'https://campus-erp.example');
  await m.unmount();
});

// ---------------------------------------------------- the schools' sign-in

test('the schools’ sign-in turns the platform code away on every way in, before sending anything', async () => {
  const calls = answering({});
  const m = await mount(h(SignInScreen, { onSignedIn: () => {}, locale: 'en', onLocale: () => {} }));
  const slug = m.container.querySelector('input[placeholder="greenwood-public"]');
  await type(slug, 'Platform');
  await click(m.q('button[type="submit"]'));
  await settle();
  const said = m.q('[data-state="no-permission"]').textContent;
  assert.match(said, /platform team signs in at its own address/);
  assert.match(said, /http:\/\/admin\.localhost/);
  await click(m.q('[data-action="google"]'));
  await settle();
  assert.match(m.q('[data-state="no-permission"]').textContent, /its own address/);
  assert.deepEqual(calls, [], 'something was sent');
  await m.unmount();
});
