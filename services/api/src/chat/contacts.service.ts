import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import type { PartyKind } from './chat.dto';
import type {
  ChatContact,
  ChatContactList,
  ChatStaffDirectory,
  ChatUnseatedList,
  ContactRelation,
  UnseatedReason,
} from './contacts.dto';

/**
 * Who a person may start a conversation with, who may moderate one, and who is
 * on a course but not yet in its discussion. S3-API-28.
 *
 * ## The rules are not here
 *
 * `chat_contacts()` (0062) decides who is offered, from 0044's own predicates -
 * chat_teaches, chat_is_guardian_of, chat_is_the_child, chat_is_staff - so the
 * picker and the triggers that refuse a seat cannot disagree. This file adds
 * names, designations and subjects to what the database returns, groups it by
 * person, and decides nothing about who may talk to whom. A filter written
 * here would be a second copy of the rule, and the day it was looser than the
 * database a child would be offered to an adult the database then refuses -
 * which is the better failure, and still a failure.
 *
 * The course waiting list asks `chat_course_learner()` (0052), the same function
 * that seats a course's learners, for the same reason.
 */
@Injectable()
export class ChatContactsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  /**
   * The people this login may open a conversation with, one entry per person.
   *
   * Nothing is filtered by role name or by module level: being a guardian, a
   * pupil or on the staff register is a fact on a row, and those rows are what
   * the database's rules read.
   */
  async contacts(tenantId: string, userId: string, q?: string): Promise<ChatContactList> {
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        contact_user_id: string;
        contact_party_kind: PartyKind;
        contact_for_student: string | null;
        my_party_kind: PartyKind;
        my_for_student: string | null;
        relation: ContactRelation;
        student_id: string | null;
        label: string;
        student_label: string | null;
        designation: string | null;
        staff_branch_id: string | null;
        subjects: string[];
      }>(
        `SELECT c.contact_user_id, c.contact_party_kind, c.contact_for_student,
                c.my_party_kind, c.my_for_student, c.relation, c.student_id,
                u.full_name AS label,
                st.full_name AS student_label,
                sf.designation, sf.branch_id AS staff_branch_id,
                CASE WHEN c.relation IN ('class_teacher', 'teacher') THEN
                  coalesce((
                    SELECT array_agg(DISTINCT sub.name ORDER BY sub.name)
                      FROM timetable_entry te
                      JOIN staff ts ON ts.tenant_id = te.tenant_id AND ts.id = te.teacher_staff_id
                      JOIN subject sub ON sub.tenant_id = te.tenant_id AND sub.id = te.subject_id
                     WHERE te.tenant_id = $1 AND te.section_id = st.section_id
                       AND ts.user_id = c.contact_user_id), '{}')
                ELSE '{}' END AS subjects
           FROM chat_contacts($1, $2) c
           JOIN app_user u ON u.tenant_id = $1 AND u.id = c.contact_user_id
           LEFT JOIN student st ON st.tenant_id = $1 AND st.id = c.student_id
           LEFT JOIN LATERAL (
             SELECT s.designation, s.branch_id
               FROM staff s
              WHERE s.tenant_id = $1 AND s.user_id = c.contact_user_id
                AND s.status IN ('active', 'on_leave')
              ORDER BY s.status = 'active' DESC, s.joined_on
              LIMIT 1
           ) sf ON c.contact_party_kind = 'staff'
          WHERE $3::text IS NULL
             OR u.full_name ILIKE $3 ESCAPE '\\'
             OR st.full_name ILIKE $3 ESCAPE '\\'
          ORDER BY u.full_name, c.contact_user_id, st.full_name NULLS FIRST, c.relation`,
        [tenantId, userId, likePattern(q)],
      );
      return rows;
    });

    // One entry per person, in the order the query sorted them.
    const people = new Map<string, ChatContact>();
    for (const row of rows) {
      let person = people.get(row.contact_user_id);
      if (!person) {
        person = {
          userId: row.contact_user_id,
          label: row.label,
          partyKind: row.contact_party_kind,
          designation: row.designation,
          branchId: row.staff_branch_id,
          reasons: [],
        };
        people.set(row.contact_user_id, person);
      }
      person.reasons.push({
        relation: row.relation,
        studentId: row.student_id,
        studentLabel: row.student_label,
        subjects: row.subjects,
        theirSeat: { partyKind: row.contact_party_kind, onBehalfOfStudentId: row.contact_for_student },
        mySeat: { partyKind: row.my_party_kind, onBehalfOfStudentId: row.my_for_student },
      });
    }

    return { items: [...people.values()] };
  }

  /**
   * The members of staff who could moderate a conversation, for choosing one.
   *
   * On the staff register (chat_is_staff: not left, not suspended, never a
   * pupil's login) and holding W or A on smart_lms through a live grant - the
   * people who moderate everywhere else in chat. Four columns and nothing more:
   * login, name, designation, campus. Nothing from payroll or the HR record, so
   * a teacher choosing a moderator needs no grant on staff_hr_payroll, and a
   * teacher who holds none learns nothing about a colleague's employment here.
   *
   * Narrowed to the campuses the caller works in, as the "needs a teacher"
   * queue is.
   */
  async staffDirectory(
    tenantId: string,
    userId: string,
    query: { q?: string | undefined; branchId?: string | undefined },
  ): Promise<ChatStaffDirectory> {
    const reach = await this.scope.branchReach(tenantId, userId);

    const rows = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        user_id: string;
        label: string;
        designation: string | null;
        branch_id: string;
        branch_name: string;
      }>(
        `SELECT DISTINCT ON (s.user_id)
                s.user_id, u.full_name AS label, s.designation, s.branch_id,
                b.name AS branch_name
           FROM staff s
           JOIN app_user u ON u.tenant_id = s.tenant_id AND u.id = s.user_id
           JOIN branch b ON b.tenant_id = s.tenant_id AND b.id = s.branch_id
          WHERE s.tenant_id = $1
            AND s.status IN ('active', 'on_leave')
            AND u.status <> 'disabled'
            AND chat_is_staff(s.tenant_id, s.user_id)
            AND EXISTS (
              SELECT 1
                FROM role_grant g
                JOIN role_permission p ON p.tenant_id = g.tenant_id AND p.role_id = g.role_id
               WHERE g.tenant_id = s.tenant_id AND g.user_id = s.user_id
                 AND p.module = 'smart_lms' AND p.level IN ('W', 'A')
                 AND app_tenant_has_module(g.tenant_id, p.module)
                 AND g.valid_from <= now()
                 AND (g.valid_until IS NULL OR g.valid_until > now()))
            AND ($2 OR s.branch_id = ANY($3::uuid[]))
            AND ($4::uuid IS NULL OR s.branch_id = $4)
            AND ($5::text IS NULL
                 OR u.full_name ILIKE $5 ESCAPE '\\'
                 OR s.designation ILIKE $5 ESCAPE '\\')
          ORDER BY s.user_id, s.status = 'active' DESC, s.joined_on
          LIMIT 500`,
        [tenantId, reach.everyone, reach.branchIds, query.branchId ?? null, likePattern(query.q)],
      );
      return rows;
    });

    return {
      items: rows
        .map((row) => ({
          userId: row.user_id,
          label: row.label,
          designation: row.designation,
          branchId: row.branch_id,
          branchName: row.branch_name,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    };
  }

  /**
   * Who is on a course but not in its discussion, and why.
   *
   * The course's learners are chat_course_learner() (0052) - the function the
   * seating triggers use - and their guardians are chat_is_guardian_of(). Every
   * one of them without a live seat is listed with the reason the database
   * would give for it, so a moderator can see why a child is missing rather
   * than guess.
   *
   * Moderating it, or the course's campus in reach - the standing that opens a
   * discussion in the first place.
   */
  async unseated(tenantId: string, userId: string, channelId: string): Promise<ChatUnseatedList> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows: found } = await client.query<{
        course_id: string;
        branch_id: string;
        moderator_user_id: string | null;
        archived: boolean;
        has_adult: boolean;
      }>(
        `SELECT c.course_id, c.branch_id, c.moderator_user_id, c.status = 'archived' AS archived,
                EXISTS (
                  SELECT 1 FROM chat_channel_member m
                   WHERE m.tenant_id = c.tenant_id AND m.channel_id = c.id
                     AND m.party_kind = 'staff' AND m.left_at IS NULL
                     AND chat_is_staff(c.tenant_id, m.user_id)) AS has_adult
           FROM chat_channel c
          WHERE c.tenant_id = $1 AND c.id = $2 AND c.course_id IS NOT NULL`,
        [tenantId, channelId],
      );
      const channel = found[0];
      if (!channel) throw new NotFoundException('No such course discussion.');

      if (channel.moderator_user_id !== userId) {
        const reach = await this.scope.branchReach(tenantId, userId);
        if (!reach.everyone && !reach.branchIds.includes(channel.branch_id)) {
          throw new ForbiddenException(
            'That discussion is on a campus you do not work in. Its moderator, or staff of its ' +
              'campus, see who is waiting.',
          );
        }
      }

      const { rows } = await client.query<{
        student_id: string;
        student_label: string;
        user_id: string | null;
        label: string | null;
        party_kind: 'student' | 'guardian';
        seat_ended: boolean;
      }>(
        `WITH candidates AS (
           SELECT e.student_id FROM course_enrolment e
            WHERE e.tenant_id = $1 AND e.course_id = $3
           UNION
           SELECT en.student_id FROM course_entitlement en
            WHERE en.tenant_id = $1 AND en.course_id = $3 AND en.student_id IS NOT NULL
           UNION
           SELECT st.id FROM course_entitlement en
             JOIN student st ON st.tenant_id = en.tenant_id AND st.user_id = en.holder_user_id
            WHERE en.tenant_id = $1 AND en.course_id = $3
         ),
         learners AS (
           SELECT c.student_id FROM candidates c
            WHERE chat_course_learner($1, $3, c.student_id)
         ),
         people AS (
           SELECT l.student_id, st.user_id, 'student'::text AS party_kind
             FROM learners l
             JOIN student st ON st.tenant_id = $1 AND st.id = l.student_id
           UNION ALL
           SELECT l.student_id, g.user_id, 'guardian'::text
             FROM learners l
             JOIN student_guardian g ON g.tenant_id = $1 AND g.student_id = l.student_id
            WHERE chat_is_guardian_of($1, g.user_id, l.student_id)
         )
         SELECT p.student_id, st.full_name AS student_label, p.user_id, u.full_name AS label,
                p.party_kind, (m.user_id IS NOT NULL AND m.left_at IS NOT NULL) AS seat_ended
           FROM people p
           JOIN student st ON st.tenant_id = $1 AND st.id = p.student_id
           LEFT JOIN app_user u ON u.tenant_id = $1 AND u.id = p.user_id
           LEFT JOIN chat_channel_member m
             ON m.tenant_id = $1 AND m.channel_id = $2 AND m.user_id = p.user_id
          WHERE p.user_id IS NULL OR m.user_id IS NULL OR m.left_at IS NOT NULL
          ORDER BY st.full_name, p.student_id, p.party_kind DESC, u.full_name`,
        [tenantId, channelId, channel.course_id],
      );

      const reason = (row: (typeof rows)[number]): UnseatedReason => {
        if (row.user_id === null) return 'no_login';
        if (channel.archived) return 'archived';
        if (!channel.has_adult) return 'no_adult';
        if (row.seat_ended) return 'seat_ended';
        return 'not_seated';
      };

      return {
        channelId,
        courseId: channel.course_id,
        items: rows.map((row) => ({
          studentId: row.student_id,
          studentLabel: row.student_label,
          userId: row.user_id,
          label: row.label,
          partyKind: row.party_kind,
          reason: reason(row),
        })),
      };
    });
  }
}

/** `%q%` for ILIKE, with the wildcards in q taken literally. Null for no search. */
function likePattern(q: string | undefined): string | null {
  const trimmed = q?.trim();
  if (!trimmed) return null;
  return `%${trimmed.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
