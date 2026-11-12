import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { RequestContext } from '../database/tenant-context';
import { UnauditedMutationError, writeAuditEvents } from '../database/audit';
import type { AuditEvent, AuditRecorder } from '../database/audit';

/**
 * Who is changing a school's people or roles, and from where (S4-API-64).
 *
 * People and access (S4-API-63) and the role matrix were written for one
 * caller: somebody signed into the school, changing their own school. The
 * platform sets a school up before handing it to the principal, and does the
 * same things from outside it. The rules that differ are few and named here
 * rather than duplicated SQL:
 *
 * - **A school user** is held to "never above your own" and cannot end their
 *   own admin grant; their writes are the school's ordinary mutations.
 * - **A platform operator** has no grants in the school, so "above your own"
 *   would refuse everything: it does not apply, nor does "your own admin". The
 *   last-admin guard still does - a school left with no admin is locked out
 *   whoever did it. Every write lands in the school's trail, labelled as the
 *   platform as acting-as labels it, and in the platform's own trail, in one
 *   transaction: a failed audit row on either side undoes the change.
 */
export type Giver =
  | { readonly kind: 'school'; readonly userId: string }
  | { readonly kind: 'platform'; readonly userId: string; readonly label: string };

/** A school, and who is acting on it. */
export interface At {
  readonly tenantId: string;
  readonly giver: Giver;
}

/** The school user of the request being served, in their own school. */
export function schoolCaller(): At {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, giver: { kind: 'school', userId: context.userId } };
}

/** The platform operator of the request being served, acting on `schoolId`. */
export function platformCaller(schoolId: string): At {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return {
    tenantId: schoolId,
    giver: { kind: 'platform', userId: context.userId, label: context.actorLabel ?? 'An operator' },
  };
}

/** Reads inside the school. For the platform, only a school the platform can see; 404 otherwise. */
export async function readAt<T>(db: DatabaseService, at: At, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  if (at.giver.kind === 'school') return db.withTenant(at.tenantId, fn);
  const platform = platformContext();
  return db.withTenant(platform.tenantId, async (client) => {
    await enterSchool(client, at.tenantId);
    return fn(client);
  });
}

/**
 * Writes inside the school, audited. A school user's is `db.mutate`; a
 * platform operator's is one transaction that opens in the platform tenant
 * (so the school is checked to be a school the platform can see), switches to
 * the school for the work and its trail, and switches back for the platform's.
 */
export async function writeAt<T>(
  db: DatabaseService,
  at: At,
  fn: (client: PoolClient, audit: AuditRecorder) => Promise<T>,
): Promise<T> {
  const giver = at.giver;
  if (giver.kind === 'school') return db.mutate(fn);

  const platform = platformContext();
  return db.withTenant(platform.tenantId, async (client) => {
    const school = await enterSchool(client, at.tenantId);
    const events: AuditEvent[] = [];
    const result = await fn(client, (event) => events.push(event));
    if (!events.length) throw new UnauditedMutationError();

    await writeAuditEvents(
      client,
      {
        tenantId: at.tenantId,
        userId: giver.userId,
        // As acting-as and opening a school label it: the school's trail says
        // the platform did this, and the platform's activity view finds it.
        actorLabel: `${giver.label} (platform)`,
        actorRole: platform.actorRole,
        requestId: platform.requestId,
        ip: platform.ip,
        // And as an import visit or a course preview does: a school asking
        // "what has the platform done in our data" filters on this column.
        impersonatedBy: { userId: giver.userId, label: giver.label },
      },
      events,
    );

    await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', platform.tenantId]);
    await writeAuditEvents(
      client,
      platform,
      events.map((event) => ({
        action: event.action,
        entityType: event.entityType,
        entityId: event.entityId,
        // A campus is the school's; the platform's trail has none of its branches.
        summary: `${school.name}: ${event.summary ?? event.action}`,
        reason: event.reason,
        before: event.before,
        after: { schoolId: school.id, schoolName: school.name, ...asObject(event.after) },
      })),
    );
    return result;
  });
}

function platformContext(): RequestContext {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context;
}

/** Checks the school from the platform tenant, then moves the transaction into it. */
async function enterSchool(client: PoolClient, schoolId: string): Promise<{ id: string; name: string }> {
  // Only a school, and only when the caller's tenant is the platform: the same
  // 404 for an id that does not exist and for a tenant that is not a school.
  const { rows } = await client.query<{ id: string; name: string }>(
    'SELECT id, name FROM app_platform_school_profile($1)',
    [schoolId],
  );
  const school = rows[0];
  if (!school) throw new NotFoundException('No such school.');
  await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', school.id]);
  return school;
}

function asObject(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  return { after: value };
}
