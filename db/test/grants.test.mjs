import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate, databaseGrants, aiDatabaseGrants } from '@campus-os/migrate';

/**
 * The roles hold exactly what the migrations grant. S1-DAT-11.
 *
 * docker/postgres/init and the migrator's bootstrap used to set default
 * privileges handing ai_school_app SELECT, INSERT, UPDATE and DELETE on every
 * table as it was created. Every other test file in this repository creates a
 * bare database, which has no default privileges, so all of them passed while
 * every real database - the one a laptop runs, the one RDS runs - gave the API
 * DELETE on the ledger, UPDATE on the audit trail, and every school's rows
 * through a partition, which has no policy of its own.
 *
 * So this file prepares databases the ways real ones are prepared, migrates
 * them, and compares what the two roles actually hold, privilege by
 * privilege, with a bare database's - where nothing but the migrations has
 * granted anything, so what it holds is what the migrations declare:
 *
 *   bootstrap - the statements bootstrap runs, as it runs them
 *   init      - docker/postgres/init/01-roles.sql, minus CREATE ROLE
 *   old       - the default privileges both used to set, as on every
 *               database prepared before this item; 0071 must undo them
 *
 * Any privilege a prepared database holds beyond the bare one fails, and so
 * does any it lacks.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', 'migrations');
const INIT = join(HERE, '..', '..', 'docker', 'postgres', 'init', '01-roles.sql');

const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:ai_school_dev@127.0.0.1:5432/ai_school';

const APP = 'ai_school_app';
const AI = 'ai_school_ai';

/** What every database prepared before S1-DAT-11 was given, word for word. */
const OLD_DEFAULTS = [
  `ALTER DEFAULT PRIVILEGES IN SCHEMA public
     GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${APP}`,
  `ALTER DEFAULT PRIVILEGES IN SCHEMA public
     GRANT USAGE, SELECT ON SEQUENCES TO ${APP}`,
];

/**
 * The init script's statements, run against a database that is not ai_school.
 * CREATE ROLE is left out because a role is cluster-wide and already exists;
 * everything else in the file is per-database and runs as written.
 */
