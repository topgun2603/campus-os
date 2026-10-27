import { Pool } from 'pg';

/**
 * Prunes the change feed's tombstones (S3-MOB-13, migration 0087).
 *
 *   pnpm sync:prune            keeps 90 days
 *   pnpm sync:prune 60 days    keeps what Postgres reads as that interval
 *
 * Run as the database owner (DATABASE_MIGRATION_URL), across every school, by
 * a scheduler - daily is plenty. Each school's horizon rises to the newest
 * tombstone pruned, and a phone whose cursor is older than that starts its
 * table over on its next pull instead of keeping a row it was never told had
 * gone. The window is how long a phone may be switched off and still catch up
 * by changes rather than by a full re-download; longer than a school holiday.
 */
async function main(): Promise<void> {
  const keep = process.argv.slice(2).join(' ').trim() || '90 days';

  const url = process.env['DATABASE_MIGRATION_URL'];
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');
  const pool = new Pool({ connectionString: url });

  try {
    const { rows } = await pool.query<{ tenant_id: string; pruned: string; pruned_through: string }>(
      'SELECT tenant_id, pruned, pruned_through::text FROM sync_prune_tombstones($1::interval)',
      [keep],
    );
    process.stdout.write(`\n  kept     ${keep}\n  schools  ${rows.length}\n`);
    for (const row of rows) {
      process.stdout.write(
        `  ${row.tenant_id}  ${row.pruned} pruned, horizon ${row.pruned_through}\n`,
      );
    }
    process.stdout.write('\n');
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
