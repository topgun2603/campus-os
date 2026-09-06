import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { FgaService } from '../authz/fga.service';
import { isLevel } from '../authz/model';
import type { Level } from '../authz/model';

/**
 * Applies authz/default-matrix.json to OpenFGA, for every school that exists.
 *
 * Idempotent: it reads what is there, works out the difference, and writes only
 * that. Running it twice does nothing the second time, which is what makes it
 * safe to run on every deploy and in CI.
 *
 * The matrix is a default, not a law. A school may edit its own permissions,
 * and once it has, re-running this would undo their work - so a later item that
 * lets a school edit the matrix must record that it has diverged. For now no
 * school has, because there is no way for one to.
 */
const MATRIX_PATH = resolve(process.env['AUTHZ_MATRIX'] ?? 'authz/default-matrix.json');

interface Matrix {
  modules: Record<string, string>;
  roles: Record<string, Record<string, string>>;
}

function readMatrix(): { modules: string[]; entries: Map<string, { module: string; level: Level }[]> } {
  const raw = JSON.parse(readFileSync(MATRIX_PATH, 'utf8')) as Matrix;
  const modules = Object.keys(raw.modules);
  const entries = new Map<string, { module: string; level: Level }[]>();

  for (const [roleKey, cells] of Object.entries(raw.roles)) {
    const list: { module: string; level: Level }[] = [];
    for (const [module, level] of Object.entries(cells)) {
      // Keys beginning $ are documentation, the same convention the design
      // tokens use.
      if (module.startsWith('$')) continue;
      if (!modules.includes(module)) {
        throw new Error(`Role "${roleKey}" grants "${module}", which is not a declared module.`);
      }
      if (!isLevel(level)) {
        throw new Error(`Role "${roleKey}" has level "${level}" on "${module}". Use R, W or A.`);
      }
      list.push({ module, level });
    }
    entries.set(roleKey, list);
  }

  return { modules, entries };
}

async function main(): Promise<void> {
  const { modules, entries } = readMatrix();
  const fga = new FgaService();

  const { storeId } = await fga.ensureStoreAndModel();
  process.stdout.write(`\n  store    ${storeId}\n  modules  ${modules.length}\n  roles    ${entries.size}\n\n`);

  const url = process.env['DATABASE_MIGRATION_URL'];
  if (!url) throw new Error('DATABASE_MIGRATION_URL is not set.');
  const pool = new Pool({ connectionString: url });

  try {
    const { rows: tenants } = await pool.query<{ id: string; slug: string }>(
      'SELECT id, slug FROM tenant ORDER BY slug',
    );

    if (!tenants.length) {
      process.stdout.write('  No schools yet. The model is in place; run again once there are.\n\n');
      return;
    }

    for (const tenant of tenants) {
      // Only roles the school actually has. A matrix entry for a role nobody
      // created is reported rather than invented - creating roles is
      // provisioning, and provisioning is a different item.
      const { rows: roles } = await pool.query<{ key: string }>(
        'SELECT key FROM role WHERE tenant_id = $1',
        [tenant.id],
      );
      const present = new Set(roles.map((r) => r.key));

      const tuples = [...entries]
        .filter(([roleKey]) => present.has(roleKey))
        .flatMap(([roleKey, cells]) => cells.map((c) => ({ roleKey, ...c })));

      const { written, removed } = await fga.replaceTenantMatrix(storeId, tenant.id, tuples, modules);

      const missing = [...entries.keys()].filter((k) => !present.has(k));
      process.stdout.write(
        `  ${tenant.slug.padEnd(24)} +${written} -${removed}` +
          (missing.length ? `   ${missing.length} roles in the matrix do not exist here` : '') +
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
