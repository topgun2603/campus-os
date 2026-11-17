import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type {
  AmendEntry,
  AmendPeriod,
  CreateEntry,
  CreatePeriod,
  GridQuery,
  Period,
  PeriodKind,
  PeriodQuery,
  TimetableEntry,
  TimetableGrid,
} from './timetable.dto';
import { guarded, one } from './timetable.errors';

interface PeriodRow {
  id: string;
  branch_id: string;
  academic_year: string;
  ordinal: number;
  name: string;
  starts_at: string;
  ends_at: string;
  kind: PeriodKind;
}

interface EntryRow {
  id: string;
  branch_id: string;
  section_id: string;
  section_label: string;
  period_id: string;
  day_of_week: number;
  subject_id: string | null;
  subject_name: string | null;
  teacher_staff_id: string | null;
  teacher_name: string | null;
  room: string | null;
}

export const PERIOD_COLUMNS = `id, branch_id, academic_year, ordinal, name,
  to_char(starts_at, 'HH24:MI') AS starts_at, to_char(ends_at, 'HH24:MI') AS ends_at, kind`;

/** A lesson with the names the grid prints, so the screen makes one call. */
const ENTRY_SELECT = `
  SELECT e.id, e.branch_id, e.section_id, c.name || '-' || sec.name AS section_label,
         e.period_id, e.day_of_week, e.subject_id, sub.name AS subject_name,
         e.teacher_staff_id, st.full_name AS teacher_name, e.room
    FROM timetable_entry e
    JOIN section sec ON sec.id = e.section_id
    JOIN class c ON c.id = sec.class_id
    JOIN period p ON p.id = e.period_id
    LEFT JOIN subject sub ON sub.id = e.subject_id
    LEFT JOIN staff st ON st.id = e.teacher_staff_id`;

export const toPeriod = (row: PeriodRow): Period => ({
  id: row.id,
  branchId: row.branch_id,
  academicYear: row.academic_year,
  ordinal: row.ordinal,
  name: row.name,
  startsAt: row.starts_at,
  endsAt: row.ends_at,
  kind: row.kind,
});

const toEntry = (row: EntryRow): TimetableEntry => ({
  id: row.id,
  branchId: row.branch_id,
  sectionId: row.section_id,
  sectionLabel: row.section_label,
  periodId: row.period_id,
  dayOfWeek: row.day_of_week,
  subjectId: row.subject_id,
  subjectName: row.subject_name,
  teacherStaffId: row.teacher_staff_id,
  teacherName: row.teacher_name,
  room: row.room,
});

/**
 * The bell schedule and the weekly grid, read and written by hand.
 *
 * The solver writes nothing here: a solved week arrives as a proposal and is
 * committed by ProposalsService. What this service writes is what a person
 * types into the grid - one lesson moved, one teacher swapped - and the
 * schema's unique keys refuse the clashes, so a hand-edited grid gets the same
 * floor a solved one does.
 *
 * A lesson's campus is never taken from the caller. It is the section's, read
 * here and written onto the row, so a lesson in 8-A cannot claim to be at a
 * campus 8-A is not at - the gap S3-DAT-05 closes in the schema is closed in
 * this API already.
 */
@Injectable()
export class TimetableService {
  constructor(private readonly db: DatabaseService) {}

  // ---------------------------------------------------------------- periods

