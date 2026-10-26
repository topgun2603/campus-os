import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

/**
 * The role the API connects as.
 *
 * Against a real Postgres, because what matters is what Postgres ends up
 * believing about the role - whether it can log in, and above all whether it
 * bypasses row level security. A mock would assert that this code runs the
 * statements it runs, which is not the question.
 *
 * The question is the project's first non-negotiable. Postgres exempts a
 * table's owner and any superuser from RLS, so an API connected as either
 * passes every tenant-isolation test in this repository while enforcing
 * nothing at all.
 *
 * Each test uses its own throwaway role rather than ai_school_app. A role is
 * cluster-wide, and `pnpm test` runs this package beside suites in the api
 * and db packages that are connected as ai_school_app at that moment -
 * dropping it to prove that bootstrap creates it would break them
 * intermittently, in a way that looks like a flaky database rather than like
 * a test being rude.
 */
const { bootstrap, APP_ROLE, AI_ROLE } = await import('../dist/index.js');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

/** A database and a role, both gone afterwards whatever happened. */
async function withScratch(fn) {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 20);
  const database = `ai_school_boot_${suffix}`;
  const role = `ai_school_app_${suffix}`;

  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${database}`);
  await admin.end();

  const url = new URL(ADMIN);
  url.pathname = `/${database}`;

  try {
    return await fn({ url: url.toString(), role });
  } finally {
    const cleanup = new pg.Client({ connectionString: ADMIN });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    // The grants live in the database that has just gone, so nothing depends
    // on the role by now.
    await cleanup.query(`DROP ROLE IF EXISTS ${role}`);
    await cleanup.end();
  }
}

/** Connects, runs, and closes even when the assertion inside throws. */
async function asking(connectionString, fn) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

test('the default is the role the API is configured to use', () => {
  // The tests below use a throwaway name, so this is what ties them to the
  // real one.
  assert.equal(APP_ROLE, 'ai_school_app');
});

test('the role is created, and cannot bypass row level security', async () => {
  await withScratch(async ({ url, role }) => {
    const { created } = await bootstrap({ databaseUrl: url, appPassword: 'a-real-password', role });
    assert.equal(created, true);

    const row = await asking(url, async (client) => {
      const { rows } = await client.query(
        'SELECT rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = $1',
        [role],
      );
      return rows[0];
    });

    /*
     * The three that matter, and the reason this file exists.
     *
     * A superuser, or a role with BYPASSRLS, reads every school's rows while
     * every policy is still attached and still looks correct. There is no
     * error, no warning, and nothing in the application to notice it.
     */
    assert.equal(row.rolsuper, false, 'the app role is a superuser');
    assert.equal(row.rolbypassrls, false, 'the app role bypasses RLS');
    assert.equal(row.rolcanlogin, true, 'the app role cannot log in');
  });
});

test('the password it sets is the password that works', async () => {
  await withScratch(async ({ url, role }) => {
    // A quote in the password, because CREATE ROLE cannot take a bind
    // parameter for it - so this is exactly the case where a naive
    // implementation either breaks or is injectable.
    const password = "p'a\"ss w0rd";
    await bootstrap({ databaseUrl: url, appPassword: password, role });

    const asApp = new URL(url);
    asApp.username = role;
    asApp.password = password;

    const who = await asking(asApp.toString(), async (client) => {
      const { rows } = await client.query('SELECT current_user');
      return rows[0].current_user;
    });
    assert.equal(who, role);
  });
});

test('running it twice is not an error, because it runs before every migration', async () => {
  await withScratch(async ({ url, role }) => {
    const first = await bootstrap({ databaseUrl: url, appPassword: 'one', role });
    const second = await bootstrap({ databaseUrl: url, appPassword: 'two', role });

    assert.equal(first.created, true);
    // Already there the second time, and it says so rather than failing.
    assert.equal(second.created, false);

    // And the new password is the one in force: a rotation is this command
    // with a different value, not an ALTER ROLE nobody records.
    const asApp = new URL(url);
    asApp.username = role;
    asApp.password = 'two';
    await asking(asApp.toString(), async () => undefined);
  });
});

test('pgvector is there, because discovering it later means a migration nobody runs', async () => {
  await withScratch(async ({ url, role }) => {
    await bootstrap({ databaseUrl: url, appPassword: 'x', role });

    const found = await asking(url, async (client) => {
      const { rows } = await client.query("SELECT 1 FROM pg_extension WHERE extname = 'vector'");
      return rows.length;
    });
    assert.equal(found, 1);
  });
});

// ------------------------------------------------------------ the AI role

/** A throwaway AI role name beside the scratch app role, dropped afterwards. */
async function withAiRole(fn) {
  const aiRole = `ai_school_ai_${randomUUID().replaceAll('-', '').slice(0, 20)}`;
  try {
    return await withScratch(({ url, role }) => fn({ url, role, aiRole }));
  } finally {
    const cleanup = new pg.Client({ connectionString: ADMIN });
    await cleanup.connect();
    await cleanup.query(`DROP ROLE IF EXISTS ${aiRole}`);
    await cleanup.end();
  }
}

test('the AI role default is the one migration 0055 grants to', () => {
  assert.equal(AI_ROLE, 'ai_school_ai');
});

test('with an AI password, the AI role is created, can log in, and cannot bypass RLS', async () => {
  await withAiRole(async ({ url, role, aiRole }) => {
    const result = await bootstrap({
      databaseUrl: url,
      appPassword: 'app',
      role,
      aiPassword: "a'i pass",
      aiRole,
    });
    assert.equal(result.aiCreated, true);

    const row = await asking(url, async (client) => {
      const { rows } = await client.query(
        'SELECT rolsuper, rolbypassrls, rolcanlogin, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = $1',
        [aiRole],
      );
      return rows[0];
    });
    assert.deepEqual(row, {
      rolsuper: false,
      rolbypassrls: false,
      rolcanlogin: true,
      rolcreaterole: false,
      rolcreatedb: false,
    });

    const asAi = new URL(url);
    asAi.username = aiRole;
    asAi.password = "a'i pass";
    const who = await asking(asAi.toString(), async (client) => {
      const { rows } = await client.query('SELECT current_user');
      return rows[0].current_user;
    });
    assert.equal(who, aiRole);
  });
});

test('neither role gets default privileges: a table created later is closed to both', async () => {
  // S1-DAT-11. The API's role used to be handed SELECT, INSERT, UPDATE and
  // DELETE on every table as it was created, so a migration that granted
  // "SELECT and INSERT only" granted all four on every real database. Now
  // each role holds what a migration names and nothing else.
  await withAiRole(async ({ url, role, aiRole }) => {
    await bootstrap({ databaseUrl: url, appPassword: 'app', role, aiPassword: 'ai', aiRole });

    const can = await asking(url, async (client) => {
      await client.query('CREATE TABLE written_next_year (id int)');
      const { rows } = await client.query(
        `SELECT has_table_privilege($1, 'written_next_year', 'SELECT') AS app_reads,
                has_table_privilege($1, 'written_next_year', 'DELETE') AS app_deletes,
                has_table_privilege($2, 'written_next_year', 'SELECT') AS ai_reads,
                has_table_privilege($2, 'written_next_year', 'INSERT') AS ai_writes,
                (SELECT count(*)::int FROM pg_default_acl) AS defaults`,
        [role, aiRole],
      );
      return rows[0];
    });
    assert.deepEqual(can, {
      app_reads: false,
      app_deletes: false,
      ai_reads: false,
      ai_writes: false,
      defaults: 0,
    });
  });
});

test('each role gets the door: it can connect and use the schema, and create nothing', async () => {
  await withAiRole(async ({ url, role, aiRole }) => {
    await bootstrap({ databaseUrl: url, appPassword: 'app', role, aiPassword: 'ai', aiRole });

    const doors = await asking(url, async (client) => {
      const { rows } = await client.query(
        `SELECT r AS role,
                has_database_privilege(r, current_database(), 'CONNECT') AS connect,
                has_schema_privilege(r, 'public', 'USAGE') AS usage,
                has_schema_privilege(r, 'public', 'CREATE') AS creates
           FROM unnest($1::text[]) AS r ORDER BY r`,
        [[role, aiRole]],
      );
      return rows;
    });
    for (const door of doors) {
      assert.deepEqual(
        { connect: door.connect, usage: door.usage, creates: door.creates },
        { connect: true, usage: true, creates: false },
        door.role,
      );
    }
  });
});

test('without an AI password the AI role is left alone', async () => {
  await withAiRole(async ({ url, role, aiRole }) => {
    const result = await bootstrap({ databaseUrl: url, appPassword: 'app', role, aiRole });
    assert.equal(result.aiCreated, undefined);

    const found = await asking(url, async (client) => {
      const { rows } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [aiRole]);
      return rows.length;
    });
    assert.equal(found, 0);
  });
});

test('the API and the AI service cannot be given the same role', async () => {
  await assert.rejects(
    bootstrap({ databaseUrl: ADMIN, appPassword: 'x', aiPassword: 'y', aiRole: APP_ROLE }),
    /must not share a database role/,
  );
});

test('no password is refused rather than creating a role nothing can use', async () => {
  await assert.rejects(
    bootstrap({ databaseUrl: ADMIN, appPassword: '' }),
    /No password for ai_school_app/,
  );
});
