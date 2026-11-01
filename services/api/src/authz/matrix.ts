import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PoolClient } from 'pg';
import { isLevel } from './permission.service';
import type { Level } from './permission.service';

/**
 * Reading and applying authz/default-matrix.json.
 *
 * Shared by `authz:sync` and by the seed, because two copies of "what the
 * preset matrix means" would disagree the first time one of them was edited -
 * and the one that disagreed silently would be the seed, which is exactly where
 * nobody would look.
 */
/*
 * The repository's authz/ from wherever the process started: the root for the
 * seed and authz:sync, services/api for the API itself, which now opens
 * schools with it (S4-PLT-10). The file's own location settles it when the
 * working directory does not.
 */
const MATRIX_PATH = (): string => {
  if (process.env['AUTHZ_MATRIX']) return resolve(process.env['AUTHZ_MATRIX']);
  const candidates = [
    resolve('authz/default-matrix.json'),
    resolve(__dirname, '../../../../authz/default-matrix.json'),
  ];
  return candidates.find((p) => existsSync(p)) ?? candidates[0]!;
};

interface MatrixFile {
  modules: Record<string, string>;
  roles: Record<string, Record<string, string>>;
  field_masks?: Record<string, Record<string, { deny: string[] }>>;
}

export interface Cell {
  readonly roleKey: string;
  readonly module: string;
  readonly level: Level;
  readonly fieldMask: { deny: string[] } | null;
}

export interface Matrix {
  readonly modules: string[];
  readonly roleKeys: string[];
  readonly cells: Cell[];
  /** Display names, for anything that shows a role to a person. */
  readonly roleNames: Record<string, string>;
}

export function readMatrix(): Matrix {
  const raw = JSON.parse(readFileSync(MATRIX_PATH(), 'utf8')) as MatrixFile;
  const modules = Object.keys(raw.modules).filter((m) => !m.startsWith('$'));
  const cells: Cell[] = [];
  const roleNames: Record<string, string> = {};

  for (const [roleKey, grants] of Object.entries(raw.roles)) {
    // $name and $comment are documentation, the convention used throughout.
    roleNames[roleKey] = grants['$name'] ?? roleKey;

    for (const [module, level] of Object.entries(grants)) {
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

  return { modules, roleKeys: Object.keys(raw.roles), cells, roleNames };
}

/**
 * Brings one school's matrix in line with the file: writes what is missing,
 * updates what differs, removes what the file no longer grants.
 *
 * The removal matters. A sync that only added would leave a withdrawn
 * permission live and invisible in the file that is supposed to describe it.
 * Rows for roles outside the matrix are left alone - a school may have roles of
 * its own, and this file does not speak for them.
 */
export async function applyMatrix(
  client: PoolClient,
  tenantId: string,
  matrix: Matrix,
): Promise<{ written: number; removed: number; missingRoles: string[] }> {
  const { rows: roles } = await client.query<{ id: string; key: string }>(
    'SELECT id, key FROM role WHERE tenant_id = $1',
    [tenantId],
  );
  const byKey = new Map(roles.map((r) => [r.key, r.id]));
  const wanted = matrix.cells.filter((c) => byKey.has(c.roleKey));

  let written = 0;
  for (const cell of wanted) {
    const result = await client.query(
      `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (role_id, module) DO UPDATE
          SET level = excluded.level, field_mask = excluded.field_mask
        WHERE role_permission.level IS DISTINCT FROM excluded.level
           OR role_permission.field_mask IS DISTINCT FROM excluded.field_mask`,
      [tenantId, byKey.get(cell.roleKey), cell.module, cell.level, cell.fieldMask],
    );
    written += result.rowCount ?? 0;
  }

  const gone = await client.query(
    `DELETE FROM role_permission p
      USING role r
      WHERE p.role_id = r.id
        AND p.tenant_id = $1
        AND r.key = ANY($2::text[])
        AND NOT (r.key || ':' || p.module = ANY($3::text[]))`,
    [tenantId, matrix.roleKeys, wanted.map((c) => `${c.roleKey}:${c.module}`)],
  );

  return {
    written,
    removed: gone.rowCount ?? 0,
    missingRoles: matrix.roleKeys.filter((k) => !byKey.has(k)),
  };
}
