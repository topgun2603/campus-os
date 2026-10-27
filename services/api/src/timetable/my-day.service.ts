import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import {
  MY_DAY_MAX_DAYS,
  type ChildHoliday,
  type ChildTimetable,
  type MyCoverStatus,
  type MyLesson,
  type MyTimetable,
  type MyTimetableQuery,
} from './my-day.dto';
import type { Period, PeriodKind } from './timetable.dto';

interface LessonRow {
  on_date: string;
  period_id: string;
  period_name: string;
  period_ordinal: number;
  starts_at: string;
  ends_at: string;
  branch_id: string;
  academic_year: string;
  entry_id: string | null;
  section_id: string;
  section_label: string;
  subject_id: string | null;
  subject_name: string | null;
  room: string | null;
  own_teacher_id: string | null;
  own_teacher_name: string | null;
  cover_id: string | null;
  cover_status: MyCoverStatus | null;
  absent_staff_id: string | null;
  absent_name: string | null;
  substitute_staff_id: string | null;
  substitute_name: string | null;
  covering: boolean;
}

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

/** The days asked about, as rows: the date and its ISO weekday. $1 and $2 are the range. */
const DAYS = `days AS (
  SELECT d::date AS on_date, EXTRACT(ISODOW FROM d)::int AS dow
    FROM generate_series($1::date, $2::date, interval '1 day') d
)`;

/**
 * A lesson on a weekday its campus never opens is not a lesson (S3-API-46). The
 * grid is by weekday, so it can still hold one from before the campus changed
 * its week; the campus's week decides what a day is, and campus_off_days() is
 * the one place a campus with no setting is read as Sunday off.
 */
const SITS = 'NOT (d.dow = ANY (campus_off_days(e.branch_id)))';

/**
 * Which academic year each campus is in, as far as the data can say.
 *
 * The grid is not dated - a lesson is "8-A, Tuesday, period 3" in a section
 * that belongs to a class of one year - and there is no calendar table, so
 * nothing says which year a given Tuesday falls in. A pupil's year needs no
 * answer: it is the class of the section they sit in now. A teacher's lessons
 * span sections, and last year's grid is still in the table, so without this a
 * teacher would see last year's lessons beside this year's in the same period.
 *
 * The answer is the pupils': the latest year in which an enrolled pupil sits
 * at that campus, which is exactly the year the pupils' own phones are showing
 * them. A campus with nobody enrolled yet - a timetable being set up before
 * admissions - falls back to the latest year it has a bell schedule for.
 */
export const IN_SESSION = `in_session AS (
  SELECT br.id AS branch_id,
         coalesce(
           (SELECT max(c.academic_year)
              FROM student s
              JOIN section sec ON sec.id = s.section_id
              JOIN class c ON c.id = sec.class_id
             WHERE sec.branch_id = br.id AND s.status = 'enrolled'),
           (SELECT max(p.academic_year) FROM period p WHERE p.branch_id = br.id)
         ) AS academic_year
    FROM branch br
)`;

/**
 * The lesson columns both readings share. `e` is the lesson, `x` the cover
 * standing on that day, `d` the day; `p`, `sec`, `c` the slot.
 */
const LESSON_COLUMNS = `
  to_char(d.on_date, 'YYYY-MM-DD') AS on_date,
  p.id AS period_id, p.name AS period_name, p.ordinal AS period_ordinal,
  to_char(p.starts_at, 'HH24:MI') AS starts_at, to_char(p.ends_at, 'HH24:MI') AS ends_at,
  p.branch_id, p.academic_year,
  e.id AS entry_id, sec.id AS section_id, c.name || '-' || sec.name AS section_label,
  e.subject_id, sub.name AS subject_name, e.room,
  e.teacher_staff_id AS own_teacher_id, t.full_name AS own_teacher_name,
  x.id AS cover_id, x.status AS cover_status,
  x.absent_staff_id, a.full_name AS absent_name,
  x.substitute_staff_id, b.full_name AS substitute_name`;

