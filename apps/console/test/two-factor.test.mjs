import test from 'node:test';
import assert from 'node:assert/strict';
import { click, h, mount, settle, type } from './platform-harness.mjs';

/**
 * The second step of a platform operator's sign-in (S4-PLT-46), the alerts on the
 * platform home and the lost-phone reset. The API's own tests hold its half.
 */
const { TwoFactorStep, twoFactorAsked } = await import('../dist-test/auth/TwoFactorStep.js');
const { stringsFor } = await import('../dist-test/i18n/strings.js');
const { homeAlerts } = await import('../dist-test/platform/PlatformHomeScreen.js');

const t = stringsFor('en');
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const step = async (stage, routes) => {
  const posted = [];
  const done = [];
  let back = 0;
  const post = async (path, body) => {
    posted.push([path, body]);
    return routes[path]?.(body) ?? null;
  };
  const m = await mount(h(TwoFactorStep, { t, step: { challenge: 'c', stage }, post, offline: false, onDone: (p) => done.push(p), onBack: () => (back += 1) }));
  await settle();
  return { ...m, posted, done, backs: () => back };
};

test('only the two-factor 401 is read as a step: a wrong password stays a wrong password', async () => {
  assert.deepEqual(await twoFactorAsked(reply(401, { reason: 'two_factor', stage: 'enter', challenge: 'c' })), { challenge: 'c', stage: 'enter' });
  assert.equal(await twoFactorAsked(reply(401, { message: 'Sign-in failed.' })), null);
  assert.equal(await twoFactorAsked(reply(200, { reason: 'two_factor', stage: 'enter', challenge: 'c' })), null);
  assert.equal(await twoFactorAsked(new Response('not json', { status: 401 })), null);
});

test('a code from the app finishes the sign-in', async () => {
  const pair = { accessToken: 'a', refreshToken: 'r', expiresIn: 1 };
  const m = await step('enter', { '/v1/auth/two-factor/verify': () => reply(200, pair) });
  assert.equal(m.q('[data-part="qr"]'), null);
  await type(m.q('[data-field="two-factor-code"]'), '123456');
  await click(m.q('[data-action="two-factor-submit"]'));
  await settle();
  assert.deepEqual(m.posted[0], ['/v1/auth/two-factor/verify', { challenge: 'c', code: '123456' }]);
  assert.deepEqual(m.done, [pair]);
  await m.unmount();
});

test('a wrong code says so, clears the box, and an expired one says to start again', async () => {
  let message = 'That code is not right.';
  const m = await step('enter', { '/v1/auth/two-factor/verify': () => reply(401, { message }) });
  const submit = async () => {
    await type(m.q('[data-field="two-factor-code"]'), '000000');
    await click(m.q('[data-action="two-factor-submit"]'));
    await settle();
  };
  await submit();
  assert.match(m.q('[data-part="two-factor-problem"]').textContent, /not right/);
  assert.equal(m.q('[data-field="two-factor-code"]').value, '');
  assert.deepEqual(m.done, []);
  message = 'That sign-in has expired. Sign in again.';
  await submit();
  assert.match(m.q('[data-part="two-factor-problem"]').textContent, /expired/);
  await click(m.q('[data-action="two-factor-back"]'));
  assert.equal(m.backs(), 1);
  await m.unmount();
});

test('an empty box asks for the code without calling anybody', async () => {
  const m = await step('enter', {});
  await click(m.q('[data-action="two-factor-submit"]'));
  await settle();
  assert.equal(m.posted.length, 0);
  assert.match(m.q('[data-part="two-factor-problem"]').textContent, /Enter the code/);
  await m.unmount();
});

test('first time: a QR code and the typed secret, then recovery codes before anything opens', async () => {
  const pair = { accessToken: 'a', refreshToken: 'r', expiresIn: 1, recoveryCodes: ['AAAA-BBBB', 'CCCC-DDDD'] };
  const m = await step('enrol', {
    '/v1/auth/two-factor/setup': () => reply(200, { secret: 'GEZDGNBV', otpauthUrl: 'otpauth://totp/Campus%20OS:a?secret=GEZDGNBV&issuer=Campus%20OS' }),
    '/v1/auth/two-factor/confirm': () => reply(200, pair),
  });
  await settle();
  assert.match(m.q('[data-part="qr"]').innerHTML, /<svg/);
  assert.equal(m.q('[data-part="secret"]').textContent, 'GEZDGNBV');
  await type(m.q('[data-field="two-factor-code"]'), '123456');
  await click(m.q('[data-action="two-factor-submit"]'));
  await settle();
  assert.equal(m.posted.at(-1)[0], '/v1/auth/two-factor/confirm');
  assert.deepEqual(m.all('[data-recovery]').map((e) => e.textContent), ['AAAA-BBBB', 'CCCC-DDDD']);
  assert.deepEqual(m.done, [], 'signed in before the codes were saved');
  await click(m.q('[data-action="codes-saved"]'));
  assert.equal(m.done.length, 1);
  await m.unmount();
});

test('a setup that cannot start says so, and cannot be submitted', async () => {
  const m = await step('enrol', { '/v1/auth/two-factor/setup': () => reply(401, {}) });
  await settle();
  assert.match(m.q('[data-part="setup-failed"]').textContent, /could not be started/);
  assert.equal(m.q('[data-action="two-factor-submit"]').disabled, true);
  await m.unmount();
});

test('the platform home raises suspicious sign-ins first, with their evidence', () => {
  const alerts = homeAlerts(
    {
      overview: null,
      states: [{ id: 's', name: 'Suspended School', status: 'suspended', createdAt: '2026-01-01T00:00:00Z', trialEndsAt: null }],
      usage: null,
      support: null,
      security: [
        { kind: 'account_failures', schoolId: 'a', school: 'Greenwood', person: 'A Head', events: 12, country: null, lastAt: '' },
        { kind: 'school_failures', schoolId: 'a', school: 'Greenwood', person: null, events: 60, country: null, lastAt: '' },
        { kind: 'new_country', schoolId: 'a', school: 'Greenwood', person: 'A Head', events: 1, country: 'RU', lastAt: '' },
        { kind: 'many_devices', schoolId: 'a', school: 'Greenwood', person: 'A Head', events: 6, country: null, lastAt: '' },
      ],
    },
    t,
    Date.parse('2026-11-05T00:00:00Z'),
  );
  assert.match(alerts[0].text, /A Head at Greenwood: 12 failed sign-ins/);
  assert.match(alerts[1].text, /Greenwood: 60 failed/);
  assert.match(alerts[2].text, /from RU/);
  assert.match(alerts[3].text, /6 addresses/);
  assert.match(alerts[4].text, /Suspended School/);
  assert.equal(new Set(alerts.map((a) => a.key)).size, alerts.length, 'two alerts share a key');
  assert.equal(alerts[0].tone, 'bad');
});
