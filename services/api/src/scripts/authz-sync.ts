import { Pool } from 'pg';
import { applyMatrix, readMatrix } from '../authz/matrix';

/**
 * Applies authz/default-matrix.json to every school that exists.
 *
 * Idempotent, and it removes as well as adds: a sync that only added would
 * leave a withdrawn permission live and invisible in the file that is supposed
 * to describe it.
 *
 * The reading and applying live in ../authz/matrix so that this and the seed
 * cannot drift apart on what the preset matrix means.
 */
async function main(): Promise<void> {
  const matrix = readMatrix();

  const url = process.env['DATABASE_MIGRATION_URL'];
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');
  const pool = new Pool({ connectionString: url });

  process.stdout.write(
    `\n  modules  ${matrix.modules.length}\n  cells    ${matrix.cells.length}\n\n`,
  );

  try {
    const { rows: tenants } = await pool.query<{ id: string; slug: string }>(
      'SELECT id, slug FROM tenant ORDER BY slug',
    );

    if (!tenants.length) {
      process.stdout.write('  No schools yet. Run again once there are.\n\n');
      return;
    }

    for (const tenant of tenants) {
      // One transaction per school: a half-applied matrix is a school where
      // some people can do things they should not.
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { written, removed, missingRoles } = await applyMatrix(client, tenant.id, matrix);
        await client.query('COMMIT');

        process.stdout.write(
          `  ${tenant.slug.padEnd(24)} ~${written} -${removed}` +
            (missingRoles.length ? `   missing roles: ${missingRoles.join(', ')}` : '') +
            '\n',
        );
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
    process.stdout.write('\n');
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`\n  ${(error as Error).message}\n\n`);
  process.exit(1);
});
