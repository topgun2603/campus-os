import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import { schoolDay } from '../dash/dash.service';
import { percentageOf } from '../exams/grading';
import type {
  AttendanceComparison,
  AttendanceComparisonQuery,
  ExamComparison,
  ExamComparisonQuery,
} from './class-comparison.dto';
import { classPercent, MIN_OTHERS } from './disclosure';
import type { Withheld } from './disclosure';

interface AttendanceRow {
  class_id: string | null;
  class_name: string | null;
  child_days: string;
  child_attended: string;
  any_marked: boolean;
  class_days: string;
  class_marked: string;
  class_attended: string;
}

interface ExamRow {
  exam_id: string;
  exam_name: string;
  academic_year: string;
  starts_on: string;
  subject_id: string;
  subject_name: string;
  marks_awarded: string | null;
  absent: boolean;
  total_marks: number;
  others: string;
  average: string | null;
}

/**
 * The child against their class, without a classmate's row (S3-API-33).
 *
 * Both answers are aggregates computed in the database and returned as one
 * number each, under the rules in ./disclosure.ts: at least MIN_OTHERS
 * children the caller cannot read, never a figure that leaves the asking
 * child out, groups fixed by the class rather than by today's section, whole
 * months, whole percents.
 *
 * "Children the caller cannot read" is the caller's own reach - the same
 * studentFilter every list uses - evaluated per classmate inside the query.
 * So a parent's own children, a pupil's own record and a class teacher's own
 * section are subtracted by the one rule, and no role is named here.
 *
 * Whose child is asked about is the guard's: both routes declare the student,
 * so by the time this runs the caller reaches them. Reads only, so
 * withTenant: nothing here writes, and nothing is audited.
 */
