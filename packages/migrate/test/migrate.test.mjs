import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';

/**
 * These run against a real Postgres, because everything worth testing here -
 * transactional rollback, the advisory lock, checksum drift - is behaviour the
 * database provides. A mock would only assert that this code calls the
 * functions it calls.
 *
 * Each test gets its own database, so a failure cannot leave state behind that
 * makes the next run pass or fail for the wrong reason.
 */
const { migrate, status, MigrationError } = await import('../dist/index.js');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

async function withDatabase(fn) {
  const name = `campus_os_test_${randomUUID().replaceAll('-', '')}`.slice(0, 60);

  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();

  const url = new URL(ADMIN);
  url.pathname = `/${name}`;

  const dir = await mkdtemp(join(tmpdir(), 'campus-os-migrations-'));
  try {
    return await fn(url.toString(), dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
    const cleanup = new pg.Client({ connectionString: ADMIN });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await cleanup.end();
  }
}

const write = (dir, filename, sql) => writeFile(join(dir, filename), sql);

async function tableExists(url, table) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const { rows } = await c.query('SELECT to_regclass($1) IS NOT NULL AS present', [table]);
  await c.end();
  return rows[0].present;
}

test('applies migrations in order and records them', async () => {
  await withDatabase(async (url, dir) => {
    await write(dir, '0001_first.sql', 'CREATE TABLE a (id int primary key);');
    await write(dir, '0002_second.sql', 'CREATE TABLE b (id int references a(id));');

    const result = await migrate({ databaseUrl: url, dir });
    assert.deepEqual(
      result.applied.map((m) => m.version),
      ['0001', '0002'],
    );
    assert.ok(await tableExists(url, 'b'));

    const rows = await status({ databaseUrl: url, dir });
    assert.equal(rows.filter((r) => r.state === 'applied').length, 2);
  });
});

test('a second run applies nothing', async () => {
  await withDatabase(async (url, dir) => {
    await write(dir, '0001_first.sql', 'CREATE TABLE a (id int primary key);');
    await migrate({ databaseUrl: url, dir });

    const again = await migrate({ databaseUrl: url, dir });
    assert.equal(again.applied.length, 0);
    assert.equal(again.alreadyApplied, 1);
  });
});

test('a failing migration rolls back entirely, and earlier ones survive', async () => {
  await withDatabase(async (url, dir) => {
    await write(dir, '0001_ok.sql', 'CREATE TABLE kept (id int);');
    // The second statement fails, so the table created by the first must not
    // survive either - otherwise a rerun hits "already exists" forever.
    await write(
      dir,
      '0002_bad.sql',
      'CREATE TABLE dropped (id int);\nSELECT nonexistent_function();',
    );

    await assert.rejects(() => migrate({ databaseUrl: url, dir }), MigrationError);

    assert.ok(await tableExists(url, 'kept'), 'the successful migration should stay applied');
    assert.equal(
      await tableExists(url, 'dropped'),
      false,
      'the failed migration must leave nothing behind',
    );

    const rows = await status({ databaseUrl: url, dir });
    assert.equal(rows.find((r) => r.version === '0002').state, 'pending');
  });
});

test('editing an applied migration is refused', async () => {
  await withDatabase(async (url, dir) => {
    await write(dir, '0001_first.sql', 'CREATE TABLE a (id int);');
    await migrate({ databaseUrl: url, dir });

    // Otherwise two databases both report version 0001 while holding different
    // schemas, with nothing to tell them apart.
    await write(dir, '0001_first.sql', 'CREATE TABLE a (id int, extra text);');
    await assert.rejects(
      () => migrate({ databaseUrl: url, dir }),
      (e) => e instanceof MigrationError && /has changed since it was applied/.test(e.message),
    );
  });
});

test('a database ahead of the checkout is refused', async () => {
  await withDatabase(async (url, dir) => {
    await write(dir, '0001_first.sql', 'CREATE TABLE a (id int);');
    await write(dir, '0002_second.sql', 'CREATE TABLE b (id int);');
    await migrate({ databaseUrl: url, dir });

    await rm(join(dir, '0002_second.sql'));
    await assert.rejects(
      () => migrate({ databaseUrl: url, dir }),
      (e) => e instanceof MigrationError && /ahead of the checkout/.test(e.message),
    );
  });
});

