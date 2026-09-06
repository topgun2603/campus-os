import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import type { AuditDetail, FieldChange } from './audit-detail.dto';

/**
 * What a recorded row may be read as.
 *
 * `audit_event.before` and `after` hold whole rows. A student's medical notes
 * are in the `after` of every `student.updated` event, so returning the blob
 * would route around the field mask through the one table nobody thinks of as
 * a way to read student records.
 *
 * The registry is deliberately a closed list, and an entity type missing from
 * it has its values withheld rather than shown. A table added next month must
 * not become readable here before somebody has decided what of it may be read;
 * failing open would make this endpoint a slow leak of every future schema.
 */
const READABLE: Readonly<Record<string, string>> = {
  student: 'student_records',
  student_guardian: 'student_records',
  attendance_mark: 'attendance',
  attendance_batch: 'attendance',
  branch: 'roles_audit',
  role: 'roles_audit',
  role_grant: 'roles_audit',
  app_user: 'roles_audit',
};

interface DetailRow {
  id: string;
  occurred_at: Date;
  action: string;
  entity_type: string;
  entity_id: string | null;
  actor_label: string | null;
  actor_role: string | null;
  actor_kind: string;
  summary: string | null;
  reason: string | null;
  impersonated_by_label: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

@Injectable()
export class AuditDetailService {
  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
  ) {}

  async detail(tenantId: string, userId: string, id: string): Promise<AuditDetail> {
    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<DetailRow>(
        `SELECT a.id, a.occurred_at, a.action, a.entity_type, a.entity_id,
                a.actor_label, a.actor_role, a.actor_kind, a.summary, a.reason,
                a.impersonated_by_label, a.before, a.after
           FROM audit_event a
          WHERE a.id = $1`,
        [id],
      );
      return rows[0] ?? null;
    });

    // Row level security has already made another school's events invisible,
    // so "not found" here is the honest answer for both a missing event and
    // one belonging to somebody else - and telling those apart is exactly the
    // thing an audit endpoint must not help anyone do.
    if (!row) throw new NotFoundException('No such audit event.');

    const base = {
      id: row.id,
      occurredAt: row.occurred_at.toISOString(),
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      actorLabel: row.actor_label,
      actorRole: row.actor_role,
      actorKind: row.actor_kind,
      summary: row.summary,
      reason: row.reason,
      impersonatedBy: row.impersonated_by_label,
      hasChanges: row.before !== null || row.after !== null,
    };

    const module = READABLE[row.entity_type];
    if (!module) {
      return {
        ...base,
        changes: [],
        withheldFields: [],
        valuesVisible: false,
        withheldReason: 'unknown_entity',
      };
    }

    const access = await this.permissions.accessTo({ tenantId, userId, module });
    if (!access) {
      // They may read the trail and not this module. The event still shows -
      // that something happened is what a trail is for - but its contents are
      // the module's, not the trail's.
      return {
        ...base,
        changes: [],
        withheldFields: [],
        valuesVisible: false,
        withheldReason: 'no_permission',
      };
    }

    // The reader's own mask, the same one the student list applies. Using a
    // stricter rule here would mean the trail and the record disagreed about
    // what somebody may see, and the trail is where people go to settle
    // disagreements.
    const { changes, withheld } = diff(row.before, row.after, new Set(access.deniedFields));

    return {
      ...base,
      changes,
      withheldFields: withheld.map(camel),
      valuesVisible: true,
      withheldReason: null,
    };
  }
}

/**
 * What changed, with the reader's mask applied to both sides.
 *
 * A withheld field is reported as withheld and never as changed. Saying "the
 * medical notes changed, but not what to" sounds cautious and is not: on a
 * trail anyone in the school may read, it publishes that a particular child
 * had a medical note edited on a particular afternoon, which is most of what
 * the mask was hiding.
 */
function diff(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  denied: ReadonlySet<string>,
): { changes: FieldChange[]; withheld: string[] } {
  const fields = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  const changes: FieldChange[] = [];
  const withheld: string[] = [];

  for (const field of [...fields].sort()) {
    if (denied.has(field)) {
      withheld.push(field);
      continue;
    }
    const from = before?.[field];
    const to = after?.[field];
    if (same(from, to)) continue;

    const change: FieldChange = { field: camel(field) };
    if (before) change.before = from ?? null;
    if (after) change.after = to ?? null;
    changes.push(change);
  }

  return { changes, withheld };
}

/** Structural, because a jsonb blob holds objects and arrays as well as scalars. */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** medical_notes -> medicalNotes, so the diff speaks the API's vocabulary. */
const camel = (column: string): string =>
  column.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
