import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Two-factor sign-in for the platform team, and the alerts on suspicious
 * sign-ins (S4-PLT-46). Everything goes through the real API against a real
 * database, with the step switched on the way production has it.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN = process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_2fa_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const OPS = 'ops@campusos.example';
const SECOND = 'lms@campusos.example';

let owner;
let app;
let base;
let tf;
const id = {};

const call = async (method, path, bearer, payload, headers = {}) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...headers,
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const password = (slug, email, pass = PASSWORD, headers) =>
  call('POST', 'auth/password', null, { tenantSlug: slug, email, password: pass }, headers);

const codeFor = (secret, stepsAhead = 0) => {
  const bytes = tf.base32Decode(secret);
  return tf.totpAt(bytes, Math.floor(Date.now() / 1000 / 30) + stepsAhead);
};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.PLATFORM_TWO_FACTOR = 'on';

  tf = await import('../dist/auth/two-factor.js');
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), { send: () => Promise.resolve() });

  const tenant = async (slug, name, kind) =>
    (await owner.query('INSERT INTO tenant (slug, name, kind) VALUES ($1, $2, $3) RETURNING id', [slug, name, kind])).rows[0].id;
  id.platform = await tenant('platform', 'Campus OS', 'platform');
  id.school = await tenant('greenwood', 'Greenwood Public', 'school');

  const roles = new Map();
  const person = async (tenantId, name, email, roleKey, modules = []) => {
    const u = (await owner.query(`INSERT INTO app_user (tenant_id, full_name, email, status) VALUES ($1, $2, $3, 'active') RETURNING id`, [tenantId, name, email])).rows[0].id;
    await auth.setPassword(tenantId, u, PASSWORD);
    let role = roles.get(`${tenantId}:${roleKey}`);
    if (!role) {
      role = (await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id', [tenantId, roleKey])).rows[0].id;
      roles.set(`${tenantId}:${roleKey}`, role);
      for (const [module, level] of modules) {
        await owner.query('INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask) VALUES ($1, $2, $3, $4, NULL)', [tenantId, role, module, level]);
      }
    }
    await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)', [tenantId, u, role]);
    return u;
  };
  id.ops = await person(id.platform, 'Gowtham', OPS, 'platform_operator', [['platform_tenants', 'A']]);
  id.second = await person(id.platform, 'Priya', SECOND, 'lms_operator', [['platform_tenants', 'A']]);
  await person(id.platform, 'A Vendor', 'vendor@shop.example', 'vendor');
  id.head = await person(id.school, 'A Head', 'head@greenwood.example', 'principal');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

