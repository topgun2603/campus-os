import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@ai-school/migrate';

/**
 * What this file tests is what the database REFUSES.
 *
 * The schema's job is to make certain rows impossible to write - a grant that
 * crosses tenants, a duplicate role, an email that is unique only when someone
 * remembers to lowercase it. Asserting that a valid insert succeeds proves
 * almost nothing; asserting that an invalid one is rejected is the whole point.
 *
 * One throwaway database for the suite, migrated once. Each test uses its own
 * tenants, so nothing depends on the order they run in.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_schema_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

/** @type {pg.Client} */
let db;

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const url = new URL(ADMIN);
  url.pathname = `/${dbName}`;

  // The migration runner is the only supported way to build this schema, so the
  // tests use it too. A hand-loaded .sql file would prove the SQL parses, not
  // that the schema someone actually gets is the one asserted here.
  await migrate({ databaseUrl: url.toString(), dir: MIGRATIONS });

  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
});

test.after(async () => {
  await db?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

let n = 0;
async function makeTenant() {
  n += 1;
  const { rows } = await db.query(
    'INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id',
    [`school-${n}-${Date.now().toString(36)}`, `School ${n}`],
  );
  return rows[0].id;
}

const makeUser = async (tenantId, email) => {
  const { rows } = await db.query(
    'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3) RETURNING id',
    [tenantId, 'Test Person', email],
  );
  return rows[0].id;
};

const makeRole = async (tenantId, key) => {
  const { rows } = await db.query(
    'INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $3) RETURNING id',
    [tenantId, key, key],
  );
  return rows[0].id;
};

const makeBranch = async (tenantId, code) => {
  const { rows } = await db.query(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id',
    [tenantId, code, code],
  );
  return rows[0].id;
};

/** Asserts the statement fails, and that it fails for the named constraint. */
async function rejects(sql, params, constraint) {
  await assert.rejects(
    () => db.query(sql, params),
    (e) => {
      assert.equal(
        e.constraint,
        constraint,
        `expected constraint ${constraint}, got ${e.constraint} (${e.message})`,
      );
      return true;
    },
  );
}

// --------------------------------------------------------------- cross-tenant

test('a role cannot be granted to a user from another school', async () => {
  const a = await makeTenant();
  const b = await makeTenant();

  const userOfB = await makeUser(b, 'someone@b.example');
  const roleOfA = await makeRole(a, 'class_teacher');

  // This is the single most damaging row that could exist in this system, and
  // it is rejected by a foreign key rather than by anything anyone remembered
  // to write. Row level security is not involved.
  await rejects(
    'INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)',
    [a, userOfB, roleOfA],
    'role_grant_user_same_tenant',
  );
});

test("a grant cannot point at another school's role", async () => {
  const a = await makeTenant();
  const b = await makeTenant();

  const userOfA = await makeUser(a, 'someone@a.example');
  const roleOfB = await makeRole(b, 'principal');

  await rejects(
    'INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)',
    [a, userOfA, roleOfB],
    'role_grant_role_same_tenant',
  );
});

test("a grant cannot be scoped to another school's branch", async () => {
  const a = await makeTenant();
  const b = await makeTenant();

  const userOfA = await makeUser(a, 'head@a.example');
  const roleOfA = await makeRole(a, 'head');
  const branchOfB = await makeBranch(b, 'MAIN');

  await rejects(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4)',
    [a, userOfA, roleOfA, branchOfB],
    'role_grant_branch_same_tenant',
  );
});

// -------------------------------------------------------------------- grants

test('the same role cannot be granted twice for all branches', async () => {
  const t = await makeTenant();
  const user = await makeUser(t, 'trustee@x.example');
  const role = await makeRole(t, 'trustee');

  await db.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    t,
    user,
    role,
  ]);

  // Both rows have branch_id NULL. Under normal SQL semantics two NULLs are
  // distinct and this second insert would succeed, leaving a duplicate grant
  // nobody can see. NULLS NOT DISTINCT is what stops it.
  await rejects(
    'INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)',
    [t, user, role],
    'role_grant_unique',
  );
});

