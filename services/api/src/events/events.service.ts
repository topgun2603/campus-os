import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { PermissionService } from '../authz/permission.service';
import { ScopeService } from '../authz/scope.service';
import { NotificationsService } from '../notifications/notifications.service';
import { schoolDay } from '../dash/dash.service';
import type {
  AudienceInput,
  CancelEvent,
  CreateEvent,
  EventList,
  EventsQuery,
  SchoolEvent,
  UpdateEvent,
} from './events.dto';

interface EventRow {
  id: string;
  branch_id: string;
  title: string;
  description: string | null;
  location: string | null;
  starts_on: string;
  ends_on: string;
  starts_at: string | null;
  ends_at: string | null;
  class_id: string | null;
  section_id: string | null;
  audience_label: string | null;
  status: SchoolEvent['status'];
  published_at: Date | null;
  cancelled_at: Date | null;
  cancel_reason: string | null;
  updated_at: Date;
}

const COLUMNS = `e.id, e.branch_id, e.title, e.description, e.location,
                 to_char(e.starts_on, 'YYYY-MM-DD') AS starts_on,
                 to_char(e.ends_on, 'YYYY-MM-DD') AS ends_on,
                 to_char(e.starts_at, 'HH24:MI') AS starts_at,
                 to_char(e.ends_at, 'HH24:MI') AS ends_at,
                 e.class_id, e.section_id,
                 CASE WHEN e.section_id IS NOT NULL THEN
                        (SELECT c.name || ' ' || sec.name FROM section sec
                           JOIN class c ON c.id = sec.class_id WHERE sec.id = e.section_id)
                      WHEN e.class_id IS NOT NULL THEN
                        (SELECT c.name FROM class c WHERE c.id = e.class_id)
                 END AS audience_label,
                 e.status, e.published_at, e.cancelled_at, e.cancel_reason, e.updated_at`;

const NOT_FOR_AUDIENCE = 'Not permitted for this audience.';
const MAX_SPAN_DAYS = 366;

/**
 * Whom an event reaches, for one person: the audiences they may see.
 *
 * `wholeBranchIds` are campuses their grant covers whole, where every audience
 * is theirs. The rest is what their children, their own record or their
 * sections put them in: the campuses, classes and sections of the pupils they
 * reach. A guardian of a Grade 8 B pupil reaches the campus, Grade 8 and 8 B,
 * and so an event for 8 A is not theirs.
 */
export interface EventReach {
  readonly everyone: boolean;
  readonly wholeBranchIds: readonly string[];
  readonly branchIds: readonly string[];
  readonly classIds: readonly string[];
  readonly sectionIds: readonly string[];
}

/**
 * The SQL that says an event row (or a tombstone, which records the same
 * three columns) is within a reach. `add` registers a parameter and returns
 * its placeholder, so the sync feed can number them its own way.
 */
export function audienceSql(
  reach: EventReach,
  alias: string,
  add: (value: unknown, cast: string) => string,
): string {
  if (reach.everyone) return 'TRUE';
  const parts: string[] = [];
  if (reach.wholeBranchIds.length) {
    parts.push(`${alias}.branch_id = ANY(${add(reach.wholeBranchIds, '::uuid[]')})`);
  }
  if (reach.branchIds.length) {
    parts.push(
      `(${alias}.class_id IS NULL AND ${alias}.section_id IS NULL AND ` +
        `${alias}.branch_id = ANY(${add(reach.branchIds, '::uuid[]')}))`,
    );
  }
  if (reach.classIds.length) {
    parts.push(`(${alias}.section_id IS NULL AND ${alias}.class_id = ANY(${add(reach.classIds, '::uuid[]')}))`);
  }
  if (reach.sectionIds.length) {
    parts.push(`${alias}.section_id = ANY(${add(reach.sectionIds, '::uuid[]')})`);
  }
  return parts.length ? `(${parts.join(' OR ')})` : 'FALSE';
}