test.after(async () => {
  delete process.env.PLATFORM_TWO_FACTOR;
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

// ------------------------------------------------------------ the arithmetic

test('the codes are RFC 6238 and its own published vectors say so', () => {
  const secret = Buffer.from('12345678901234567890');
  // The SHA-1 rows of appendix B, cut to six digits.
  assert.equal(tf.totpAt(secret, Math.floor(59 / 30)), '287082');
  assert.equal(tf.totpAt(secret, Math.floor(1111111109 / 30)), '081804');
  assert.equal(tf.totpAt(secret, Math.floor(1234567890 / 30)), '005924');
  assert.equal(tf.base32Encode(secret), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.deepEqual(tf.base32Decode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'), secret);
});

test('a code is good for its window and not after it, and never twice', () => {
  const secret = Buffer.from('12345678901234567890');
  const at = 1234567890 * 1000;
  const step = Math.floor(1234567890 / 30);
  assert.equal(tf.matchingStep(secret, '005924', 0, at), step);
  assert.equal(tf.matchingStep(secret, tf.totpAt(secret, step - 2), 0, at), null, 'two steps old');
  assert.equal(tf.matchingStep(secret, '005924', step, at), null, 'already used');
  assert.equal(tf.matchingStep(secret, '12345', 0, at), null, 'not six digits');
});

test('production cannot switch it off, and needs a key', () => {
  assert.equal(tf.twoFactorEnforced({ NODE_ENV: 'production', PLATFORM_TWO_FACTOR: 'off' }), true);
  assert.equal(tf.twoFactorEnforced({ NODE_ENV: 'development' }), true);
  assert.equal(tf.twoFactorEnforced({ NODE_ENV: 'development', PLATFORM_TWO_FACTOR: 'off' }), false);
  assert.equal(tf.twoFactorEnforced({ NODE_ENV: 'test' }), false);
  assert.throws(() => tf.sealSecret(Buffer.from('x'), { NODE_ENV: 'production' }), /not set up/);
  const env = { NODE_ENV: 'production', TWO_FACTOR_KEY: 'k' };
  assert.equal(tf.openSecret(tf.sealSecret(Buffer.from('secret'), env), env).toString(), 'secret');
  assert.throws(() => tf.openSecret(tf.sealSecret(Buffer.from('secret'), env), { NODE_ENV: 'production', TWO_FACTOR_KEY: 'other' }));
});

// -------------------------------------------------------------- who is asked

test('a school principal and a vendor in the platform tenant are not asked', async () => {
  const head = await password('greenwood', 'head@greenwood.example');
  assert.equal(head.status, 200);
  assert.ok(head.body.accessToken);
  const vendor = await password('platform', 'vendor@shop.example');
  assert.equal(vendor.status, 200);
  assert.ok(vendor.body.accessToken);
});

test('a wrong password says nothing about a second step', async () => {
  const wrong = await password('platform', OPS, 'not the password');
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.reason, undefined);
  assert.equal(wrong.body.challenge, undefined);
});

// ----------------------------------------------------------------- the journey

let secret;
let recovery;

test('an operator’s password opens no session until an app is set up', async () => {
  const before = (await owner.query('SELECT count(*)::int AS n FROM auth_session WHERE user_id = $1', [id.ops])).rows[0].n;
  const first = await password('platform', OPS);
  assert.equal(first.status, 401);
  assert.equal(first.body.reason, 'two_factor');
  assert.equal(first.body.stage, 'enrol');
  assert.equal(first.body.accessToken, undefined);
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM auth_session WHERE user_id = $1', [id.ops])).rows[0].n, before, 'a session started');

  const setup = await call('POST', 'auth/two-factor/setup', null, { challenge: first.body.challenge });
  assert.equal(setup.status, 200);
  secret = setup.body.secret;
  assert.match(setup.body.otpauthUrl, /^otpauth:\/\/totp\/Realtime%20Schools%3Aops%40campusos\.example\?secret=/);

  const again = await call('POST', 'auth/two-factor/setup', null, { challenge: first.body.challenge });
  assert.equal(again.body.secret, secret, 'a reload voided the scan');

  const stored = (await owner.query('SELECT secret_enc, confirmed_at FROM operator_two_factor WHERE user_id = $1', [id.ops])).rows[0];
  assert.ok(!stored.secret_enc.includes(secret), 'the secret is in the clear');
  assert.equal(stored.confirmed_at, null);

  const wrong = await call('POST', 'auth/two-factor/confirm', null, { challenge: first.body.challenge, code: '000000' });
  assert.equal(wrong.status, 401);
  assert.equal((await owner.query('SELECT confirmed_at FROM operator_two_factor WHERE user_id = $1', [id.ops])).rows[0].confirmed_at, null);

  const done = await call('POST', 'auth/two-factor/confirm', null, { challenge: first.body.challenge, code: codeFor(secret) });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.ok(done.body.accessToken);
  assert.equal(done.body.recoveryCodes.length, 10);
  recovery = done.body.recoveryCodes;

  const trail = (await owner.query(`SELECT action FROM audit_event WHERE tenant_id = $1 AND entity_id = $2 AND action LIKE 'auth.two_factor%'`, [id.platform, id.ops])).rows.map((r) => r.action);
  for (const action of ['auth.two_factor_asked', 'auth.two_factor_setup_started', 'auth.two_factor_failed', 'auth.two_factor_enrolled']) {
    assert.ok(trail.includes(action), `no ${action}`);
  }
  const stolen = await call('POST', 'auth/two-factor/verify', null, { challenge: first.body.challenge, code: codeFor(secret) });
  assert.equal(stolen.status, 401, 'a spent challenge opened a session');
});

test('the next sign-in asks for a code, and the same code does not work twice', async () => {
  const first = await password('platform', OPS);
  assert.equal(first.body.stage, 'enter');
  const setupAgain = await call('POST', 'auth/two-factor/setup', null, { challenge: first.body.challenge });
  assert.equal(setupAgain.status, 409, 'a stolen password re-enrolled an app');

  // The code the setup used is spent; the next step's is not.
  const code = codeFor(secret, 1);
  const ok = await call('POST', 'auth/two-factor/verify', null, { challenge: first.body.challenge, code });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.ok(ok.body.accessToken);
  id.opsToken = ok.body.accessToken;
  id.opsRefresh = ok.body.refreshToken;

  const second = await password('platform', OPS);
  const replay = await call('POST', 'auth/two-factor/verify', null, { challenge: second.body.challenge, code });
  assert.equal(replay.status, 401, 'one code signed in twice');
});

test('five wrong codes burn the challenge, even with the right one after', async () => {
  const first = await password('platform', OPS);
  for (let i = 0; i < 5; i += 1) {
    const wrong = await call('POST', 'auth/two-factor/verify', null, { challenge: first.body.challenge, code: '000000' });
    assert.equal(wrong.status, 401);
  }
  const late = await call('POST', 'auth/two-factor/verify', null, { challenge: first.body.challenge, code: recovery[9] });
  assert.equal(late.status, 401);
  assert.match(late.body.message, /expired/);
});

test('an expired challenge opens nothing', async () => {
  const first = await password('platform', OPS);
  await owner.query(`UPDATE two_factor_challenge SET expires_at = now() - interval '1 second' WHERE user_id = $1 AND consumed_at IS NULL`, [id.ops]);
  const late = await call('POST', 'auth/two-factor/verify', null, { challenge: first.body.challenge, code: recovery[8] });
  assert.equal(late.status, 401);
});

test('a malformed challenge is refused like any other', async () => {
  const bad = await call('POST', 'auth/two-factor/verify', null, { challenge: 'not-a-challenge-of-any-kind', code: '123456' });
  assert.equal(bad.status, 401);
  const other = await call('POST', 'auth/two-factor/verify', null, { challenge: `${id.school}.not-a-real-secret-of-any-kind`, code: '123456' });
  assert.equal(other.status, 401);
});

test('a recovery code works once, typed any way, and is recorded', async () => {
  const first = await password('platform', OPS);
  const used = await call('POST', 'auth/two-factor/verify', null, { challenge: first.body.challenge, code: recovery[0].toLowerCase().replaceAll('-', ' ') });
  assert.equal(used.status, 200, JSON.stringify(used.body));
  const second = await password('platform', OPS);
  const again = await call('POST', 'auth/two-factor/verify', null, { challenge: second.body.challenge, code: recovery[0] });
  assert.equal(again.status, 401, 'a recovery code worked twice');
  const { rows } = await owner.query(`SELECT 1 FROM audit_event WHERE action = 'auth.recovery_code_used' AND entity_id = $1`, [id.ops]);
  assert.equal(rows.length, 1);
});

test('a code for one account does not open another', async () => {
  const theirs = await password('platform', SECOND);
  const wrong = await call('POST', 'auth/two-factor/confirm', null, { challenge: theirs.body.challenge, code: codeFor(secret) });
  assert.equal(wrong.status, 401);
});

// ------------------------------------------------------------------ the reset

test('a lost phone: someone else clears it with a reason, and every session ends', async () => {
  const first = await password('platform', SECOND);
  const setup = await call('POST', 'auth/two-factor/setup', null, { challenge: first.body.challenge });
  const done = await call('POST', 'auth/two-factor/confirm', null, { challenge: first.body.challenge, code: codeFor(setup.body.secret) });
  assert.equal(done.status, 200);

  const self = await call('POST', `platform/team/${id.ops}/two-factor/reset`, id.opsToken, { reason: 'my own phone' });
  assert.equal(self.status, 422, 'a stolen session took its own second factor off');
  const noReason = await call('POST', `platform/team/${id.second}/two-factor/reset`, id.opsToken, { reason: 'x' });
  assert.equal(noReason.status, 400);

  const team = await call('GET', 'platform/team', id.opsToken);
  assert.equal(team.body.members.find((m) => m.id === id.second).twoFactor, true);

  const reset = await call('POST', `platform/team/${id.second}/two-factor/reset`, id.opsToken, { reason: 'Priya lost her phone' });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  assert.equal(reset.body.twoFactor, false);

  const refreshed = await call('POST', 'auth/refresh', null, { refreshToken: done.body.refreshToken });
  assert.equal(refreshed.status, 401, 'a session outlived the reset');
  assert.equal((await owner.query('SELECT count(*)::int AS n FROM operator_recovery_code WHERE user_id = $1', [id.second])).rows[0].n, 0);
  const trail = (await owner.query(`SELECT reason FROM audit_event WHERE action = 'platform_team.two_factor_reset' AND entity_id = $1`, [id.second])).rows;
  assert.equal(trail[0].reason, 'Priya lost her phone');

  const twice = await call('POST', `platform/team/${id.second}/two-factor/reset`, id.opsToken, { reason: 'again please' });
  assert.equal(twice.status, 409);
  assert.equal((await password('platform', SECOND)).body.stage, 'enrol');
});

// ------------------------------------------------------------------ the alerts

test('ten wrong passwords on one account raise an alert with the evidence', async () => {
  const quiet = await call('GET', 'platform/security/alerts', id.opsToken);
  assert.equal(quiet.status, 200, JSON.stringify(quiet.body));
  assert.deepEqual(quiet.body.items, []);

  for (let i = 0; i < 10; i += 1) await password('greenwood', 'head@greenwood.example', 'not the password');
  const { body } = await call('GET', 'platform/security/alerts', id.opsToken);
  const alert = body.items.find((a) => a.kind === 'account_failures');
  assert.equal(alert.school, 'Greenwood Public');
  assert.equal(alert.person, 'A Head');
  assert.ok(alert.events >= 10);
});

test('a principal on five addresses in a day, and a new country, are raised', async () => {
  await owner.query(`DELETE FROM auth_session WHERE user_id = $1`, [id.head]);
  for (const ip of ['10.0.0.1', '10.0.0.2', '10.0.0.3', '10.0.0.4', '10.0.0.5']) {
    await owner.query(
      `INSERT INTO auth_session (tenant_id, user_id, refresh_hash, expires_at, method, ip) VALUES ($1, $2, $3, now() + interval '1 day', 'password', $4)`,
      [id.school, id.head, randomUUID(), ip],
    );
  }
  await owner.query(
    `INSERT INTO auth_session (tenant_id, user_id, refresh_hash, issued_at, expires_at, method, country) VALUES ($1, $2, $3, now() - interval '30 days', now() - interval '1 day', 'password', 'IN')`,
    [id.school, id.head, randomUUID()],
  );
  await owner.query(
    `INSERT INTO auth_session (tenant_id, user_id, refresh_hash, expires_at, method, country) VALUES ($1, $2, $3, now() + interval '1 day', 'password', 'RU')`,
    [id.school, id.head, randomUUID()],
  );
  const { body } = await call('GET', 'platform/security/alerts', id.opsToken);
  assert.ok(body.items.some((a) => a.kind === 'many_devices' && a.person === 'A Head' && a.events >= 5));
  const country = body.items.find((a) => a.kind === 'new_country');
  assert.equal(country.country, 'RU');
});

test('a session records the country the CDN says, and the header is optional', async () => {
  const head = await password('greenwood', 'head@greenwood.example', PASSWORD, { 'cloudfront-viewer-country': 'SG' });
  assert.equal(head.status, 401, 'locked by the wrong passwords above');
  await owner.query('UPDATE user_credential SET failed_attempts = 0, locked_until = NULL WHERE user_id = $1', [id.head]);
  const open = await password('greenwood', 'head@greenwood.example', PASSWORD, { 'cloudfront-viewer-country': 'SG' });
  assert.equal(open.status, 200);
  const { rows } = await owner.query(`SELECT country FROM auth_session WHERE user_id = $1 ORDER BY issued_at DESC LIMIT 1`, [id.head]);
  assert.equal(rows[0].country, 'SG');
});

test('a school reads no alerts: not through the API, and not through the function', async () => {
  const head = await password('greenwood', 'head@greenwood.example');
  const refused = await call('GET', 'platform/security/alerts', head.body.accessToken);
  assert.equal(refused.status, 403);

  const { DatabaseService } = await import('../dist/database/index.js');
  const rows = await new DatabaseService().withTenant(id.school, async (client) => (await client.query('SELECT * FROM app_platform_security_alerts()')).rows);
  assert.deepEqual(rows, []);
});

test('nobody reads another school’s second factor', async () => {
  const { DatabaseService } = await import('../dist/database/index.js');
  const rows = await new DatabaseService().withTenant(id.school, async (client) => [
    ...(await client.query('SELECT * FROM operator_two_factor')).rows,
    ...(await client.query('SELECT * FROM operator_recovery_code')).rows,
    ...(await client.query('SELECT * FROM two_factor_challenge')).rows,
  ]);
  assert.deepEqual(rows, []);
});