/** The names a lesson prints, joined the same way for both readings. */
const LESSON_NAMES = `
  JOIN section sec ON sec.id = e.section_id
  JOIN class c ON c.id = sec.class_id
  JOIN period p ON p.id = e.period_id
  LEFT JOIN subject sub ON sub.id = e.subject_id
  LEFT JOIN staff t ON t.id = e.teacher_staff_id
  LEFT JOIN substitution x
         ON x.timetable_entry_id = e.id AND x.on_date = d.on_date AND x.status <> 'cancelled'
  LEFT JOIN staff a ON a.id = x.absent_staff_id
  LEFT JOIN staff b ON b.id = x.substitute_staff_id`;

/**
 * "My day": the caller's own lessons, for a pupil's phone and a teacher's.
 *
 * The weekly grid (GET /v1/timetable) is a campus's, read at student_records R
 * with a branch, a year and a section or teacher id - none of which a phone
 * holds, and the pupil preset holds no student_records at all. This answers
 * the narrower question somebody asks of their own phone, and reaches it the
 * narrowest way there is: by the record that is the caller's own.
 *
 *   A pupil is the student whose login this is - student.user_id (0044), the
 *   same link /v1/me/student and the grant's own_record follow - and their day
 *   is their current section's. Not a classmate's, not a sibling's, not
 *   another section's: the section is read from their row, never from the
 *   request, so there is nothing to send that reaches anybody else.
 *
 *   A teacher is the member of staff whose login this is - staff.user_id,
 *   unique per school (0014) - and their day is the lessons they are the
 *   teacher of, plus the covers a person has assigned them.
 *
 * Nothing in the request names a section, a teacher or a campus. That is the
 * whole of the access rule, and why the route carries no module requirement,
 * like the rest of /v1/me: whose timetable it is was settled by whose login it
 * is. Row level security keeps it to the caller's school underneath.
 *
 * Read-only, so nothing is audited: it changes nothing.
 */
@Injectable()
export class MyDayService {
  constructor(private readonly db: DatabaseService) {}

  async myTimetable(tenantId: string, userId: string, query: MyTimetableQuery): Promise<MyTimetable> {
    const { from, to } = rangeOf(query);

    return this.db.withTenant(tenantId, async (client) => {
      const pupil = await pupilOf(client, 's.user_id = $1', userId);
      if (pupil) return pupilDay(client, pupil, from, to);

      const teacher = await teacherOf(client, userId);
      if (!teacher) throw new NotFoundException('This login has no timetable of its own.');

      const lessons = await teacherLessons(client, from, to, teacher.id);
      // The bell schedules the lessons are drawn against, and the teacher's
      // own campus's for the year in session, so an empty day still has one.
      const schedules = new Map<string, { branchId: string; academicYear: string }>();
      if (teacher.academic_year) {
        schedules.set(`${teacher.branch_id}|${teacher.academic_year}`, {
          branchId: teacher.branch_id,
          academicYear: teacher.academic_year,
        });
      }
      for (const row of lessons) {
        schedules.set(`${row.branch_id}|${row.academic_year}`, {
          branchId: row.branch_id,
          academicYear: row.academic_year,
        });
      }
      return {
        as: 'teacher',
        studentId: null,
        staffId: teacher.id,
        from,
        to,
        periods: await periodsOf(client, [...schedules.values()]),
        days: daysOf(from, to, lessons),
      };
    });
  }

