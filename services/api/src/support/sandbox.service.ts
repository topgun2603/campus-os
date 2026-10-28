import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { seedDemoSchool } from '../seed/demo-school';
import type { DemoSchoolSummary } from '../seed/demo-school';

export class ResetSandbox {
  @ApiProperty({
    example: 'greenwood-public',
    description: 'The school’s slug, typed out. A reset deletes everything the school has recorded since the seed.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  confirm!: string;
}

export class SandboxReset {
  @ApiProperty({ format: 'uuid' })
  schoolId!: string;

  @ApiProperty()
  schoolSlug!: string;

  @ApiProperty({ description: 'Tables emptied of this school’s rows.' })
  tablesCleared!: number;

  @ApiProperty({ description: 'Rows deleted.' })
  rowsDeleted!: number;

  @ApiProperty({ description: 'What the seed put back.' })
  restored!: Record<string, number>;
}

/** Tables a reset never empties: the school itself, and its audit trail. */
const KEPT = ['tenant', 'audit_event'] as const;

interface TableRow {
  name: string;
  oid: number;
}

interface EdgeRow {
  child: number;
  parent: number;
}

/**
 * Sandbox reset (S4-API-22): put a demo school back to its seed data.
 *
 * Three locks, in this order, and each refuses on its own:
 *
 *   1. the caller holds platform_sandbox A (the controller's guard);
 *   2. the tenant is flagged as a sandbox - tenant.is_sandbox, fixed at
 *      creation (0176), so no request can flag a school to unlock this;
 *   3. the caller typed the school's slug.
 *
 * Then, in ONE transaction in the school's tenant: every row the school owns
 * is deleted in foreign-key order (children first, discovered from the
 * catalogue so a new table is covered the day it ships), the seed is run, and
 * the audit event is written. The audit trail itself is never emptied. If any
 * step fails - a table the application role may not delete from, a trigger
 * that refuses - nothing has changed: the transaction rolls back and the
 * answer is a 409 that names the table.
 */
@Injectable()
export class SandboxService {
  constructor(private readonly db: DatabaseService) {}

  async reset(schoolId: string, body: ResetSandbox): Promise<SandboxReset> {
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
    const label = `${context.actorLabel ?? 'Someone'} (platform)`;

    return this.db.mutateAsTenant(
      { tenantId: schoolId, actorLabel: label, requestId: currentRequestId() },
      async (client, audit) => {
        const { rows } = await client.query<{ slug: string; kind: string; is_sandbox: boolean }>(
          'SELECT slug, kind, is_sandbox FROM tenant WHERE id = app_current_tenant_id()',
        );
        const school = rows[0];
        if (!school || school.kind !== 'school') throw new NotFoundException('No such school.');
        if (!school.is_sandbox) {
          throw new ForbiddenException({
            statusCode: 403,
            error: 'Forbidden',
            code: 'not_a_sandbox',
            message: 'Only a school flagged as a sandbox can be reset. This one is not.',
          });
        }
        if (body.confirm !== school.slug) {
          throw new UnprocessableEntityException({
            statusCode: 422,
            error: 'Unprocessable Entity',
            code: 'confirmation_mismatch',
            message: `Type the school’s slug, ${school.slug}, to confirm the reset.`,
          });
        }

        // Two resets of one school take turns; the second finds a seeded school and does it again.
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('sandbox_reset:' || app_current_tenant_id()::text, 0))");

        const { tablesCleared, rowsDeleted } = await wipe(client, schoolId);
        const seeded = await seedDemoSchool(client, schoolId);
        const restored = restoredCounts(seeded);

        audit({
          action: 'sandbox.reset',
          entityType: 'tenant',
          entityId: schoolId,
          summary: `Reset the sandbox school ${school.slug} to its seed data`,
          after: { tablesCleared, rowsDeleted, restored },
        });
        return { schoolId, schoolSlug: school.slug, tablesCleared, rowsDeleted, restored };
      },
    );
  }
}

function restoredCounts(summary: DemoSchoolSummary): Record<string, number> {
  return { ...summary };
}

/**
 * Deletes this tenant's rows from every table that has a tenant_id and that
 * the application role may delete from, children before parents.
 */
async function wipe(client: PoolClient, tenantId: string): Promise<{ tablesCleared: number; rowsDeleted: number }> {
  const { rows: tables } = await client.query<TableRow>(
    `SELECT c.relname AS name, c.oid::int AS oid
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind IN ('r', 'p')
        AND NOT c.relispartition
        AND c.relname <> ALL ($1::text[])
        AND EXISTS (SELECT 1 FROM pg_attribute a
                     WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
        AND has_table_privilege(c.oid, 'DELETE')
      ORDER BY c.relname`,
    [KEPT],
  );
  const { rows: edges } = await client.query<EdgeRow>(
    `SELECT coalesce((SELECT inhparent FROM pg_inherits WHERE inhrelid = k.conrelid), k.conrelid)::int AS child,
            k.confrelid::int AS parent
       FROM pg_constraint k
      WHERE k.contype = 'f'`,
  );

  const ordered = deleteOrder(tables, edges);
  let rowsDeleted = 0;
  let tablesCleared = 0;
  for (const table of ordered) {
    try {
      const result = await client.query(`DELETE FROM public.${quoteIdent(table.name)} WHERE tenant_id = $1`, [tenantId]);
      if ((result.rowCount ?? 0) > 0) {
        rowsDeleted += result.rowCount ?? 0;
        tablesCleared += 1;
      }
    } catch (error) {
      // The transaction is already doomed; say which table and why, in words.
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'reset_blocked',
        message:
          `The reset stopped at ${table.name}: ${(error as Error).message}` +
          ((error as { table?: string }).table ? ` (the blocking table is ${(error as { table?: string }).table}, which this service may insert into but not delete from)` : '') +
          '. ' +
          'Nothing was changed. A sandbox that holds records which cannot be deleted cannot be reset.',
      });
    }
  }
  return { tablesCleared, rowsDeleted };
}

/** Tables with nobody left referencing them go first; a cycle is appended as found. */
export function deleteOrder(tables: readonly TableRow[], edges: readonly EdgeRow[]): TableRow[] {
  const inSet = new Set(tables.map((t) => t.oid));
  const referencedBy = new Map<number, Set<number>>();
  for (const t of tables) referencedBy.set(t.oid, new Set());
  for (const e of edges) {
    if (e.child === e.parent) continue;
    if (inSet.has(e.child) && inSet.has(e.parent)) referencedBy.get(e.parent)!.add(e.child);
  }
  const remaining = new Map(tables.map((t) => [t.oid, t]));
  const out: TableRow[] = [];
  while (remaining.size) {
    const ready = [...remaining.values()].filter((t) =>
      [...referencedBy.get(t.oid)!].every((child) => !remaining.has(child)),
    );
    const batch = ready.length ? ready : [remaining.values().next().value as TableRow];
    for (const t of batch) {
      out.push(t);
      remaining.delete(t.oid);
    }
  }
  return out;
}

const quoteIdent = (name: string): string => `"${name.replaceAll('"', '""')}"`;
