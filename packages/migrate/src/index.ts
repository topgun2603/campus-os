import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';

/**
 * Plain SQL migrations, applied in filename order.
 *
 * Deliberately not an ORM migration DSL. This schema's load-bearing parts are
 * RLS policies, FORCE ROW LEVEL SECURITY, grants to a role that owns nothing,
 * and partitioning - all things those DSLs express badly, and all things that
 * must be exactly right or tenant isolation is decorative. See
 * docs/adr/0003-plain-sql-migrations.md.
 */

const FILENAME = /^(\d{4})_([a-z0-9_]+)\.sql$/;

/** Guards against two runners applying the same migration concurrently. */
const LOCK_ID = 8675309;

export { bootstrap, databaseGrants, aiDatabaseGrants, APP_ROLE, AI_ROLE } from './bootstrap.js';
export type { BootstrapResult } from './bootstrap.js';

export interface Migration {
  version: string;
  name: string;
  filename: string;
  sql: string;
  checksum: string;
  /** False when the file opts out with `-- migrate: no-transaction`. */
  transactional: boolean;
}

export interface AppliedRow {
  version: string;
  name: string;
  checksum: string;
  applied_at: Date;
}

export interface MigrateResult {
  applied: Migration[];
  alreadyApplied: number;
}

export interface StatusRow {
  version: string;
  name: string;
  state: 'applied' | 'pending';
  appliedAt: Date | null;
}

export class MigrationError extends Error {}

const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

/** Reads and validates the migration directory. Throws on a duplicate version. */
export async function readMigrations(dir: string): Promise<Migration[]> {
  const entries = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();

  const out: Migration[] = [];
  const seen = new Map<string, string>();

  for (const filename of entries) {
    const m = FILENAME.exec(filename);
    if (!m) {
      throw new MigrationError(
        `"${filename}" is not a migration filename. Use NNNN_snake_case_name.sql.`,
      );
    }
    const version = m[1] as string;
    const name = m[2] as string;

    const previous = seen.get(version);
    if (previous) {
      // Two files claiming one version means the order they apply in depends on
      // string sorting, which is not a decision anyone made on purpose.
      throw new MigrationError(`Version ${version} is used twice: "${previous}" and "${filename}".`);
    }
    seen.set(version, filename);

    const sql = await readFile(join(dir, filename), 'utf8');
    out.push({
      version,
      name,
      filename,
      sql,
      checksum: sha256(sql),
      transactional: !/^\s*--\s*migrate:\s*no-transaction\b/m.test(sql),
    });
  }

  return out;
}

