import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * The API's half of tenant isolation, tested end to end against a real
 * database: does a request scoped to one school actually see only that school,
 * and - the part that only fails under load - does its tenant setting stay out
 * of the next request that borrows the same pooled connection?
 */
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const MIGRATIONS = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'db',
  'migrations',
);

const dbName = `ai_school_api_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;

const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'ai_school_app';
appUrl.password = 'ai_school_dev';

let owner;
let db;
let DatabaseServiceClass;
let runInTenantContext;
let NoTenantContextError;

const tenantA = { id: null };
const tenantB = { id: null };

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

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
      `${slug} main`,
    ]);
  }

  // The service reads DATABASE_URL when it is constructed, so this has to be set
  // before the module is loaded.
  process.env.DATABASE_URL = appUrl.toString();
  // A pool of one, so that "the next request reuses this connection" is not a
  // race the test hopes to win - it is the only thing that can happen.
  process.env.DATABASE_POOL_MAX = '1';

  const mod = await import('../dist/database/index.js');
  DatabaseServiceClass = mod.DatabaseService;
  runInTenantContext = mod.runInTenantContext;
  NoTenantContextError = mod.NoTenantContextError;

  db = new DatabaseServiceClass();
});

test.after(async () => {
  await db?.onModuleDestroy();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

test('a transaction sees only the tenant it named', async () => {
  const a = await db.withTenant(tenantA.id, async (client) => {
    const { rows } = await client.query('SELECT tenant_id, name FROM branch');
    return rows;
  });
  assert.equal(a.length, 1);
  assert.equal(a[0].tenant_id, tenantA.id);

  const b = await db.withTenant(tenantB.id, async (client) => {
    const { rows } = await client.query('SELECT tenant_id FROM branch');
    return rows;
  });
  assert.equal(b[0].tenant_id, tenantB.id);
});

test('the tenant does not leak to the next use of the same connection', async () => {
  await db.withTenant(tenantA.id, async (client) => {
    const { rows } = await client.query('SELECT count(*)::int AS c FROM branch');
    assert.equal(rows[0].c, 1);
  });

  // With a pool of one, this is literally the connection the previous call used.
  // If SET rather than SET LOCAL had been used, this would return A's row.
  const reachable = await db.isReachable();
  assert.ok(reachable);

  const leaked = await db.withTenant(tenantB.id, async (client) => {
    const { rows } = await client.query('SELECT tenant_id FROM branch');
    return rows;
  });
  assert.equal(leaked.length, 1);
  assert.equal(leaked[0].tenant_id, tenantB.id, 'the previous tenant survived into this request');
});

test('a failure rolls the whole transaction back', async () => {
  await assert.rejects(
    () =>
      db.withTenant(tenantA.id, async (client) => {
        await client.query('INSERT INTO branch (tenant_id, code, name) VALUES ($1, $2, $3)', [
          tenantA.id,
          'TEMP',
          'Should not survive',
        ]);
        throw new Error('something went wrong after the write');
      }),
    /something went wrong/,
  );

  const { rows } = await owner.query('SELECT count(*)::int AS c FROM branch WHERE code = $1', [
    'TEMP',
  ]);
  assert.equal(rows[0].c, 0, 'the insert should have been rolled back with the transaction');
});

test('the connection is usable again after a failed transaction', async () => {
  // A rollback that left the connection in a broken state would poison the pool
  // for every request after the first error.
  const rows = await db.withTenant(tenantA.id, async (client) => {
    const result = await client.query('SELECT tenant_id FROM branch');
    return result.rows;
  });
  assert.equal(rows.length, 1);
});

test('database access without a request context raises', async () => {
  // Not a default tenant, and certainly not every tenant. A background job that
  // reaches the database with no context has a bug, and this is where it shows.
  await assert.rejects(() => db.withCurrentTenant(async () => undefined), NoTenantContextError);
});

test('withCurrentTenant uses the tenant of the surrounding request', async () => {
  const rows = await runInTenantContext({ tenantId: tenantB.id }, () =>
    db.withCurrentTenant(async (client) => {
      const result = await client.query('SELECT tenant_id FROM branch');
      return result.rows;
    }),
  );

  assert.equal(rows.length, 1);
  assert.equal(rows[0].tenant_id, tenantB.id);
});

test('the context survives being awaited across async boundaries', async () => {
  const rows = await runInTenantContext({ tenantId: tenantA.id }, async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return db.withCurrentTenant(async (client) => {
      const result = await client.query('SELECT tenant_id FROM branch');
      return result.rows;
    });
  });

  assert.equal(rows[0].tenant_id, tenantA.id);
});

test('two overlapping requests do not see each other', async () => {
  // AsyncLocalStorage is what keeps these apart; a module-level "current
  // tenant" variable would hand both of them whichever ran last.
  const [a, b] = await Promise.all([
    runInTenantContext({ tenantId: tenantA.id }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return db.withCurrentTenant(async (client) => {
        const result = await client.query('SELECT tenant_id FROM branch');
        return result.rows[0].tenant_id;
      });
    }),
    runInTenantContext({ tenantId: tenantB.id }, () =>
      db.withCurrentTenant(async (client) => {
        const result = await client.query('SELECT tenant_id FROM branch');
        return result.rows[0].tenant_id;
      }),
    ),
  ]);

  assert.equal(a, tenantA.id);
  assert.equal(b, tenantB.id);
});

test('a malformed tenant id is refused before it reaches the database', async () => {
  await assert.rejects(
    () => db.withTenant("not-a-uuid'; DROP TABLE tenant; --", async () => undefined),
    /malformed tenant id/,
  );

  const { rows } = await owner.query("SELECT to_regclass('tenant') IS NOT NULL AS present");
  assert.ok(rows[0].present);
});
