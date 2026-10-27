import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * A guardian is told when their child is given an app login (S3-API-48).
 *
 * Proved here: every guardian linked to the pupil gets an in-app notice,
 * written in the same transaction as the login and audited; guardians of
 * other families get nothing; a pupil with no guardian is given the login
 * without a notice and without an error; a refused login writes no notice;
 * repeating the grant does not tell anyone twice; a notice is read by its
 * addressee alone; another school's notices are invisible; and the SMS goes
 * through the sender abstraction (which logs here) without ever failing the
 * login.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_pn_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const ASHA = '+919833300001';
const KIRAN = '+919833300002';
const MOTHER = '+919833300011';
const FATHER = '+919833300012';
const NEIGHBOUR = '+919833300013';

let owner;
let app;
let base;
let LoggingOtpSender;
const token = {};
const id = {};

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
  delete process.env.SMS_PROVIDER;

  await buildSchools();

  LoggingOtpSender = (await import('../dist/auth/index.js')).LoggingOtpSender;
  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.principal = await signIn('pn-a', 'principal@a.example');
  token.principalB = await signIn('pn-b', 'principal@b.example');
  token.mother = await signInByPhone('pn-a', MOTHER);
  token.father = await signInByPhone('pn-a', FATHER);
  token.neighbour = await signInByPhone('pn-a', NEIGHBOUR);
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(slug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

async function signInByPhone(slug, phone) {
  const asked = await fetch(`${base}/v1/auth/otp/request`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, phone }),
  });
  assert.equal(asked.status, 202, await asked.text());
  const code = LoggingOtpSender.lastCodeFor(phone);
  const response = await fetch(`${base}/v1/auth/otp/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug: slug, phone, code }),
  });
  const text = await response.text();
  assert.equal(response.status, 200, text);
  return JSON.parse(text).accessToken;
}

const call = async (method, path, who, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token[who]}`,
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const body = await response.text();
  return { status: response.status, body: body ? JSON.parse(body) : null };
};

const noticesOf = async (userId) =>
  (await owner.query('SELECT * FROM user_notice WHERE user_id = $1 ORDER BY created_at', [userId]))
    .rows;
const noticeAudit = async (tenant) =>
  (
    await owner.query(
      "SELECT * FROM audit_event WHERE tenant_id = $1 AND action = 'user_notice.created'",
      [tenant],
    )
  ).rows;
const noticeCount = async () =>
  (await owner.query('SELECT count(*)::int AS n FROM user_notice')).rows[0].n;

