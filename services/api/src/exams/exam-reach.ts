import type { PoolClient } from 'pg';
import { isSupportSession } from '../authz/scope.service';

/**
 * Who reaches what in exams, below the campus.
 *
 * The guard answers "may this person touch exams at all" (exams_grading) and
 * "is this exam at a campus they work at" (the campus rule). Both are true of
 * every teacher at a campus, and neither is the handoff's rule, which is
 * narrower in two different ways:
 *
 *   A teacher enters marks for their own sections and subjects. The Maths
 *   teacher of 9-B writes 9-B's Maths marks - not 9-A's, and not 9-B's
 *   Science. Which sections and subjects a teacher has is the timetable:
 *   a `timetable_entry` naming them, the section and the subject.
 *
 *   An HOD signs off for their department. A department is a set of
 *   subjects, written on the grant as {"subject_ids": [...]} (0038).
 *
 * And above both, a grant with no narrowing - a principal's, a campus
 * head's - reaches every paper at its campus, as it reaches every child.
 * `class_ids` names classes outright, so it reaches every subject in them.
 *
 * As everywhere else, a person's reach is the union of their live grants,
 * whichever role carries the module: the matrix decides the level, this
 * decides the rows.
 */

/** The paper a question is being asked about, as far as reach cares. */
export interface PaperPlace {
  readonly branchId: string;
  readonly classId: string;
  readonly subjectId: string;
}

export interface PaperReach {
  /**
   * The whole paper: every child in the class. A grant with no narrowing at
   * this campus, one naming the class, or one naming the subject.
   */
  readonly whole: boolean;
  /** Otherwise, the sections the timetable says this person teaches it to. */
  readonly sectionIds: readonly string[];
  /**
   * Whether this person signs off for the paper's subject: a grant with no
   * narrowing, or one naming the subject. Not a timetable slot, and not a
   * class - teaching 9-B its Maths does not make anybody the HOD of Maths.
   */
  readonly department: boolean;
}

const LIVE_GRANTS = `SELECT branch_id, scope FROM role_grant
                      WHERE user_id = $1
                        AND valid_from <= now()
                        AND (valid_until IS NULL OR valid_until > now())
                        AND (branch_id IS NULL OR branch_id = $2)`;

export async function paperReach(
  client: PoolClient,
  userId: string,
  place: PaperPlace,
): Promise<PaperReach> {
  // Support reaches what it was let in to see, as on the roster.
  if (isSupportSession()) return { whole: true, sectionIds: [], department: true };

  const { rows } = await client.query<{ open: boolean; classwide: boolean; subject: boolean }>(
    `WITH g AS (${LIVE_GRANTS})
     SELECT
       EXISTS (SELECT 1 FROM g WHERE g.scope IS NULL) AS open,
       EXISTS (SELECT 1 FROM g
                WHERE coalesce(g.scope -> 'class_ids', '[]'::jsonb) ? $3::text) AS classwide,
       EXISTS (SELECT 1 FROM g
                WHERE coalesce(g.scope -> 'subject_ids', '[]'::jsonb) ? $4::text) AS subject`,
    [userId, place.branchId, place.classId, place.subjectId],
  );
  const grants = rows[0] ?? { open: false, classwide: false, subject: false };
  const department = grants.open || grants.subject;
  if (department || grants.classwide) {
    return { whole: true, sectionIds: [], department };
  }

  /*
   * The timetable. Asked only of somebody who holds a live grant at this
   * campus at all - a lesson slot is who teaches what, and not a grant: a
   * teacher whose access was ended this morning still has their slot until
   * the timetable is re-solved.
   */
  const { rows: taught } = await client.query<{ section_id: string }>(
    `SELECT DISTINCT t.section_id
       FROM timetable_entry t
       JOIN staff st ON st.id = t.teacher_staff_id
       JOIN section sec ON sec.id = t.section_id
      WHERE st.user_id = $1
        AND sec.class_id = $3
        AND t.subject_id = $4
        AND EXISTS (SELECT 1 FROM (${LIVE_GRANTS}) g)`,
    [userId, place.branchId, place.classId, place.subjectId],
  );
  return { whole: false, sectionIds: taught.map((r) => r.section_id), department: false };
}

/**
 * The question bank's rule: a subject, rather than a paper.
 *
 * The bank holds answer keys, so it is not every teacher's at the campus and
 * it is never a parent's. Somebody reaches a subject's bank if they would
 * reach a paper in it - a grant with no narrowing at the subject's campus,
 * one naming the subject, one naming a class that takes it, or a timetable
 * slot teaching it - and approves or retires items in it if they sign off for
 * it.
 */
export async function subjectReach(
  client: PoolClient,
  userId: string,
  subjectId: string,
): Promise<{ reaches: boolean; department: boolean } | null> {
  const { rows: subjects } = await client.query<{ branch_id: string }>(
    'SELECT branch_id FROM subject WHERE id = $1',
    [subjectId],
  );
  const subject = subjects[0];
  // Another school's subject and no subject at all are one answer.
  if (!subject) return null;
  if (isSupportSession()) return { reaches: true, department: true };

  const { rows } = await client.query<{ department: boolean; reaches: boolean }>(
    `WITH g AS (${LIVE_GRANTS})
     SELECT
       EXISTS (SELECT 1 FROM g
                WHERE g.scope IS NULL
                   OR coalesce(g.scope -> 'subject_ids', '[]'::jsonb) ? $3::text) AS department,
       EXISTS (SELECT 1 FROM g
                 JOIN class_subject cs ON cs.subject_id = $3::uuid
                WHERE coalesce(g.scope -> 'class_ids', '[]'::jsonb) ? cs.class_id::text)
       OR (EXISTS (SELECT 1 FROM g)
           AND EXISTS (SELECT 1 FROM timetable_entry t
                         JOIN staff st ON st.id = t.teacher_staff_id
                        WHERE st.user_id = $1 AND t.subject_id = $3::uuid)) AS reaches`,
    [userId, subject.branch_id, subjectId],
  );
  const found = rows[0] ?? { department: false, reaches: false };
  return { reaches: found.department || found.reaches, department: found.department };
}

/** Whether a reach covers any of the paper at all. */
export const reachesPaper = (reach: PaperReach): boolean =>
  reach.whole || reach.sectionIds.length > 0;

/** Whether a reach covers a child in this section of the paper's class. */
export const reachesSection = (
  reach: Pick<PaperReach, 'whole' | 'sectionIds'>,
  sectionId: string | null): boolean =>
  reach.whole || (sectionId !== null && reach.sectionIds.includes(sectionId));