  async periods(tenantId: string, query: PeriodQuery): Promise<Period[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<PeriodRow>(
        `SELECT ${PERIOD_COLUMNS} FROM period
          WHERE branch_id = $1 AND academic_year = $2
          ORDER BY starts_at`,
        [query.branchId, query.academicYear],
      );
      return rows.map(toPeriod);
    });
  }

  async createPeriod(body: CreatePeriod): Promise<Period> {
    if (body.endsAt <= body.startsAt) {
      throw new BadRequestException('A period has to end after it starts.');
    }
    return this.db.mutate(async (client, audit) => {
      const { rows } = await guarded(() =>
        client.query<PeriodRow>(
          `INSERT INTO period (tenant_id, branch_id, academic_year, ordinal, name, starts_at, ends_at, kind)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7)
           RETURNING ${PERIOD_COLUMNS}`,
          [
            body.branchId,
            body.academicYear,
            body.ordinal,
            body.name.trim(),
            body.startsAt,
            body.endsAt,
            body.kind ?? 'teaching',
          ],
        ),
      );
      const period = toPeriod(rows[0] as PeriodRow);
      audit({
        action: 'timetable.period_created',
        entityType: 'period',
        entityId: period.id,
        branchId: period.branchId,
        after: period,
      });
      return period;
    });
  }

  async amendPeriod(id: string, body: AmendPeriod): Promise<Period> {
    return this.db.mutate(async (client, audit) => {
      const before = toPeriod(
        await one<PeriodRow>(
          client,
          `SELECT ${PERIOD_COLUMNS} FROM period WHERE id = $1 FOR UPDATE`,
          [id],
          'No such period.',
        ),
      );
      const next = {
        ordinal: body.ordinal ?? before.ordinal,
        name: body.name?.trim() ?? before.name,
        startsAt: body.startsAt ?? before.startsAt,
        endsAt: body.endsAt ?? before.endsAt,
        kind: body.kind ?? before.kind,
      };
      if (next.endsAt <= next.startsAt) {
        throw new BadRequestException('A period has to end after it starts.');
      }

      /*
       * A teaching period with lessons in it cannot become a break.
       *
       * The schema refuses it too - the kind cascades onto each lesson and
       * breaks its CHECK - but only on the first lesson it reaches, and the
       * sentence can say how many there are.
       */
      if (before.kind === 'teaching' && next.kind !== 'teaching') {
        const { rows } = await client.query<{ n: string }>(
          'SELECT count(*) AS n FROM timetable_entry WHERE period_id = $1',
          [id],
        );
        const lessons = Number(rows[0]?.n ?? 0);
        if (lessons > 0) {
          throw new ConflictException(
            `${before.name} has ${lessons === 1 ? 'a class' : `${lessons} classes`} in it, so it ` +
              'cannot become a break. Move them first.',
          );
        }
      }

      const { rows } = await guarded(() =>
        client.query<PeriodRow>(
          `UPDATE period SET ordinal = $2, name = $3, starts_at = $4, ends_at = $5, kind = $6
            WHERE id = $1 RETURNING ${PERIOD_COLUMNS}`,
          [id, next.ordinal, next.name, next.startsAt, next.endsAt, next.kind],
        ),
      );
      const after = toPeriod(rows[0] as PeriodRow);
      audit({
        action: 'timetable.period_amended',
        entityType: 'period',
        entityId: id,
        branchId: before.branchId,
        before,
        after,
      });
      return after;
    });
  }

  /** Removes a period nothing is scheduled in. One with lessons refuses. */
  async deletePeriod(id: string): Promise<void> {
    await this.db.mutate(async (client, audit) => {
      const before = toPeriod(
        await one<PeriodRow>(
          client,
          `SELECT ${PERIOD_COLUMNS} FROM period WHERE id = $1 FOR UPDATE`,
          [id],
          'No such period.',
        ),
      );
      const { rows } = await client.query<{ n: string }>(
        'SELECT count(*) AS n FROM timetable_entry WHERE period_id = $1',
        [id],
      );
      const lessons = Number(rows[0]?.n ?? 0);
      if (lessons > 0) {
        throw new ConflictException(
          `${before.name} still has ${lessons === 1 ? 'a class' : `${lessons} classes`} in it. ` +
            'Move or remove them first.',
        );
      }
      await guarded(() => client.query('DELETE FROM period WHERE id = $1', [id]));
      audit({
        action: 'timetable.period_deleted',
        entityType: 'period',
        entityId: id,
        branchId: before.branchId,
        before,
      });
    });
  }

  // ------------------------------------------------------------------- grid

  async grid(tenantId: string, query: GridQuery): Promise<TimetableGrid> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows: periods } = await client.query<PeriodRow>(
        `SELECT ${PERIOD_COLUMNS} FROM period
          WHERE branch_id = $1 AND academic_year = $2
          ORDER BY starts_at`,
        [query.branchId, query.academicYear],
      );

      const params: unknown[] = [query.branchId, query.academicYear];
      let narrow = '';
      if (query.sectionId) {
        params.push(query.sectionId);
        narrow += ` AND e.section_id = $${params.length}`;
      }
      if (query.teacherStaffId) {
        params.push(query.teacherStaffId);
        narrow += ` AND e.teacher_staff_id = $${params.length}`;
      }
      const { rows: entries } = await client.query<EntryRow>(
        `${ENTRY_SELECT}
          WHERE e.branch_id = $1 AND p.academic_year = $2 ${narrow}
          ORDER BY e.day_of_week, p.starts_at, section_label`,
        params,
      );

      return {
        branchId: query.branchId,
        academicYear: query.academicYear,
        periods: periods.map(toPeriod),
        entries: entries.map(toEntry),
      };
    });
  }

  async createEntry(body: CreateEntry): Promise<TimetableEntry> {
    return this.db.mutate(async (client, audit) => {
      const section = await sectionOf(client, body.sectionId);
      await this.checkPeriod(client, body.periodId, section);
      if (body.subjectId) await checkSubject(client, body.subjectId, section);
      if (body.teacherStaffId) await checkTeacher(client, body.teacherStaffId);

      const { rows } = await guarded(() =>
        client.query<{ id: string }>(
          `INSERT INTO timetable_entry
             (tenant_id, branch_id, section_id, period_id, day_of_week, subject_id, teacher_staff_id, room)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7)
           RETURNING id`,
          [
            section.branch_id,
            body.sectionId,
            body.periodId,
            body.dayOfWeek,
            body.subjectId ?? null,
            body.teacherStaffId ?? null,
            body.room?.trim() || null,
          ],
        ),
      );
      const entry = await entryById(client, (rows[0] as { id: string }).id);
      audit({
        action: 'timetable.entry_created',
        entityType: 'timetable_entry',
        entityId: entry.id,
        branchId: entry.branchId,
        after: entry,
      });
      return entry;
    });
  }

  async amendEntry(id: string, body: AmendEntry): Promise<TimetableEntry> {
    return this.db.mutate(async (client, audit) => {
      await one(client, 'SELECT id FROM timetable_entry WHERE id = $1 FOR UPDATE', [id], 'No such period on the timetable.');
      const before = await entryById(client, id);
      const section = await sectionOf(client, before.sectionId);

      // undefined leaves a field alone; null clears it. See AcademicService.
      const keep = <T>(sent: T | null | undefined, held: T | null): T | null =>
        sent === undefined ? held : sent;
      const next = {
        periodId: body.periodId ?? before.periodId,
        dayOfWeek: body.dayOfWeek ?? before.dayOfWeek,
        subjectId: keep(body.subjectId, before.subjectId),
        teacherStaffId: keep(body.teacherStaffId, before.teacherStaffId),
        room: body.room === undefined ? before.room : body.room?.trim() || null,
      };

      if (next.periodId !== before.periodId) await this.checkPeriod(client, next.periodId, section);
      if (next.subjectId && next.subjectId !== before.subjectId) {
        await checkSubject(client, next.subjectId, section);
      }
      if (next.teacherStaffId && next.teacherStaffId !== before.teacherStaffId) {
        await checkTeacher(client, next.teacherStaffId);
      }

      await guarded(() =>
        client.query(
          `UPDATE timetable_entry
              SET period_id = $2, day_of_week = $3, subject_id = $4, teacher_staff_id = $5, room = $6
            WHERE id = $1`,
          [id, next.periodId, next.dayOfWeek, next.subjectId, next.teacherStaffId, next.room],
        ),
      );
      const after = await entryById(client, id);
      audit({
        action: 'timetable.entry_amended',
        entityType: 'timetable_entry',
        entityId: id,
        branchId: before.branchId,
        before,
        after,
      });
      return after;
    });
  }

  /**
   * Removes a lesson from the grid.
   *
   * A cover arranged for it survives, unlinked, by the schema's design: the
   * record of who stood in front of which children is not collateral damage.
   */
  async deleteEntry(id: string): Promise<void> {
    await this.db.mutate(async (client, audit) => {
      await one(client, 'SELECT id FROM timetable_entry WHERE id = $1 FOR UPDATE', [id], 'No such period on the timetable.');
      const before = await entryById(client, id);
      await client.query('DELETE FROM timetable_entry WHERE id = $1', [id]);
      audit({
        action: 'timetable.entry_deleted',
        entityType: 'timetable_entry',
        entityId: id,
        branchId: before.branchId,
        before,
      });
    });
  }

  /**
   * The period belongs to the section's campus and year, and is for teaching.
   *
   * The foreign key proves the first and the last; the year is the narrowing
   * it cannot do, and all three are said in words rather than as a 23503.
   */
  private async checkPeriod(client: PoolClient, periodId: string, section: SectionRow): Promise<void> {
    const period = await one<PeriodRow>(
      client,
      `SELECT ${PERIOD_COLUMNS} FROM period WHERE id = $1`,
      [periodId],
      'No such period.',
    );
    if (period.branch_id !== section.branch_id) {
      throw new ConflictException('That period is in another campus’s bell schedule.');
    }
    if (period.academic_year !== section.academic_year) {
      throw new ConflictException(
        `That period is in ${period.academic_year}’s bell schedule; ${section.label} is in ${section.academic_year}.`,
      );
    }
    if (period.kind !== 'teaching') {
      throw new ConflictException(`${period.name} is a ${period.kind} period. Nothing is taught in it.`);
    }
  }
}

