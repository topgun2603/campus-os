import { BadRequestException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import type { AuditEntry, AuditPage, ExportAuditQuery, SearchAuditQuery } from './audit.dto';
import { csvOf } from '../careers/careers-pipeline';

/** The most rows one download holds. More is refused, so a person narrows the dates. */
export const EXPORT_CEILING = 50_000;
const DEFAULT_EXPORT_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

const DEFAULT_LIMIT = 50;

interface Row {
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
  has_changes: boolean;
  /**
   * The timestamp as Postgres holds it, for the cursor.
   *
   * Not derived from `occurred_at` in JavaScript: a Date carries milliseconds
   * and Postgres stores microseconds, so a cursor built from one silently
   * rounds down and the next page starts too late - skipping every row inside
   * the same millisecond. Rare locally, ordinary on a fast machine writing
   * several events at once.
   */
  cursor_at: string;
}

/**
 * Reading the trail we have been writing since S1-DAT-04.
 *
 * Two things about this endpoint are unusual enough to say out loud.
 *
 * It pages by cursor, not by page number. audit_event is an append-only,
 * monthly-partitioned time series that only grows, and OFFSET makes the
 * database count and discard everything it skips - page 400 of a year's trail
 * would scan the year. A cursor is also stable while new events arrive, where
 * `page=2` quietly shifts under a reader as the school works.
 *
 * It does not return `before` and `after`. Those blobs are whole rows, and a
 * row can contain fields a role is masked from - a student's medical notes sit
 * in the `after` of every student.updated event. Returning them here would
 * route around the field mask through the one table nobody thinks of as a way
 * to read student records. Rendering a diff needs mask-aware work of its own,
 * which is S1-API-10.
 */
@Injectable()
export class AuditService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  async search(tenantId: string, userId: string, query: SearchAuditQuery): Promise<AuditPage> {
    const limit = query.limit ?? DEFAULT_LIMIT;
    const where: string[] = [];
    const params: unknown[] = [];

    // Branch narrowing. Anyone whose grants are branch-scoped sees their own
    // branches' events and not the school-wide ones - a governance screen is
    // exactly where a too-wide read matters most, so it fails closed.
    const reach = await this.scope.studentScope(tenantId, userId);
    if (!reach.everyone) {
      if (!reach.branchIds.length) return { items: [], nextCursor: null };
      params.push(reach.branchIds);
      where.push(`a.branch_id = ANY($${params.length}::uuid[])`);
    }

    filterClauses(query, where, params);

    if (query.cursor) {
      const { occurredAt, id } = decodeCursor(query.cursor);
      params.push(occurredAt, id);
      // Newest first, so the next page is everything strictly older. The id
      // breaks ties, because events written in one transaction share a
      // timestamp and a cursor on time alone would skip or repeat them.
      where.push(`(a.occurred_at, a.id) < ($${params.length - 1}, $${params.length})`);
    }

    // One more than asked for: whether another page exists is answered by
    // whether it came back, not by a second count over a partitioned table.
    params.push(limit + 1);

    const rows = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<Row>(
        `SELECT a.id, a.occurred_at, a.action, a.entity_type, a.entity_id,
                a.actor_label, a.actor_role, a.actor_kind, a.summary, a.reason,
                a.impersonated_by_label,
                (a.before IS NOT NULL OR a.after IS NOT NULL) AS has_changes,
                a.occurred_at::text AS cursor_at
           FROM audit_event a
          ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
          ORDER BY a.occurred_at DESC, a.id DESC
          LIMIT $${params.length}`,
        params,
      );
      return result.rows;
    });

    const page = rows.slice(0, limit);
    const last = page.at(-1);

    return {
      items: page.map(present),
      nextCursor: rows.length > limit && last ? encodeCursor(last.cursor_at, last.id) : null,
    };
  }

  /**
   * The trail as a spreadsheet, filtered the way the screen is (S4-API-81).
   *
   * The summary columns of the list and nothing else: before and after are
   * whole rows and stay behind the field mask. The read and the
   * `audit.exported` event share one transaction, so a download that left no
   * trace cannot happen - and a refusal rolls the event back with it.
   */
  async exportCsv(
    tenantId: string,
    userId: string,
    query: ExportAuditQuery,
  ): Promise<{ csv: string; filename: string }> {
    const now = Date.now();
    const to = query.to ?? (query.from ? undefined : new Date(now).toISOString());
    const from = query.from ?? (query.to ? undefined : new Date(now - DEFAULT_EXPORT_DAYS * DAY_MS).toISOString());
    const filters = { ...query, ...(from ? { from } : {}), ...(to ? { to } : {}) };

    const where: string[] = [];
    const params: unknown[] = [];
    const reach = await this.scope.studentScope(tenantId, userId);
    if (!reach.everyone) {
      if (!reach.branchIds.length) return { csv: csvOf(EXPORT_HEADER, []), filename: filenameOf(from, to) };
      params.push(reach.branchIds);
      where.push(`a.branch_id = ANY($${params.length}::uuid[])`);
    }
    filterClauses(filters, where, params);
    params.push(EXPORT_CEILING + 1);

    const rows = await this.db.mutate(async (client, audit) => {
      const result = await client.query<Row>(
        `SELECT a.id, a.occurred_at, a.action, a.entity_type, a.entity_id,
                a.actor_label, a.actor_role, a.actor_kind, a.summary
           FROM audit_event a
          ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
          ORDER BY a.occurred_at DESC, a.id DESC
          LIMIT $${params.length}`,
        params,
      );
      if (result.rows.length > EXPORT_CEILING) {
        throw new UnprocessableEntityException(
          `More than ${EXPORT_CEILING.toLocaleString('en-IN')} events match. Narrow the dates and download again.`,
        );
      }
      audit({
        action: 'audit.exported',
        entityType: 'audit_event',
        summary: `Downloaded ${result.rows.length} audit events as CSV`,
        after: { filters, rows: result.rows.length },
      });
      return result.rows;
    });

    return {
      csv: csvOf(
        EXPORT_HEADER,
        rows.map((r) => [
          r.occurred_at.toISOString(), r.action, r.entity_type, r.entity_id, r.actor_label, r.actor_role, r.actor_kind, r.summary,
        ]),
      ),
      filename: filenameOf(from, to),
    };
  }
}

