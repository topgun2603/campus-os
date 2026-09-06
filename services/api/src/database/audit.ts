import type { PoolClient } from 'pg';
import type { RequestContext } from './tenant-context';

/**
 * One thing that happened, described well enough to answer a question about it
 * months later.
 *
 * `before` and `after` are what make the trail useful. "Someone changed this
 * invoice" is not an audit trail; "this person changed the amount from 12,000
 * to 1,200 at 4pm" is.
 */
export interface AuditEvent {
  /** subject.verb, e.g. 'student.created' or 'invoice.voided'. */
  readonly action: string;
  readonly entityType: string;
  readonly entityId?: string | undefined;
  readonly branchId?: string | undefined;
  readonly summary?: string | undefined;
  /**
   * Why, in the actor's own words. Required by the endpoints where a human is
   * making a judgement - an approval, a decline, a voided invoice - and absent
   * where the action speaks for itself.
   */
  readonly reason?: string | undefined;
  readonly before?: unknown;
  readonly after?: unknown;
}

/** Collects the events of one transaction, written just before it commits. */
export type AuditRecorder = (event: AuditEvent) => void;

export class UnauditedMutationError extends Error {
  constructor() {
    super(
      'mutate() completed without recording an audit event. Every mutation must ' +
        'describe itself - call audit({ action, entityType, ... }) inside the callback, ' +
        'or use withTenant() if this transaction only reads.',
    );
    this.name = 'UnauditedMutationError';
  }
}

/**
 * Writes the collected events on the mutation's own connection, inside its
 * transaction and before COMMIT.
 *
 * That placement is the entire guarantee. A rejected audit row - a malformed
 * action, an unknown branch, a policy violation - aborts the transaction, and
 * the mutation goes with it. There is no ordering in which the change is
 * durable and the record of it is missing.
 */
export async function writeAuditEvents(
  client: PoolClient,
  context: RequestContext,
  events: readonly AuditEvent[],
): Promise<void> {
  if (!events.length) return;

  // 'system' when no user is attached: a scheduled job or an internal task. The
  // database refuses a 'user' event that names no user.
  const actorKind = context.userId ? 'user' : 'system';

  const COLUMNS = 17;
  const values: unknown[] = [];
  const tuples = events.map((event, i) => {
    const b = i * COLUMNS;
    values.push(
      context.tenantId,
      event.branchId ?? null,
      context.userId ?? null,
      context.actorLabel ?? null,
      actorKind,
      // What they were acting as, not what they hold now.
      context.actorRole ?? null,
      event.action,
      event.entityType,
      event.entityId ?? null,
      event.summary ?? null,
      event.reason ?? null,
      event.before === undefined ? null : JSON.stringify(event.before),
      event.after === undefined ? null : JSON.stringify(event.after),
      context.requestId ?? null,
      context.ip ?? null,
      context.impersonatedBy?.userId ?? null,
      // The label travels with the id: audit_event_impersonation_named refuses
      // one without the other, because an id alone is unreadable in a trail
      // whose whole purpose is being read by a person.
      context.impersonatedBy?.label ?? null,
    );
    const placeholders = Array.from({ length: COLUMNS }, (_, n) => `$${b + n + 1}`);
    return `(${placeholders.join(', ')})`;
  });

  await client.query(
    `INSERT INTO audit_event
       (tenant_id, branch_id, actor_user_id, actor_label, actor_kind, actor_role,
        action, entity_type, entity_id, summary, reason, before, after,
        request_id, ip, impersonated_by, impersonated_by_label)
     VALUES ${tuples.join(', ')}`,
    values,
  );
}