async function buildSchools() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const school = async (slug, name) => {
    const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id', [
      slug,
      name,
    ]);
    const b = await owner.query(
      "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
      [t.rows[0].id],
    );
    return { tenant: t.rows[0].id, branch: b.rows[0].id };
  };
  const a = await school('pn-a', 'Notice School A');
  const b = await school('pn-b', 'Notice School B');
  id.a = a;
  id.b = b;

  const user = async (tenant, email, phone = null, name = null) => {
    const { rows } = await owner.query(
      "INSERT INTO app_user (tenant_id, full_name, email, phone, status) VALUES ($1, $2, $3, $4, 'active') RETURNING id",
      [tenant, name ?? email ?? phone, email, phone],
    );
    if (email) await auth.setPassword(tenant, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const role = async (tenant, key, cells) => {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenant, key],
    );
    for (const [module, level] of cells) {
      await owner.query(
        'INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, $3, $4)',
        [tenant, rows[0].id, module, level],
      );
    }
    return rows[0].id;
  };
  const grant = (tenant, userId, roleId, scope = null) =>
    owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, scope) VALUES ($1, $2, $3, $4)',
      [tenant, userId, roleId, scope],
    );

  id.principal = await user(a.tenant, 'principal@a.example');
  const principal = await role(a.tenant, 'principal', [['student_records', 'W']]);
  await role(a.tenant, 'pupil', [['student_records', 'R']]);
  const parent = await role(a.tenant, 'parent', [['student_records', 'R']]);
  await grant(a.tenant, id.principal, principal);

  let admission = 0;
  const student = async (tenant, branch, name) => {
    admission += 1;
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, date_of_birth, status)
       VALUES ($1, $2, $3, $4, '2011-04-01', 'enrolled') RETURNING id`,
      [tenant, branch, `ADM-${admission}`, name],
    );
    return rows[0].id;
  };
  const link = (tenant, studentId, userId, primary) =>
    owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship, is_primary)
       VALUES ($1, $2, $3, 'Guardian', $4)`,
      [tenant, studentId, userId, primary],
    );

  id.asha = await student(a.tenant, a.branch, 'Asha Sharma');
  id.kiran = await student(a.tenant, a.branch, 'Kiran Rao');
  id.orphan = await student(a.tenant, a.branch, 'Om Lonely');
  id.mother = await user(a.tenant, null, MOTHER, 'Meera Sharma');
  id.father = await user(a.tenant, null, FATHER, 'Rajan Sharma');
  id.neighbour = await user(a.tenant, null, NEIGHBOUR, 'Latha Rao');
  // A guardian with a login but no mobile number: told in the app, no SMS.
  id.noPhone = await user(a.tenant, 'nophone@a.example', null, 'Sita Sharma');
  for (const u of [id.mother, id.father, id.neighbour, id.noPhone]) {
    await grant(a.tenant, u, parent, { own_children: true });
  }
  await link(a.tenant, id.asha, id.mother, true);
  await link(a.tenant, id.asha, id.father, false);
  await link(a.tenant, id.asha, id.noPhone, false);
  await link(a.tenant, id.kiran, id.neighbour, true);

  id.principalB = await user(b.tenant, 'principal@b.example');
  const principalB = await role(b.tenant, 'principal', [['student_records', 'W']]);
  await role(b.tenant, 'pupil', [['student_records', 'R']]);
  await grant(b.tenant, id.principalB, principalB);
  id.bina = await student(b.tenant, b.branch, 'Bina Sharma');
  id.binaMother = await user(b.tenant, null, MOTHER, 'Another Meera');
  await link(b.tenant, id.bina, id.binaMother, true);
}

test('every guardian of the pupil is told, the other family is not, and it is audited', async () => {
  const set = await call('PUT', `students/${id.asha}/login`, 'principal', { phone: ASHA });
  assert.equal(set.status, 200, JSON.stringify(set.body));

  for (const who of [id.mother, id.father, id.noPhone]) {
    const rows = await noticesOf(who);
    assert.equal(rows.length, 1, `guardian ${who}`);
    assert.equal(rows[0].kind, 'pupil_login_given');
    assert.equal(rows[0].about_type, 'student');
    assert.equal(rows[0].about_id, id.asha);
    assert.equal(rows[0].tenant_id, id.a.tenant);
    assert.equal(rows[0].branch_id, id.a.branch);
    assert.match(rows[0].title, /Asha Sharma/);
    assert.match(rows[0].body, /Notice School A/);
    assert.equal(rows[0].read_at, null);
  }
  // Another family at the same school: nothing. Nor the pupil, nor the office.
  assert.deepEqual(await noticesOf(id.neighbour), []);
  assert.deepEqual(await noticesOf(id.principal), []);
  assert.deepEqual(await noticesOf(set.body.userId), []);
  // Another school's parent who happens to share a mobile number: nothing.
  assert.deepEqual(await noticesOf(id.binaMother), []);

  const audits = await noticeAudit(id.a.tenant);
  assert.equal(audits.length, 3);
  for (const event of audits) {
    assert.equal(event.entity_type, 'user_notice');
    assert.equal(event.actor_user_id, id.principal);
  }

  // The SMS no longer leaves the grant path directly (S3-API-54): it is an
  // outbox row under each guardian's preferences. The default is push, so the
  // guardians with a device-less account get a skipped push row, not an SMS, and
  // no SMS wording is registered behind their back.
  const { rows: tpl } = await owner.query(
    "SELECT count(*)::int AS n FROM sms_template WHERE tenant_id = $1 AND key = 'pupil_login_notice'",
    [id.a.tenant],
  );
  assert.equal(tpl[0].n, 0);
  let queued = [];
  for (let i = 0; i < 100 && queued.length < 3; i++) {
    // The outbox write follows the commit without holding the response.
    queued = (
      await owner.query(
        "SELECT user_id, channel FROM notification WHERE tenant_id = $1 AND event_kind = 'pupil_login'",
        [id.a.tenant],
      )
    ).rows;
    if (queued.length < 3) await new Promise((r) => setTimeout(r, 50));
  }
  assert.ok(queued.length >= 3, 'every guardian has an outbox row');
  assert.ok(queued.every((r) => r.channel === 'sms'), 'never chose and no app: the safety alert goes by SMS (S3-API-55)');
});

