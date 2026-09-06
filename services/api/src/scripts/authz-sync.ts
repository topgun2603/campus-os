import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { isLevel } from '../authz/permission.service';
import type { Level } from '../authz/permission.service';

/**
 * Applies authz/default-matrix.json to every school that exists.
 *
 * Idempotent, and it removes as well as adds: a sync that only added would
 * leave a withdrawn permission live and invisible in the file that is supposed
 * to describe it.
 *
 * The matrix is a preset. Once a school can edit its own, this must learn to
 * leave those alone - a later item owns that, and until then no school can
 * edit anything, so there is nothing to trample.
 */
const MATRIX_PATH = resolve(process.env['AUTHZ_MATRIX'] ?? 'authz/default-matrix.json');

interface Matrix {
  modules: Record<string, string>;
  roles: Record<string, Record<string, string>>;
  field_masks?: Record<string, Record<string, { deny: string[] }>>;
}

interface Cell {
  roleKey: string;
  module: string;
  level: Level;
  fieldMask: { deny: string[] } | null;
}

function readMatrix(): { modules: string[]; cells: Cell[] } {
  const raw = JSON.parse(readFileSync(MATRIX_PATH, 'utf8')) as Matrix;
  const modules = Object.keys(raw.modules).filter((m) => !m.startsWith('$'));
  const cells: Cell[] = [];

  for (const [roleKey, grants] of Object.entries(raw.roles)) {
    for (const [module, level] of Object.entries(grants)) {
      // Keys beginning $ are documentation, the convention used throughout.
      if (module.startsWith('$')) continue;
      if (!modules.includes(module)) {
        throw new Error(`Role "${roleKey}" grants "${module}", which is not a declared module.`);
      }
      if (!isLevel(level)) {
        throw new Error(`Role "${roleKey}" has level "${level}" on "${module}". Use R, W or A.`);
      }
      cells.push({
        roleKey,
        module,
        level,
        fieldMask: raw.field_masks?.[roleKey]?.[module] ?? null,
      });
    }
  }

  return { modules, cells };
}

async function main(): Promise<void> {
  const { modules, cells } = readMatrix();

  const url = process.env['DATABASE_MIGRATION_URL'];
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');
  const pool = new Pool({ connectionString: url });

  process.stdout.write(`\n  modules  ${modules.length}\n  cells    ${cells.length}\n\n`);

  try {
    const { rows: tenants } = await pool.query<{ id: string; slug: string }>(
      'SELECT id, slug FROM tenant ORDER BY slug',
    );

    if (!tenants.length) {
      process.stdout.write('  No schools yet. Run again once there are.\n\n');
      return;
    }

    for (const tenant of tenants) {
      const { rows: roles } = await pool.query<{ id: string; key: string }>(
        'SELECT id, key FROM role WHERE tenant_id = $1',
        [tenant.id],
      );
      const byKey = new Map(roles.map((r) => [r.key, r.id]));

      const wanted = cells.filter((c) => byKey.has(c.roleKey));

      // One transaction: a half-applied matrix is a school where some people
      // can do things they should not.
      const client = await pool.connect();
      let written = 0;
      let removed = 0;
      try {
        await client.query('BEGIN');

        for (const cell of wanted) {
          const result = await client.query(
            `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (role_id, module) DO UPDATE
                SET level = excluded.level, field_mask = excluded.field_mask
              WHERE role_permission.level IS DISTINCT FROM excluded.level
                 OR role_permission.field_mask IS DISTINCT FROM excluded.field_mask`,
            [tenant.id, byKey.get(cell.roleKey), cell.module, cell.level, cell.fieldMask],
          );
          written += result.rowCount ?? 0;
        }

        // Anything for a known role and a known module that the file no longer
        // grants. Rows for roles outside the matrix are left alone: a school
        // may have roles of its own, and this file does not speak for them.
        const gone = await client.query(
          `DELETE FROM role_permission p
            USING role r
            WHERE p.role_id = r.id
              AND p.tenant_id = $1
              AND r.key = ANY($2::text[])
              AND NOT (r.key || ':' || p.module = ANY($3::text[]))`,
          [
            tenant.id,
            [...new Set(cells.map((c) => c.roleKey))],
            wanted.map((c) => `${c.roleKey}:${c.module}`),
          ],
        );
        removed = gone.rowCount ?? 0;

        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      const missing = [...new Set(cells.map((c) => c.roleKey))].filter((k) => !byKey.has(k));
      process.stdout.write(
        `  ${tenant.slug.padEnd(24)} ~${written} -${removed}` +
          (missing.length ? `   missing roles: ${missing.join(', ')}` : '') +
          '\n',
      );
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