async function ensureLedger(client: pg.Client): Promise<void> {
  // Not a migration itself, because it is what records which migrations ran.
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migration (
      version     text PRIMARY KEY,
      name        text NOT NULL,
      checksum    text NOT NULL,
      applied_at  timestamptz NOT NULL DEFAULT now(),
      applied_by  text NOT NULL DEFAULT current_user
    )
  `);
}

/**
 * Refuses to continue when an already-applied file has changed on disk.
 *
 * An edited migration means two databases can report the same version while
 * holding different schemas, with nothing to tell them apart. The fix is always
 * a new migration, never a quiet edit.
 */
function assertNoDrift(migrations: Migration[], applied: Map<string, AppliedRow>): void {
  for (const m of migrations) {
    const row = applied.get(m.version);
    if (row && row.checksum !== m.checksum) {
      throw new MigrationError(
        `Migration ${m.version} ("${m.filename}") has changed since it was applied on ` +
          `${row.applied_at.toISOString()}. Applied migrations are immutable - write a new one.`,
      );
    }
  }

  for (const version of applied.keys()) {
    if (!migrations.some((m) => m.version === version)) {
      throw new MigrationError(
        `The database has migration ${version} applied, but no file provides it. ` +
          'This database is ahead of the checkout, or a migration was deleted.',
      );
    }
  }
}

/**
 * Migrations that write rows into a table which FORCEs row level security, and
 * which were applied before anybody migrated as an owner that is not a
 * superuser. S1-DAT-13.
 *
 * Under FORCE the owner is held to the table's policies like anyone else, and
 * on RDS the owner - the master user - is no superuser. No policy lets it
 * write `tenant`, so 0042, which seeds the open learning tenant and its campus,
 * cannot be applied by it, and a fresh production database stops there. The
 * file cannot change to fix that: it is applied everywhere else and the
 * checksum would refuse it. So the migrator lifts FORCE on the tables named
 * here, inside that migration's own transaction, and puts it back before the
 * commit. No other session ever sees the table unforced - ALTER TABLE is
 * transactional and holds the table's lock until then - and the owner is
 * unbounded on those tables only, for that one file.
 *
 * Keyed by checksum, not version: the lift belongs to that exact text, and a
 * different file that happens to carry the number gets nothing.
 *
 * A new migration that has to write such rows lifts FORCE itself, in the same
 * way and in its own text, so this list does not grow.
 * db/test/owner-not-superuser.test.mjs migrates an empty database as such an
 * owner, 0001 to the latest, and fails on any migration that cannot.
 */
export const LIFTS_FORCE: ReadonlyMap<string, readonly string[]> = new Map([
  // 0042_open_learning.sql: the open learning tenant and its one branch.
  ['fd2ce63b58bcf4090cef03bb84fc0aa621119404fa80af3da2cd8b4211e6f942', ['tenant', 'branch']],
]);

/** Lifts FORCE on those of `tables` that have it, and returns them. */
async function liftForce(client: pg.Client, tables: readonly string[]): Promise<string[]> {
  if (!tables.length) return [];
  const { rows } = await client.query<{ name: string }>(
    `SELECT c.oid::regclass::text AS name
       FROM unnest($1::text[]) AS t(name)
       JOIN pg_class c ON c.oid = to_regclass(t.name)
      WHERE c.relforcerowsecurity`,
    [tables],
  );
  for (const r of rows) await client.query(`ALTER TABLE ${r.name} NO FORCE ROW LEVEL SECURITY`);
  return rows.map((r) => r.name);
}

async function restoreForce(client: pg.Client, tables: readonly string[]): Promise<void> {
  for (const name of tables) await client.query(`ALTER TABLE ${name} FORCE ROW LEVEL SECURITY`);
}

async function appliedRows(client: pg.Client): Promise<Map<string, AppliedRow>> {
  const { rows } = await client.query<AppliedRow>(
    'SELECT version, name, checksum, applied_at FROM schema_migration',
  );
  return new Map(rows.map((r) => [r.version, r]));
}

export async function migrate(options: {
  databaseUrl: string;
  dir: string;
  /** Checksum to the tables whose FORCE that file is applied without. Tests only. */
  liftsForce?: ReadonlyMap<string, readonly string[]>;
}): Promise<MigrateResult> {
  const liftsForce = options.liftsForce ?? LIFTS_FORCE;
  const migrations = await readMigrations(options.dir);
  const client = new pg.Client({ connectionString: options.databaseUrl });
  await client.connect();

  try {
    // Session-scoped, so it is released even if this process is killed.
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await ensureLedger(client);

    const applied = await appliedRows(client);
    assertNoDrift(migrations, applied);

    const pending = migrations.filter((m) => !applied.has(m.version));
    const done: Migration[] = [];

    for (const m of pending) {
      // One transaction per migration: a failure rolls that file back entirely
      // and leaves everything before it applied, so a rerun resumes cleanly.
      if (m.transactional) await client.query('BEGIN');
      try {
        // Only inside a transaction: outside one, other sessions would see it.
        const lifted = m.transactional ? await liftForce(client, liftsForce.get(m.checksum) ?? []) : [];
        await client.query(m.sql);
        await restoreForce(client, lifted);
        await client.query(
          'INSERT INTO schema_migration (version, name, checksum) VALUES ($1, $2, $3)',
          [m.version, m.name, m.checksum],
        );
        if (m.transactional) await client.query('COMMIT');
      } catch (cause) {
        if (m.transactional) await client.query('ROLLBACK');
        throw new MigrationError(
          `Migration ${m.version} ("${m.filename}") failed: ${(cause as Error).message}` +
            (m.transactional ? '' : ' - this migration opted out of a transaction and may be half-applied.'),
        );
      }
      done.push(m);
    }

    return { applied: done, alreadyApplied: applied.size };
  } finally {
    await client.end();
  }
}

export async function status(options: { databaseUrl: string; dir: string }): Promise<StatusRow[]> {
  const migrations = await readMigrations(options.dir);
  const client = new pg.Client({ connectionString: options.databaseUrl });
  await client.connect();

  try {
    await ensureLedger(client);
    const applied = await appliedRows(client);
    return migrations.map((m) => {
      const row = applied.get(m.version);
      return {
        version: m.version,
        name: m.name,
        state: row ? 'applied' : 'pending',
        appliedAt: row ? row.applied_at : null,
      };
    });
  } finally {
    await client.end();
  }
}