export interface SectionRow {
  id: string;
  branch_id: string;
  academic_year: string;
  class_id: string;
  label: string;
  room: string | null;
}

export async function sectionOf(client: PoolClient, id: string): Promise<SectionRow> {
  return one<SectionRow>(
    client,
    `SELECT sec.id, sec.branch_id, c.academic_year, sec.class_id,
            c.name || '-' || sec.name AS label, sec.room
       FROM section sec JOIN class c ON c.id = sec.class_id
      WHERE sec.id = $1`,
    [id],
    'No such section.',
  );
}

async function checkSubject(client: PoolClient, subjectId: string, section: SectionRow): Promise<void> {
  const subject = await one<{ branch_id: string; academic_year: string; name: string }>(
    client,
    'SELECT branch_id, academic_year, name FROM subject WHERE id = $1',
    [subjectId],
    'No such subject.',
  );
  if (subject.branch_id !== section.branch_id || subject.academic_year !== section.academic_year) {
    throw new ConflictException(
      `${subject.name} is not one of ${section.label}’s campus’s subjects for ${section.academic_year}.`,
    );
  }
}

async function checkTeacher(client: PoolClient, staffId: string): Promise<void> {
  const staff = await one<{ full_name: string; status: string }>(
    client,
    'SELECT full_name, status FROM staff WHERE id = $1',
    [staffId],
    'No such member of staff.',
  );
  if (staff.status === 'left') {
    throw new ConflictException(`${staff.full_name} has left the school.`);
  }
}

async function entryById(client: PoolClient, id: string): Promise<TimetableEntry> {
  return toEntry(await one<EntryRow>(client, `${ENTRY_SELECT} WHERE e.id = $1`, [id], 'No such period on the timetable.'));
}