test('the same role may be granted once per branch', async () => {
  const t = await makeTenant();
  const user = await makeUser(t, 'teacher@x.example');
  const role = await makeRole(t, 'class_teacher');
  const north = await makeBranch(t, 'NORTH');
  const south = await makeBranch(t, 'SOUTH');

  await db.query(
    'INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id) VALUES ($1, $2, $3, $4), ($1, $2, $3, $5)',
    [t, user, role, north, south],
  );

  const { rows } = await db.query(
    'SELECT count(*)::int AS c FROM role_grant WHERE tenant_id = $1 AND user_id = $2',
    [t, user],
  );
  assert.equal(rows[0].c, 2);
});

test('a grant that expires before it starts is refused', async () => {
  const t = await makeTenant();
  const user = await makeUser(t, 'sub@x.example');
  const role = await makeRole(t, 'substitute');

  await rejects(
    `INSERT INTO role_grant (tenant_id, user_id, role_id, valid_from, valid_until)
     VALUES ($1, $2, $3, now(), now() - interval '1 day')`,
    [t, user, role],
    'role_grant_window_ordered',
  );
});

test('deleting a user removes their grants but keeps the role', async () => {
  const t = await makeTenant();
  const user = await makeUser(t, 'leaver@x.example');
  const role = await makeRole(t, 'librarian');
  await db.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    t,
    user,
    role,
  ]);

  await db.query('DELETE FROM app_user WHERE id = $1', [user]);

  const grants = await db.query('SELECT count(*)::int AS c FROM role_grant WHERE user_id = $1', [
    user,
  ]);
  assert.equal(grants.rows[0].c, 0, 'grants should cascade');

  const roles = await db.query('SELECT count(*)::int AS c FROM role WHERE id = $1', [role]);
  assert.equal(roles.rows[0].c, 1, 'the role itself must survive the person who held it');
});

test('a role still granted to someone cannot be deleted', async () => {
  const t = await makeTenant();
  const user = await makeUser(t, 'holder@x.example');
  const role = await makeRole(t, 'accountant');
  await db.query('INSERT INTO role_grant (tenant_id, user_id, role_id) VALUES ($1, $2, $3)', [
    t,
    user,
    role,
  ]);

  await rejects('DELETE FROM role WHERE id = $1', [role], 'role_grant_role_same_tenant');
});

// --------------------------------------------------------------------- users

test('an email is unique within a school and reusable across schools', async () => {
  const a = await makeTenant();
  const b = await makeTenant();

  await makeUser(a, 'shared@example.com');
  // The same person may genuinely work at two schools. That is two users.
  await makeUser(b, 'shared@example.com');

  await assert.rejects(() => makeUser(a, 'shared@example.com'));
});

test('an uppercase email is refused rather than silently stored', async () => {
  const t = await makeTenant();
  // Storing it as typed would make uniqueness depend on how someone capitalised
  // their own address.
  await rejects(
    'INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3)',
    [t, 'Shouty', 'Person@Example.com'],
    'app_user_email_normalised',
  );
});

test('a user with neither email nor phone is refused', async () => {
  const t = await makeTenant();
  await rejects(
    'INSERT INTO app_user (tenant_id, full_name) VALUES ($1, $2)',
    [t, 'Nobody'],
    'app_user_has_an_identity',
  );
});

test('a phone number must be E.164', async () => {
  const t = await makeTenant();
  // Indian mobiles arrive as "98765 43210", "098765-43210", "+91 98765 43210".
  await rejects(
    'INSERT INTO app_user (tenant_id, full_name, phone) VALUES ($1, $2, $3)',
    [t, 'Parent', '98765 43210'],
    'app_user_phone_shape',
  );

  const { rows } = await db.query(
    'INSERT INTO app_user (tenant_id, full_name, phone) VALUES ($1, $2, $3) RETURNING phone',
    [t, 'Parent', '+919876543210'],
  );
  assert.equal(rows[0].phone, '+919876543210');
});

// ------------------------------------------------------------ tenant & branch

