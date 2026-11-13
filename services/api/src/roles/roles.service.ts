import { BadRequestException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { csvOf } from '../careers/careers-pipeline';
import { DatabaseService } from '../database/database.service';
import { readAt, writeAt } from '../authz/giver';
import type { At } from '../authz/giver';
import { SCHOOL_MODULES } from '../platform/school-modules';

/*
 * The modules a school can be offered when it has no switch-list of its own.
 * modules_enabled NULL means nothing is switched off (app_tenant_has_module),
 * not "nothing is on": read as an empty list it left a school opened from
 * scratch with a role editor of no rows and every save refused (2026-11-12).
 * The package still narrows it, through app_tenant_has_module.
 */
const ALL_SCHOOL_MODULES = JSON.stringify(SCHOOL_MODULES);
import type { RoleDto, RoleList, RolePermissionDto, RolesExportQuery, RolesQuery, UpdateRoleDto } from './roles.dto';
import { exportCeiling } from '../people/people.service';

interface RoleRow {
  id: string;
  key: string;
  name: string;
  grant_count: string;
  is_system: boolean;
  created_at: Date;
  updated_at: Date;
  permissions: { module: string; level: string; field_mask: { deny?: string[] } | null }[] | null;
}

/**
 * The permission matrix a school edits.
 *
 * "We ship presets; schools clone and tighten per module, with field-level
 * read/write and class or branch scope. Permissions are rows on role_grant."
 * They have been rows since S1-API-09 and nothing has ever exposed them, so
 * the second half of that sentence - schools clone and tighten - has not been
 * reachable at all.
 *
 * The write takes the role's whole row rather than a patch. A designer sends
 * what the matrix now says; anything not in the list is none. That is the only
 * shape that can express "take this away" without a second endpoint, and the
 * only one a screen can send without first knowing exactly what it is
 * replacing - which it cannot, if somebody else edited the role while it was
 * open.
 *
 * The school edits its own, and the platform edits a school's while setting it
 * up (S4-API-64): the same rows and the same checks, audited as the platform
 * in both trails (authz/giver.ts).
 */
@Injectable()
export class RolesService {
  constructor(private readonly db: DatabaseService) {}

  async list(at: At, query: RolesQuery = {}): Promise<RoleList> {
    const { tenantId } = at;
    return readAt(this.db, at, async (client) => {
      const { params, where } = filters(query);
      const total = await this.count(client, params, where);
      const page = [...params];
      let tail = '';
      if (query.limit !== undefined) {
        page.push(query.limit, query.offset ?? 0);
        tail = `LIMIT $${page.length - 1} OFFSET $${page.length}`;
      }
      const rows = await this.rows(client, page, where, tail);

      // The columns of the matrix. A designer offering a module the school has
      // not switched on would be offering a permission that does nothing, and
      // teaching an admin that we ignore their settings.
      const { rows: modules } = await client.query<{ module: string }>(
        `SELECT m.module
           FROM (SELECT jsonb_array_elements_text(coalesce(t.modules_enabled, $2::jsonb)) AS module
                   FROM tenant t WHERE t.id = $1) m
          -- And the plan: a module the plan has closed is not a column to offer.
          WHERE app_tenant_has_module($1, m.module)
          ORDER BY 1`,
        [tenantId, ALL_SCHOOL_MODULES],
      );

      return {
        items: rows.map(present),
        modules: modules.map((m) => m.module),
        total,
      };
    });
  }

  /**
   * The list's filters as a CSV (S4-API-82): every matching role, with the
   * levels it gives in one cell. Audited in the transaction that reads it.
   */
  async exportCsv(at: At, query: RolesExportQuery): Promise<{ csv: string; filename: string }> {
    return writeAt(this.db, at, async (client, audit) => {
      const { params, where } = filters(query);
      const total = await this.count(client, params, where);
      const ceiling = exportCeiling();
      if (total > ceiling) {
        throw new UnprocessableEntityException({
          statusCode: 422,
          error: 'Unprocessable Entity',
          code: 'too_many_rows',
          message: `That is ${total} roles; a download holds at most ${ceiling}. Narrow the dates or the search and download again.`,
        });
      }
      const roles = (await this.rows(client, params, where, '')).map(present);
      const day = (iso: string): string => iso.slice(0, 10);
      const csv = csvOf(
        ['Name', 'Key', 'Kind', 'People', 'Created', 'Updated', 'Module levels'],
        roles.map((r) => [
          r.name,
          r.key,
          r.isSystem ? 'Preset' : 'Custom',
          r.grantCount,
          day(r.createdAt),
          day(r.updatedAt),
          r.permissions.map((p) => `${p.module}:${p.level}`).join('; '),
        ]),
      );
      audit({
        action: 'roles.exported',
        entityType: 'role',
        summary: `Downloaded ${roles.length} ${roles.length === 1 ? 'role' : 'roles'} as CSV`,
        after: { rows: roles.length, filters: { q: query.q ?? null, from: query.from ?? null, to: query.to ?? null } },
      });
      return { csv, filename: `roles-${new Date().toISOString().slice(0, 10)}.csv` };
    });
  }

  private async count(client: PoolClient, params: unknown[], where: string[]): Promise<number> {
    const { rows } = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM role r ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`,
      params,
    );
    return Number(rows[0]?.n ?? 0);
  }

  private async rows(client: PoolClient, params: unknown[], where: string[], tail: string): Promise<RoleRow[]> {
    const { rows } = await client.query<RoleRow>(
      `SELECT r.id, r.key, r.name, r.is_system, r.created_at, r.updated_at,
              (SELECT count(*) FROM role_grant g WHERE g.role_id = r.id) AS grant_count,
              (SELECT json_agg(json_build_object(
                        'module', p.module, 'level', p.level, 'field_mask', p.field_mask)
                      ORDER BY p.module)
                 FROM role_permission p WHERE p.role_id = r.id) AS permissions
         FROM role r
         ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY r.key
        ${tail}`,
      params,
    );
    return rows;
  }

  /**
   * Replaces a role's permissions.
   *
   * One transaction, one audit event carrying the whole row before and after.
   * A permission change is the change a school most often needs to explain
   * later - "who gave the accounts clerk the medical notes, and when" - and an
   * event that recorded only the new state could not answer it.
   */
  async update(at: At, roleId: string, body: UpdateRoleDto): Promise<RoleDto> {
    const { tenantId } = at;
    const seen = new Set<string>();
    for (const permission of body.permissions) {
      if (seen.has(permission.module)) {
        throw new BadRequestException(
          `The module "${permission.module}" appears twice. Send one level per module.`,
        );
      }
      seen.add(permission.module);
    }

    return writeAt(this.db, at, async (client, audit) => {
      const before = await this.readOne(client, roleId);
      if (!before) throw new NotFoundException('No such role.');

      // A school may only grant what it has. Checked here rather than trusted
      // from the screen, because the screen is not the only caller a contract
      // ever has.
      const { rows: enabled } = await client.query<{ module: string }>(
        `SELECT m.module
           FROM (SELECT jsonb_array_elements_text(coalesce(t.modules_enabled, $2::jsonb)) AS module
                   FROM tenant t WHERE t.id = $1) m
          WHERE app_tenant_has_module($1, m.module)`,
        [tenantId, ALL_SCHOOL_MODULES],
      );
      const available = new Set(enabled.map((m) => m.module));
      const unknown = body.permissions.filter((p) => !available.has(p.module));
      if (unknown.length > 0) {
        throw new BadRequestException(
          `Your school does not have ${unknown.map((p) => p.module).join(', ')}. ` +
            'Ask us to switch it on before granting it.',
        );
      }

      if (body.name) {
        await client.query('UPDATE role SET name = $1 WHERE id = $2', [body.name, roleId]);
      }

      // Delete then insert, in one transaction. A merge would need three
      // statements and a diff to get right, and the row count here is a
      // handful per role.
      await client.query('DELETE FROM role_permission WHERE role_id = $1', [roleId]);
      for (const permission of body.permissions) {
        await client.query(
          `INSERT INTO role_permission (tenant_id, role_id, module, level, field_mask)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            tenantId,
            roleId,
            permission.module,
            permission.level,
            permission.deny && permission.deny.length > 0
              ? JSON.stringify({ deny: permission.deny })
              : null,
          ],
        );
      }

      const after = await this.readOne(client, roleId);

      audit({
        action: 'role.permissions_changed',
        entityType: 'role',
        entityId: roleId,
        summary: `${before.key}: ${describe(before.permissions)} → ${describe(after?.permissions ?? [])}`,
        ...(body.reason ? { reason: body.reason } : {}),
        before,
        after,
      });

      return after!;
    });
  }

  private async readOne(
    client: { query: <T>(sql: string, params: unknown[]) => Promise<{ rows: T[] }> },
    roleId: string,
  ): Promise<RoleDto | null> {
    const { rows } = await client.query<RoleRow>(
      `SELECT r.id, r.key, r.name, r.is_system, r.created_at, r.updated_at,
              (SELECT count(*) FROM role_grant g WHERE g.role_id = r.id) AS grant_count,
              (SELECT json_agg(json_build_object(
                        'module', p.module, 'level', p.level, 'field_mask', p.field_mask)
                      ORDER BY p.module)
                 FROM role_permission p WHERE p.role_id = r.id) AS permissions
         FROM role r WHERE r.id = $1`,
      [roleId],
    );
    return rows[0] ? present(rows[0]) : null;
  }
}