  /**
   * A guardian's child's days: what the child's own phone gets, plus the
   * campus's calendar entries in the range.
   *
   * Reach is settled before this runs: the route declares the student, and the
   * guard refuses a child the caller is not a guardian of. The guardian link is
   * repeated in the query so the service is safe on its own. Read-only, so
   * nothing is audited.
   */
  async childTimetable(
    tenantId: string,
    userId: string,
    studentId: string,
    query: MyTimetableQuery,
  ): Promise<ChildTimetable> {
    const { from, to } = rangeOf(query);
    return this.db.withTenant(tenantId, async (client) => {
      const pupil = await pupilOf(
        client,
        's.id = $2 AND EXISTS (SELECT 1 FROM student_guardian sg WHERE sg.student_id = s.id AND sg.user_id = $1)',
        userId,
        studentId,
      );
      if (!pupil) throw new NotFoundException('No such child of yours.');
      const day = await pupilDay(client, pupil, from, to);
      const { rows } = await client.query<{
        id: string;
        kind: ChildHoliday['kind'];
        title: string;
        starts_on: string;
        ends_on: string;
        school_closed: boolean;
      }>(
        `SELECT id, kind, title, to_char(starts_on, 'YYYY-MM-DD') AS starts_on,
                to_char(ends_on, 'YYYY-MM-DD') AS ends_on, school_closed
           FROM school_calendar_entry
          WHERE branch_id = $1 AND starts_on <= $3::date AND ends_on >= $2::date
          ORDER BY starts_on, id`,
        [pupil.branch_id, from, to],
      );
      return {
        ...day,
        holidays: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          title: r.title,
          startsOn: r.starts_on,
          endsOn: r.ends_on,
          schoolClosed: r.school_closed,
        })),
      };
    });
  }
}

/** A pupil's days: their current section's lessons against their campus's bell schedule. */
async function pupilDay(client: PoolClient, pupil: PupilRow, from: string, to: string): Promise<MyTimetable> {
  const lessons = pupil.section_id ? await pupilLessons(client, from, to, pupil.section_id) : [];
  const periods =
    pupil.section_id && pupil.academic_year
      ? await periodsOf(client, [{ branchId: pupil.branch_id, academicYear: pupil.academic_year }])
      : [];
  return { as: 'pupil', studentId: pupil.id, staffId: null, from, to, periods, days: daysOf(from, to, lessons) };
}

// ------------------------------------------------------------- who is asking

/**
 * The pupil this login is, if it is one.
 *
 * Current pupils only, as /v1/me/student: a suspended child still has a
 * timetable to follow, a withdrawn or graduated one does not.
 */
interface PupilRow {
  id: string;
  section_id: string | null;
  branch_id: string;
  academic_year: string | null;
}

async function pupilOf(client: PoolClient, where: string, ...params: string[]): Promise<PupilRow | null> {
  const { rows } = await client.query<PupilRow>(
    `SELECT s.id, s.section_id, coalesce(sec.branch_id, s.branch_id) AS branch_id, c.academic_year
       FROM student s
       LEFT JOIN section sec ON sec.id = s.section_id
       LEFT JOIN class c ON c.id = sec.class_id
      WHERE ${where}
        AND s.status IN ('enrolled', 'suspended')`,
    params,
  );
  return rows[0] ?? null;
}

/**
 * The member of staff this login is, if it is one, and the year in session
 * at their campus.
 *
 * Anybody still on the register: a teacher on leave or suspended has lessons
 * being covered, and seeing them is how they know it. Somebody who has left
 * has no day here.
 */
async function teacherOf(
  client: PoolClient,
  userId: string,
): Promise<{ id: string; branch_id: string; academic_year: string | null } | null> {
  const { rows } = await client.query<{ id: string; branch_id: string; academic_year: string | null }>(
    `WITH ${IN_SESSION}
     SELECT st.id, st.branch_id, y.academic_year
       FROM staff st
       LEFT JOIN in_session y ON y.branch_id = st.branch_id
      WHERE st.user_id = $1
        AND st.status <> 'left'`,
    [userId],
  );
  return rows[0] ?? null;
}


// ---------------------------------------------------------------- the lessons