/** The filters the list and the download share. */
function filterClauses(
  query: Pick<SearchAuditQuery, 'entity' | 'entityId' | 'actor' | 'from' | 'to'>,
  where: string[],
  params: unknown[],
): void {
  if (query.entity) {
    params.push(query.entity);
    where.push(`a.entity_type = $${params.length}`);
  }
  if (query.entityId) {
    params.push(query.entityId);
    where.push(`a.entity_id = $${params.length}`);
  }
  if (query.actor) {
    params.push(query.actor);
    where.push(`a.actor_user_id = $${params.length}`);
  }
  if (query.from) {
    params.push(query.from);
    where.push(`a.occurred_at >= $${params.length}`);
  }
  if (query.to) {
    params.push(query.to);
    where.push(`a.occurred_at < $${params.length}`);
  }
}

function present(row: Row): AuditEntry {
  return {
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
    hasChanges: row.has_changes,
  };
}

/**
 * Opaque, so that nobody builds a client that constructs one by hand and then
 * depends on the ordering never changing.
 */
function encodeCursor(occurredAt: string, id: string): string {
  return Buffer.from(`${occurredAt}|${id}`).toString('base64url');
}

function decodeCursor(cursor: string): { occurredAt: string; id: string } {
  // A Postgres timestamp renders as "2026-09-06 11:09:47.123456+00", which has
  // a space rather than a T. Splitting on '|' keeps both halves intact.
  const [occurredAt, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  if (!occurredAt || !id || Number.isNaN(Date.parse(occurredAt))) {
    throw new BadRequestException('That cursor is not one of ours.');
  }
  return { occurredAt, id };
}

const EXPORT_HEADER = ['occurredAt', 'action', 'entityType', 'entityId', 'actorLabel', 'actorRole', 'actorKind', 'summary'];

function filenameOf(from: string | undefined, to: string | undefined): string {
  const day = (value: string | undefined): string => (value ? value.slice(0, 10) : 'start');
  return `audit-${day(from)}-${day(to)}.csv`;
}
