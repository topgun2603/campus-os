import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { migrate } from '@campus-os/migrate';

/**
 * Google and email sign-in on the marketplace, beside the phone code
 * (S4-PUB-26, ADR-0030, migration 0238).
 *
 * The real routes, against a database of their own, with Firebase's ID tokens
 * signed by a key of this test's standing in for Google's. What must hold: a
 * proved email signs in to the account that holds it - learner or teacher -
 * and signs up a learner with no phone; a teacher adds the email with a phone
 * code; a token that does not verify, or that proves no email, opens nothing
 * and spends no code; children never sign up; and the database answers
 * "which teacher has this email" only to a transaction that has just recorded
 * a proof of it, from the open tenant.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ?? 'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_mfb_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PROJECT = 'campus-os-test';
const { publicKey, privateKey } = await generateKeyPair('RS256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };

let owner;
let app;
let base;
let db;
let verifier;
let LoggingOtpSender;
let openId;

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
  process.env.TRUST_PROXY_HOPS = '1';
  process.env.FIREBASE_PROJECT_ID = PROJECT;

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;
  const { DatabaseService } = await import('../dist/database/index.js');
  db = new DatabaseService();
  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  verifier = app.get(authMod.FirebaseVerifier, { strict: false });
  verifier.keys = createLocalJWKSet({ keys: [jwk] });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  openId = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
});

test.after(async () => {
  await app?.close();
  await db?.onModuleDestroy();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let addresses = 0;
const call = async (method, path, { bearer, body } = {}) => {
  addresses += 1;
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': `198.51.100.${addresses % 250}`,
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

let n = 0;
const fresh = () => {
  n += 1;
  return { phone: `+9198222${String(10000 + n).slice(-5)}`, email: `person${n}.${Date.now()}@example.com` };
};

/** A Firebase ID token for `email`, as Google would sign it. */
async function idToken(email, { provider = 'google.com', verified = true, project = PROJECT, key = privateKey, expiresIn = '1h', uid } = {}) {
  return new SignJWT({ firebase: { sign_in_provider: provider }, ...(email ? { email, email_verified: verified } : {}) })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(`https://securetoken.google.com/${project}`)
    .setAudience(project)
    .setSubject(uid ?? `uid-${email ?? 'none'}`)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key);
}

const count = async (sql, params) => Number((await owner.query(sql, params)).rows[0].count);

async function signInCode(phone) {
  const r = await call('POST', 'auth/otp/request', { body: { tenantSlug: 'open-learning', phone } });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  return LoggingOtpSender.lastCodeFor(phone);
}