/** A section's lessons on each day, with the cover standing on that day if any. */
async function pupilLessons(
  client: PoolClient,
  from: string,
  to: string,
  sectionId: string,
): Promise<LessonRow[]> {
  const { rows } = await client.query<LessonRow>(
    `WITH ${DAYS}
     SELECT ${LESSON_COLUMNS}, false AS covering
       FROM days d
       JOIN timetable_entry e ON e.day_of_week = d.dow
       ${LESSON_NAMES}
      WHERE e.section_id = $3 AND ${SITS}
      ORDER BY d.on_date, p.starts_at`,
    [from, to, sectionId],
  );
  return rows;
}

/**
 * A teacher's own lessons in the year in session at each lesson's campus, and
 * every cover a person has assigned them in the range.
 *
 * A cover is listed whether or not its lesson is still in the grid: somebody
 * confirmed it, and the teacher was told to be there. A cover whose lesson a
 * re-solve removed has no subject or room left to show - substitution keeps
 * the slot, not the lesson - and says so with a null timetableEntryId.
 */
async function teacherLessons(
  client: PoolClient,
  from: string,
  to: string,
  staffId: string,
): Promise<LessonRow[]> {
  const { rows } = await client.query<LessonRow>(
    `WITH ${DAYS}, ${IN_SESSION}
     SELECT ${LESSON_COLUMNS}, false AS covering
       FROM days d
       JOIN timetable_entry e ON e.day_of_week = d.dow
       ${LESSON_NAMES}
       JOIN in_session y ON y.branch_id = e.branch_id AND y.academic_year = c.academic_year
      WHERE e.teacher_staff_id = $3 AND ${SITS}
     UNION ALL
     SELECT to_char(d.on_date, 'YYYY-MM-DD'),
            p.id, p.name, p.ordinal,
            to_char(p.starts_at, 'HH24:MI'), to_char(p.ends_at, 'HH24:MI'),
            p.branch_id, p.academic_year,
            e.id, sec.id, c.name || '-' || sec.name,
            e.subject_id, sub.name, e.room,
            e.teacher_staff_id, t.full_name,
            x.id, x.status,
            x.absent_staff_id, a.full_name,
            x.substitute_staff_id, b.full_name,
            true
       FROM days d
       JOIN substitution x ON x.on_date = d.on_date
       JOIN section sec ON sec.id = x.section_id
       JOIN class c ON c.id = sec.class_id
       JOIN period p ON p.id = x.period_id
       LEFT JOIN timetable_entry e ON e.id = x.timetable_entry_id
       LEFT JOIN subject sub ON sub.id = e.subject_id
       LEFT JOIN staff t ON t.id = e.teacher_staff_id
       JOIN staff a ON a.id = x.absent_staff_id
       JOIN staff b ON b.id = x.substitute_staff_id
      WHERE x.substitute_staff_id = $3 AND x.status = 'assigned'
      `,
    [from, to, staffId],
  );
  return rows;
}

/** Every period of these campuses' bell schedules for these years, in bell order. */
async function periodsOf(
  client: PoolClient,
  schedules: readonly { branchId: string; academicYear: string }[],
): Promise<Period[]> {
  if (!schedules.length) return [];
  const { rows } = await client.query<PeriodRow>(
    `SELECT p.id, p.branch_id, p.academic_year, p.ordinal, p.name,
            to_char(p.starts_at, 'HH24:MI') AS starts_at, to_char(p.ends_at, 'HH24:MI') AS ends_at, p.kind
       FROM period p
       JOIN unnest($1::uuid[], $2::text[]) AS s(branch_id, academic_year)
         ON s.branch_id = p.branch_id AND s.academic_year = p.academic_year
      ORDER BY p.branch_id, p.starts_at`,
    [schedules.map((s) => s.branchId), schedules.map((s) => s.academicYear)],
  );
  return rows.map((row) => ({
    id: row.id,
    branchId: row.branch_id,
    academicYear: row.academic_year,
    ordinal: row.ordinal,
    name: row.name,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    kind: row.kind,
  }));
}

// -------------------------------------------------------------------- shaping