test('each guardian reads their own notice and nobody else’s', async () => {
  const mine = await call('GET', 'me/notices', 'mother');
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  assert.equal(mine.body.length, 1);
  assert.equal(mine.body[0].kind, 'pupil_login_given');
  assert.equal(mine.body[0].aboutId, id.asha);

  assert.equal((await call('GET', 'me/notices', 'father')).body.length, 1);
  assert.deepEqual((await call('GET', 'me/notices', 'neighbour')).body, []);
  assert.deepEqual((await call('GET', 'me/notices', 'principal')).body, []);
  const unauthenticated = await fetch(`${base}/v1/me/notices`);
  assert.equal(unauthenticated.status, 401);
});

test('repeating the grant tells nobody twice', async () => {
  const again = await call('PUT', `students/${id.asha}/login`, 'principal', {
    phone: ASHA,
    sendWelcome: false,
  });
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.equal((await noticesOf(id.mother)).length, 1);
  assert.equal((await noticeAudit(id.a.tenant)).length, 3);
});

test('the other family is told about their own child and only theirs', async () => {
  const set = await call('PUT', `students/${id.kiran}/login`, 'principal', { phone: KIRAN });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  const rows = await noticesOf(id.neighbour);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].about_id, id.kiran);
  assert.equal((await noticesOf(id.mother)).length, 1);
});

test('a pupil with no guardian gets the login, no notice and no error', async () => {
  const before = await noticeCount();
  const set = await call('PUT', `students/${id.orphan}/login`, 'principal', {
    phone: '+919833300099',
  });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.hasPupilRole, true);
  assert.equal(await noticeCount(), before);
});

test('a refused login writes no notice, and another school cannot reach the pupil', async () => {
  await owner.query("UPDATE student SET date_of_birth = '2019-01-01' WHERE id = $1", [id.bina]);
  const before = await noticeCount();
  const refused = await call('PUT', `students/${id.bina}/login`, 'principalB', {
    phone: '+919833300077',
  });
  assert.equal(refused.status, 422, JSON.stringify(refused.body));
  assert.equal(await noticeCount(), before);

  const cross = await call('PUT', `students/${id.asha}/login`, 'principalB', { phone: ASHA });
  assert.ok([403, 404].includes(cross.status), String(cross.status));
  assert.equal(await noticeCount(), before);
});

test('the app role sees no other school’s notices, and none with no school', async () => {
  const client = new pg.Client({ connectionString: appUrl.toString() });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [id.b.tenant]);
    const other = await client.query('SELECT id FROM user_notice');
    assert.deepEqual(other.rows, []);
    await client.query('ROLLBACK');

    const bare = await client.query('SELECT id FROM user_notice');
    assert.deepEqual(bare.rows, []);

    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [id.a.tenant]);
    const own = await client.query('SELECT id FROM user_notice');
    assert.equal(own.rows.length, 4);
    await client.query('ROLLBACK');
  } finally {
    await client.end();
  }
});
