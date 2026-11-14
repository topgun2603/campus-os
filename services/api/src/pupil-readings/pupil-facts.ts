import type { PoolClient } from 'pg';
import { MIN_OTHERS } from '../class-comparison/disclosure';

/**
 * What the AI reading of a pupil is made from (S4-AI-11), and how a night
 * knows whom to read.
 *
 * Read in the pupil's school (the caller's transaction names the tenant, and
 * row level security holds every table to it). Each figure is worded here -
 * "93% (28 of 30 days marked), 2 late; class 90%" - and given a key, so the
 * model cites keys and never does arithmetic, and a number in a reading is
 * always one the school's own rows produced.
 *
 * **No name, no id.** Figures only: the model is told the class ("Grade 8")
 * and the year, never who the child is.
 *
 * **A class figure follows disclosure.ts.** It is shown to the teacher and,
 * once approved, to the family, so it is computed over the whole class (every
 * section), and withheld unless at least MIN_OTHERS other children are in it -
 * never an average that is one classmate's number. The caller's own reach does
 * not enter into it: the reading is the same whoever asked for it.
 */

export type FigureArea = 'attendance' | 'results' | 'homework' | 'practice' | 'learning' | 'awards';

export interface Figure {
  key: string;
  area: FigureArea;
  label: string;
  value: string;
}

export interface PupilFacts {
  className: string | null;
  academicYear: string | null;
  figures: Figure[];
}

/** At most this many result lines: the latest two exams, a subject each. */
const MAX_RESULTS = 16;
const MAX_AWARDS = 3;

const pct = (part: number, whole: number): number => Math.round((part / whole) * 100);

/** The school's calendar day, as the database's clock has it in India. */
const TODAY = `(now() AT TIME ZONE 'Asia/Kolkata')::date`;

export async function gatherFacts(client: PoolClient, studentId: string): Promise<PupilFacts | null> {
  const { rows: pupils } = await client.query<{
    class_id: string | null;
    class_name: string | null;
    academic_year: string | null;
    section_id: string | null;
  }>(
    `SELECT c.id AS class_id, c.name AS class_name, c.academic_year, s.section_id
       FROM student s
       LEFT JOIN section sec ON sec.id = s.section_id
       LEFT JOIN class c ON c.id = sec.class_id
      WHERE s.id = $1`,
    [studentId],
  );
  const pupil = pupils[0];
  if (!pupil) return null;

  const figures: Figure[] = [
    ...(await attendance(client, studentId, pupil.class_id, 30)),
    ...(await attendance(client, studentId, pupil.class_id, 90)),
    ...(await results(client, studentId)),
    ...(await homework(client, studentId)),
    ...(await practice(client, studentId)),
    ...(await learning(client, studentId)),
    ...(await awards(client, studentId)),
  ];
  return { className: pupil.class_name, academicYear: pupil.academic_year, figures };
}

async function attendance(
  client: PoolClient,
  studentId: string,
  classId: string | null,
  days: number,
): Promise<Figure[]> {
  const { rows } = await client.query<{ marked: number; attended: number; late: number }>(
    `SELECT count(DISTINCT a.attendance_date)::int AS marked,
            count(DISTINCT a.attendance_date) FILTER (WHERE a.state IN ('present', 'late'))::int AS attended,
            count(DISTINCT a.attendance_date) FILTER (WHERE a.state = 'late')::int AS late
       FROM attendance_mark a
      WHERE a.student_id = $1
        AND a.attendance_date > ${TODAY} - $2::int AND a.attendance_date <= ${TODAY}`,
    [studentId, days],
  );
  const mine = rows[0];
  if (!mine || mine.marked === 0) return [];

  let classPart = '';
  if (classId) {
    const { rows: group } = await client.query<{ others: number; rate: string | null }>(
      `SELECT count(DISTINCT a.student_id) FILTER (WHERE a.student_id <> $1)::int AS others,
              avg(CASE WHEN a.state IN ('present', 'late') THEN 1.0 ELSE 0.0 END) AS rate
         FROM attendance_mark a
         JOIN student s ON s.id = a.student_id
         JOIN section sec ON sec.id = s.section_id
        WHERE sec.class_id = $2
          AND a.attendance_date > ${TODAY} - $3::int AND a.attendance_date <= ${TODAY}`,
      [studentId, classId, days],
    );
    const g = group[0];
    if (g && g.others >= MIN_OTHERS && g.rate !== null) classPart = `; class ${Math.round(Number(g.rate) * 100)}%`;
  }
  return [
    {
      key: `attendance_${days}d`,
      area: 'attendance',
      label: `Attendance, last ${days} days`,
      value:
        `${pct(mine.attended, mine.marked)}% (${mine.attended} of ${mine.marked} days marked)` +
        (mine.late ? `, ${mine.late} late` : '') +
        classPart,
    },
  ];
}