function present(row: RoleRow): RoleDto {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    grantCount: Number(row.grant_count),
    isSystem: row.is_system,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    permissions: (row.permissions ?? []).map((p): RolePermissionDto => {
      const deny = p.field_mask?.deny ?? [];
      return {
        module: p.module,
        level: p.level as RolePermissionDto['level'],
        ...(deny.length > 0 ? { deny } : {}),
      };
    }),
  };
}

/** "attendance W, students R" — readable in a trail without opening the diff. */
function describe(permissions: readonly RolePermissionDto[]): string {
  if (permissions.length === 0) return 'nothing';
  return permissions.map((p) => `${p.module} ${p.level}`).join(', ');
}

/** The search and date filters shared by the list and its download. */
function filters(query: Pick<RolesQuery, 'q' | 'from' | 'to'>): { params: unknown[]; where: string[] } {
  const params: unknown[] = [];
  const where: string[] = [];
  const q = query.q?.trim();
  if (q) {
    params.push(`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    where.push(`(r.name ILIKE $${params.length} ESCAPE '\\' OR r.key ILIKE $${params.length} ESCAPE '\\')`);
  }
  if (query.from) {
    params.push(query.from);
    where.push(`r.created_at >= $${params.length}::timestamptz`);
  }
  if (query.to) {
    params.push(query.to);
    where.push(`r.created_at < $${params.length}::timestamptz`);
  }
  return { params, where };
}
