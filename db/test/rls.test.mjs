import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * Row level security, tested through the connection the application actually
 * uses - ai_school_app, which owns nothing and is not a superuser.
 *
 * Testing this as `postgres` would prove nothing: superusers bypass row level
 * security unconditionally, so every assertion here would pass against a
 * database with no policies at all. That is the trap this file exists to avoid,
 * and it is why one test explicitly asserts the test connection is neither
 * superuser nor table owner.
 */
const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const dbName = `ai_school_rls_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

/** Owner connection: creates fixtures, bypasses policies. */
let owner;
/** What the API uses. Everything under test goes through this. */
let app;

const tenantA = { id: null };
const tenantB = { id: null };

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const ownerUrl = new URL(ADMIN);
  ownerUrl.pathname = `/${dbName}`;
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  const appUrl = new URL(ownerUrl.toString());
  appUrl.username = 'ai_school_app';
  appUrl.password = 'ai_school_dev';
  app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();

  // Fixtures are created by the owner, which is a superuser here and therefore
  // not subject to the policies under test.
  for (const [t, slug] of [
    [tenantA, 'alpha-school'],
    [tenantB, 'beta-school'],
  ]) {
    const { rows } = await owner.query(
      'INSERT INTO tenant (slug, name) VALUES ($1, $2) RETURNING id',
      [slug, slug],
    );
    t.id = rows[0].id;
    await owner.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3)', [
      t.id,
      'MAIN',
      'Main campus',
    ]);
    await owner.query('INSERT INTO app_user (tenant_id, full_name, email) VALUES ($1, $2, $3)', [
      t.id,
      'Someone',
      `someone@${slug}.example`,
    ]);
    await owner.query('INSERT INTO role (tenant_id, key, name) VALUES ($1, $2, $3)', [
      t.id,
      'principal',
      'Principal',
    ]);
  }
});

test.after(async () => {
  await app?.end();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

/**
 * Runs a callback inside a transaction scoped to one tenant, exactly the way
 * the API does it: set_config(..., true) is SET LOCAL, so the value dies with
 * the transaction and cannot outlive it on a pooled connection.
 */
async function asTenant(tenantId, fn) {
  await app.query('BEGIN');
  try {
    await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
    return await fn();
  } finally {
    await app.query('ROLLBACK');
  }
}

const count = async (sql, params = []) => {
  const { rows } = await app.query(sql, params);
  return rows.length;
};

// ------------------------------------------------------------- the guarantee

test('the test connection is neither superuser nor owner', async () => {
  // If this ever stops holding, every other test in this file becomes a test of
  // nothing: superusers and table owners are exempt from row level security.
  const { rows } = await app.query(
    'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user',
  );
  assert.equal(rows[0].rolsuper, false);
  assert.equal(rows[0].rolbypassrls, false);

  const owners = await app.query(
    `SELECT DISTINCT tableowner FROM pg_tables
      WHERE schemaname = 'public' AND tablename IN ('tenant','branch','app_user','role','role_grant')`,
  );
  for (const row of owners.rows) assert.notEqual(row.tableowner, 'ai_school_app');
});

test('with no tenant set, every table returns zero rows', async () => {
  // The requirement, stated exactly: a missing tenant filter must yield zero
  // rows, not a leak. This is the case that happens by accident - a background
  // job, a forgotten middleware, a connection borrowed outside a request.
  for (const table of ['tenant', 'branch', 'app_user', 'role', 'role_grant']) {
    assert.equal(await count(`SELECT * FROM ${table}`), 0, `${table} leaked without a tenant`);
  }
});

test('an empty tenant setting is treated as absent, not as a wildcard', async () => {
  await app.query('BEGIN');
  await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', '']);
  assert.equal(await count('SELECT * FROM branch'), 0);
  await app.query('ROLLBACK');
});

test('a tenant sees its own rows and only its own', async () => {
  await asTenant(tenantA.id, async () => {
    const { rows } = await app.query('SELECT tenant_id FROM branch');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].tenant_id, tenantA.id);

    assert.equal(await count('SELECT * FROM app_user'), 1);
    assert.equal(await count('SELECT * FROM role'), 1);

    // Even asked for by primary key, another tenant's row does not exist.
    assert.equal(
      await count('SELECT * FROM branch WHERE tenant_id = $1', [tenantB.id]),
      0,
      'naming another tenant explicitly must not reveal their rows',
    );
  });

  await asTenant(tenantB.id, async () => {
    const { rows } = await app.query('SELECT tenant_id FROM branch');
    assert.equal(rows[0].tenant_id, tenantB.id);
  });
});

test('a tenant sees itself in the tenant table, and no other school', async () => {
  await asTenant(tenantA.id, async () => {
    const { rows } = await app.query('SELECT id FROM tenant');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, tenantA.id);
  });
});

// ------------------------------------------------------------------- writing

test("a row cannot be written stamped with another tenant's id", async () => {
  await asTenant(tenantA.id, async () => {
    // Without WITH CHECK this would succeed: the row would be invisible to its
    // author and visible to the other school. A filter on reads is not enough.
    await assert.rejects(
      () =>
        app.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3)', [
          tenantB.id,
          'SNEAK',
          'Planted',
        ]),
      /row-level security/i,
    );
  });
});

test('a row cannot be moved to another tenant by update', async () => {
  await asTenant(tenantA.id, async () => {
    await assert.rejects(
      () => app.query('UPDATE branch SET tenant_id = $1', [tenantB.id]),
      /row-level security/i,
    );
  });
});

test("another tenant's rows cannot be updated or deleted", async () => {
  await asTenant(tenantA.id, async () => {
    // No error - the rows simply are not there to affect. Silence is the
    // correct behaviour, and the reason the assertion is on rowCount.
    const updated = await app.query("UPDATE branch SET name = 'Renamed' WHERE tenant_id = $1", [
      tenantB.id,
    ]);
    assert.equal(updated.rowCount, 0);

    const deleted = await app.query('DELETE FROM branch WHERE tenant_id = $1', [tenantB.id]);
    assert.equal(deleted.rowCount, 0);
  });

  // And B's data is untouched, checked with a connection that can see it.
  const { rows } = await owner.query('SELECT name FROM branch WHERE tenant_id = $1', [tenantB.id]);
  assert.equal(rows[0].name, 'Main campus');
});

test('a tenant can write its own rows', async () => {
  await asTenant(tenantA.id, async () => {
    await app.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3)', [
      tenantA.id,
      'NORTH',
      'North campus',
    ]);
    assert.equal(await count('SELECT * FROM branch'), 2);
  });
});

// ------------------------------------------------------------------- leakage

test('the tenant setting does not survive its transaction', async () => {
  await asTenant(tenantA.id, async () => {
    assert.equal(await count('SELECT * FROM branch'), 1);
  });

  // Same physical connection, no transaction. In a pool this is the next
  // request. set_config(..., true) is why it starts with no tenant instead of
  // inheriting the last one's.
  const { rows } = await app.query("SELECT current_setting('app.tenant_id', true) AS t");
  assert.equal(rows[0].t ?? '', '');
  assert.equal(await count('SELECT * FROM branch'), 0);
});

test('a rolled back transaction does not leak its tenant either', async () => {
  await app.query('BEGIN');
  await app.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantB.id]);
  assert.equal(await count('SELECT * FROM branch'), 1);
  await app.query('ROLLBACK');

  assert.equal(await count('SELECT * FROM branch'), 0);
});

// ------------------------------------------------------------ future tables

test('every application table has row level security enabled and forced', async () => {
  // This is the test that protects the tables nobody has written yet. Adding a
  // table in S1-DAT-02 or later without policies fails here rather than in
  // production, which is the only place the omission would otherwise show.
  const { rows } = await owner.query(`
    SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
           (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       -- 'r' ordinary tables and 'p' partitioned ones. Partitions themselves
       -- are excluded: policies live on the parent, which is the only relation
       -- the application is granted anything on.
       AND c.relkind IN ('r', 'p')
       AND NOT c.relispartition
       AND c.relname <> 'schema_migration'
     ORDER BY c.relname
  `);

  assert.ok(rows.length >= 5, 'expected the core tables to be present');
  for (const row of rows) {
    assert.ok(row.relrowsecurity, `${row.relname} does not have row level security enabled`);
    assert.ok(row.relforcerowsecurity, `${row.relname} does not force row level security`);
    assert.ok(Number(row.policies) > 0, `${row.relname} has RLS enabled but no policy`);
  }
});
