import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { DEMO_PASSWORD, seedDemoSchool } from '../seed/demo-school';

/**
 * One realistic school, so that every screen has something to render and
 * nobody has to invent test data twice. The contents are in
 * ../seed/demo-school.ts, which the platform's sandbox reset (S4-API-22) also
 * runs; this script makes the tenant and prints the summary.
 *
 * The tenant is created flagged as a sandbox (0176): the flag is fixed at
 * creation, which is what lets the platform reset it and nothing else.
 *
 *   Idempotent. Running it again changes nothing.
 *   Deterministic. The same names and admission numbers every time.
 *   Refused in production. A seed that can run against a real school's
 *   database eventually will.
 */
const TENANT_SLUG = 'greenwood-public';

async function seed(client: PoolClient): Promise<void> {
  await client.query(
    `INSERT INTO tenant (slug, name, is_sandbox) VALUES ($1, 'Greenwood Public School', true)
     ON CONFLICT (slug) DO NOTHING`,
    [TENANT_SLUG],
  );
  const { rows } = await client.query<{ id: string }>('SELECT id FROM tenant WHERE slug = $1', [TENANT_SLUG]);
  const summary = await seedDemoSchool(client, rows[0]!.id);

  process.stdout.write(
    `\n  Greenwood Public School (${TENANT_SLUG})\n` +
      `    branches   ${summary.branches}\n` +
      `    roles      ${summary.roles}  (${summary.permissionRowsWritten} permission rows written, ${summary.permissionRowsRemoved} removed)\n` +
      `    lists      ${summary.lists} installed\n` +
      `    sections   ${summary.sections}\n` +
      `    students   ${summary.students}\n` +
      `    guardians  ${summary.guardians}\n` +
      `    pupils     ${summary.pupils} with a login of their own\n\n` +
      `  Sign in as staff:   principal@greenwood.example / ${DEMO_PASSWORD}\n` +
      `  Sign in as a parent: any +9190000xxxxx number, code from the API log\n` +
      `  Sign in as a pupil:  a Grade 10 child at Anna Nagar, +91900020xxxx, likewise\n\n`,
  );
}

async function main(): Promise<void> {
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('The seed must never run against production.');
  }

  const url = process.env['DATABASE_MIGRATION_URL'];
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');

  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    // One transaction. A half-seeded school is worse than an empty one: it
    // looks like data and is missing whatever the failure interrupted.
    await client.query('BEGIN');
    await seed(client);
    await client.query('COMMIT');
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