async function results(client: PoolClient, studentId: string): Promise<Figure[]> {
  const { rows } = await client.query<{
    exam_name: string;
    subject_name: string;
    marks_awarded: string | null;
    absent: boolean;
    total_marks: number;
    others: number;
    class_pct: string | null;
  }>(
    `WITH latest AS (
       SELECT e.id
         FROM exam e
        WHERE EXISTS (SELECT 1 FROM exam_mark m
                        JOIN exam_mark_sheet ms ON ms.paper_id = m.paper_id
                       WHERE m.exam_id = e.id AND m.student_id = $1 AND ms.status = 'published')
        ORDER BY e.starts_on DESC, e.id
        LIMIT 2
     )
     SELECT e.name AS exam_name, sub.name AS subject_name, m.marks_awarded, m.absent, p.total_marks,
            (SELECT count(*)::int FROM exam_mark o
              WHERE o.paper_id = p.id AND o.student_id <> $1 AND NOT o.absent) AS others,
            (SELECT avg(o.marks_awarded * 100.0 / p.total_marks) FROM exam_mark o
              WHERE o.paper_id = p.id AND NOT o.absent) AS class_pct
       FROM exam_mark m
       JOIN latest l ON l.id = m.exam_id
       JOIN exam_paper p ON p.id = m.paper_id
       JOIN exam e ON e.id = p.exam_id
       JOIN subject sub ON sub.id = p.subject_id
       JOIN exam_mark_sheet ms ON ms.paper_id = p.id
      WHERE m.student_id = $1 AND ms.status = 'published'
      ORDER BY e.starts_on DESC, sub.ordinal, sub.name
      LIMIT ${MAX_RESULTS}`,
    [studentId],
  );
  return rows.map((r, i) => {
    const classPart =
      r.others >= MIN_OTHERS && r.class_pct !== null ? `; class average ${Math.round(Number(r.class_pct))}%` : '';
    const value = r.absent
      ? 'Absent'
      : `${Number(r.marks_awarded)} of ${r.total_marks} (${pct(Number(r.marks_awarded), r.total_marks)}%)${classPart}`;
    return { key: `result_${i + 1}`, area: 'results' as const, label: `${r.exam_name}, ${r.subject_name}`, value };
  });
}

async function homework(client: PoolClient, studentId: string): Promise<Figure[]> {
  const { rows } = await client.query<{
    set: number;
    handed_in: number;
    late: number;
    marked: number;
    marked_pct: string | null;
  }>(
    `SELECT count(*)::int AS set,
            count(hs.id)::int AS handed_in,
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM homework_hand_in hi
                                            WHERE hi.submission_id = hs.id AND hi.late))::int AS late,
            count(*) FILTER (WHERE hs.state = 'marked')::int AS marked,
            avg(hs.marks * 100.0 / h.max_marks) FILTER (WHERE hs.state = 'marked' AND h.max_marks > 0
                                                         AND hs.marks IS NOT NULL) AS marked_pct
       FROM homework h
       JOIN student s ON s.id = $1 AND s.section_id = h.section_id
       LEFT JOIN homework_submission hs ON hs.homework_id = h.id AND hs.student_id = s.id
      WHERE h.due_at > now() - interval '60 days' AND h.due_at <= now()`,
    [studentId],
  );
  const r = rows[0];
  if (!r || r.set === 0) return [];
  const missed = r.set - r.handed_in;
  const parts = [`${r.set} set, ${r.handed_in} handed in`];
  if (missed) parts.push(`${missed} not handed in`);
  if (r.late) parts.push(`${r.late} late`);
  if (r.marked_pct !== null) parts.push(`average mark ${Math.round(Number(r.marked_pct))}% over ${r.marked} marked`);
  return [{ key: 'homework_60d', area: 'homework', label: 'Homework due in the last 60 days', value: parts.join(', ') }];
}