test('a branch code is unique within a school and reusable across schools', async () => {
  const a = await makeTenant();
  const b = await makeTenant();

  await makeBranch(a, 'MAIN');
  await makeBranch(b, 'MAIN');

  await rejects(
    'INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3)',
    [a, 'MAIN', 'Main again'],
    'branch_code_unique_per_tenant',
  );
});

test('a tenant slug has to be usable as a subdomain', async () => {
  await rejects(
    'INSERT INTO tenant (slug, name) VALUES ($1, $2)',
    ['Not A Slug', 'Bad'],
    'tenant_slug_shape',
  );
});

test('a tenant with branches cannot be deleted out from under them', async () => {
  const t = await makeTenant();
  await makeBranch(t, 'MAIN');
  // RESTRICT rather than CASCADE: deleting a school is an operational decision
  // with consequences, not something a stray DELETE should accomplish.
  await assert.rejects(() => db.query('DELETE FROM tenant WHERE id = $1', [t]));
});

// ------------------------------------------------------------------ mechanics

test('primary keys are version 7 UUIDs with the right variant', async () => {
  const { rows } = await db.query('SELECT uuid_generate_v7()::text AS id FROM generate_series(1, 50)');

  for (const { id } of rows) {
    // Character 15 is the version nibble; 20 is the variant, which must be one
    // of 8, 9, a or b. Getting the version right while corrupting the variant
    // is the classic way a hand-rolled generator produces ids that some parsers
    // accept and others reject.
    assert.equal(id[14], '7', `${id} is not version 7`);
    assert.match(id[19], /[89ab]/, `${id} has the wrong variant`);
  }
});

test('ids generated in the same millisecond still sort in creation order', async () => {
  // 200 ids from one statement, so most share a millisecond. With random bits
  // after the version nibble these would be ordered only to the millisecond,
  // and this assertion would fail - which is the whole reason the generator
  // encodes sub-millisecond precision there instead.
  const { rows } = await db.query(
    'SELECT uuid_generate_v7()::text AS id FROM generate_series(1, 200)',
  );
  const ids = rows.map((r) => r.id);

  const distinctMs = new Set(ids.map((id) => id.slice(0, 13))).size;
  assert.ok(distinctMs < ids.length, 'expected some ids to share a millisecond');

  assert.deepEqual([...ids].sort(), ids, 'v7 ids must sort in the order they were created');
});

test('updated_at moves on update and created_at does not', async () => {
  const t = await makeTenant();
  const before = await db.query(
    'SELECT created_at, updated_at FROM tenant WHERE id = $1',
    [t],
  );

  await db.query("UPDATE tenant SET name = 'Renamed' WHERE id = $1", [t]);

  const after = await db.query('SELECT created_at, updated_at FROM tenant WHERE id = $1', [t]);
  assert.deepEqual(after.rows[0].created_at, before.rows[0].created_at);
  assert.ok(
    after.rows[0].updated_at > before.rows[0].updated_at,
    'the trigger should have moved updated_at',
  );
});

test('the application role has DML on every table and owns none of them', async () => {
  const tables = ['tenant', 'branch', 'app_user', 'role', 'role_grant'];

  for (const table of tables) {
    for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
      const { rows } = await db.query(
        'SELECT has_table_privilege($1, $2, $3) AS ok',
        ['ai_school_app', table, priv],
      );
      assert.ok(rows[0].ok, `ai_school_app should have ${priv} on ${table}`);
    }

    // Ownership is what matters for S1-DAT-03: Postgres exempts a table's owner
    // from row level security, so an owning application role would make every
    // policy we are about to write decorative.
    const { rows } = await db.query(
      'SELECT tableowner FROM pg_tables WHERE tablename = $1 AND schemaname = current_schema()',
      [table],
    );
    assert.notEqual(rows[0].tableowner, 'ai_school_app', `ai_school_app must not own ${table}`);
  }
});

// ------------------------------------------------- what the school is paying for

