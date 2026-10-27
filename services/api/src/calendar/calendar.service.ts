import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { isSupportSession, ScopeService } from '../authz/scope.service';
import { schoolDay } from '../dash/dash.service';
import type {
  CalendarEntry,
  CampusWeek,
  CalendarQuery,
  CreateCalendarEntry,
  SchoolCalendar,
  SetWeeklyOff,
  UpdateCalendarEntry,
} from './calendar.dto';

interface EntryRow {
  id: string;
  branch_id: string;
  kind: CalendarEntry['kind'];
  title: string;
  note: string | null;
  starts_on: string;
  ends_on: string;
  school_closed: boolean;
  updated_at: Date;
}

const COLUMNS = `id, branch_id, kind, title, note,
                 to_char(starts_on, 'YYYY-MM-DD') AS starts_on,
                 to_char(ends_on, 'YYYY-MM-DD') AS ends_on,
                 school_closed, updated_at`;

/** Which campuses somebody belongs to. `everyone` is every campus of the school. */
export interface Membership {
  readonly everyone: boolean;
  readonly branchIds: readonly string[];
}

const NOT_AT_CAMPUS = 'Not permitted at this campus.';
const DEFAULT_BACK_DAYS = 120;
const DEFAULT_AHEAD_DAYS = 365;
const MAX_SPAN_DAYS = 731;

/**
 * The school calendar: holidays, closures, exam days and events, per campus
 * (S3-API-34).
 *
 * **Who reads it is membership, not a module.** A holiday is the least
 * private fact a school has - it is on the gate - and the people who need it
 * have nothing else in common: a parent holds attendance R, a pupil holds no
 * attendance cell at all, and an accountant who wants to know whether the
 * fee counter is open holds neither. So reading takes no permission cell,
 * like /v1/me: a person reads the calendars of the campuses they belong to,
 * and "belong" is the rows that already say so - a staff grant's campus (or
 * every campus, for a grant with none), the campus of each child they are a
 * guardian of, and the campus of their own student record. Nobody reaches
 * another school's: row level security sees to that before any of this runs.
 *
 * **Who writes it is a cell and a reach.** attendance W, because the calendar
 * is what decides whether a day's register is owed, and a grant that reaches
 * the whole campus - no scope, or no branch at all. A class teacher holds
 * attendance W for their own sections, and their grant narrows to them, so
 * they cannot close the school; the principal can. Both halves are rows a
 * school authors, and neither is a role name.
 *
 * Every write is audited in its transaction, with what the entry said before.
 */