async function practice(client: PoolClient, studentId: string): Promise<Figure[]> {
  const recent = `recorded_at > now() - interval '30 days'`;
  const { rows } = await client.query<{ ever: number; attempts: number; correct: number; answered: number }>(
    `SELECT count(*)::int AS ever,
            count(*) FILTER (WHERE ${recent})::int AS attempts,
            coalesce(sum(correct) FILTER (WHERE ${recent}), 0)::int AS correct,
            coalesce(sum(answered) FILTER (WHERE ${recent}), 0)::int AS answered
       FROM practice_attempt
      WHERE student_id = $1`,
    [studentId],
  );
  const r = rows[0];
  // A pupil who has never practised has no practice figure: "none lately" is only news after some.
  if (!r || r.ever === 0) return [];
  const value =
    r.attempts === 0
      ? 'No practice sets attempted'
      : `${r.attempts} attempt${r.attempts === 1 ? '' : 's'}` +
        (r.answered ? `, ${r.correct} of ${r.answered} answers right (${pct(r.correct, r.answered)}%)` : '');
  return [{ key: 'practice_30d', area: 'practice', label: 'Practice, last 30 days', value }];
}

async function learning(client: PoolClient, studentId: string): Promise<Figure[]> {
  const { rows } = await client.query<{ day: string }>(
    `SELECT learned_on::text AS day FROM learning_day
      WHERE student_id = $1 AND learned_on > ${TODAY} - 30
      ORDER BY learned_on DESC`,
    [studentId],
  );
  const { rows: today } = await client.query<{ today: string }>(`SELECT ${TODAY}::text AS today`);
  if (!rows.length) return [];
  // Days in a row up to today, or up to yesterday while today has nothing yet.
  const days = new Set(rows.map((r) => r.day));
  const back = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  const start = today[0]!.today;
  let cursor = days.has(start) ? start : back(start, 1);
  let streak = 0;
  while (days.has(cursor)) {
    streak++;
    cursor = back(cursor, 1);
  }
  return [
    {
      key: 'learning_30d',
      area: 'learning',
      label: 'Days learning in the app, last 30 days',
      value: `${rows.length} day${rows.length === 1 ? '' : 's'}; current streak ${streak} day${streak === 1 ? '' : 's'}`,
    },
  ];
}

async function awards(client: PoolClient, studentId: string): Promise<Figure[]> {
  const { rows } = await client.query<{ title: string; level: string; category: string; awarded_on: string }>(
    `SELECT title, level, category, awarded_on::text AS awarded_on FROM student_award
      WHERE student_id = $1 AND awarded_on > ${TODAY} - 365
      ORDER BY awarded_on DESC, id DESC
      LIMIT ${MAX_AWARDS}`,
    [studentId],
  );
  return rows.map((r, i) => ({
    key: `award_${i + 1}`,
    area: 'awards' as const,
    label: `Award, ${r.awarded_on}`,
    value: `${r.title} (${r.category}, ${r.level} level)`.slice(0, 300),
  }));
}

