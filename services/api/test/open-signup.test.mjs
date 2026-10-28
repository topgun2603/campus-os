import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Signing up with no school (S3-API-09).
 *
 * A parent proves a phone with the ordinary one-time code, lands in the open
 * learning tenant with a family, and may add a child only by consenting first.
 * The tests are mostly refusals: a school's data is out of reach from there,
 * a child without consent is never written, a replay writes nothing twice,
 * and the public doors are rate limited by address.
 *
 * TRUST_PROXY_HOPS is 1 so that each test can speak from its own address
 * through X-Forwarded-For, and the address-keyed throttle is tested on its
 * own rather than by every other test spending one allowance.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_opensu_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
let LoggingOtpSender;
const id = {};
const token = {};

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

  const authMod = await import('../dist/auth/index.js');
  LoggingOtpSender = authMod.LoggingOtpSender;

  await buildSchool(authMod);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.principal = await passwordSignIn('greenwood-su', 'head@greenwood.example');
  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function buildSchool(authMod) {
  const { AuthService, TokensService } = authMod;
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  id.school = (
    await owner.query(
      "INSERT INTO tenant (slug, name) VALUES ('greenwood-su', 'Greenwood') RETURNING id",
    )
  ).rows[0].id;
  id.branch = (
    await owner.query(
      "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
      [id.school],
    )
  ).rows[0].id;
  const head = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, phone, status)
     VALUES ($1, 'A Head', 'head@greenwood.example', '+919700000001', 'active') RETURNING id`,
    [id.school],
  );
  await auth.setPassword(id.school, head.rows[0].id, PASSWORD);
  const role = await owner.query(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'Principal') RETURNING id",
    [id.school],
  );
  await owner.query(
    `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
     VALUES ($1, $2, 'student_records', 'W', NULL)`,
    [id.school, role.rows[0].id],
  );
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    id.school,
    head.rows[0].id,
    role.rows[0].id,
  ]);
  id.student = (
    await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
       VALUES ($1, $2, 'ADM-1', 'Aarav Sharma') RETURNING id`,
      [id.school, id.branch],
    )
  ).rows[0].id;
}

let addresses = 0;
/** A fresh client address, so one test's throttle does not spend another's. */
const address = () => {
  addresses += 1;
  return `203.0.113.${addresses}`;
};

const call = async (method, path, { bearer, body, ip } = {}) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      'x-forwarded-for': ip ?? address(),
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