@Injectable()
export class CalendarService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  /** Today at the school. A method so a test could stand it on a known day. */
  today(): string {
    return schoolDay(new Date());
  }

  /**
   * The campuses somebody belongs to, read from their live rows.
   *
   * A grant that narrows to one's own children or one's own record is not
   * membership of a campus - a parent's grant usually names no branch, and
   * read as a staff grant it would hand them every campus of the school - so
   * those contribute the children's and the record's campuses instead.
   */
  async membership(tenantId: string, userId: string): Promise<Membership> {
    if (isSupportSession()) return { everyone: true, branchIds: [] };

    return this.db.withTenant(tenantId, async (client) => {
      const { rows: grants } = await client.query<{
        branch_id: string | null;
        scope: Record<string, unknown> | null;
      }>(
        `SELECT branch_id, scope FROM role_grant
          WHERE user_id = $1
            AND valid_from <= now()
            AND (valid_until IS NULL OR valid_until > now())`,
        [userId],
      );
      let everyone = false;
      const branchIds = new Set<string>();
      for (const grant of grants) {
        if (familyOnly(grant.scope)) continue;
        if (grant.branch_id) branchIds.add(grant.branch_id);
        else everyone = true;
      }

      const { rows: own } = await client.query<{ branch_id: string }>(
        `SELECT DISTINCT s.branch_id FROM student s
          WHERE s.user_id = $1
             OR EXISTS (SELECT 1 FROM student_guardian sg
                         WHERE sg.student_id = s.id AND sg.user_id = $1)`,
        [userId],
      );
      for (const row of own) branchIds.add(row.branch_id);

      return { everyone, branchIds: [...branchIds] };
    });
  }

  async read(tenantId: string, userId: string, query: CalendarQuery): Promise<SchoolCalendar> {
    const today = this.today();
    const from = query.from ?? addDays(today, -DEFAULT_BACK_DAYS);
    const to = query.to ?? addDays(today, DEFAULT_AHEAD_DAYS);
    for (const [field, value] of [
      ['from', from],
      ['to', to],
    ] as const) {
      if (!realDay(value)) throw new BadRequestException(`${field} is not a day on the calendar.`);
    }
    if (to < from) throw new BadRequestException('to is before from.');
    if (daysBetween(from, to) > MAX_SPAN_DAYS) {
      throw new BadRequestException(`Ask for at most ${MAX_SPAN_DAYS} days at a time.`);
    }

    const member = await this.membership(tenantId, userId);

    return this.db.withTenant(tenantId, async (client) => {
      // The campuses in view: the caller's, narrowed to the one asked for. A
      // campus they do not belong to narrows to none rather than refusing,
      // the same answer as one that does not exist.
      const { rows: campuses } = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM branch
          WHERE ($1::boolean OR id = ANY($2::uuid[]))
            AND ($3::uuid IS NULL OR id = $3::uuid)
          ORDER BY name, id`,
        [member.everyone, member.branchIds, query.branchId ?? null],
      );
      const { rows } = await client.query<EntryRow>(
        `SELECT ${COLUMNS} FROM school_calendar_entry
          WHERE branch_id = ANY($1::uuid[])
            AND starts_on <= $3::date
            AND ends_on >= $2::date
          ORDER BY starts_on, ends_on, title, id`,
        [campuses.map((c) => c.id), from, to],
      );
      const weeks = await this.weeksOf(client, campuses.map((c) => c.id));
      return { from, to, campuses, entries: rows.map(entryOf), weeks };
    });
  }

  /**
   * What the calendar says about one day, at the campuses somebody belongs
   * to - for the register, which shows a holiday as a holiday rather than as
   * forty unmarked children.
   */
  async onDay(
    tenantId: string,
    userId: string,
    date: string,
    branchIds?: readonly string[],
  ): Promise<CalendarEntry[]> {
    if (!realDay(date)) return [];
    const member = await this.membership(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<EntryRow>(
        `SELECT ${COLUMNS} FROM school_calendar_entry
          WHERE ($1::boolean OR branch_id = ANY($2::uuid[]))
            AND ($3::uuid[] IS NULL OR branch_id = ANY($3::uuid[]))
            AND starts_on <= $4::date AND ends_on >= $4::date
          ORDER BY starts_on, title, id`,
        [member.everyone, member.branchIds, branchIds ?? null, date],
      );
      return rows.map(entryOf);
    });
  }

  /** The weekly off days of these campuses, in the order given. */
  private async weeksOf(client: PoolClient, branchIds: readonly string[]): Promise<CampusWeek[]> {
    if (!branchIds.length) return [];
    const { rows } = await client.query<{ branch_id: string; off_days: number[]; configured: boolean }>(
      `SELECT b.id AS branch_id, campus_off_days(b.id) AS off_days,
              EXISTS (SELECT 1 FROM campus_weekly_off w WHERE w.branch_id = b.id) AS configured
         FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, n)
         JOIN branch b ON b.id = o.id
        ORDER BY o.n`,
      [branchIds],
    );
    return rows.map((r) => ({ branchId: r.branch_id, offDays: r.off_days, configured: r.configured }));
  }

  /**
   * Says which weekdays a campus never opens (S3-API-46).
   *
   * Needs what the calendar's entries need: attendance W and a grant that
   * reaches the whole campus. Replaces the list; saying what is already
   * recorded writes nothing and records nothing, so a retried save is not an
   * edit. A change is audited with what the week said before.
   */
  async setWeeklyOff(tenantId: string, userId: string, body: SetWeeklyOff): Promise<CampusWeek> {
    await this.mayWriteAt(tenantId, userId, body.branchId);
    const offDays = [...new Set(body.offDays)].sort((a, b) => a - b);

    const current = await this.db.withTenant(tenantId, (client) =>
      this.weeksOf(client, [body.branchId]).then((weeks) => weeks[0]),
    );
    if (!current) throw new ForbiddenException(NOT_AT_CAMPUS);
    if (current.configured && sameDays(current.offDays, offDays)) return current;

    const label = actorLabel();
    return this.db.mutate(async (client, audit) => {
      const before = (await this.weeksOf(client, [body.branchId]))[0] as CampusWeek;
      await client.query(
        `INSERT INTO campus_weekly_off (tenant_id, branch_id, off_days, updated_by_label)
         VALUES ($1, $2, $3::smallint[], $4)
         ON CONFLICT (tenant_id, branch_id)
         DO UPDATE SET off_days = excluded.off_days, updated_by_label = excluded.updated_by_label`,
        [tenantId, body.branchId, offDays, label],
      );
      const after: CampusWeek = { branchId: body.branchId, offDays, configured: true };
      audit({
        action: 'calendar.weekly_off_changed',
        entityType: 'campus_weekly_off',
        entityId: body.branchId,
        branchId: body.branchId,
        summary: `Weekly off days changed from ${describeDays(before.offDays)} to ${describeDays(offDays)}`,
        before: { offDays: before.offDays, configured: before.configured },
        after: { offDays, configured: true },
      });
      return after;
    });
  }

  async create(tenantId: string, userId: string, body: CreateCalendarEntry): Promise<CalendarEntry> {
    const startsOn = body.startsOn;
    const endsOn = body.endsOn ?? body.startsOn;
    checkSpan(startsOn, endsOn);
    const title = body.title.trim();
    const note = body.note?.trim() || null;
    if (!title) throw new BadRequestException('A calendar entry needs a title.');
    await this.mayWriteAt(tenantId, userId, body.branchId);

    const label = actorLabel();
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<EntryRow>(
        `INSERT INTO school_calendar_entry
           (tenant_id, branch_id, kind, title, note, starts_on, ends_on,
            created_by_label, updated_by_label)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
         RETURNING ${COLUMNS}`,
        [tenantId, body.branchId, body.kind, title, note, startsOn, endsOn, label],
      );
      const entry = entryOf(rows[0] as EntryRow);
      audit({
        action: 'calendar.entry_added',
        entityType: 'school_calendar_entry',
        entityId: entry.id,
        branchId: entry.branchId,
        summary: `${describe(entry)} was added to the calendar`,
        after: snapshot(entry),
      });
      return entry;
    });
  }

  async update(
    tenantId: string,
    userId: string,
    entryId: string,
    body: UpdateCalendarEntry,
  ): Promise<CalendarEntry> {
    const current = await this.find(tenantId, entryId);
    await this.mayWriteAt(tenantId, userId, current.branchId);

    const next = {
      kind: body.kind ?? current.kind,
      title: body.title === undefined ? current.title : body.title.trim(),
      note: body.note === undefined ? current.note : body.note?.trim() || null,
      startsOn: body.startsOn ?? current.startsOn,
      // A new start with no new end moves the entry and keeps its length:
      // "Diwali is a day later this year" is one field, not two.
      endsOn:
        body.endsOn ??
        (body.startsOn && realDay(body.startsOn)
          ? addDays(body.startsOn, daysBetween(current.startsOn, current.endsOn))
          : current.endsOn),
    };
    if (!next.title) throw new BadRequestException('A calendar entry needs a title.');
    checkSpan(next.startsOn, next.endsOn);

    const unchanged =
      next.kind === current.kind &&
      next.title === current.title &&
      next.note === current.note &&
      next.startsOn === current.startsOn &&
      next.endsOn === current.endsOn;
    // Saving what is already there writes nothing and records nothing: a
    // retried save is not an edit.
    if (unchanged) return current;

    const label = actorLabel();
    return this.db.mutate(async (client, audit) => {
      const before = await this.locked(client, entryId);
      const { rows } = await client.query<EntryRow>(
        `UPDATE school_calendar_entry
            SET kind = $2, title = $3, note = $4, starts_on = $5, ends_on = $6,
                updated_by_label = $7
          WHERE id = $1
          RETURNING ${COLUMNS}`,
        [entryId, next.kind, next.title, next.note, next.startsOn, next.endsOn, label],
      );
      const entry = entryOf(rows[0] as EntryRow);
      audit({
        action: 'calendar.entry_changed',
        entityType: 'school_calendar_entry',
        entityId: entry.id,
        branchId: entry.branchId,
        summary: `${describe(before)} was changed to ${describe(entry)}`,
        before: snapshot(before),
        after: snapshot(entry),
      });
      return entry;
    });
  }

  /**
   * Takes an entry off the calendar. Idempotent: an entry that is not there
   * is already off it, and a retry whose first reply was lost must not read
   * as a failure - so nothing is written and nothing recorded for it.
   */
  async remove(tenantId: string, userId: string, entryId: string): Promise<void> {
    const current = await this.find(tenantId, entryId).catch((error: unknown) => {
      if (error instanceof NotFoundException) return null;
      throw error;
    });
    if (!current) return;
    await this.mayWriteAt(tenantId, userId, current.branchId);

    try {
      await this.db.mutate(async (client, audit) => {
        const before = await this.locked(client, entryId).catch((error: unknown) => {
          // Removed by somebody else between the read and this transaction.
          // What was asked for is true, and that removal recorded itself.
          throw error instanceof NotFoundException ? new AlreadyGone() : error;
        });
        await client.query('DELETE FROM school_calendar_entry WHERE id = $1', [entryId]);
        audit({
          action: 'calendar.entry_removed',
          entityType: 'school_calendar_entry',
          entityId: entryId,
          branchId: before.branchId,
          summary: `${describe(before)} was taken off the calendar`,
          before: snapshot(before),
        });
      });
    } catch (error) {
      if (!(error instanceof AlreadyGone)) throw error;
    }
  }

  /**
   * Whether somebody may write this campus's calendar: a grant that reaches
   * the campus whole. The permission cell is the guard's; this is the reach.
   * A campus that names nothing here - another school's, a typo - is refused
   * in the same words as one that is somebody else's.
   */
  private async mayWriteAt(tenantId: string, userId: string, branchId: string): Promise<void> {
    const exists = await this.db.withTenant(tenantId, async (client) => {
      const { rowCount } = await client.query('SELECT 1 FROM branch WHERE id = $1', [branchId]);
      return (rowCount ?? 0) > 0;
    });
    if (!exists) throw new ForbiddenException(NOT_AT_CAMPUS);
    const scope = await this.scope.studentScope(tenantId, userId);
    if (!(scope.everyone || scope.branchIds.includes(branchId))) {
      throw new ForbiddenException(NOT_AT_CAMPUS);
    }
  }

  private async find(tenantId: string, entryId: string): Promise<CalendarEntry> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<EntryRow>(
        `SELECT ${COLUMNS} FROM school_calendar_entry WHERE id = $1`,
        [entryId],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such calendar entry.');
      return entryOf(row);
    });
  }

  private async locked(client: PoolClient, entryId: string): Promise<CalendarEntry> {
    const { rows } = await client.query<EntryRow>(
      `SELECT ${COLUMNS} FROM school_calendar_entry WHERE id = $1 FOR UPDATE`,
      [entryId],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException('No such calendar entry.');
    return entryOf(row);
  }
}

/**
 * An entry that went between reading it and locking it. Thrown so the
 * transaction ends with nothing written, which mutate() otherwise refuses.
 */
class AlreadyGone extends Error {
  constructor() {
    super('the calendar entry is already gone');
    this.name = 'AlreadyGone';
  }
}

/**
 * A grant whose scope narrows to one's own children or one's own record, and
 * to nothing a member of staff is narrowed by. Such a grant is about a family,
 * not about working at a campus.
 */
function familyOnly(scope: Record<string, unknown> | null): boolean {
  if (!scope) return false;
  const family = scope['own_children'] === true || scope['own_record'] === true;
  const staff =
    scope['own_sections'] === true ||
    (Array.isArray(scope['class_ids']) && scope['class_ids'].length > 0) ||
    (Array.isArray(scope['subject_ids']) && scope['subject_ids'].length > 0);
  return family && !staff;
}

function entryOf(row: EntryRow): CalendarEntry {
  return {
    id: row.id,
    branchId: row.branch_id,
    kind: row.kind,
    title: row.title,
    note: row.note,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    schoolClosed: row.school_closed,
    updatedAt: row.updated_at.toISOString(),
  };
}

function snapshot(entry: CalendarEntry) {
  return {
    kind: entry.kind,
    title: entry.title,
    note: entry.note,
    startsOn: entry.startsOn,
    endsOn: entry.endsOn,
  };
}

function describe(entry: Pick<CalendarEntry, 'kind' | 'title' | 'startsOn' | 'endsOn'>): string {
  const days = entry.startsOn === entry.endsOn ? entry.startsOn : `${entry.startsOn} to ${entry.endsOn}`;
  return `${entry.kind.replace('_', '-')} "${entry.title}" (${days})`;
}

const WEEKDAY_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function describeDays(days: readonly number[]): string {
  return days.length ? days.map((d) => WEEKDAY_NAMES[d]).join(', ') : 'none';
}

function sameDays(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((d, i) => d === b[i]);
}

function actorLabel(): string {
  const context = currentContext();
  const label = context?.actorLabel ?? context?.userId;
  if (!label) throw new ForbiddenException('Not permitted.');
  return label;
}

/** YYYY-MM-DD that names a day that exists: not 2026-02-30. */
function realDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function checkSpan(startsOn: string, endsOn: string): void {
  if (!realDay(startsOn)) throw new BadRequestException('startsOn is not a day on the calendar.');
  if (!realDay(endsOn)) throw new BadRequestException('endsOn is not a day on the calendar.');
  if (endsOn < startsOn) throw new BadRequestException('endsOn is before startsOn.');
  // The table's own limit, said in words rather than as a constraint name.
  if (daysBetween(startsOn, endsOn) >= 366) {
    throw new BadRequestException('A calendar entry covers less than a year.');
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
