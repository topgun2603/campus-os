import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Authentication, driven over HTTP against the real application - the same
 * middleware, guard, pipes and versioning that ship.
 *
 * Most of these test what sign-in must REFUSE, and several test that it refuses
 * without saying why. An endpoint that answers "no such number" differently
 * from "wrong code" is a way to ask which children attend a school, and that is
 * a worse leak than a weak password.
 */
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'db', 'migrations');

const dbName = `ai_school_auth_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PHONE = '+919876543210';
const STRANGER = '+919000000001';
const EMAIL = 'principal@greenwood.example';
const PASSWORD = 'correct horse battery staple';

let owner;
let app;
let base;
let LoggingOtpSender;

const alpha = { slug: 'greenwood-public', id: null, user: null };
const beta = { slug: 'riverside-academy', id: null, user: null };

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  for (const t of [alpha, beta]) {
    const tenant = await owner.query(
      'INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id',
      [t.slug, t.slug],
    );
    t.id = tenant.rows[0].id;
    await owner.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3)', [
      t.id,
      'MAIN',
      'Main campus',
    ]);
  }

  // One person, at one school, reachable by phone and by email.
  const user = await owner.query(
    'INSERT INTO app_user (tenant_id, full_name, email, phone, status) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [alpha.id, 'Asha Menon', EMAIL, PHONE, 'active'],
  );
  alpha.user = user.rows[0].id;

  // A tenant-wide grant, so the token should claim every branch.
  const role = await owner.query(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'Principal') RETURNING id",
    [alpha.id],
  );
  await owner.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)',
    [alpha.id, alpha.user, role.rows[0].id],
  );

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  // A staff password, set through the service so it is hashed the way sign-in
  // expects rather than by a fixture that could drift from it.
  const { AuthService } = authMod;
  const { DatabaseService } = await import('../dist/database/index.js');
  const { TokensService } = authMod;
  const service = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  await service.setPassword(alpha.id, alpha.user, PASSWORD);
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const post = (path, body, token) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });

const get = (path, token) =>
  fetch(`${base}${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

/**
 * Reads the body once. assert.equal evaluates its message argument eagerly, so
 * passing `await response.text()` there consumes the body before anything can
 * parse it - which fails as "Body is unusable" a long way from the cause.
 */
async function expectStatus(response, status) {
  const body = await response.text();
  assert.equal(response.status, status, body);
  return body ? JSON.parse(body) : null;
}

/** Requests a code and reads it back from the development sender. */
async function codeFor(phone, slug = alpha.slug) {
  await expectStatus(await post('/v1/auth/otp/request', { tenantSlug: slug, phone }), 202);
  return LoggingOtpSender.lastCodeFor(phone);
}

async function signIn(phone = PHONE) {
  const code = await codeFor(phone);
  const response = await post('/v1/auth/otp/verify', { tenantSlug: alpha.slug, phone, code });
  return expectStatus(response, 200);
}

/** Clears the throttle window so tests do not interfere with one another. */
const clearChallenges = () => owner.query('DELETE FROM otp_challenge');

// ------------------------------------------------------------------ the door

test('a protected route without a token is refused', async () => {
  const response = await get('/v1/auth/me');
  assert.equal(response.status, 401);
});

test('a protected route with a garbage token is refused', async () => {
  const response = await get('/v1/auth/me', 'not.a.token');
  assert.equal(response.status, 401);
});

test('liveness stays reachable without a token', async () => {
  // Marked @Public. If the global guard ever stops honouring that, every
  // load balancer health check starts failing on deploy.
  const response = await get('/healthz');
  assert.equal(response.status, 200);
});

// ---------------------------------------------------------------------- OTP

test('a code signs a parent in, and the token says who and where', async () => {
  await clearChallenges();
  const tokens = await signIn();

  assert.ok(tokens.accessToken);
  assert.ok(tokens.refreshToken.startsWith(`${alpha.id}.`));
  assert.equal(tokens.expiresIn, 1800);

  const me = await (await get('/v1/auth/me', tokens.accessToken)).json();
  assert.equal(me.userId, alpha.user);
  assert.equal(me.tenantId, alpha.id);
  assert.equal(me.name, 'Asha Menon');
  // A grant with no branch means the whole school.
  assert.equal(me.branches, '*');
});

test('an unknown number is accepted exactly like a known one', async () => {
  await clearChallenges();
  const known = await post('/v1/auth/otp/request', { tenantSlug: alpha.slug, phone: PHONE });
  const unknown = await post('/v1/auth/otp/request', { tenantSlug: alpha.slug, phone: STRANGER });

  // Identical status and body. Any difference here answers "does this child
  // attend this school" for anyone who cares to ask.
  assert.equal(known.status, unknown.status);
  assert.deepEqual(await known.json(), await unknown.json());
});

test('a correct code for a number that is not a user still fails', async () => {
  await clearChallenges();
  const code = await codeFor(STRANGER);
  const response = await post('/v1/auth/otp/verify', {
    tenantSlug: alpha.slug,
    phone: STRANGER,
    code,
  });
  assert.equal(response.status, 401);
});

test('a wrong code fails, and the attempts are spent', async () => {
  await clearChallenges();
  const code = await codeFor(PHONE);
  const wrong = code === '000000' ? '111111' : '000000';

  for (let i = 0; i < 5; i += 1) {
    const response = await post('/v1/auth/otp/verify', {
      tenantSlug: alpha.slug,
      phone: PHONE,
      code: wrong,
    });
    assert.equal(response.status, 401);
  }

  // The challenge is burned after the last allowed attempt, so even the real
  // code is now worthless. Otherwise an attacker just keeps going until expiry.
  const response = await post('/v1/auth/otp/verify', { tenantSlug: alpha.slug, phone: PHONE, code });
  assert.equal(response.status, 401);
});

test('a code cannot be used twice', async () => {
  await clearChallenges();
  const code = await codeFor(PHONE);

  const first = await post('/v1/auth/otp/verify', { tenantSlug: alpha.slug, phone: PHONE, code });
  assert.equal(first.status, 200);

  const second = await post('/v1/auth/otp/verify', { tenantSlug: alpha.slug, phone: PHONE, code });
  assert.equal(second.status, 401);
});

test('a number cannot be used to send unlimited messages', async () => {
  await clearChallenges();
  for (let i = 0; i < 3; i += 1) {
    const ok = await post('/v1/auth/otp/request', { tenantSlug: alpha.slug, phone: PHONE });
    assert.equal(ok.status, 202);
  }

  // Told plainly, unlike every other failure here: someone who is not attacking
  // needs to know to wait rather than to keep trying.
  const throttled = await post('/v1/auth/otp/request', { tenantSlug: alpha.slug, phone: PHONE });
  assert.equal(throttled.status, 429);
});

test('a malformed phone number is rejected before anything happens', async () => {
  const response = await post('/v1/auth/otp/request', {
    tenantSlug: alpha.slug,
    phone: '98765 43210',
  });
  assert.equal(response.status, 400);
});

// ----------------------------------------------------------------- password

test('a staff password signs in', async () => {
  const tokens = await expectStatus(
    await post('/v1/auth/password', { tenantSlug: alpha.slug, email: EMAIL, password: PASSWORD }),
    200,
  );

  const me = await (await get('/v1/auth/me', tokens.accessToken)).json();
  assert.equal(me.userId, alpha.user);
});

test('the email is matched case-insensitively', async () => {
  const response = await post('/v1/auth/password', {
    tenantSlug: alpha.slug,
    email: EMAIL.toUpperCase(),
    password: PASSWORD,
  });
  assert.equal(response.status, 200);
});

test('a wrong password fails the same way an unknown address does', async () => {
  const wrong = await post('/v1/auth/password', {
    tenantSlug: alpha.slug,
    email: EMAIL,
    password: 'not the password',
  });
  const unknown = await post('/v1/auth/password', {
    tenantSlug: alpha.slug,
    email: 'nobody@greenwood.example',
    password: 'not the password',
  });

  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.deepEqual(await wrong.json(), await unknown.json());
});

// ------------------------------------------------------------------ tenants

test('an unknown school fails like a wrong password, not like a 404', async () => {
  const response = await post('/v1/auth/password', {
    tenantSlug: 'no-such-school',
    email: EMAIL,
    password: PASSWORD,
  });
  assert.equal(response.status, 401);
});

test("a user cannot sign in at a school they do not belong to", async () => {
  await clearChallenges();
  // The number is a user at alpha. Asking beta for a code is fine - beta says
  // nothing - but the code cannot be exchanged there.
  const code = await codeFor(PHONE, beta.slug);
  const response = await post('/v1/auth/otp/verify', {
    tenantSlug: beta.slug,
    phone: PHONE,
    code,
  });
  assert.equal(response.status, 401);
});

// ------------------------------------------------------------------ session

test('a refresh token rotates, and the old one stops working', async () => {
  await clearChallenges();
  const first = await signIn();

  const second = await expectStatus(
    await post('/v1/auth/refresh', { refreshToken: first.refreshToken }),
    200,
  );
  assert.notEqual(second.refreshToken, first.refreshToken);

  const replay = await post('/v1/auth/refresh', { refreshToken: first.refreshToken });
  assert.equal(replay.status, 401);
});

test('replaying a used refresh token revokes every session for that user', async () => {
  await clearChallenges();
  const first = await signIn();
  const second = await expectStatus(
    await post('/v1/auth/refresh', { refreshToken: first.refreshToken }),
    200,
  );

  // A used token coming back means either a replay or a thief racing the real
  // client, and there is no way to tell which holder is legitimate.
  const replay = await post('/v1/auth/refresh', { refreshToken: first.refreshToken });
  assert.equal(replay.status, 401);

  // So the live session goes too, and both parties have to sign in again.
  const afterwards = await post('/v1/auth/refresh', { refreshToken: second.refreshToken });
  assert.equal(afterwards.status, 401);
});

/** The answer to every refresh the server cannot honour, as bytes. */
async function refreshRefusal(refreshToken) {
  const response = await post('/v1/auth/refresh', { refreshToken });
  return { status: response.status, body: await response.text() };
}

test('a refresh token for a session that does not exist is a 401, and writes nothing', async () => {
  // What a browser holds after the database behind it was reset: a token in
  // the right shape, for a school that is here, naming no session at all.
  const sessions = () => owner.query('SELECT count(*)::int AS n FROM auth_session');
  const trail = () => owner.query('SELECT count(*)::int AS n FROM audit_event');
  const [sessionsBefore, trailBefore] = [(await sessions()).rows[0].n, (await trail()).rows[0].n];

  const stale = await refreshRefusal(`${alpha.id}.${'A'.repeat(43)}`);
  assert.equal(stale.status, 401, stale.body);

  // Nothing was written: no session, and no orphaned half of a mutation.
  assert.equal((await sessions()).rows[0].n, sessionsBefore);
  assert.equal((await trail()).rows[0].n, trailBefore);

  // The same answer as a token that was already used, so a refusal says
  // nothing about which of the two it was.
  await clearChallenges();
  const first = await signIn();
  await expectStatus(await post('/v1/auth/refresh', { refreshToken: first.refreshToken }), 200);
  const reused = await refreshRefusal(first.refreshToken);
  assert.equal(reused.status, 401);
  assert.equal(stale.body, reused.body);
});

test('a refresh token from another database, or in no shape at all, is the same 401', async () => {
  // A school that does not exist here: another database, or one since reset.
  // Auditing this refusal would be an insert naming a tenant that is not
  // there, which is how the original 500 would have come back in another form.
  const reference = await refreshRefusal(`${alpha.id}.${'A'.repeat(43)}`);
  for (const token of [
    `${randomUUID()}.${'A'.repeat(43)}`,
    'not-a-uuid.anything',
    '.leading-dot',
    'no-dot-at-all',
  ]) {
    const refused = await refreshRefusal(token);
    assert.equal(refused.status, 401, `${token}: ${refused.body}`);
    assert.equal(refused.body, reference.body, token);
  }
});

test('an expired refresh token is a 401, and the refusal is on the trail', async () => {
  await clearChallenges();
  const tokens = await signIn();
  const { rows } = await owner.query(
    `UPDATE auth_session
        SET issued_at = now() - interval '31 days', expires_at = now() - interval '1 second'
      WHERE revoked_at IS NULL AND user_id = $1
      RETURNING id`,
    [alpha.user],
  );
  assert.equal(rows.length, 1);

  const refused = await refreshRefusal(tokens.refreshToken);
  assert.equal(refused.status, 401, refused.body);

  const trail = await owner.query(
    "SELECT count(*)::int AS n FROM audit_event WHERE action = 'auth.refresh_expired' AND entity_id = $1",
    [rows[0].id],
  );
  assert.equal(trail.rows[0].n, 1);
});

test('signing out ends the session', async () => {
  await clearChallenges();
  const tokens = await signIn();

  const out = await post('/v1/auth/logout', {}, tokens.accessToken);
  assert.equal(out.status, 204);

  const refreshed = await post('/v1/auth/refresh', { refreshToken: tokens.refreshToken });
  assert.equal(refreshed.status, 401);
});

test('setting a password ends every existing session', async () => {
  await clearChallenges();
  const tokens = await signIn();

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const service = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  await service.setPassword(alpha.id, alpha.user, 'a completely different passphrase');

  const refreshed = await post('/v1/auth/refresh', { refreshToken: tokens.refreshToken });
  assert.equal(refreshed.status, 401, 'a changed password must not leave old sessions alive');

  // Put it back, so the ordering of tests does not matter.
  await service.setPassword(alpha.id, alpha.user, PASSWORD);
});

// -------------------------------------------------------------------- trail

test('every sign-in and every failure is on the audit trail', async () => {
  const { rows } = await owner.query(
    `SELECT action, count(*)::int AS c FROM audit_event
      WHERE action LIKE 'auth.%' GROUP BY action ORDER BY action`,
  );
  const actions = Object.fromEntries(rows.map((r) => [r.action, r.c]));

  for (const action of ['auth.signed_in', 'auth.otp_requested', 'auth.otp_failed']) {
    assert.ok(actions[action] > 0, `expected ${action} on the trail, saw ${JSON.stringify(actions)}`);
  }
});

test('the audit trail never records a code or a password', async () => {
  const { rows } = await owner.query(
    "SELECT summary, before, after FROM audit_event WHERE action LIKE 'auth.%'",
  );
  const text = JSON.stringify(rows);

  assert.ok(!text.includes(PASSWORD), 'a password reached the audit trail');
  // Six consecutive digits would be a code. Phone numbers are longer and are
  // prefixed, so they do not match this on their own.
  assert.ok(!/\D\d{6}\D/.test(text.replaceAll(PHONE, '').replaceAll(STRANGER, '')),
    'something that looks like a one-time code reached the audit trail');
});