/**
 * Events: what a campus puts on for a class, a section or itself, and
 * publishes to the parent and student apps (S4-API-04).
 *
 * **Who reads.** `events` R, narrowed by the grant exactly as the student
 * rule is: a parent's grant reaches their children, a pupil's their own
 * record, a class teacher's their sections, a principal's the school. A
 * reader without W sees published events only; drafts and cancelled events are
 * the writers' business.
 *
 * **Who writes.** `events` W, and the audience must be within the grant's
 * reach: a class teacher can publish to their own section and not to the
 * campus, because a grant narrowed to sections does not reach the campus whole.
 * Publishing to an audience outside one's reach is a 403, naming nothing of the
 * audience.
 *
 * **Publishing** is the one act that tells people. It moves a draft to
 * published, stamps who and when, and - after the transaction commits - queues
 * one notice per guardian and pupil of the audience through their
 * notification preferences (S3-MOB-10). Publishing a published event is a
 * 200 that does nothing: no second audit event, no second notice (and the
 * outbox's dedupe key would hold even if it tried).
 *
 * **Cancelling** a published event takes it out of every phone's feed (0123's
 * tombstone) and tells the audience once. A cancelled event is terminal.
 *
 * Holidays and closures are not here: they are the school calendar's
 * (S3-API-34), which the attendance views already read for closed days. The
 * console draws both on one grid; this service does not duplicate them.
 */