const toLesson = (row: LessonRow): MyLesson => {
  const cover =
    row.cover_id && row.cover_status && row.absent_staff_id && row.absent_name
      ? {
          id: row.cover_id,
          status: row.cover_status,
          absentStaffId: row.absent_staff_id,
          absentName: row.absent_name,
          substituteStaffId: row.substitute_staff_id,
          substituteName: row.substitute_name,
        }
      : null;
  // Who stands in front of the class that day: the substitute once one is
  // assigned, nobody while the cover is open, the lesson's own teacher when
  // nobody is away.
  const teacher = cover
    ? { id: cover.substituteStaffId, name: cover.substituteName }
    : { id: row.own_teacher_id, name: row.own_teacher_name };
  return {
    periodId: row.period_id,
    periodName: row.period_name,
    periodOrdinal: row.period_ordinal,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    branchId: row.branch_id,
    timetableEntryId: row.entry_id,
    sectionId: row.section_id,
    sectionLabel: row.section_label,
    subjectId: row.subject_id,
    subjectName: row.subject_name,
    room: row.room,
    teacherStaffId: teacher.id,
    teacherName: teacher.name,
    covering: row.covering,
    cover,
  };
};

/** Every day in the range, each with its lessons in bell order. */
function daysOf(from: string, to: string, rows: readonly LessonRow[]): MyTimetable['days'] {
  const byDate = new Map<string, MyLesson[]>();
  for (const row of rows) {
    const list = byDate.get(row.on_date) ?? [];
    list.push(toLesson(row));
    byDate.set(row.on_date, list);
  }
  const days: MyTimetable['days'] = [];
  for (let day = parseDay(from); day <= parseDay(to); day += DAY_MS) {
    const date = new Date(day).toISOString().slice(0, 10);
    const weekday = new Date(day).getUTCDay();
    const lessons = (byDate.get(date) ?? []).sort(
      (a, b) => a.startsAt.localeCompare(b.startsAt) || a.sectionLabel.localeCompare(b.sectionLabel),
    );
    days.push({ date, dayOfWeek: weekday === 0 ? 7 : weekday, lessons });
  }
  return days;
}

// -------------------------------------------------------------------- the range

const DAY_MS = 24 * 60 * 60 * 1000;

/** Midnight UTC of a YYYY-MM-DD, or NaN when it is not a day on the calendar. */
function parseDay(value: string): number {
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const ms = Date.UTC(y, m - 1, d);
  return new Date(ms).toISOString().slice(0, 10) === value ? ms : Number.NaN;
}

/**
 * The days asked about: one, or a range of at most a week.
 *
 * Exported for its tests. Every refusal is a 400 in words, because a phone
 * that sends a bad range has a bug a person has to read about.
 */
export function rangeOf(query: MyTimetableQuery): { from: string; to: string } {
  if (query.date !== undefined) {
    if (query.from !== undefined || query.to !== undefined) {
      throw new BadRequestException('Send a date, or from and to - not both.');
    }
    if (Number.isNaN(parseDay(query.date))) {
      throw new BadRequestException(`${query.date} is not a day on the calendar.`);
    }
    return { from: query.date, to: query.date };
  }
  if (query.from === undefined || query.to === undefined) {
    throw new BadRequestException('Say which days: a date, or from and to.');
  }
  const from = parseDay(query.from);
  const to = parseDay(query.to);
  if (Number.isNaN(from)) throw new BadRequestException(`${query.from} is not a day on the calendar.`);
  if (Number.isNaN(to)) throw new BadRequestException(`${query.to} is not a day on the calendar.`);
  if (to < from) throw new BadRequestException('to is before from.');
  if ((to - from) / DAY_MS + 1 > MY_DAY_MAX_DAYS) {
    throw new BadRequestException(`At most ${MY_DAY_MAX_DAYS} days at a time.`);
  }
  return { from: query.from, to: query.to };
}
