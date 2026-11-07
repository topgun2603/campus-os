import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Support opening a school.
 *
 * This is the only path in the system that crosses schools, so almost
 * every test here is a refusal. A school user cannot reach it. An
 * operator without the role cannot reach it. An operator inside one
 * school cannot open another from within it. A session that has been
 * ended stops working on the next request rather than when its token
 * expires. And everything done inside a school is in that school's own
 * audit trail, attributed to the operator.
 *
 * The one permissive test - an operator can read a school's data they
 * have no role for - is the feature, and it is deliberately last, so
 * that the refusals are read first.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_plat_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';

let owner;
let app;
let base;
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

  await build();

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();

  token.operator = await signIn('platform', 'ops@campusos.example');
  token.salesperson = await signIn('platform', 'sales@campusos.example');
  token.principal = await signIn('greenwood', 'head@greenwood.example');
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

const call = async (method, path, bearer, payload) => {
  const response = await fetch(`${base}/v1/${path}`, {
    method,
    headers: {
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const get = (p, b) => call('GET', p, b);
const post = (p, b, payload) => call('POST', p, b, payload);

async function build() {
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });

  const tenant = async (slug, name, kind) => {
    const { rows } = await owner.query(
      'INSERT INTO tenant (slug, name, kind) VALUES ($1, $2, $3) RETURNING id',
      [slug, name, kind],
    );
    return rows[0].id;
  };
  id.platform = await tenant('platform', 'Campus OS', 'platform');
  id.greenwood = await tenant('greenwood', 'Greenwood Public', 'school');
  id.riverdale = await tenant('riverdale', 'Riverdale High', 'school');

  const person = async (tenantId, name, email, roleKey, modules = []) => {
    const u = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, name, email],
    );
    await auth.setPassword(tenantId, u.rows[0].id, PASSWORD);

    const r = await owner.query(
      'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id',
      [tenantId, roleKey],
    );
    for (const [module, level] of modules) {
      await owner.query(
        `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
         VALUES ($1, $2, $3, $4, NULL)`,
        [tenantId, r.rows[0].id, module, level],
      );
    }
    await owner.query(
      'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope) VALUES ($1, $2, $3, NULL, NULL)',
      [tenantId, u.rows[0].id, r.rows[0].id],
    );
    return u.rows[0].id;
  };

  id.operator = await person(id.platform, 'Gowtham', 'ops@campusos.example', 'platform_operator');
  // On the platform, and not an operator. A billing person has an
  // account here and no business inside a school.
  await person(id.platform, 'Asha', 'sales@campusos.example', 'billing');

  const branch = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [id.greenwood],
  );
  id.branch = branch.rows[0].id;

  /*
   * Modules the product actually has.
   *
   * This granted `governance_audit` when it was written, which is not
   * one of the ten in the matrix - so the test proved the guard worked
   * and hid the fact that no real school could reach the endpoint. A
   * test that authors its own permission row has to author a real one.
   */
  await person(id.greenwood, 'A Head', 'head@greenwood.example', 'principal', [
    ['roles_audit', 'R'],
    ['student_records', 'R'],
  ]);

  await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, status)
     VALUES ($1, $2, 'ADM-1', 'Aarav Sharma', 'enrolled')`,
    [id.greenwood, id.branch],
  );
}

// ---------------------------------------------------------- the refusals

test('a school cannot reach the platform endpoints at all', async () => {
  // The most important refusal: these are not a school's endpoints.
  assert.equal((await get('platform/schools', token.principal)).status, 403);
  assert.equal(
    (await post(`platform/schools/${id.riverdale}/open`, token.principal, {
      reason: 'I would like to look at another school.',
    })).status,
    403,
  );
});

test('being on the platform is not enough; the role is required', async () => {
  // A salesperson has an account here. That is not permission to read
  // a child's record.
  assert.equal((await get('platform/schools', token.salesperson)).status, 403);
});

test('no token reaches none of it', async () => {
  assert.equal((await get('platform/schools', null)).status, 401);
});

test('an operator sees the schools and nothing inside them', async () => {
  const { status, body } = await get('platform/schools', token.operator);
  assert.equal(status, 200);
  assert.deepEqual(
    body.map((s) => s.slug).sort(),
    ['greenwood', 'riverdale'],
  );
  // The platform is not a school and is not offered as one.
  assert.ok(!body.some((s) => s.slug === 'platform'));
  assert.deepEqual(Object.keys(body[0]).sort(), ['createdAt', 'id', 'name', 'open', 'slug']);
  assert.equal(body[0].open, false);
});

test('a reason is required, and a word is not a reason', async () => {
  const { status } = await post(`platform/schools/${id.greenwood}/open`, token.operator, {
    reason: 'fix',
  });
  assert.equal(status, 400);
});

// ------------------------------------------------------- opening a school

test('opening a school writes a grant the school can read', async () => {
  const { status, body } = await post(`platform/schools/${id.greenwood}/open`, token.operator, {
    reason: 'Fee structure showing the wrong total, ticket 412.',
    minutes: 30,
  });

  assert.equal(status, 201);
  assert.ok(body.accessToken);
  assert.equal(body.schoolName, 'Greenwood Public');
  token.support = body.accessToken;
  id.grant = body.id;

  // The school's own view of it, read by the school's own principal.
  const seen = await get('support-sessions', token.principal);
  assert.equal(seen.status, 200);
  assert.equal(seen.body.length, 1);
  assert.match(seen.body[0].reason, /ticket 412/);
  assert.match(seen.body[0].operator, /Gowtham/);
  assert.equal(seen.body[0].live, true);
});

test('the school’s audit trail says the door was opened, and by whom', async () => {
  const { rows } = await owner.query(
    `SELECT action, actor_label, impersonated_by_label, reason FROM audit_event
      WHERE tenant_id = $1 AND action = 'support.session_opened'`,
    [id.greenwood],
  );
  assert.equal(rows.length, 1);
  assert.match(rows[0].impersonated_by_label, /Gowtham/);
  assert.match(rows[0].reason, /ticket 412/);
});

test('asking again while a session is live does not start a second one', async () => {
  /*
   * The console asks again whenever its token expires. A school should
   * see one session with one reason, not one row every quarter hour.
   */
  const again = await post(`platform/schools/${id.greenwood}/open`, token.operator, {
    reason: 'A different reason that should not be recorded.',
  });
  assert.equal(again.status, 201);
  assert.equal(again.body.id, id.grant, 'the same grant');

  const { rows } = await owner.query(
    'SELECT count(*)::int AS n FROM impersonation_grant WHERE tenant_id = $1',
    [id.greenwood],
  );
  assert.equal(rows[0].n, 1);
});

test('the open school is marked open in the operator’s list', async () => {
  const { body } = await get('platform/schools', token.operator);
  assert.equal(body.find((s) => s.slug === 'greenwood').open, true);
  assert.equal(body.find((s) => s.slug === 'riverdale').open, false);
});

// ------------------------------------------------- what the session can do

test('an operator inside one school cannot open another from within it', async () => {
  /*
   * Otherwise one reason on one ticket becomes a tour of the
   * deployment, with each school's trail pointing at the wrong place.
   */
  const { status } = await post(`platform/schools/${id.riverdale}/open`, token.support, {
    reason: 'While I am in here, let me look at Riverdale.',
  });
  assert.equal(status, 403);
});

test('a support session cannot see the school it did not open', async () => {
  // The token names one school and row level security does the rest.
  const { body } = await get('students', token.support);
  assert.ok(Array.isArray(body.items));
  assert.equal(body.items.length, 1, 'Greenwood’s one student, and nobody else’s');
});

test('what support does is in the school’s trail, marked as support', async () => {
  const { rows } = await owner.query(
    `SELECT count(*)::int AS n FROM audit_event
      WHERE tenant_id = $1 AND impersonated_by IS NOT NULL`,
    [id.greenwood],
  );
  // "What has support done in our data" is one WHERE clause away,
  // which is the whole reason those columns exist.
  assert.ok(rows[0].n >= 1);
});

// --------------------------------------------------------- ending it

test('a closed session stops working on the very next request', async () => {
  /*
   * The reason the grant is a row and not a claim inside the token.
   * The token below is still perfectly valid and still unexpired; it
   * is refused because the grant it names has ended.
   */
  const before = await get('students', token.support);
  assert.equal(before.status, 200);

  const closed = await post(`platform/schools/${id.greenwood}/close`, token.operator, {
    note: 'Fixed; invoice regenerated.',
  });
  assert.equal(closed.status, 204);

  const after = await get('students', token.support);
  assert.equal(after.status, 401);
});

test('the school sees that it ended, and why', async () => {
  const { body } = await get('support-sessions', token.principal);
  assert.equal(body[0].live, false);
  assert.match(body[0].endedReason, /invoice regenerated/);
});

test('and the operator can open it again, which is a new session', async () => {
  const { body } = await post(`platform/schools/${id.greenwood}/open`, token.operator, {
    reason: 'Parent says the receipt is still wrong, ticket 412 reopened.',
  });
  assert.notEqual(body.id, id.grant, 'a new grant, because the last one ended');

  const seen = await get('support-sessions', token.principal);
  assert.equal(seen.body.length, 2, 'both sessions, oldest kept');
});

// ------------------------------------------------------------ the feature

test('an operator may act in a school they hold no role in', async () => {
  /*
   * Last, deliberately, because it is the permissive half and it is
   * only defensible after everything above. The operator has no
   * role_grant in Greenwood at all - they are not a member of it - and
   * inside a live session they can do the job support is for.
   */
  const fresh = await post(`platform/schools/${id.greenwood}/open`, token.operator, {
    reason: 'Ticket 412, third look.',
  });

  const students = await get('students', fresh.body.accessToken);
  assert.equal(students.status, 200);
  assert.equal(students.body.items[0].fullName, 'Aarav Sharma');

  // And the principal, who does hold a role, sees the same school -
  // this is the same API, not a second one.
  const theirs = await get('students', token.principal);
  assert.equal(theirs.body.items[0].fullName, 'Aarav Sharma');
});