test('two files claiming the same version are refused', async () => {
  await withDatabase(async (url, dir) => {
    await write(dir, '0001_first.sql', 'SELECT 1;');
    await write(dir, '0001_also_first.sql', 'SELECT 1;');
    await assert.rejects(
      () => migrate({ databaseUrl: url, dir }),
      (e) => e instanceof MigrationError && /used twice/.test(e.message),
    );
  });
});

test('a badly named file is refused rather than skipped', async () => {
  await withDatabase(async (url, dir) => {
    // Skipping it silently would mean a migration nobody notices is missing.
    await write(dir, 'add_index.sql', 'SELECT 1;');
    await assert.rejects(
      () => migrate({ databaseUrl: url, dir }),
      (e) => e instanceof MigrationError && /not a migration filename/.test(e.message),
    );
  });
});

test('concurrent runners do not apply the same migration twice', async () => {
  await withDatabase(async (url, dir) => {
    await write(dir, '0001_first.sql', 'CREATE TABLE only_once (id int);');

    // Without the advisory lock both sessions read an empty ledger, both try to
    // create the table, and one fails with "already exists".
    const [a, b] = await Promise.all([
      migrate({ databaseUrl: url, dir }),
      migrate({ databaseUrl: url, dir }),
    ]);

    assert.equal(a.applied.length + b.applied.length, 1);
  });
});

test('a listed file writes past FORCE as an owner bound by it, and FORCE is back by the commit', async () => {
  await withDatabase(async (url, dir) => {
    // An owner like RDS's master: neither superuser nor BYPASSRLS.
    const role = `campus_os_test_owner_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD 'pw' NOSUPERUSER NOBYPASSRLS`);
    await admin.query(`GRANT CREATE ON SCHEMA public TO ${role}`);
    const ownerUrl = new URL(url);
    ownerUrl.username = role;
    ownerUrl.password = 'pw';
    try {
      await write(
        dir,
        '0001_forced.sql',
        `CREATE TABLE forced (id int);
         ALTER TABLE forced ENABLE ROW LEVEL SECURITY;
         ALTER TABLE forced FORCE ROW LEVEL SECURITY;
         CREATE TABLE plain (id int);`,
      );
      const seed = 'INSERT INTO forced VALUES (1); INSERT INTO plain VALUES (1);';
      await write(dir, '0002_seed.sql', seed);
      const checksum = createHash('sha256').update(seed, 'utf8').digest('hex');

      // The same number with other text: nothing is lifted, and the owner is refused.
      await write(dir, '0002_seed.sql', `${seed}\n`);
      await assert.rejects(
        () =>
          migrate({
            databaseUrl: ownerUrl.toString(),
            dir,
            liftsForce: new Map([[checksum, ['forced', 'plain']]]),
          }),
        (e) => e instanceof MigrationError && /row-level security/.test(e.message),
      );

      await write(dir, '0002_seed.sql', seed);
      const result = await migrate({
        databaseUrl: ownerUrl.toString(),
        dir,
        liftsForce: new Map([[checksum, ['forced', 'plain']]]),
      });
      assert.deepEqual(result.applied.map((m) => m.version), ['0002']);

      const { rows } = await admin.query(
        `SELECT relname, relforcerowsecurity FROM pg_class
          WHERE relname IN ('forced', 'plain') ORDER BY 1`,
      );
      // Forced again; and the one that never was is not forced now.
      assert.deepEqual(rows, [
        { relname: 'forced', relforcerowsecurity: true },
        { relname: 'plain', relforcerowsecurity: false },
      ]);
      const count = await admin.query('SELECT count(*)::int AS n FROM forced');
      assert.equal(count.rows[0].n, 1);
    } finally {
      await admin.query(`REASSIGN OWNED BY ${role} TO CURRENT_USER`);
      await admin.query(`DROP OWNED BY ${role}`);
      await admin.end();
      const c = new pg.Client({ connectionString: ADMIN });
      await c.connect();
      await c.query(`DROP ROLE IF EXISTS ${role}`);
      await c.end();
    }
  });
});