@Injectable()
export class EventsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly permissions: PermissionService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Today at the school. A method so a test could stand it on a known day. */
  today(): string {
    return schoolDay(new Date());
  }

  // -------------------------------------------------------------- reading

  /**
   * The audiences somebody may see, from their live rows. The student rule's
   * answer, widened to what the events need: the campuses, classes and
   * sections of the pupils a person reaches.
   */
  async reach(tenantId: string, userId: string): Promise<EventReach> {
    const scope = await this.scope.studentScope(tenantId, userId);
    if (scope.everyone) {
      return { everyone: true, wholeBranchIds: [], branchIds: [], classIds: [], sectionIds: [] };
    }
    return this.db.withTenant(tenantId, async (client) => {
      const filter = this.scope.studentFilter(scope, userId, 's');
      const { rows } = await client.query<{ branch_id: string; section_id: string; class_id: string }>(
        `SELECT DISTINCT s.branch_id, sec.id AS section_id, sec.class_id
           FROM student s
           JOIN section sec ON sec.id = s.section_id
          WHERE s.status = 'enrolled' AND ${filter.sql}`,
        filter.params,
      );
      const { rows: held } = scope.sectionIds.length
        ? await client.query<{ id: string; class_id: string; branch_id: string }>(
            `SELECT sec.id, sec.class_id, c.branch_id
               FROM section sec JOIN class c ON c.id = sec.class_id
              WHERE sec.id = ANY($1::uuid[])`,
            [scope.sectionIds],
          )
        : { rows: [] };
      return {
        everyone: false,
        wholeBranchIds: [...scope.branchIds].sort(),
        branchIds: unique([...scope.branchIds, ...rows.map((r) => r.branch_id), ...held.map((r) => r.branch_id)]),
        classIds: unique([...rows.map((r) => r.class_id), ...held.map((r) => r.class_id)]),
        sectionIds: unique([...rows.map((r) => r.section_id), ...held.map((r) => r.id)]),
      };
    });
  }

  async list(tenantId: string, userId: string, query: EventsQuery): Promise<EventList> {
    const today = this.today();
    const from = query.from ?? `${today.slice(0, 7)}-01`;
    const to = query.to ?? addDays(from, 30);
    for (const [field, value] of [
      ['from', from],
      ['to', to],
    ] as const) {
      if (!realDay(value)) throw new BadRequestException(`${field} is not a day on the calendar.`);
    }
    if (to < from) throw new BadRequestException('to is before from.');
    if (daysBetween(from, to) > 731) throw new BadRequestException('Ask for at most 731 days at a time.');

    const [reach, writer] = await Promise.all([this.reach(tenantId, userId), this.writes(tenantId, userId)]);
    return this.db.withTenant(tenantId, async (client) => {
      const params: unknown[] = [from, to, query.branchId ?? null];
      const add = (value: unknown, cast: string) => {
        params.push(value);
        return `$${params.length}${cast}`;
      };
      // Readers who do not write see published events and nothing else.
      const statuses = writer ? (query.status ? [query.status] : null) : ['published'];
      const where = [
        'e.starts_on <= $2::date',
        'e.ends_on >= $1::date',
        '($3::uuid IS NULL OR e.branch_id = $3::uuid)',
        audienceSql(reach, 'e', add),
      ];
      if (statuses) where.push(`e.status = ANY(${add(statuses, '::text[]')})`);
      const { rows } = await client.query<EventRow>(
        `SELECT ${COLUMNS} FROM school_event e
          WHERE ${where.join(' AND ')}
          ORDER BY e.starts_on, e.starts_at NULLS FIRST, e.title, e.id`,
        params,
      );
      return { from, to, events: rows.map(eventOf) };
    });
  }

  async get(tenantId: string, userId: string, eventId: string): Promise<SchoolEvent> {
    const [reach, writer] = await Promise.all([this.reach(tenantId, userId), this.writes(tenantId, userId)]);
    return this.db.withTenant(tenantId, async (client) => {
      const params: unknown[] = [eventId];
      const add = (value: unknown, cast: string) => {
        params.push(value);
        return `$${params.length}${cast}`;
      };
      const { rows } = await client.query<EventRow>(
        `SELECT ${COLUMNS} FROM school_event e
          WHERE e.id = $1 AND ${audienceSql(reach, 'e', add)}
            ${writer ? '' : "AND e.status = 'published'"}`,
        params,
      );
      if (!rows[0]) throw new NotFoundException('No such event.');
      return eventOf(rows[0]);
    });
  }

  /** Whether the caller holds W or better on events: they see drafts and cancelled events too. */
  private async writes(tenantId: string, userId: string): Promise<boolean> {
    const access = await this.permissions.accessTo({ tenantId, userId, module: 'events' });
    return access?.level === 'W' || access?.level === 'A';
  }

  // -------------------------------------------------------------- writing

  async create(tenantId: string, userId: string, body: CreateEvent): Promise<SchoolEvent> {
    const startsOn = body.startsOn;
    const endsOn = body.endsOn ?? body.startsOn;
    const times = timesOf(body.startsAt, body.endsAt);
    checkSpan(startsOn, endsOn, times);
    const title = body.title.trim();
    if (!title) throw new BadRequestException('An event needs a title.');
    const audience = await this.resolveAudience(tenantId, body.branchId, body.audience);
    await this.mayReach(tenantId, userId, body.branchId, audience);

    const label = actorLabel();
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO school_event
           (tenant_id, branch_id, title, description, location, starts_on, ends_on,
            starts_at, ends_at, class_id, section_id, created_by_label, updated_by_label)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12)
         RETURNING id`,
        [
          tenantId,
          body.branchId,
          title,
          body.description?.trim() || null,
          body.location?.trim() || null,
          startsOn,
          endsOn,
          times.startsAt,
          times.endsAt,
          audience.classId,
          audience.sectionId,
          label,
        ],
      );
      const event = await this.read(client, rows[0]!.id);
      audit({
        action: 'event.created',
        entityType: 'school_event',
        entityId: event.id,
        branchId: event.branchId,
        summary: `${describe(event)} was drafted`,
        after: snapshot(event),
      });
      return event;
    });
  }

  async update(tenantId: string, userId: string, eventId: string, body: UpdateEvent): Promise<SchoolEvent> {
    const current = await this.find(tenantId, eventId);
    await this.mayReach(tenantId, userId, current.branchId, audienceOf(current));
    if (current.status === 'cancelled') throw new ConflictException('A cancelled event cannot be changed.');

    const audience = body.audience
      ? await this.resolveAudience(tenantId, current.branchId, body.audience)
      : audienceOf(current);
    if (body.audience) await this.mayReach(tenantId, userId, current.branchId, audience);

    const times =
      body.startsAt === undefined && body.endsAt === undefined
        ? { startsAt: current.startsAt, endsAt: current.endsAt }
        : timesOf(
            body.startsAt === undefined ? current.startsAt : body.startsAt,
            body.endsAt === undefined ? current.endsAt : body.endsAt,
          );
    const next = {
      title: body.title === undefined ? current.title : body.title.trim(),
      description: body.description === undefined ? current.description : body.description?.trim() || null,
      location: body.location === undefined ? current.location : body.location?.trim() || null,
      startsOn: body.startsOn ?? current.startsOn,
      // A new start with no new end moves the event and keeps its length.
      endsOn:
        body.endsOn ??
        (body.startsOn && realDay(body.startsOn)
          ? addDays(body.startsOn, daysBetween(current.startsOn, current.endsOn))
          : current.endsOn),
      ...times,
      classId: audience.classId,
      sectionId: audience.sectionId,
    };
    if (!next.title) throw new BadRequestException('An event needs a title.');
    checkSpan(next.startsOn, next.endsOn, times);

    const unchanged =
      next.title === current.title &&
      next.description === current.description &&
      next.location === current.location &&
      next.startsOn === current.startsOn &&
      next.endsOn === current.endsOn &&
      next.startsAt === current.startsAt &&
      next.endsAt === current.endsAt &&
      next.classId === (current.audience.classId ?? null) &&
      next.sectionId === (current.audience.sectionId ?? null);
    // Saving what is already there writes nothing and records nothing.
    if (unchanged) return current;

    const label = actorLabel();
    return this.db.mutate(async (client, audit) => {
      const before = await this.locked(client, eventId);
      if (before.status === 'cancelled') throw new ConflictException('A cancelled event cannot be changed.');
      await client.query(
        `UPDATE school_event
            SET title = $2, description = $3, location = $4, starts_on = $5, ends_on = $6,
                starts_at = $7, ends_at = $8, class_id = $9, section_id = $10, updated_by_label = $11
          WHERE id = $1`,
        [
          eventId,
          next.title,
          next.description,
          next.location,
          next.startsOn,
          next.endsOn,
          next.startsAt,
          next.endsAt,
          next.classId,
          next.sectionId,
          label,
        ],
      );
      const event = await this.read(client, eventId);
      audit({
        action: 'event.changed',
        entityType: 'school_event',
        entityId: event.id,
        branchId: event.branchId,
        summary: `${describe(before)} was changed to ${describe(event)}`,
        before: snapshot(before),
        after: snapshot(event),
      });
      return event;
    });
  }

  /**
   * Draft to published, and the people it concerns are told. Idempotent: an
   * event that is already published is returned as it is, with nothing
   * written, nothing audited and nobody told twice.
   */
  async publish(tenantId: string, userId: string, eventId: string): Promise<SchoolEvent> {
    const current = await this.find(tenantId, eventId);
    await this.mayReach(tenantId, userId, current.branchId, audienceOf(current));
    if (current.status === 'published') return current;
    if (current.status === 'cancelled') throw new ConflictException('A cancelled event cannot be published.');

    const label = actorLabel();
    try {
      const event = await this.db.mutate(async (client, audit) => {
      const before = await this.locked(client, eventId);
      // Published, or called off, by somebody else since the read above.
      if (before.status === 'published') throw new Unchanged(before);
      if (before.status === 'cancelled') throw new ConflictException('A cancelled event cannot be published.');
      await client.query(
        `UPDATE school_event
            SET status = 'published', published_at = now(), published_by_label = $2, updated_by_label = $2
          WHERE id = $1`,
        [eventId, label],
      );
      const event = await this.read(client, eventId);
      audit({
        action: 'event.published',
        entityType: 'school_event',
        entityId: event.id,
        branchId: event.branchId,
        summary: `${describe(event)} was published to ${audienceWords(event)}`,
        before: { status: 'draft' },
        after: { ...snapshot(event), status: 'published' },
      });
      return event;
    });
    // After the commit, and never awaited by the request: nothing here can
    // fail the publish. The outbox's dedupe key makes a retry harmless.
    void this.notifications.eventPublished(tenantId, eventId);
    return event;
    } catch (error) {
      if (error instanceof Unchanged) return error.event;
      throw error;
    }
  }

  /**
   * Calls an event off. A published one leaves every phone's feed and its
   * audience is told once; a draft just stops being one. Idempotent: a
   * cancelled event is returned as it is.
   */
  async cancel(tenantId: string, userId: string, eventId: string, body: CancelEvent): Promise<SchoolEvent> {
    const current = await this.find(tenantId, eventId);
    await this.mayReach(tenantId, userId, current.branchId, audienceOf(current));
    if (current.status === 'cancelled') return current;

    const label = actorLabel();
    const reason = body.reason?.trim() || null;
    try {
    const result = await this.db.mutate(async (client, audit) => {
      const before = await this.locked(client, eventId);
      if (before.status === 'cancelled') throw new Unchanged(before);
      await client.query(
        `UPDATE school_event
            SET status = 'cancelled', cancelled_at = now(), cancelled_by_label = $2,
                cancel_reason = $3, updated_by_label = $2
          WHERE id = $1`,
        [eventId, label, reason],
      );
      const event = await this.read(client, eventId);
      audit({
        action: 'event.cancelled',
        entityType: 'school_event',
        entityId: event.id,
        branchId: event.branchId,
        summary: `${describe(event)} was cancelled`,
        ...(reason ? { reason } : {}),
        before: { status: before.status },
        after: { ...snapshot(event), status: 'cancelled' },
      });
      return { event, wasPublished: before.status === 'published' };
    });
    if (result.wasPublished) void this.notifications.eventCancelled(tenantId, eventId);
    return result.event;
    } catch (error) {
      if (error instanceof Unchanged) return error.event;
      throw error;
    }
  }

  // -------------------------------------------------------------- helpers

  /**
   * An audience as the table keeps it, checked against the campus: the class
   * must be one of this campus's, the section one of this campus's classes.
   * A class or section that is not found - another campus's, another
   * school's, a typo - is the same 400.
   */
  private async resolveAudience(
    tenantId: string,
    branchId: string,
    given: AudienceInput | undefined,
  ): Promise<{ classId: string | null; sectionId: string | null }> {
    const classId = given?.classId ?? null;
    const sectionId = given?.sectionId ?? null;
    if (classId && sectionId) {
      throw new BadRequestException('An event is for a class or a section, not both.');
    }
    return this.db.withTenant(tenantId, async (client) => {
      const { rowCount: campus } = await client.query('SELECT 1 FROM branch WHERE id = $1', [branchId]);
      if (!campus) throw new ForbiddenException(NOT_FOR_AUDIENCE);
      if (classId) {
        const { rowCount } = await client.query('SELECT 1 FROM class WHERE id = $1 AND branch_id = $2', [
          classId,
          branchId,
        ]);
        if (!rowCount) throw new BadRequestException('That class is not at this campus.');
      }
      if (sectionId) {
        const { rowCount } = await client.query(
          `SELECT 1 FROM section sec JOIN class c ON c.id = sec.class_id
            WHERE sec.id = $1 AND c.branch_id = $2`,
          [sectionId, branchId],
        );
        if (!rowCount) throw new BadRequestException('That section is not at this campus.');
      }
      return { classId, sectionId };
    });
  }

  /**
   * Whether the caller's grant reaches this audience: the permission cell is
   * the guard's, this is the reach. A campus audience needs the campus whole; a
   * class needs the campus whole or every section of the class; a section needs
   * the campus whole or that section.
   */
  private async mayReach(
    tenantId: string,
    userId: string,
    branchId: string,
    audience: { classId: string | null; sectionId: string | null },
  ): Promise<void> {
    const scope = await this.scope.studentScope(tenantId, userId);
    if (scope.everyone || scope.branchIds.includes(branchId)) return;
    if (audience.sectionId && scope.sectionIds.includes(audience.sectionId)) return;
    if (audience.classId) {
      const sections = await this.db.withTenant(tenantId, async (client) => {
        const { rows } = await client.query<{ id: string }>('SELECT id FROM section WHERE class_id = $1', [
          audience.classId,
        ]);
        return rows.map((r) => r.id);
      });
      if (sections.length && sections.every((id) => scope.sectionIds.includes(id))) return;
    }
    throw new ForbiddenException(NOT_FOR_AUDIENCE);
  }

  private async find(tenantId: string, eventId: string): Promise<SchoolEvent> {
    return this.db.withTenant(tenantId, (client) => this.read(client, eventId));
  }

  private async read(client: PoolClient, eventId: string): Promise<SchoolEvent> {
    const { rows } = await client.query<EventRow>(`SELECT ${COLUMNS} FROM school_event e WHERE e.id = $1`, [eventId]);
    if (!rows[0]) throw new NotFoundException('No such event.');
    return eventOf(rows[0]);
  }

  private async locked(client: PoolClient, eventId: string): Promise<SchoolEvent> {
    await client.query('SELECT 1 FROM school_event WHERE id = $1 FOR UPDATE', [eventId]);
    return this.read(client, eventId);
  }
}

function eventOf(row: EventRow): SchoolEvent {
  return {
    id: row.id,
    branchId: row.branch_id,
    title: row.title,
    description: row.description,
    location: row.location,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    audience: {
      kind: row.section_id ? 'section' : row.class_id ? 'class' : 'campus',
      classId: row.class_id,
      sectionId: row.section_id,
      label: row.audience_label,
    },
    status: row.status,
    publishedAt: row.published_at ? row.published_at.toISOString() : null,
    cancelledAt: row.cancelled_at ? row.cancelled_at.toISOString() : null,
    cancelReason: row.cancel_reason,
    updatedAt: row.updated_at.toISOString(),
  };
}

function audienceOf(event: SchoolEvent): { classId: string | null; sectionId: string | null } {
  return { classId: event.audience.classId, sectionId: event.audience.sectionId };
}

function audienceWords(event: SchoolEvent): string {
  return event.audience.label ?? 'the whole campus';
}

function snapshot(event: SchoolEvent) {
  return {
    title: event.title,
    description: event.description,
    location: event.location,
    startsOn: event.startsOn,
    endsOn: event.endsOn,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    audience: event.audience.kind,
    classId: event.audience.classId,
    sectionId: event.audience.sectionId,
  };
}

function describe(event: Pick<SchoolEvent, 'title' | 'startsOn' | 'endsOn'>): string {
  const days = event.startsOn === event.endsOn ? event.startsOn : `${event.startsOn} to ${event.endsOn}`;
  return `Event "${event.title}" (${days})`;
}

function actorLabel(): string {
  const context = currentContext();
  const label = context?.actorLabel ?? context?.userId;
  if (!label) throw new ForbiddenException('Not permitted.');
  return label;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

/** Both times or neither. */
function timesOf(
  startsAt: string | null | undefined,
  endsAt: string | null | undefined,
): { startsAt: string | null; endsAt: string | null } {
  const from = startsAt ?? null;
  const to = endsAt ?? null;
  if ((from === null) !== (to === null)) {
    throw new BadRequestException('Give both a start time and an end time, or neither.');
  }
  return { startsAt: from, endsAt: to };
}

/** YYYY-MM-DD that names a day that exists: not 2026-02-30. */
function realDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function checkSpan(
  startsOn: string,
  endsOn: string,
  times: { startsAt: string | null; endsAt: string | null },
): void {
  if (!realDay(startsOn)) throw new BadRequestException('startsOn is not a day on the calendar.');
  if (!realDay(endsOn)) throw new BadRequestException('endsOn is not a day on the calendar.');
  if (endsOn < startsOn) throw new BadRequestException('endsOn is before startsOn.');
  if (daysBetween(startsOn, endsOn) >= MAX_SPAN_DAYS) {
    throw new BadRequestException('An event covers less than a year.');
  }
  if (times.startsAt && times.endsAt && startsOn === endsOn && times.endsAt <= times.startsAt) {
    throw new BadRequestException('An event ends after it starts.');
  }
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * The event was already where the caller wanted it, found under the row lock.
 * Thrown so the transaction ends with nothing written, which mutate() otherwise
 * refuses, and caught to answer with the event as it is.
 */
class Unchanged extends Error {
  constructor(readonly event: SchoolEvent) {
    super('the event is already there');
    this.name = 'Unchanged';
  }
}