/**
 * The night's pupils in one school: those with a new or changed record since
 * their last reading's as-of time, consent in force, not already on their way.
 *
 * **What counts as a change**, read from each record's own timestamp, not
 * from audit_event: an attendance mark written or corrected
 * (attendance_mark.updated_at), a mark sheet published (exam_mark_sheet
 * .published_at, for a paper the pupil has a mark on), homework marked
 * (homework_submission.marked_at), an award recorded or edited
 * (student_award.updated_at) and a practice attempt (practice_attempt
 * .recorded_at). audit_event is the trail, but it names what was mutated -
 * a register of forty children, a mark sheet - not each pupil it touched, so
 * finding "pupils changed since" there would mean reading every event's
 * before and after. The rows' own times are one indexed max per pupil, and
 * they are exactly the facts the reading is made of.
 *
 * A pupil never read is chosen if anything at all is recorded for them. A
 * pupil with nothing new is not chosen, and so costs nothing. Never-read
 * pupils first, then the longest since their last reading, up to the cap.
 */
export async function changedPupils(
  client: PoolClient,
  cap: number,
): Promise<{ studentId: string; branchId: string; lastAsOf: Date | null; supersedes: string | null }[]> {
  const { rows } = await client.query<{
    student_id: string;
    branch_id: string;
    last_as_of: Date | null;
    open_reading: string | null;
  }>(
    `WITH consent AS (
       SELECT DISTINCT ON (c.student_id) c.student_id, c.decision
         FROM pupil_consent c
        WHERE c.purpose = 'ai_performance_analysis'
        ORDER BY c.student_id, c.decided_at DESC, c.recorded_at DESC, c.id DESC
     ),
     last AS (
       SELECT DISTINCT ON (p.entity_id) p.entity_id AS student_id,
              (p.payload ->> 'asOf')::timestamptz AS as_of
         FROM ai_proposal p
        WHERE p.kind = 'reading' AND p.entity_type = 'student'
        ORDER BY p.entity_id, p.created_at DESC
     ),
     on_the_way AS (
       SELECT DISTINCT (i ->> 'studentId')::uuid AS student_id
         FROM pupil_reading_batch b, jsonb_array_elements(b.items) i
        WHERE b.state = 'submitted'
     )
     SELECT s.id AS student_id, s.branch_id, l.as_of AS last_as_of,
            (SELECT p.id FROM ai_proposal p
              WHERE p.kind = 'reading' AND p.entity_type = 'student' AND p.entity_id = s.id
                AND p.status = 'proposed'
              ORDER BY p.created_at DESC LIMIT 1) AS open_reading
       FROM student s
       JOIN consent c ON c.student_id = s.id AND c.decision = 'granted'
       LEFT JOIN last l ON l.student_id = s.id
      WHERE s.status = 'enrolled'
        AND NOT EXISTS (SELECT 1 FROM on_the_way w WHERE w.student_id = s.id)
        AND (
          EXISTS (SELECT 1 FROM attendance_mark a
                   WHERE a.student_id = s.id AND a.updated_at > coalesce(l.as_of, '-infinity'))
          OR EXISTS (SELECT 1 FROM exam_mark m JOIN exam_mark_sheet ms ON ms.paper_id = m.paper_id
                      WHERE m.student_id = s.id AND ms.status = 'published'
                        AND ms.published_at > coalesce(l.as_of, '-infinity'))
          OR EXISTS (SELECT 1 FROM homework_submission h
                      WHERE h.student_id = s.id AND h.marked_at > coalesce(l.as_of, '-infinity'))
          OR EXISTS (SELECT 1 FROM student_award w
                      WHERE w.student_id = s.id AND w.updated_at > coalesce(l.as_of, '-infinity'))
          OR EXISTS (SELECT 1 FROM practice_attempt pa
                      WHERE pa.student_id = s.id AND pa.recorded_at > coalesce(l.as_of, '-infinity'))
        )
      ORDER BY l.as_of NULLS FIRST, s.id
      LIMIT $1`,
    [cap],
  );
  return rows.map((r) => ({
    studentId: r.student_id,
    branchId: r.branch_id,
    lastAsOf: r.last_as_of,
    supersedes: r.open_reading,
  }));
}
