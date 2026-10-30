import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * Any teacher signs up as a creator (S4-API-13, ADR-0020 section 2).
 *
 * A phone code opens a tenant of kind creator with the creator preset as
 * rows. Most of what follows is refusals: creator A cannot read creator B, a
 * creator cannot read a school or the open tenant and neither can read a
 * creator, a wrong or replayed code opens nothing, and the database's door
 * opens nothing for a connection that has not just spent a code.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_creator_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const SCHOOL_PHONE = '+919700000077';

let owner;
let app;
let base;
let db;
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
  const { DatabaseService } = await import('../dist/database/index.js');
  db = new DatabaseService();

  await buildSchool(authMod, DatabaseService);

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.principal = await passwordSignIn('greenwood-cr', 'head@greenwood.example');
  id.open = (await owner.query("SELECT id FROM tenant WHERE kind = 'open'")).rows[0].id;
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

async function buildSchool(authMod, DatabaseService) {
  const { AuthService, TokensService } = authMod;
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  id.school = (
    await owner.query("INSERT INTO tenant (slug, name) VALUES ('greenwood-cr', 'Greenwood') RETURNING id")
  ).rows[0].id;
  id.branch = (
    await owner.query("INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id", [
      id.school,
    ])
  ).rows[0].id;
  // A teacher at Greenwood, who will also sign up as a creator.
  const head = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, phone, status)
     VALUES ($1, 'A Head', 'head@greenwood.example', $2, 'active') RETURNING id`,
    [id.school, SCHOOL_PHONE],
  );
  id.head = head.rows[0].id;
  await auth.setPassword(id.school, id.head, PASSWORD);
  const role = await owner.query(
    "INSERT INTO role (tenant_id, key, name) VALUES ($1, 'principal', 'Principal') RETURNING id",
    [id.school],
  );
  await owner.query(
    `INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'student_records', 'W')`,
    [id.school, role.rows[0].id],
  );
  await owner.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    id.school,
    id.head,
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
const address = () => {
  addresses += 1;
  return `198.51.100.${addresses}`;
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
  return `+9198111${String(10000 + phones).slice(-5)}`;
};

async function codeFor(phone) {
  const r = await call('POST', 'creator/signup/otp', { body: { phone } });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  return LoggingOtpSender.lastCodeFor(phone);
}

const details = (over = {}) => ({
  displayName: 'Maths with Meera',
  legalName: 'Meera Krishnan',
  stateCode: '29',
  ...over,
});

async function signUp(phone = freshPhone(), over = {}) {
  const code = await codeFor(phone);
  const r = await call('POST', 'creator/signup', { body: { phone, code, ...details(over) } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { phone, code, ...r.body };
}

const count = async (sql, params) => Number((await owner.query(sql, params)).rows[0].count);

/** What ai_school_app sees of `sql` when the transaction is `tenantId`'s. */
const seenFrom = (tenantId, sql, params) =>
  db.withTenant(tenantId, async (client) => (await client.query(sql, params)).rows.length);

// ---------------------------------------------------------------- sign-up

test('a phone code opens a creator tenant, with the preset as rows, and signs in to it', async () => {
  const creator = await signUp();
  assert.equal(creator.created, true);
  assert.match(creator.tenantSlug, /^creator-[0-9a-f]{12}$/);

  const tenant = (await owner.query('SELECT kind, creator_phone, state_code, modules_enabled FROM tenant WHERE id = $1', [
    creator.tenantId,
  ])).rows[0];
  assert.equal(tenant.kind, 'creator');
  assert.equal(tenant.creator_phone, creator.phone);
  assert.equal(tenant.state_code, '29');
  assert.deepEqual(tenant.modules_enabled, ['creator_kyc', 'creator_profile', 'invoicing_payments', 'smart_lms']);

  const cells = await owner.query(
    `SELECT r.key, p.module, p.level FROM role_permission p JOIN role r ON r.id = p.role_id
      JOIN role_grant g ON g.role_id = r.id JOIN app_user u ON u.id = g.user_id
     WHERE u.tenant_id = $1 AND u.phone = $2 ORDER BY p.module`,
    [creator.tenantId, creator.phone],
  );
  assert.deepEqual(
    cells.rows.map((c) => `${c.key}:${c.module}:${c.level}`),
    ['creator:creator_kyc:A', 'creator:creator_profile:A', 'creator:invoicing_payments:R', 'creator:smart_lms:A'],
  );

  const me = await call('GET', 'creator/me', { bearer: creator.accessToken });
  assert.equal(me.status, 200, JSON.stringify(me.body));
  assert.equal(me.body.tenantId, creator.tenantId);
  assert.equal(me.body.tenantSlug, creator.tenantSlug);
  assert.equal(me.body.displayName, 'Maths with Meera');
  assert.equal(me.body.legalName, 'Meera Krishnan');
  assert.equal(me.body.stateName, 'Karnataka');
  assert.equal(me.body.phone, creator.phone);

  const auth = await call('GET', 'auth/me', { bearer: creator.accessToken });
  assert.equal(auth.body.tenantId, creator.tenantId);
});

test('a creator signs in later like any other membership, by the tenant slug', async () => {
  const creator = await signUp();
  const req = await call('POST', 'auth/otp/request', {
    body: { tenantSlug: creator.tenantSlug, phone: creator.phone },
  });
  assert.equal(req.status, 202);
  const code = LoggingOtpSender.lastCodeFor(creator.phone);
  const r = await call('POST', 'auth/otp/verify', {
    body: { tenantSlug: creator.tenantSlug, phone: creator.phone, code },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await call('GET', 'creator/me', { bearer: r.body.accessToken })).status, 200);
});

// ------------------------------------------------------------ failure path

test('a wrong code opens nothing, and the attempt is recorded in the open tenant', async () => {
  const phone = freshPhone();
  const code = await codeFor(phone);
  const wrong = code === '000000' ? '111111' : '000000';
  const r = await call('POST', 'creator/signup', { body: { phone, code: wrong, ...details() } });
  assert.equal(r.status, 401);
  assert.equal(await count("SELECT count(*) FROM tenant WHERE kind = 'creator' AND creator_phone = $1", [phone]), 0);
  assert.equal(await count('SELECT count(*) FROM app_user WHERE phone = $1', [phone]), 0);
  assert.equal(
    await count(
      "SELECT count(*) FROM audit_event WHERE tenant_id = $1 AND action = 'auth.otp_failed' AND summary LIKE $2",
      [id.open, `%${phone}%`],
    ),
    1,
  );
});

test('a code with no challenge behind it opens nothing', async () => {
  const phone = freshPhone();
  const r = await call('POST', 'creator/signup', { body: { phone, code: '123456', ...details() } });
  assert.equal(r.status, 401);
  assert.equal(await count("SELECT count(*) FROM tenant WHERE creator_phone = $1", [phone]), 0);
});

test('an unknown state is refused before the code is spent', async () => {
  const phone = freshPhone();
  const code = await codeFor(phone);
  const bad = await call('POST', 'creator/signup', { body: { phone, code, ...details({ stateCode: '99' }) } });
  assert.equal(bad.status, 400);
  const malformed = await call('POST', 'creator/signup', { body: { phone, code, ...details({ stateCode: 'KA' }) } });
  assert.equal(malformed.status, 400);
  const good = await call('POST', 'creator/signup', { body: { phone, code, ...details() } });
  assert.equal(good.status, 200, JSON.stringify(good.body));
});

test('replaying a sign-up is a no-op', async () => {
  const creator = await signUp();

  // The same request again: the code is spent, so it is a wrong code.
  const replay = await call('POST', 'creator/signup', {
    body: { phone: creator.phone, code: creator.code, ...details() },
  });
  assert.equal(replay.status, 401);

  // A fresh code for the same phone signs in to the same tenant and changes nothing.
  const again = await signUp(creator.phone, { displayName: 'Someone Else', legalName: 'Not Meera', stateCode: '33' });
  assert.equal(again.created, false);
  assert.equal(again.tenantId, creator.tenantId);
  assert.equal(again.tenantSlug, creator.tenantSlug);

  assert.equal(await count("SELECT count(*) FROM tenant WHERE creator_phone = $1", [creator.phone]), 1);
  assert.equal(await count('SELECT count(*) FROM app_user WHERE tenant_id = $1', [creator.tenantId]), 1);
  assert.equal(await count('SELECT count(*) FROM creator_profile WHERE tenant_id = $1', [creator.tenantId]), 1);
  assert.equal(await count('SELECT count(*) FROM role_grant WHERE tenant_id = $1', [creator.tenantId]), 1);
  const me = await call('GET', 'creator/me', { bearer: again.accessToken });
  assert.equal(me.body.displayName, 'Maths with Meera');
  assert.equal(me.body.stateCode, '29');
});

test('two sign-ups for one phone racing each other open one tenant', async () => {
  const phone = freshPhone();
  const first = await codeFor(phone);
  // Two live codes: a second request supersedes nothing, the newest is checked.
  const r1 = call('POST', 'creator/signup', { body: { phone, code: first, ...details() } });
  const r2 = call('POST', 'creator/signup', { body: { phone, code: first, ...details() } });
  const results = await Promise.all([r1, r2]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
  assert.equal(await count("SELECT count(*) FROM tenant WHERE creator_phone = $1", [phone]), 1);
});

// ------------------------------------------------------------------ audit

test('signing up is audited in the new tenant; the open tenant records only the spent code', async () => {
  const creator = await signUp();
  const inCreator = await owner.query('SELECT action, actor_kind FROM audit_event WHERE tenant_id = $1 ORDER BY action', [
    creator.tenantId,
  ]);
  assert.deepEqual(
    inCreator.rows.map((r) => r.action),
    ['app_user.created', 'auth.signed_in', 'creator_preset.applied', 'creator_profile.created', 'tenant.opened'],
  );
  for (const row of inCreator.rows) assert.equal(row.actor_kind, 'user');

  const inOpen = await owner.query(
    "SELECT action FROM audit_event WHERE tenant_id = $1 AND summary LIKE $2 AND action <> 'auth.otp_requested'",
    [id.open, `%${creator.phone}%`],
  );
  assert.deepEqual(inOpen.rows.map((r) => r.action), ['auth.otp_spent']);
  // Nothing of the creator's lands in the open tenant.
  assert.equal(await count('SELECT count(*) FROM app_user WHERE tenant_id = $1 AND phone = $2', [id.open, creator.phone]), 0);
});

// ---------------------------------------------------- cross-tenant: zero rows

test('creator vs creator: neither reads the other', async () => {
  const a = await signUp();
  const b = await signUp(freshPhone(), { displayName: 'Physics with Ravi', legalName: 'Ravi Kumar' });
  assert.notEqual(a.tenantId, b.tenantId);

  const meA = await call('GET', 'creator/me', { bearer: a.accessToken });
  const meB = await call('GET', 'creator/me', { bearer: b.accessToken });
  assert.equal(meA.body.tenantId, a.tenantId);
  assert.equal(meB.body.tenantId, b.tenantId);

  assert.equal(await seenFrom(a.tenantId, 'SELECT id FROM creator_profile WHERE tenant_id = $1', [b.tenantId]), 0);
  assert.equal(await seenFrom(a.tenantId, 'SELECT id FROM app_user WHERE tenant_id = $1', [b.tenantId]), 0);
  assert.equal(await seenFrom(a.tenantId, 'SELECT id FROM tenant WHERE id = $1', [b.tenantId]), 0);
  assert.equal(await seenFrom(b.tenantId, 'SELECT id FROM creator_profile WHERE tenant_id = $1', [a.tenantId]), 0);
  assert.equal(await seenFrom(a.tenantId, 'SELECT id FROM creator_profile', []), 1);
});

test('creator vs school: a teacher’s second membership sees nothing of the school, and the school nothing of it', async () => {
  const creator = await signUp(SCHOOL_PHONE, { displayName: 'Head’s courses', legalName: 'A Head' });
  assert.equal(creator.created, true);
  assert.notEqual(creator.tenantId, id.school);

  // Two app_user rows for one phone, one per tenant; the school's is untouched.
  const users = await owner.query('SELECT tenant_id, full_name FROM app_user WHERE phone = $1 ORDER BY tenant_id', [
    SCHOOL_PHONE,
  ]);
  assert.equal(users.rows.length, 2);
  assert.equal((await owner.query('SELECT full_name FROM app_user WHERE id = $1', [id.head])).rows[0].full_name, 'A Head');

  // The creator's token reaches no school route.
  const bearer = creator.accessToken;
  assert.equal((await call('GET', 'students', { bearer })).status, 403);
  assert.equal((await call('GET', `students/${id.student}`, { bearer })).status, 403);
  // The school's token reaches no creator route.
  assert.equal((await call('GET', 'creator/me', { bearer: token.principal })).status, 403);

  assert.equal(await seenFrom(creator.tenantId, 'SELECT id FROM student', []), 0);
  assert.equal(await seenFrom(creator.tenantId, 'SELECT id FROM app_user WHERE id = $1', [id.head]), 0);
  assert.equal(await seenFrom(id.school, 'SELECT id FROM creator_profile', []), 0);
  assert.equal(await seenFrom(id.school, 'SELECT id FROM tenant WHERE id = $1', [creator.tenantId]), 0);

  // The school sign-in still lands in the school.
  assert.ok(await passwordSignIn('greenwood-cr', 'head@greenwood.example'));
});

test('creator vs open: an open learning family and a creator read nothing of each other', async () => {
  const creator = await signUp();
  const parentPhone = freshPhone();
  const otp = await call('POST', 'open/signup/otp', { body: { phone: parentPhone } });
  assert.equal(otp.status, 202);
  const parent = await call('POST', 'open/signup', {
    body: { phone: parentPhone, code: LoggingOtpSender.lastCodeFor(parentPhone), fullName: 'Priya Sharma', adultConfirmed: true },
  });
  assert.equal(parent.status, 200);

  assert.equal((await call('GET', 'creator/me', { bearer: parent.body.accessToken })).status, 403);
  assert.equal((await call('GET', 'open/family', { bearer: creator.accessToken })).status, 403);

  assert.equal(await seenFrom(id.open, 'SELECT id FROM creator_profile', []), 0);
  assert.equal(await seenFrom(creator.tenantId, 'SELECT id FROM family', []), 0);
  assert.equal(await seenFrom(creator.tenantId, 'SELECT id FROM otp_challenge', []), 0);
});

// ------------------------------------------------------------- the door

test('the database opens no creator tenant without a code spent in the same transaction', async () => {
  const phone = freshPhone();
  // From the open tenant, with no code spent.
  await assert.rejects(
    db.withTenant(id.open, (c) => c.query("SELECT * FROM app_open_creator_tenant($1, 'X', '29')", [phone])),
    /No one-time code/,
  );
  // From a school.
  await assert.rejects(
    db.withTenant(id.school, (c) => c.query("SELECT * FROM app_open_creator_tenant($1, 'X', '29')", [phone])),
    /only from the open learning tenant/,
  );
  // A code spent earlier, in another transaction, is not this one.
  const creator = await signUp();
  await assert.rejects(
    db.withTenant(id.open, (c) =>
      c.query("SELECT * FROM app_open_creator_tenant($1, 'X', '29')", [creator.phone]),
    ),
    /No one-time code/,
  );
  assert.equal(await count("SELECT count(*) FROM tenant WHERE creator_phone = $1", [phone]), 0);
});

test('the application still cannot write a tenant directly, of any kind', async () => {
  const conn = new pg.Client({ connectionString: appUrl.toString() });
  await conn.connect();
  try {
    await conn.query('BEGIN');
    await conn.query("SELECT set_config('app.tenant_id', $1, true)", [id.open]);
    await assert.rejects(
      conn.query(
        "INSERT INTO tenant (slug, name, kind, creator_phone) VALUES ('creator-handmade1', 'X', 'creator', '+919811199999')",
      ),
      /row-level security/,
    );
    await conn.query('ROLLBACK');
  } finally {
    await conn.end();
  }
});

test('a creator profile cannot be written in a school', async () => {
  await assert.rejects(
    db.withTenant(id.school, (c) =>
      c.query(
        `INSERT INTO creator_profile (tenant_id, branch_id, user_id, display_name, legal_name, state_code)
         VALUES ($1, $2, $3, 'X', 'X', '29')`,
        [id.school, id.branch, id.head],
      ),
    ),
    /tenant of kind creator/,
  );
});

test('the creator routes need a token, and sign-up needs every field', async () => {
  assert.equal((await call('GET', 'creator/me')).status, 401);
  const r = await call('POST', 'creator/signup', { body: { phone: freshPhone(), code: '123456' } });
  assert.equal(r.status, 400);
});

// ------------------------------------------- marketplace sign-in (S4-PUB-05)

/** A sign-in code, asked for in the open learning tenant as the marketplace asks for it. */
async function signInCode(phone) {
  const r = await call('POST', 'auth/otp/request', { body: { tenantSlug: 'open-learning', phone } });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  return LoggingOtpSender.lastCodeFor(phone);
}

async function openSignUp(phone) {
  await call('POST', 'open/signup/otp', { body: { phone } });
  const r = await call('POST', 'open/signup', {
    body: { phone, code: LoggingOtpSender.lastCodeFor(phone), fullName: 'Meera Krishnan', adultConfirmed: true },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}

test('a returning creator signs in on the marketplace with an open-learning code, and lands in their creator tenant', async () => {
  const creator = await signUp();
  const code = await signInCode(creator.phone);
  const r = await call('POST', 'creator/signin', { body: { phone: creator.phone, code } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.account, 'creator');
  assert.equal(r.body.tenantId, creator.tenantId);
  assert.equal(r.body.tenantSlug, creator.tenantSlug);
  const me = await call('GET', 'creator/me', { bearer: r.body.accessToken });
  assert.equal(me.status, 200);
  assert.equal(me.body.tenantId, creator.tenantId);

  // Even when it asked for the learner account: it has none, so the creator one.
  const again = await call('POST', 'creator/signin', {
    body: { phone: creator.phone, code: await signInCode(creator.phone), prefer: 'learner' },
  });
  assert.equal(again.status, 200);
  assert.equal(again.body.account, 'creator');

  // Audited: the spent code in the open tenant, the session in the creator's.
  assert.equal(
    await count(
      "SELECT count(*) FROM audit_event WHERE tenant_id = $1 AND action = 'auth.otp_spent' AND summary LIKE $2",
      [id.open, `%${creator.phone}%creator sign-in%`],
    ),
    2,
  );
  assert.equal(
    await count("SELECT count(*) FROM audit_event WHERE tenant_id = $1 AND action = 'auth.signed_in'", [creator.tenantId]),
    3,
  );
});

test('a phone with both accounts gets the one it prefers; a learner alone gets the learner account', async () => {
  const phone = freshPhone();
  await openSignUp(phone);
  const learnerOnly = await call('POST', 'creator/signin', { body: { phone, code: await signInCode(phone) } });
  assert.equal(learnerOnly.status, 200, JSON.stringify(learnerOnly.body));
  assert.equal(learnerOnly.body.account, 'learner');
  assert.equal(learnerOnly.body.tenantId, id.open);
  assert.equal((await call('GET', 'creator/me', { bearer: learnerOnly.body.accessToken })).status, 403);

  // A number gets three codes a quarter hour, so each "both accounts" case has its own phone.
  const both = async () => {
    const p = freshPhone();
    await openSignUp(p);
    return { phone: p, creator: await signUp(p) };
  };
  const a = await both();
  const asCreator = await call('POST', 'creator/signin', { body: { phone: a.phone, code: await signInCode(a.phone), prefer: 'creator' } });
  assert.equal(asCreator.body.account, 'creator');
  assert.equal(asCreator.body.tenantId, a.creator.tenantId);
  const b = await both();
  const asLearner = await call('POST', 'creator/signin', { body: { phone: b.phone, code: await signInCode(b.phone), prefer: 'learner' } });
  assert.equal(asLearner.body.account, 'learner');
  assert.equal(asLearner.body.tenantId, id.open);
  assert.equal((await call('GET', 'open/family', { bearer: asLearner.body.accessToken })).status, 200);
});

test('marketplace sign-in refuses a wrong code, a replayed code and a phone with no account alike', async () => {
  const creator = await signUp();
  const code = await signInCode(creator.phone);
  const wrong = code === '000000' ? '111111' : '000000';
  assert.equal((await call('POST', 'creator/signin', { body: { phone: creator.phone, code: wrong } })).status, 401);
  assert.equal((await call('POST', 'creator/signin', { body: { phone: creator.phone, code } })).status, 200);
  // The same code again: spent.
  assert.equal((await call('POST', 'creator/signin', { body: { phone: creator.phone, code } })).status, 401);

  // A right code for a phone that holds nothing: the same 401, and nothing is opened.
  const stranger = freshPhone();
  const r = await call('POST', 'creator/signin', { body: { phone: stranger, code: await signInCode(stranger) } });
  assert.equal(r.status, 401);
  assert.equal(await count('SELECT count(*) FROM tenant WHERE creator_phone = $1', [stranger]), 0);
  assert.equal(await count('SELECT count(*) FROM app_user WHERE phone = $1', [stranger]), 0);
  assert.equal(
    await count("SELECT count(*) FROM audit_event WHERE tenant_id = $1 AND action = 'auth.otp_failed' AND summary LIKE $2", [
      id.open,
      `%${stranger}%no marketplace account%`,
    ]),
    1,
  );

  // A school teacher's phone never signs in to the school this way.
  const school = await call('POST', 'creator/signin', { body: { phone: SCHOOL_PHONE, code: await signInCode(SCHOOL_PHONE) } });
  if (school.status === 200) assert.notEqual(school.body.tenantId, id.school);

  // Malformed.
  assert.equal((await call('POST', 'creator/signin', { body: { phone: stranger, code: '12' } })).status, 400);
  assert.equal((await call('POST', 'creator/signin', { body: { phone: stranger, code: '123456', prefer: 'school' } })).status, 400);
});

test('the sign-in lookup answers only after a code is spent, and only from the open tenant', async () => {
  const creator = await signUp();
  await assert.rejects(
    db.withTenant(id.open, (c) => c.query('SELECT app_creator_tenant_for_spent_code($1)', [creator.phone])),
    /No one-time code/,
  );
  await assert.rejects(
    db.withTenant(id.school, (c) => c.query('SELECT app_creator_tenant_for_spent_code($1)', [creator.phone])),
    /only from the open learning tenant/,
  );
  await assert.rejects(
    db.withTenant(creator.tenantId, (c) => c.query('SELECT app_creator_tenant_for_spent_code($1)', [creator.phone])),
    /only from the open learning tenant/,
  );
});
