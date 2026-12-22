import { Pool } from 'pg';
import { applyPlatformPreset, readPlatformPreset } from '../authz/platform-preset';

/**
 * Sets up the platform tenant - the one tenant that is us - and grants its
 * roles the preset in authz/platform-preset.json. Idempotent: run on a
 * deployment that has it already, it writes nothing.
 *
 * Creates the tenant, its one branch (a notice needs a campus to be filed
 * under) and the preset roles with their cells, in one transaction. Without
 * this a new platform tenant had no setup step at all, and each network
 * module had to be granted by hand (S3-API-51).
 */
async function main(): Promise<void> {
  const url = process.env['DATABASE_MIGRATION_URL'];
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');
  const preset = readPlatformPreset();
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO tenant (slug, name, kind) VALUES ($1, $2, 'platform')
       ON CONFLICT DO NOTHING`,
      [process.env['PLATFORM_SLUG'] ?? 'platform', process.env['PLATFORM_NAME'] ?? 'Realtime Schools'],
    );
    const { rows } = await client.query<{ id: string }>("SELECT id FROM tenant WHERE kind = 'platform'");
    const tenantId = rows[0]!.id;
    await client.query(
      `INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform')
       ON CONFLICT (tenant_id, code) DO NOTHING`,
      [tenantId],
    );
    const { rolesCreated, cellsWritten } = await applyPlatformPreset(client, tenantId, preset);
    await client.query('COMMIT');
    process.stdout.write(`\n  platform ${tenantId}  roles +${rolesCreated}  cells +${cellsWritten}\n\n`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`\n  ${(error as Error).message}\n\n`);
  process.exit(1);
});