async function passwordSignIn(slug, email) {
  const r = await call('POST', 'auth/password', { body: { tenantSlug: slug, email, password: PASSWORD } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.accessToken;
}

let phones = 0;
const freshPhone = () => {
  phones += 1;
  return `+9198765${String(10000 + phones).slice(-5)}`;
};

async function codeFor(phone) {
  const r = await call('POST', 'open/signup/otp', { body: { phone } });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  return LoggingOtpSender.lastCodeFor(phone);
}

async function signUp(phone = freshPhone(), name = 'Priya Sharma') {
  const code = await codeFor(phone);
  const r = await call('POST', 'open/signup', { body: { phone, code, fullName: name, adultConfirmed: true } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { phone, code, ...r.body };
}

async function currentVersion() {
  const r = await call('GET', 'open/consent-texts/child_account');
  assert.equal(r.status, 200);
  return r.body.version;
}

const child = async (bearer, over = {}) =>
  call('POST', 'open/children', {
    bearer,
    body: {
      fullName: 'Aarav',
      gradeLabel: 'Grade 6',
      idempotencyKey: randomUUID(),
      consent: { textVersion: await currentVersion(), accepted: true },
      ...over,
    },
  });

const count = async (sql, params) => Number((await owner.query(sql, params)).rows[0].count);

// ---------------------------------------------------------------- sign-up

test('a phone code signs a parent up into the open tenant, with a family', async () => {
  const parent = await signUp();
  assert.equal(parent.created, true);
  assert.ok(parent.familyId);

  const me = await call('GET', 'auth/me', { bearer: parent.accessToken });
  assert.equal(me.body.tenantId, id.open);

  const family = await call('GET', 'open/family', { bearer: parent.accessToken });
  assert.equal(family.status, 200);
  assert.equal(family.body.id, parent.familyId);
  assert.deepEqual(family.body.children, []);
});

test('a wrong code signs nobody up and writes no account', async () => {
  const phone = freshPhone();
  const code = await codeFor(phone);
  const wrong = code === '000000' ? '111111' : '000000';
  const r = await call('POST', 'open/signup', { body: { phone, code: wrong, fullName: 'Nobody', adultConfirmed: true } });
  assert.equal(r.status, 401);
  assert.equal(await count('SELECT count(*) FROM app_user WHERE phone = $1', [phone]), 0);
});

test('replaying a sign-up writes nothing twice', async () => {
  const parent = await signUp();

  // The same request again: the code is spent, so it is a wrong code.
  const replay = await call('POST', 'open/signup', {
    body: { phone: parent.phone, code: parent.code, fullName: 'Priya Sharma', adultConfirmed: true },
  });
  assert.equal(replay.status, 401);

  // A fresh code for the same phone signs in to the same family.
  const again = await signUp(parent.phone, 'Someone Else');
  assert.equal(again.created, false);
  assert.equal(again.familyId, parent.familyId);

  assert.equal(await count('SELECT count(*) FROM app_user WHERE phone = $1', [parent.phone]), 1);
  assert.equal(
    await count(
      'SELECT count(*) FROM family f JOIN app_user u ON u.id = f.owner_user_id WHERE u.phone = $1',
      [parent.phone],
    ),
    1,
  );
});

test('signing up is audited in the open tenant, and nowhere else', async () => {
  const parent = await signUp();
  const { rows } = await owner.query(
    `SELECT tenant_id, action FROM audit_event
      WHERE action IN ('app_user.created', 'family.created') AND entity_id IN (
        SELECT id FROM app_user WHERE phone = $1
        UNION SELECT id FROM family WHERE id = $2)`,
    [parent.phone, parent.familyId],
  );
  assert.deepEqual(rows.map((r) => r.action).sort(), ['app_user.created', 'family.created']);
  for (const row of rows) assert.equal(row.tenant_id, id.open);
});

// ------------------------------------- adults only (ADR-0020, META-73)

test('sign-up without the 18+ confirmation is refused, writes nothing and spends no code', async () => {
  const phone = freshPhone();
  const code = await codeFor(phone);

  const missing = await call('POST', 'open/signup', { body: { phone, code, fullName: 'A Child' } });
  assert.equal(missing.status, 400, JSON.stringify(missing.body));
  const declined = await call('POST', 'open/signup', {
    body: { phone, code, fullName: 'A Child', adultConfirmed: false },
  });
  assert.equal(declined.status, 422, JSON.stringify(declined.body));
  const stringly = await call('POST', 'open/signup', {
    body: { phone, code, fullName: 'A Child', adultConfirmed: 'true' },
  });
  assert.equal(stringly.status, 400, JSON.stringify(stringly.body));
  assert.equal(await count('SELECT count(*) FROM app_user WHERE phone = $1', [phone]), 0);

  // The code was never spent: the same one still signs an adult up.
  const adult = await call('POST', 'open/signup', {
    body: { phone, code, fullName: 'Priya Sharma', adultConfirmed: true },
  });
  assert.equal(adult.status, 200, JSON.stringify(adult.body));
});

test('the under-18 fields are gone: a year of birth or a parent phone is a 400', async () => {
  const phone = freshPhone();
  const code = await codeFor(phone);
  for (const extra of [{ yearOfBirth: 2011 }, { parentPhone: '+919812345678' }]) {
    const r = await call('POST', 'open/signup', {
      body: { phone, code, fullName: 'Aarav', adultConfirmed: true, ...extra },
    });
    assert.equal(r.status, 400, JSON.stringify(r.body));
  }
  assert.equal(await count('SELECT count(*) FROM app_user WHERE phone = $1', [phone]), 0);
});

test('the confirmation is recorded with its text version in the sign-up audit, every time', async () => {
  const parent = await signUp();
  await signUp(parent.phone);
  const { rows } = await owner.query(
    `SELECT a.tenant_id, a.after FROM audit_event a JOIN app_user u ON u.id = a.entity_id
      WHERE a.action = 'open_signup.adult_confirmed' AND u.phone = $1`,
    [parent.phone],
  );
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.tenant_id, id.open);
    assert.equal(row.after.adultConfirmed, true);
    assert.match(row.after.textVersion, /^\d{4}-\d{2}-v\d+$/);
    assert.match(row.after.text, /18 or older/);
  }
});

test('a new account holds open_adult and nothing else; the minor presets are gone', async () => {
  const parent = await signUp();
  const held = await owner.query(
    `SELECT r.key FROM role_grant g JOIN role r ON r.id = g.role_id
       JOIN app_user u ON u.id = g.user_id WHERE u.phone = $1`,
    [parent.phone],
  );
  assert.deepEqual(held.rows.map((r) => r.key), ['open_adult']);
  assert.equal(
    await count("SELECT count(*) FROM role WHERE key IN ('open_minor', 'open_minor_pending')"),
    0,
  );
});

test('the under-18 consent routes are gone', async () => {
  const parent = await signUp();
  const token = 'A'.repeat(43);
  const gone = [
    ['GET', `open/consent-requests/${token}`],
    ['POST', `open/consent-requests/${token}/otp`],
    ['POST', `open/consent-requests/${token}/approve`],
    ['POST', `open/consent-requests/${token}/decline`],
    ['POST', 'open/consent/withdraw/otp'],
    ['POST', 'open/consent/withdraw'],
  ];
  for (const [method, path] of gone) {
    const r = await call(method, path, { body: method === 'POST' ? {} : undefined });
    assert.equal(r.status, 404, `${method} ${path}: ${r.status}`);
  }
  for (const [method, path] of [['GET', 'open/consent'], ['POST', 'open/consent/remind']]) {
    const r = await call(method, path, { bearer: parent.accessToken });
    assert.equal(r.status, 404, `${method} ${path}: ${r.status}`);
  }
  const text = await call('GET', 'open/consent-texts/minor_self_signup');
  assert.equal(text.status, 400);
});

// --------------------------------------------------- no school reachable

test('an open learning parent reaches no school data', async () => {
  const parent = await signUp();
  const bearer = parent.accessToken;

  // School routes are refused: the open tenant has no ERP module at all.
  assert.equal((await call('GET', 'students', { bearer })).status, 403);
  assert.equal((await call('GET', `students/${id.student}`, { bearer })).status, 403);

  // And even read as the open tenant directly, the school's rows are not there.
  const { DatabaseService } = await import('../dist/database/index.js');
  const db = new DatabaseService();
  try {
    const seen = await db.withTenant(id.open, async (client) => {
      const { rows } = await client.query('SELECT id FROM student WHERE id = $1', [id.student]);
      return rows.length;
    });
    assert.equal(seen, 0);
  } finally {
    await db.onModuleDestroy();
  }
});

test('a school token cannot reach a family’s routes', async () => {
  assert.equal((await call('GET', 'open/family', { bearer: token.principal })).status, 403);
  assert.equal(
    (await call('POST', 'open/children', {
      bearer: token.principal,
      body: {
        fullName: 'Smuggled',
        idempotencyKey: randomUUID(),
        consent: { textVersion: await currentVersion(), accepted: true },
      },
    })).status,
    403,
  );
});

test('the family routes need a token', async () => {
  assert.equal((await call('GET', 'open/family')).status, 401);
});

test('signing in to a school with an open learning number does not work', async () => {
  // The two tenants hold different people. A family's phone is nobody at
  // Greenwood until a link (S3-API-10) says otherwise.
  const parent = await signUp();
  await call('POST', 'auth/otp/request', { body: { tenantSlug: 'greenwood-su', phone: parent.phone } });
  const code = LoggingOtpSender.lastCodeFor(parent.phone);
  const r = await call('POST', 'auth/otp/verify', {
    body: { tenantSlug: 'greenwood-su', phone: parent.phone, code },
  });
  assert.equal(r.status, 401);
});

// --------------------------------------------------------------- consent

test('a child is added with a consent, which records who, for whom, when and to what', async () => {
  const parent = await signUp(freshPhone(), 'Meera Iyer');
  const version = await currentVersion();
  const r = await child(parent.accessToken, { fullName: 'Kavya Iyer' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.consentVersion, version);

  const { rows } = await owner.query(
    `SELECT c.given_by_label, c.subject_name, c.purpose, t.version, c.given_at, c.ip,
            l.full_name, l.family_id
       FROM learner_profile l
       JOIN consent_record c ON c.id = l.consent_id
       JOIN consent_text t ON t.id = c.consent_text_id
      WHERE l.id = $1`,
    [r.body.id],
  );
  assert.equal(rows[0].given_by_label, 'Meera Iyer');
  assert.equal(rows[0].subject_name, 'Kavya Iyer');
  assert.equal(rows[0].purpose, 'child_account');
  assert.equal(rows[0].version, version);
  assert.ok(rows[0].given_at);
  assert.equal(rows[0].family_id, parent.familyId);

  const audit = await owner.query(
    "SELECT action, actor_user_id FROM audit_event WHERE entity_id IN ($1, $2) ORDER BY action",
    [r.body.id, r.body.consentId],
  );
  assert.deepEqual(audit.rows.map((a) => a.action), ['consent.given', 'learner.created']);
  assert.ok(audit.rows.every((a) => a.actor_user_id));
});

test('no consent, a refused consent or a stale one writes no child and no consent', async () => {
  const parent = await signUp();
  const bearer = parent.accessToken;
  const before = async () => ({
    children: await count('SELECT count(*) FROM learner_profile WHERE family_id = $1', [parent.familyId]),
    consents: await count('SELECT count(*) FROM consent_record WHERE family_id = $1', [parent.familyId]),
  });

  const missing = await call('POST', 'open/children', {
    bearer,
    body: { fullName: 'No consent', idempotencyKey: randomUUID() },
  });
  assert.equal(missing.status, 400);

  const refused = await child(bearer, { consent: { textVersion: await currentVersion(), accepted: false } });
  assert.equal(refused.status, 400);

  const truthy = await child(bearer, { consent: { textVersion: await currentVersion(), accepted: 'true' } });
  assert.equal(truthy.status, 400);

  const stale = await child(bearer, { consent: { textVersion: '2025-01-v1', accepted: true } });
  assert.equal(stale.status, 409);

  assert.deepEqual(await before(), { children: 0, consents: 0 });
});

test('adding a child twice with the same key adds one child and one consent', async () => {
  const parent = await signUp();
  const key = randomUUID();
  const first = await child(parent.accessToken, { idempotencyKey: key });
  assert.equal(first.status, 201);
  const second = await child(parent.accessToken, { idempotencyKey: key });
  assert.equal(second.status, 200);
  assert.equal(second.body.id, first.body.id);

  // And concurrently, the way a phone retrying on a bad connection does it.
  const racing = randomUUID();
  const results = await Promise.all([1, 2, 3].map(() => child(parent.accessToken, { idempotencyKey: racing })));
  assert.equal(new Set(results.map((r) => r.body.id)).size, 1);

  assert.equal(await count('SELECT count(*) FROM learner_profile WHERE family_id = $1', [parent.familyId]), 2);
  assert.equal(await count('SELECT count(*) FROM consent_record WHERE family_id = $1', [parent.familyId]), 2);
});

test('one family cannot see or withdraw another family’s child', async () => {
  const a = await signUp();
  const b = await signUp();
  const theirs = await child(a.accessToken);
  const family = await call('GET', 'open/family', { bearer: b.accessToken });
  assert.deepEqual(family.body.children, []);
  const r = await call('POST', `open/children/${theirs.body.id}/withdraw-consent`, {
    bearer: b.accessToken,
    body: {},
  });
  assert.equal(r.status, 404);
});

test('withdrawing consent removes the child and keeps the record', async () => {
  const parent = await signUp();
  const key = randomUUID();
  const added = await child(parent.accessToken, { idempotencyKey: key });
  const r = await call('POST', `open/children/${added.body.id}/withdraw-consent`, {
    bearer: parent.accessToken,
    body: { reason: 'We stopped using it.' },
  });
  assert.equal(r.status, 204);

  assert.equal(await count('SELECT count(*) FROM learner_profile WHERE id = $1', [added.body.id]), 0);
  const consent = await owner.query('SELECT withdrawn_at, withdrawn_reason FROM consent_record WHERE id = $1', [
    added.body.consentId,
  ]);
  assert.ok(consent.rows[0].withdrawn_at);
  assert.equal(consent.rows[0].withdrawn_reason, 'We stopped using it.');

  // A replay of the original request must not quietly bring the child back.
  const replay = await child(parent.accessToken, { idempotencyKey: key });
  assert.equal(replay.status, 409);
});

// ------------------------------------------------------------ rate limits

test('the sign-up doors are rate limited by address, like the enquiry form', async () => {
  const { ENQUIRY_LIMIT } = await import('../dist/admissions/enquiry-limit.js');
  const ip = address();
  const statuses = [];
  for (let i = 0; i <= ENQUIRY_LIMIT; i += 1) {
    const r = await call('POST', 'open/signup', {
      ip,
      body: { phone: freshPhone(), code: '123456', fullName: 'Guessing', adultConfirmed: true },
    });
    statuses.push(r.status);
  }
  assert.equal(statuses.at(-1), 429, statuses.join(','));
  assert.ok(statuses.slice(0, ENQUIRY_LIMIT).every((s) => s === 401), statuses.join(','));

  // Another address is unaffected.
  const other = await call('POST', 'open/signup', {
    body: { phone: freshPhone(), code: '123456', fullName: 'Someone', adultConfirmed: true },
  });
  assert.equal(other.status, 401);
});

test('and codes are limited per number, by the challenge table every sign-in uses', async () => {
  const phone = freshPhone();
  const statuses = [];
  for (let i = 0; i < 4; i += 1) {
    statuses.push((await call('POST', 'open/signup/otp', { body: { phone } })).status);
  }
  assert.deepEqual(statuses, [202, 202, 202, 429]);
});