@Injectable()
export class ClassComparisonService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  /** Today at the school. A method so a test could stand it on a known day. */
  today(): string {
    return schoolDay(new Date());
  }

  async attendance(
    tenantId: string,
    userId: string,
    query: AttendanceComparisonQuery,
  ): Promise<AttendanceComparison> {
    const today = this.today();
    const month = query.month ?? today.slice(0, 7);
    const from = `${month}-01`;
    // A month that has not begun has no register to compare, and answering it
    // with a window that ends before it starts would be a strange shape to hand
    // a screen.
    if (from > today) throw new BadRequestException(`${month} has not begun at the school yet.`);
    const [y, m] = month.split('-').map(Number) as [number, number];
    // Day zero of the next month is the last of this one.
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const to = last < today ? last : today;

    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');
    const params: unknown[] = [...filter.params];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };
    const child = p(query.studentId);
    const start = p(from);
    const end = p(to);
    const k = p(MIN_OTHERS);

    const row = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<AttendanceRow>(
        `WITH me AS (
           SELECT sec.class_id, c.name AS class_name
             FROM student s
             JOIN section sec ON sec.id = s.section_id
             JOIN class c ON c.id = sec.class_id
            WHERE s.id = ${child}
         ),
         -- The class, every section of it, as it stands. A child moved between
         -- sections of the class changes nothing here, which is the point.
         -- readable is the caller's own reach, per classmate. The child is in
         -- it even without a section, so their own figure still comes back.
         -- coalesce, because a pupil's filter is s.user_id = $n and a
         -- classmate with no login makes that NULL, not false: left as NULL,
         -- "NOT readable" would drop every classmate from the count of those
         -- the figure hides, and nothing would ever be shown.
         cohort AS (
           SELECT s.id, coalesce((${filter.sql}), false) AS readable
             FROM student s
             JOIN section sec ON sec.id = s.section_id
            WHERE sec.class_id = (SELECT class_id FROM me)
               OR s.id = ${child}
         ),
         -- One row per child per school day, folded the way the parent app
         -- folds its calendar: the mark for the day itself wins; otherwise all
         -- periods absent is absent, any absent is half a day, none is a day.
         days AS (
           SELECT m.student_id, m.attendance_date AS day,
                  bool_or(m.period_id IS NULL) AS has_day_mark,
                  bool_or(m.period_id IS NULL AND m.state = 'absent') AS day_absent,
                  count(*) FILTER (WHERE m.period_id IS NOT NULL) AS periods,
                  count(*) FILTER (WHERE m.period_id IS NOT NULL AND m.state = 'absent') AS periods_absent
             FROM attendance_mark m
             JOIN cohort c ON c.id = m.student_id
            WHERE m.attendance_date BETWEEN ${start}::date AND ${end}::date
            GROUP BY m.student_id, m.attendance_date
         ),
         folded AS (
           SELECT d.student_id, d.day, c.readable,
                  CASE
                    WHEN d.has_day_mark THEN CASE WHEN d.day_absent THEN 0 ELSE 1 END
                    WHEN d.periods_absent = d.periods THEN 0
                    WHEN d.periods_absent > 0 THEN 0.5
                    ELSE 1
                  END::numeric AS attended
             FROM days d
             JOIN cohort c ON c.id = d.student_id
         ),
         -- A day counts towards the class figure only if enough children the
         -- caller cannot read were on the register that day. Without this a
         -- month read today and again tomorrow is tomorrow's register, and a
         -- Saturday class of two would be two children's attendance.
         open_days AS (
           SELECT day FROM folded
            GROUP BY day
           HAVING count(*) FILTER (WHERE NOT readable) >= ${k}
         ),
         counted AS (
           SELECT f.* FROM folded f JOIN open_days o ON o.day = f.day
            WHERE (SELECT class_id FROM me) IS NOT NULL
         )
         SELECT (SELECT class_id FROM me) AS class_id,
                (SELECT class_name FROM me) AS class_name,
                (SELECT count(*) FROM folded WHERE student_id = ${child}) AS child_days,
                (SELECT coalesce(sum(attended), 0) FROM folded WHERE student_id = ${child}) AS child_attended,
                EXISTS (SELECT 1 FROM folded) AS any_marked,
                (SELECT count(*) FROM open_days) AS class_days,
                (SELECT count(*) FROM counted) AS class_marked,
                (SELECT coalesce(sum(attended), 0) FROM counted) AS class_attended`,
        params,
      );
      return rows[0];
    });

    const childDays = Number(row?.child_days ?? 0);
    const childAttended = Number(row?.child_attended ?? 0);
    const classMarked = Number(row?.class_marked ?? 0);
    const classId = row?.class_id ?? null;

    let withheld: Withheld | null = null;
    if (!classId) withheld = 'no_class';
    else if (!row?.any_marked) withheld = 'nothing_recorded';
    else if (classMarked === 0) withheld = 'too_few_children';

    return {
      studentId: query.studentId,
      month,
      from,
      to,
      minimumOthers: MIN_OTHERS,
      child: {
        daysMarked: childDays,
        daysAttended: childAttended,
        ratePercent: childDays ? Math.round((childAttended / childDays) * 1000) / 10 : null,
      },
      wholeClass: {
        classId,
        className: row?.class_name ?? null,
        ratePercent:
          withheld === null ? classPercent((Number(row?.class_attended ?? 0) / classMarked) * 100) : null,
        days: withheld === null ? Number(row?.class_days ?? 0) : 0,
        withheld,
      },
    };
  }

  async exams(
    tenantId: string,
    userId: string,
    query: ExamComparisonQuery,
  ): Promise<ExamComparison> {
    const scope = await this.scope.studentScope(tenantId, userId);
    const filter = this.scope.studentFilter(scope, userId, 's');
    const params: unknown[] = [...filter.params];
    const p = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };
    const child = p(query.studentId);

    const rows = await this.db.withTenant(tenantId, async (client) => {
      const { rows: found } = await client.query<ExamRow>(
        `WITH published AS (
           SELECT m.exam_id, m.subject_id, m.student_id, m.marks_awarded, m.absent, p.total_marks
             FROM exam_mark m
             JOIN exam_paper p ON p.id = m.paper_id
             JOIN exam_mark_sheet ms ON ms.paper_id = p.id
            WHERE ms.status = 'published'
         ),
         mine AS (
           SELECT * FROM published WHERE student_id = ${child}
         ),
         -- Everybody who sat the same subject of the same exam: the class the
         -- exam was set for, fixed once the marks are published. The child's
         -- own mark is in it, always - there is no "without you" figure.
         cohort AS (
           SELECT pub.exam_id, pub.subject_id,
                  pub.marks_awarded * 100.0 / pub.total_marks AS pct,
                  coalesce((${filter.sql}), false) AS readable
             FROM published pub
             JOIN student s ON s.id = pub.student_id
            WHERE NOT pub.absent
              AND (pub.exam_id, pub.subject_id) IN (SELECT exam_id, subject_id FROM mine)
         )
         SELECT e.id AS exam_id, e.name AS exam_name, e.academic_year,
                to_char(e.starts_on, 'YYYY-MM-DD') AS starts_on,
                sub.id AS subject_id, sub.name AS subject_name,
                mine.marks_awarded, mine.absent, mine.total_marks,
                agg.others, agg.average
           FROM mine
           JOIN exam e ON e.id = mine.exam_id
           JOIN subject sub ON sub.id = mine.subject_id
           CROSS JOIN LATERAL (
             SELECT count(*) FILTER (WHERE NOT c.readable) AS others, avg(c.pct) AS average
               FROM cohort c
              WHERE c.exam_id = mine.exam_id AND c.subject_id = mine.subject_id
           ) agg
          ORDER BY e.starts_on DESC, e.name, sub.ordinal, sub.name`,
        params,
      );
      return found;
    });

    return {
      studentId: query.studentId,
      minimumOthers: MIN_OTHERS,
      subjects: rows.map((r) => {
        const marks = r.marks_awarded === null ? null : Number(r.marks_awarded);
        const shown = Number(r.others) >= MIN_OTHERS && r.average !== null;
        return {
          examId: r.exam_id,
          examName: r.exam_name,
          academicYear: r.academic_year,
          startsOn: r.starts_on,
          subjectId: r.subject_id,
          subjectName: r.subject_name,
          percentage: marks === null ? null : percentageOf(marks, r.total_marks),
          absent: r.absent,
          classAveragePercent: shown ? classPercent(Number(r.average)) : null,
          withheld: shown ? null : 'too_few_children',
        };
      }),
    };
  }
}