async function teacherByPhone(phone) {
  const r0 = await call('POST', 'creator/signup/otp', { body: { phone } });
  assert.equal(r0.status, 202);
  const code = LoggingOtpSender.lastCodeFor(phone);
  const r = await call('POST', 'creator/signup', {
    body: { phone, code, displayName: 'Maths with Meera', legalName: 'Meera Krishnan', stateCode: '29' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}

async function learnerByPhone(phone) {
  const r0 = await call('POST', 'open/signup/otp', { body: { phone } });
  assert.equal(r0.status, 202);
  const code = LoggingOtpSender.lastCodeFor(phone);
  const r = await call('POST', 'open/signup', { body: { phone, code, fullName: 'Divya Gowtham', adultConfirmed: true } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}

// ------------------------------------------------------------ the methods

test('the server says Google and the email link are on when it trusts a Firebase project', async () => {
  const r = await call('GET', 'creator/sign-in-methods');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { phone: true, google: true, emailLink: true });
});

// ---------------------------------------------------------------- learner

test('a parent signs up with Google: an account with the email and no phone, a family, the preset, a session', async () => {
  const { email } = fresh();
  const r = await call('POST', 'open/signup/firebase', {
    body: { idToken: await idToken(email), fullName: 'Priya Sharma', adultConfirmed: true },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.created, true);
  const user = (await owner.query('SELECT id, email, phone, tenant_id FROM app_user WHERE email = $1', [email])).rows[0];
  assert.equal(user.tenant_id, openId);
  assert.equal(user.phone, null);
  assert.equal(await count('SELECT count(*) FROM family WHERE owner_user_id = $1', [user.id]), 1);
  assert.equal((await call('GET', 'open/family', { bearer: r.body.accessToken })).status, 200);
  assert.equal(
    await count("SELECT count(*) FROM auth_session WHERE user_id = $1 AND method = 'firebase'", [user.id]),
    1,
  );
  // Audited in the same transaction, with the adult confirmation and the proof.
  const actions = (
    await owner.query(
      `SELECT action FROM audit_event WHERE tenant_id = $1 AND (entity_id::text = $2 OR entity_type = 'auth_session')
        AND occurred_at >= now() - interval '1 minute'`,
      [openId, user.id],
    )
  ).rows.map((r) => r.action);
  for (const action of ['app_user.created', 'open_signup.adult_confirmed', 'role_grant.created', 'auth.signed_in']) {
    assert.ok(actions.includes(action), `${action} in ${actions}`);
  }
  assert.equal(await count("SELECT count(*) FROM firebase_proof WHERE email = $1 AND purpose = 'sign_up'", [email]), 1);

  // Signing up again signs in to the same account and makes nothing.
  const again = await call('POST', 'open/signup/firebase', {
    body: { idToken: await idToken(email, { provider: 'emailLink' }), fullName: 'Someone Else', adultConfirmed: true },
  });
  assert.equal(again.status, 200);
  assert.equal(again.body.created, false);
  assert.equal(await count('SELECT count(*) FROM app_user WHERE email = $1', [email]), 1);
});

test('only adults sign up, by Google as by phone: no confirmation, nothing written', async () => {
  const { email } = fresh();
  for (const adultConfirmed of [false, 'true']) {
    const r = await call('POST', 'open/signup/firebase', { body: { idToken: await idToken(email), fullName: 'A Child', adultConfirmed } });
    assert.ok([400, 422].includes(r.status), `${adultConfirmed}: ${r.status}`);
  }
  const missing = await call('POST', 'open/signup/firebase', { body: { idToken: await idToken(email), fullName: 'A Child' } });
  assert.equal(missing.status, 400);
  assert.equal(await count('SELECT count(*) FROM app_user WHERE email = $1', [email]), 0);
  assert.equal(await count('SELECT count(*) FROM firebase_proof WHERE email = $1', [email]), 0);
});

test('a returning learner signs in with the email: Google or the email link, the same account', async () => {
  const { email } = fresh();
  await call('POST', 'open/signup/firebase', { body: { idToken: await idToken(email), fullName: 'Asha Rao', adultConfirmed: true } });
  for (const provider of ['google.com', 'emailLink']) {
    const r = await call('POST', 'creator/signin/firebase', { body: { idToken: await idToken(email, { provider }), prefer: 'learner' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.account, 'learner');
    assert.equal(r.body.tenantId, openId);
    assert.equal(r.body.email, email);
  }
});

// ------------------------------------------------------------ the refusals

test('a token that does not verify signs in nobody, makes nothing, and is recorded', async () => {
  const { email } = fresh();
  const { privateKey: stranger } = await generateKeyPair('RS256');
  const bad = [
    await idToken(email, { key: stranger }),
    await idToken(email, { project: 'someone-else' }),
    await idToken(email, { expiresIn: '-1m' }),
    await idToken(email, { verified: false }),
    await idToken(null, { provider: 'anonymous' }),
    'not.a.token',
  ];
  const before = await count("SELECT count(*) FROM audit_event WHERE tenant_id = $1 AND action = 'auth.firebase_failed'", [openId]);
  for (const t of bad) {
    const r = await call('POST', 'creator/signin/firebase', { body: { idToken: t } });
    assert.equal(r.status, 401, JSON.stringify(r.body));
    assert.equal(r.body.reason, 'firebase_token');
    const s = await call('POST', 'open/signup/firebase', { body: { idToken: t, fullName: 'X Y', adultConfirmed: true } });
    assert.equal(s.status, 401);
    assert.equal(s.body.reason, 'firebase_token');
  }
  assert.equal(await count('SELECT count(*) FROM app_user WHERE email = $1', [email]), 0);
  assert.equal(await count('SELECT count(*) FROM firebase_proof WHERE email = $1', [email]), 0);
  assert.equal(
    await count("SELECT count(*) FROM audit_event WHERE tenant_id = $1 AND action = 'auth.firebase_failed'", [openId]),
    before + bad.length * 2,
  );
});

test('a proved email with no account is told so, and the strict sign-up ask ignores the other account', async () => {
  const { email } = fresh();
  const r = await call('POST', 'creator/signin/firebase', { body: { idToken: await idToken(email) } });
  assert.equal(r.status, 404);
  assert.equal(r.body.reason, 'no_account');
  assert.equal(await count('SELECT count(*) FROM app_user WHERE email = $1', [email]), 0);

  // A learner account only: a teacher's strict ask is "no account", a plain one lands as learner.
  await call('POST', 'open/signup/firebase', { body: { idToken: await idToken(email), fullName: 'Asha Rao', adultConfirmed: true } });
  const strict = await call('POST', 'creator/signin/firebase', { body: { idToken: await idToken(email), prefer: 'creator', strict: true } });
  assert.equal(strict.status, 404);
  const plain = await call('POST', 'creator/signin/firebase', { body: { idToken: await idToken(email), prefer: 'creator' } });
  assert.equal(plain.status, 200);
  assert.equal(plain.body.account, 'learner');
});

test('with Firebase off, the Google routes say so and the phone code still works', async () => {
  const saved = process.env.FIREBASE_PROJECT_ID;
  delete process.env.FIREBASE_PROJECT_ID;
  try {
    const { email, phone } = fresh();
    const methods = await call('GET', 'creator/sign-in-methods');
    assert.deepEqual(methods.body, { phone: true, google: false, emailLink: false });
    const r = await call('POST', 'creator/signin/firebase', { body: { idToken: await idToken(email) } });
    assert.equal(r.status, 503);
    assert.equal(r.body.reason, 'firebase_off');
    const s = await call('POST', 'open/signup/firebase', { body: { idToken: await idToken(email), fullName: 'X Y', adultConfirmed: true } });
    assert.equal(s.status, 503);
    await learnerByPhone(phone);
    const code = await signInCode(phone);
    const p = await call('POST', 'creator/signin', { body: { phone, code, prefer: 'learner' } });
    assert.equal(p.status, 200);
  } finally {
    process.env.FIREBASE_PROJECT_ID = saved;
  }
});

// ---------------------------------------------------------------- teacher

test('a teacher signs up with Google and a phone code; the email then signs in to the studio', async () => {
  const { phone, email } = fresh();
  await call('POST', 'creator/signup/otp', { body: { phone } });
  const code = LoggingOtpSender.lastCodeFor(phone);
  const r = await call('POST', 'creator/signup', {
    body: { phone, code, displayName: 'Physics with Ravi', legalName: 'Ravi Kumar', stateCode: '33', firebaseIdToken: await idToken(email) },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.created, true);
  assert.equal(r.body.linkedEmail, email);
  const tenant = (await owner.query('SELECT creator_phone, creator_email FROM tenant WHERE id = $1', [r.body.tenantId])).rows[0];
  assert.deepEqual(tenant, { creator_phone: phone, creator_email: email });
  assert.equal(await count('SELECT count(*) FROM app_user WHERE tenant_id = $1 AND email = $2', [r.body.tenantId, email]), 1);
  assert.equal(
    await count("SELECT count(*) FROM audit_event WHERE tenant_id = $1 AND action = 'tenant.creator_email_linked'", [r.body.tenantId]),
    1,
  );

  const g = await call('POST', 'creator/signin/firebase', { body: { idToken: await idToken(email), prefer: 'creator', strict: true } });
  assert.equal(g.status, 200, JSON.stringify(g.body));
  assert.equal(g.body.account, 'creator');
  assert.equal(g.body.tenantId, r.body.tenantId);
  const me = await call('GET', 'creator/me', { bearer: g.body.accessToken });
  assert.equal(me.status, 200);
  assert.equal(me.body.displayName, 'Physics with Ravi');
  assert.equal(
    await count("SELECT count(*) FROM auth_session WHERE tenant_id = $1 AND method = 'firebase'", [r.body.tenantId]),
    1,
  );
});

test('a phone teacher adds Google by signing in with the code and the token; a bad token spends no code', async () => {
  const { phone, email } = fresh();
  const teacher = await teacherByPhone(phone);
  const code = await signInCode(phone);

  // A forged token: refused before the code is looked at, so the code still works after.
  const { privateKey: stranger } = await generateKeyPair('RS256');
  const forged = await call('POST', 'creator/signin', { body: { phone, code, firebaseIdToken: await idToken(email, { key: stranger }) } });
  assert.equal(forged.status, 401);
  assert.equal(forged.body.reason, 'firebase_token');

  const r = await call('POST', 'creator/signin', { body: { phone, code, firebaseIdToken: await idToken(email) } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.account, 'creator');
  assert.equal(r.body.linkedEmail, email);
  const g = await call('POST', 'creator/signin/firebase', { body: { idToken: await idToken(email) } });
  assert.equal(g.status, 200);
  assert.equal(g.body.tenantId, teacher.tenantId);
});

test('an email another teacher signs in with is not taken from them; the sign-in still happens', async () => {
  const a = fresh();
  const b = fresh();
  await call('POST', 'creator/signup/otp', { body: { phone: a.phone } });
  const first = await call('POST', 'creator/signup', {
    body: { phone: a.phone, code: LoggingOtpSender.lastCodeFor(a.phone), displayName: 'A', legalName: 'A A', stateCode: '29', firebaseIdToken: await idToken(a.email) },
  });
  assert.equal(first.body.linkedEmail, a.email);
  const second = await teacherByPhone(b.phone);
  const r = await call('POST', 'creator/signin', { body: { phone: b.phone, code: await signInCode(b.phone), firebaseIdToken: await idToken(a.email) } });
  assert.equal(r.status, 200);
  assert.equal(r.body.linkedEmail, null);
  assert.equal((await owner.query('SELECT creator_email FROM tenant WHERE id = $1', [second.tenantId])).rows[0].creator_email, null);
  assert.equal(
    await count("SELECT count(*) FROM audit_event WHERE tenant_id = $1 AND action = 'tenant.creator_email_link_refused'", [second.tenantId]),
    1,
  );
  // And the email still signs in to the first teacher.
  const g = await call('POST', 'creator/signin/firebase', { body: { idToken: await idToken(a.email) } });
  assert.equal(g.body.tenantId, first.body.tenantId);
});

test('a phone learner adds the email the same way; an account with another email keeps it', async () => {
  const { phone, email } = fresh();
  await learnerByPhone(phone);
  const r = await call('POST', 'creator/signin', { body: { phone, code: await signInCode(phone), prefer: 'learner', firebaseIdToken: await idToken(email) } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.linkedEmail, email);
  const g = await call('POST', 'creator/signin/firebase', { body: { idToken: await idToken(email), prefer: 'learner' } });
  assert.equal(g.status, 200);
  assert.equal(g.body.account, 'learner');

  const other = fresh().email;
  const r2 = await call('POST', 'creator/signin', { body: { phone, code: await signInCode(phone), prefer: 'learner', firebaseIdToken: await idToken(other) } });
  assert.equal(r2.status, 200);
  assert.equal(r2.body.linkedEmail, null);
  assert.equal((await owner.query('SELECT email FROM app_user WHERE phone = $1 AND tenant_id = $2', [phone, openId])).rows[0].email, email);
});

// ------------------------------------------------------- the database's door

test('the email lookup answers only to a transaction that just recorded a proof, and only from the open tenant', async () => {
  const { phone, email } = fresh();
  await call('POST', 'creator/signup/otp', { body: { phone } });
  const t = await call('POST', 'creator/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), displayName: 'D', legalName: 'D D', stateCode: '29', firebaseIdToken: await idToken(email) },
  });
  assert.equal(t.status, 200);
  // A proof recorded earlier, in another transaction, is not this one.
  await assert.rejects(
    db.withTenant(openId, (c) => c.query('SELECT app_creator_tenant_for_proved_email($1)', [email])),
    /No Firebase proof/,
  );
  await assert.rejects(
    db.withTenant(t.body.tenantId, (c) => c.query('SELECT app_creator_tenant_for_proved_email($1)', [email])),
    /only from the open learning tenant/,
  );
  // With a proof in this very transaction, it answers.
  const found = await db.withTenant(openId, async (c) => {
    await c.query(
      "INSERT INTO firebase_proof (tenant_id, uid, email, provider, purpose) VALUES ($1, 'u', $2, 'google.com', 'sign_in')",
      [openId, email],
    );
    return (await c.query('SELECT app_creator_tenant_for_proved_email($1) AS id', [email])).rows[0].id;
  });
  assert.equal(found, t.body.tenantId);
});

test('proofs and creator emails are each tenant’s own: a school or another creator reads none', async () => {
  const { phone, email } = fresh();
  await call('POST', 'creator/signup/otp', { body: { phone } });
  const t = await call('POST', 'creator/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), displayName: 'E', legalName: 'E E', stateCode: '29', firebaseIdToken: await idToken(email) },
  });
  const seen = (tenantId, sql, params) => db.withTenant(tenantId, async (c) => (await c.query(sql, params)).rows.length);
  assert.ok((await seen(openId, 'SELECT 1 FROM firebase_proof WHERE email = $1', [email])) > 0);
  assert.equal(await seen(t.body.tenantId, 'SELECT 1 FROM firebase_proof WHERE email = $1', [email]), 0);
  // The open tenant cannot see the creator tenant's row, and so not its email.
  assert.equal(await seen(openId, 'SELECT 1 FROM tenant WHERE creator_email = $1', [email]), 0);
  // And nobody may write a proof into another tenant.
  await assert.rejects(
    db.withTenant(t.body.tenantId, (c) =>
      c.query("INSERT INTO firebase_proof (tenant_id, uid, email, provider, purpose) VALUES ($1, 'u', 'x@y.example', 'google.com', 'sign_in')", [openId]),
    ),
    /row-level security/,
  );
  // An email on a school tenant is refused by the schema.
  await assert.rejects(owner.query("UPDATE tenant SET creator_email = 'z@y.example' WHERE kind = 'open'"), /tenant_creator_email_only_creator/);
});