test('money is stored in paise, as an integer, and never negative', async () => {
  const t = await makeTenant();
  await db.query('UPDATE tenant SET mrr_paise = 1250000 WHERE id = $1', [t]);

  const { rows } = await db.query('SELECT mrr_paise FROM tenant WHERE id = $1', [t]);
  // ₹12,500.00 exactly. A float would already have lost this by the time it was
  // summed across forty branches.
  assert.equal(rows[0].mrr_paise, '1250000');

  await rejects(
    'UPDATE tenant SET mrr_paise = -1 WHERE id = $1',
    [t],
    'tenant_mrr_not_negative',
  );
});

test('a plan outside the known set is refused', async () => {
  const t = await makeTenant();
  await rejects("UPDATE tenant SET plan = 'enterprise' WHERE id = $1", [t], 'tenant_plan_known');
});

test('a new school starts with every module rather than none', async () => {
  const t = await makeTenant();
  const { rows } = await db.query('SELECT modules_enabled, plan FROM tenant WHERE id = $1', [t]);
  // NULL means all. Defaulting to an empty list would make every school look
  // broken on its first day.
  assert.equal(rows[0].modules_enabled, null);
  assert.equal(rows[0].plan, 'trial');
});

test('the module gate answers for a list, for NULL, and for a school that does not exist', async () => {
  const t = await makeTenant();
  const has = async (tenantId, module) => {
    const { rows } = await db.query('SELECT app_tenant_has_module($1, $2) AS ok', [
      tenantId,
      module,
    ]);
    return rows[0].ok;
  };

  assert.equal(await has(t, 'transport'), true, 'NULL means every module');

  await db.query('UPDATE tenant SET modules_enabled = $2::jsonb WHERE id = $1', [
    t,
    JSON.stringify(['student_records', 'attendance']),
  ]);
  assert.equal(await has(t, 'attendance'), true);
  assert.equal(await has(t, 'transport'), false);

  // Fails closed rather than returning NULL, which a caller would have to
  // remember to treat as false.
  assert.equal(await has(randomUUID(), 'attendance'), false);
});

test('modules_enabled must be a list, not an object', async () => {
  const t = await makeTenant();
  await rejects(
    `UPDATE tenant SET modules_enabled = '{"transport": true}'::jsonb WHERE id = $1`,
    [t],
    'tenant_modules_enabled_shape',
  );
});

test('a health score outside 0-100 is refused', async () => {
  const t = await makeTenant();
  await rejects('UPDATE tenant SET health_score = 120 WHERE id = $1', [t], 'tenant_health_score_range');
});

// ------------------------------------------------------ what a campus decides

test('a branch carries its own board and grading scale', async () => {
  const t = await makeTenant();
  const b = await makeBranch(t, 'MAIN');
  await db.query(
    `UPDATE branch SET board = 'CBSE', grading_scale = $2::jsonb, address = 'Anna Nagar, Chennai'
      WHERE id = $1`,
    [b, JSON.stringify({ kind: 'letter', bands: [{ grade: 'A1', from: 91 }] })],
  );

  const { rows } = await db.query('SELECT board, grading_scale FROM branch WHERE id = $1', [b]);
  // Per campus, not per school: a group can run a CBSE campus and an IB one,
  // and reporting that assumes a single scale across both is wrong.
  assert.equal(rows[0].board, 'CBSE');
  assert.equal(rows[0].grading_scale.kind, 'letter');
});

test('policy overrides record a deviation from a group push', async () => {
  const t = await makeTenant();
  const b = await makeBranch(t, 'NORTH');
  await db.query('UPDATE branch SET policy_overrides = $2::jsonb WHERE id = $1', [
    b,
    JSON.stringify({ late_fee_policy: { source: 'local', reason: 'Fee committee declined' } }),
  ]);

  const { rows } = await db.query('SELECT policy_overrides FROM branch WHERE id = $1', [b]);
  // The recording is the point: the next group push has to know what it must
  // not silently undo.
  assert.match(rows[0].policy_overrides.late_fee_policy.reason, /declined/);
});

test('a grading scale that is not an object is refused', async () => {
  const t = await makeTenant();
  const b = await makeBranch(t, 'SOUTH');
  await rejects(
    `UPDATE branch SET grading_scale = '["A1","A2"]'::jsonb WHERE id = $1`,
    [b],
    'branch_grading_scale_shape',
  );
});