async function initStatements(database) {
  const sql = await readFile(INIT, 'utf8');
  const statements = sql
    .replace(/--.*$/gm, '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  const kept = statements.filter((s) => !/^CREATE\s+ROLE\b/i.test(s));
  assert.ok(
    statements.length - kept.length >= 2,
    'the init script no longer creates the two roles the way this test expects',
  );
  return kept.map((s) => s.replace(/\bON DATABASE ai_school\b/g, `ON DATABASE ${database}`));
}

const PREPARATIONS = {
  bare: async () => [],
  bootstrap: async (database) => [
    ...databaseGrants(APP, database),
    ...aiDatabaseGrants(AI, database),
  ],
  init: initStatements,
  old: async () => OLD_DEFAULTS,
};

const suffix = randomUUID().replaceAll('-', '').slice(0, 20);
const urls = {};

function urlFor(database, user) {
  const url = new URL(ADMIN);
  url.pathname = `/${database}`;
  if (user) {
    url.username = user.name;
    url.password = user.password;
  }
  return url.toString();
}

async function asking(connectionString, fn) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

test.before(async () => {
  await asking(ADMIN, async (admin) => {
    for (const name of Object.keys(PREPARATIONS)) {
      await admin.query(`CREATE DATABASE ai_school_grants_${name}_${suffix}`);
    }
  });
  // In parallel: four full migrations one after another is minutes on a busy
  // machine, and the migrator's advisory lock is per database.
  await Promise.all(
    Object.entries(PREPARATIONS).map(async ([name, prepare]) => {
      const database = `ai_school_grants_${name}_${suffix}`;
      const url = urlFor(database);
      await asking(url, async (owner) => {
        for (const statement of await prepare(database)) await owner.query(statement);
      });
      await migrate({ databaseUrl: url, dir: MIGRATIONS });
      urls[name] = url;
    }),
  );
});

test.after(async () => {
  await asking(ADMIN, async (admin) => {
    for (const name of Object.keys(PREPARATIONS)) {
      await admin.query(`DROP DATABASE IF EXISTS ai_school_grants_${name}_${suffix} WITH (FORCE)`);
    }
  });
});

/**
 * Every privilege either role holds on anything in the database, one line
 * each: tables, partitioned tables and their partitions, views, sequences,
 * columns, functions, and default privileges still waiting to be handed out.
 *
 * A partition is named for its parent, because 0003 and 0010 name partitions
 * after the month the migration ran in - two databases migrated either side
 * of midnight on the first would otherwise differ for no reason.
 */
async function held(url) {
  return asking(url, async (client) => {
    const { rows } = await client.query(
      `WITH who AS (
         SELECT oid, rolname FROM pg_roles WHERE rolname = ANY($1)
       ),
       rel AS (
         SELECT c.oid, c.relkind, c.relacl,
                CASE WHEN c.relispartition
                     THEN 'a partition of ' || (SELECT i.inhparent::regclass::text
                                                  FROM pg_inherits i WHERE i.inhrelid = c.oid)
                     ELSE c.relname::text END AS name
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
       )
       SELECT format('%s on %s to %s',
                     a.privilege_type, rel.name, who.rolname) AS line
         FROM rel
        CROSS JOIN LATERAL aclexplode(rel.relacl) a
         JOIN who ON who.oid = a.grantee
       UNION
       SELECT format('%s on %s.%s to %s',
                     a.privilege_type, rel.name, att.attname, who.rolname)
         FROM rel
         JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attacl IS NOT NULL
        CROSS JOIN LATERAL aclexplode(att.attacl) a
         JOIN who ON who.oid = a.grantee
       UNION
       SELECT format('%s on function %s to %s',
                     a.privilege_type, p.oid::regprocedure, who.rolname)
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
        CROSS JOIN LATERAL aclexplode(p.proacl) a
         JOIN who ON who.oid = a.grantee
       UNION
       SELECT format('%s by default on new %s from %s in %s to %s',
                     a.privilege_type, d.defaclobjtype, d.defaclrole::regrole,
                     CASE WHEN d.defaclnamespace = 0 THEN 'every schema'
                          ELSE d.defaclnamespace::regnamespace::text END, who.rolname)
         FROM pg_default_acl d
        CROSS JOIN LATERAL aclexplode(d.defaclacl) a
         JOIN who ON who.oid = a.grantee
       ORDER BY 1`,
      [[APP, AI]],
    );
    return rows.map((r) => r.line);
  });
}

/** What `prepared` holds that the bare database does not, and the reverse. */
async function compare(name) {
  const [declared, actual] = await Promise.all([held(urls.bare), held(urls[name])]);
  const want = new Set(declared);
  const have = new Set(actual);
  return {
    declared,
    extra: actual.filter((line) => !want.has(line)),
    missing: declared.filter((line) => !have.has(line)),
  };
}

function holdsExactly(name, { extra, missing }) {
  assert.deepEqual(
    extra,
    [],
    `A database prepared "${name}" holds privileges no migration grants:\n  ${extra.join('\n  ')}\n` +
      'If a migration numbered below 0071 created that table after 0071 merged, it ran before ' +
      '0071 on a database that was behind: renumber it above 0071 (nothing has applied it yet).',
  );
  assert.deepEqual(
    missing,
    [],
    `A database prepared "${name}" lacks privileges a migration grants:\n  ${missing.join('\n  ')}`,
  );
}

test('the bare database is the yardstick: no default privileges, and the migrations grant something', async () => {
  // Without this, a template database with default privileges of its own
  // would make every comparison below agree with a wrong answer.
  const declared = await held(urls.bare);
  assert.deepEqual(
    declared.filter((line) => line.includes(' by default ')),
    [],
  );
  assert.ok(declared.includes(`SELECT on approval_request to ${APP}`), 'the yardstick is empty');
  assert.ok(declared.includes(`INSERT on ai_proposal to ${AI}`), 'the yardstick is empty');
});

test('a database bootstrap prepares: both roles hold exactly what the migrations grant', async () => {
  holdsExactly('bootstrap', await compare('bootstrap'));
});

test('a database the local init script prepares: the same', async () => {
  holdsExactly('init', await compare('init'));
});

test('a database prepared before S1-DAT-11 is brought back to what the migrations grant', async () => {
  // The upgrade path for a laptop's ai_school and the dev RDS instance. Every
  // table 0001-0070 created there collected the old defaults; 0071 takes them
  // back, and takes the defaults themselves out so nothing later collects them.
  holdsExactly('old', await compare('old'));
});

// ------------------------------------------- what that means for the API

/**
 * The same, asked the way it matters: as the API, on the database that used
 * to be wrong. Each of these succeeded there before 0071.
 */
async function asApp(fn) {
  const url = new URL(urls.old);
  url.username = APP;
  url.password = 'ai_school_dev';
  return asking(url.toString(), async (client) => {
    await client.query('BEGIN');
    try {
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [randomUUID()]);
      return await fn(client);
    } finally {
      await client.query('ROLLBACK');
    }
  });
}

async function refused(sql) {
  await assert.rejects(
    asApp((client) => client.query(sql)),
    (e) => e.code === '42501',
    `${sql} was allowed`,
  );
}

test('the API cannot delete an approval request or rewrite the admission stage history', async () => {
  await refused('DELETE FROM approval_request');
  await refused('UPDATE admission_stage_event SET application_id = application_id');
  await refused('DELETE FROM admission_stage_event');
});

test('the API cannot update or delete the audit trail, even before the trigger is asked', async () => {
  await refused('UPDATE audit_event SET action = action');
  await refused('DELETE FROM audit_event');
});

test('the API cannot delete from the ledger or the money tables', async () => {
  for (const table of ['journal_entry', 'journal_line', 'payment', 'settlement', 'payslip']) {
    await refused(`DELETE FROM ${table}`);
  }
});

test('the API cannot read a partition directly, where no policy applies', async () => {
  const partitions = await asking(urls.old, async (owner) => {
    const { rows } = await owner.query(
      `SELECT c.oid::regclass::text AS name, i.inhparent::regclass::text AS parent
         FROM pg_class c JOIN pg_inherits i ON i.inhrelid = c.oid
        WHERE c.relispartition AND c.relkind IN ('r', 'p') ORDER BY 1`,
    );
    return rows;
  });
  const parents = new Set(partitions.map((p) => p.parent));
  assert.ok(parents.has('audit_event') && parents.has('attendance_mark'), 'no partitions found');
  for (const { name } of partitions) await refused(`SELECT 1 FROM ${name}`);

  // The control: through the parent, under its policies, it still reads.
  await asApp((client) => client.query('SELECT count(*) FROM audit_event'));
  await asApp((client) => client.query('SELECT count(*) FROM attendance_mark'));
});

test("the API cannot read or rewrite the migrator's ledger", async () => {
  await refused('SELECT 1 FROM schema_migration');
  await refused("UPDATE schema_migration SET checksum = 'forged'");
});
