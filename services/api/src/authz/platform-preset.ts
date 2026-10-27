import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PoolClient } from 'pg';
import { isLevel } from './permission.service';
import type { Level } from './permission.service';

/**
 * Reading and applying authz/platform-preset.json: the cells the platform
 * tenant's roles hold before the platform authors anything (S3-API-56).
 *
 * The school matrix is a school's. These modules (network_review,
 * network_disputes, network_commission) are the platform's own, so their
 * preset is a separate file - and migration 0121 and the bootstrap both
 * read it, so "who holds what on day one" is written down once.
 *
 * Roles are rows and cells are rows: nothing here compares a role name in
 * request code. The role key appears only as the preset's own data.
 */
const PRESET_PATH = (): string =>
  resolve(process.env['PLATFORM_PRESET'] ?? 'authz/platform-preset.json');

interface PresetFile {
  modules: Record<string, string>;
  roles: Record<string, Record<string, string>>;
}

export interface PlatformCell {
  readonly roleKey: string;
  readonly module: string;
  readonly level: Level;
}

export interface PlatformPreset {
  readonly modules: string[];
  readonly roleKeys: string[];
  readonly cells: PlatformCell[];
  readonly roleNames: Record<string, string>;
}

export function readPlatformPreset(): PlatformPreset {
  const raw = JSON.parse(readFileSync(PRESET_PATH(), 'utf8')) as PresetFile;
  const modules = Object.keys(raw.modules).filter((m) => !m.startsWith('$'));
  const cells: PlatformCell[] = [];
  const roleNames: Record<string, string> = {};
  for (const [roleKey, grants] of Object.entries(raw.roles)) {
    roleNames[roleKey] = grants['$name'] ?? roleKey;
    for (const [module, level] of Object.entries(grants)) {
      if (module.startsWith('$')) continue;
      if (!modules.includes(module)) {
        throw new Error(`Platform role "${roleKey}" grants "${module}", which is not a declared platform module.`);
      }
      if (!isLevel(level)) throw new Error(`Platform role "${roleKey}" has level "${level}" on "${module}". Use R, W or A.`);
      cells.push({ roleKey, module, level });
    }
  }
  return { modules, roleKeys: Object.keys(raw.roles), cells, roleNames };
}

/**
 * Grants the preset to one platform tenant: creates a missing preset role and
 * inserts any missing cell. Additive and idempotent - an existing cell is
 * never overwritten, so a platform that tightened one keeps its choice, and a
 * second run writes nothing. A tenant that is not the platform is refused,
 * so a school can never be handed these cells by this path.
 *
 * Writes one audit_event per run that changed anything, in the caller's
 * transaction: if the audit write fails, the grant rolls back.
 */
export async function applyPlatformPreset(
  client: PoolClient,
  tenantId: string,
  preset: PlatformPreset,
): Promise<{ rolesCreated: number; cellsWritten: number }> {
  const { rows: kind } = await client.query<{ kind: string }>('SELECT kind FROM tenant WHERE id = $1', [tenantId]);
  if (kind[0]?.kind !== 'platform') throw new Error('The platform preset applies to the platform tenant only.');

  let rolesCreated = 0;
  let cellsWritten = 0;
  for (const roleKey of preset.roleKeys) {
    const made = await client.query(
      `INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $3, true)
       ON CONFLICT (tenant_id, key) DO NOTHING`,
      [tenantId, roleKey, preset.roleNames[roleKey] ?? roleKey],
    );
    rolesCreated += made.rowCount ?? 0;
    const { rows } = await client.query<{ id: string }>('SELECT id FROM role WHERE tenant_id = $1 AND key = $2', [
      tenantId,
      roleKey,
    ]);
    for (const cell of preset.cells.filter((c) => c.roleKey === roleKey)) {
      const written = await client.query(
        `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
         VALUES ($1, $2, $3, $4, NULL)
         ON CONFLICT (role_id, module) DO NOTHING`,
        [tenantId, rows[0]!.id, cell.module, cell.level],
      );
      cellsWritten += written.rowCount ?? 0;
    }
  }

  if (rolesCreated + cellsWritten > 0) {
    await client.query(
      `INSERT INTO audit_event (tenant_id, actor_kind, action, entity_type, entity_id, summary, after)
       VALUES ($1, 'system', 'platform_preset.applied', 'tenant', $1, $2, $3)`,
      [
        tenantId,
        `Platform preset granted: ${rolesCreated} role(s), ${cellsWritten} cell(s).`,
        JSON.stringify({ rolesCreated, cellsWritten }),
      ],
    );
  }
  return { rolesCreated, cellsWritten };
}
