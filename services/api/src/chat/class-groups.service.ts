import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import { ChatService, LAST_MESSAGE_AT, UNREAD_COUNT } from './chat.service';
import { rethrowChatError } from './chat.constraints';
import type { ChatGroupAudience } from './chat.dto';
import type {
  ChatClassGroupResult,
  ChatClassGroupState,
  ChatMyClass,
  ChatMyClasses,
} from './class-groups.dto';

/**
 * A teacher's classes and their class groups (S4-API-111, 0306).
 *
 * The owner, 2026-11-15: teachers message the classes they teach "individually
 * and by class groups". Individually is /chat/direct. By class groups is two
 * channels per section - "9-B Parents" and "9-B Pupils" - whose rosters are
 * the register's, kept in the database exactly as a course discussion's are
 * (0052): this file never sends a roster.
 *
 * ## Who teaches a section is the database's sentence
 *
 * chat_section_teacher (0306) - on the staff register, and the section's class
 * teacher or timetabled in it - which is also what chat_teaches, the picker's
 * and the one-to-one's rule, now asks. The list is chat_sections_taught; the
 * open asks chat_section_teacher. Neither is restated here.
 *
 * ## Opening is idempotent
 *
 * A transaction-scoped advisory lock on (section, audience) serialises the
 * look-then-open, so two teachers of 9-B tapping "Parents" at once get one
 * group. When the group exists the caller is made sure of a seat - they teach
 * the section, so the register would seat them anyway - and it is returned.
 * Opened, returned and refused are all recorded.
 */

/** Not a teacher of that section. Thrown inside the transaction, answered outside. */
class NotTheirClass extends Error {
  constructor(readonly reason: 'not_teacher' | 'out_of_reach') {
    super('not a section this caller teaches');
    this.name = 'NotTheirClass';
  }
}

const AUDIENCE_LABEL: Record<ChatGroupAudience, string> = {
  parents: 'Parents',
  pupils: 'Pupils',
};

interface ClassRow {
  section_id: string;
  section_name: string;
  class_name: string;
  branch_id: string;
  is_class_teacher: boolean;
  subjects: string[];
  pupil_count: number;
  guardian_count: number;
}

interface GroupRow {
  id: string;
  section_id: string;
  audience: ChatGroupAudience;
  seated: boolean;
  last_message_at: Date | null;
  unread_count: string | null;
  last_message_preview: string | null;
}

const PREVIEW_LENGTH = 140;

@Injectable()
export class ChatClassGroupsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly chat: ChatService,
  ) {}

  async myClasses(tenantId: string, userId: string): Promise<ChatMyClasses> {
    const reach = await this.scope.branchReach(tenantId, userId);

    return this.db.withTenant(tenantId, async (client) => {
      const { rows: classes } = await client.query<ClassRow>(
        `SELECT sec.id AS section_id,
                c.name || '-' || sec.name AS section_name,
                c.name AS class_name,
                sec.branch_id,
                coalesce(sec.class_teacher_id = $2, false) AS is_class_teacher,
                coalesce((
                  SELECT array_agg(DISTINCT sub.name ORDER BY sub.name)
                    FROM timetable_entry te
                    JOIN staff sf ON sf.tenant_id = te.tenant_id AND sf.id = te.teacher_staff_id
                    JOIN subject sub ON sub.tenant_id = te.tenant_id AND sub.id = te.subject_id
                   WHERE te.tenant_id = $1 AND te.section_id = sec.id AND sf.user_id = $2
                ), '{}') AS subjects,
                (SELECT count(*)::int FROM student st
                  WHERE st.tenant_id = $1 AND st.section_id = sec.id
                    AND st.status IN ('enrolled', 'suspended')) AS pupil_count,
                (SELECT count(DISTINCT g.user_id)::int
                   FROM student st
                   JOIN student_guardian g ON g.tenant_id = st.tenant_id AND g.student_id = st.id
                  WHERE st.tenant_id = $1 AND st.section_id = sec.id
                    AND st.status IN ('enrolled', 'suspended')) AS guardian_count
           FROM chat_sections_taught($1, $2) t(section_id)
           JOIN section sec ON sec.tenant_id = $1 AND sec.id = t.section_id
           JOIN class c ON c.tenant_id = sec.tenant_id AND c.id = sec.class_id
          WHERE sec.active
            AND ($3::boolean OR sec.branch_id = ANY($4::uuid[]))
          ORDER BY c.ordinal NULLS LAST, c.name, sec.name`,
        [tenantId, userId, reach.everyone, reach.branchIds],
      );
      if (!classes.length) return { classes: [] };

      /*
       * The badge, the date and the line under each group: the channel list's
       * own fragments (seat-bounded by chat_seat_reads, held messages not
       * counted), and the text the caller is shown - never a withdrawn one's.
       */
      const { rows: groups } = await client.query<GroupRow>(
        `SELECT c.id, c.section_id, c.audience,
                (m.user_id IS NOT NULL AND m.left_at IS NULL) AS seated,
                ${LAST_MESSAGE_AT},
                ${UNREAD_COUNT},
                (SELECT CASE WHEN x.deleted_at IS NULL THEN left(sh.body, ${PREVIEW_LENGTH}) END
                   FROM chat_message x
                   CROSS JOIN LATERAL chat_message_shown(x.tenant_id, x.id, $2,
                                                         c.moderator_user_id IS NOT DISTINCT FROM $2) sh
                  WHERE x.tenant_id = c.tenant_id AND x.channel_id = c.id
                    AND (x.deliver_after IS NULL OR x.deliver_after <= now())
                    AND (m.user_id IS NULL
                         OR chat_seat_reads(x.tenant_id, x.channel_id, $2,
                                            x.author_user_id, x.received_at, x.deliver_after))
                  ORDER BY x.received_at DESC, x.id DESC
                  LIMIT 1) AS last_message_preview
           FROM chat_channel c
           LEFT JOIN chat_channel_member m
             ON m.tenant_id = c.tenant_id AND m.channel_id = c.id AND m.user_id = $2
          WHERE c.tenant_id = $1 AND c.kind = 'section'
            AND c.section_id = ANY($3::uuid[])`,
        [tenantId, userId, classes.map((row) => row.section_id)],
      );

      const bySection = new Map<string, Map<ChatGroupAudience, GroupRow>>();
      for (const group of groups) {
        const of = bySection.get(group.section_id) ?? new Map<ChatGroupAudience, GroupRow>();
        of.set(group.audience, group);
        bySection.set(group.section_id, of);
      }

      const state = (group: GroupRow | undefined): ChatClassGroupState => {
        if (!group) {
          return { channelId: null, unreadCount: 0, lastMessageAt: null, lastMessagePreview: null };
        }
        // Without a current seat there is nothing of the room's that is the
        // caller's to be told - the register seats every teacher of the
        // section, so this is a seat a moderator ended.
        if (!group.seated) {
          return { channelId: group.id, unreadCount: 0, lastMessageAt: null, lastMessagePreview: null };
        }
        return {
          channelId: group.id,
          unreadCount: Number(group.unread_count ?? 0),
          lastMessageAt: group.last_message_at ? group.last_message_at.toISOString() : null,
          lastMessagePreview: group.last_message_preview,
        };
      };

      return {
        classes: classes.map(
          (row): ChatMyClass => ({
            sectionId: row.section_id,
            sectionName: row.section_name,
            className: row.class_name,
            branchId: row.branch_id,
            subjects: row.subjects,
            isClassTeacher: row.is_class_teacher,
            pupilCount: row.pupil_count,
            guardianCount: row.guardian_count,
            groups: {
              parents: state(bySection.get(row.section_id)?.get('parents')),
              pupils: state(bySection.get(row.section_id)?.get('pupils')),
            },
          }),
        ),
      };
    });
  }

  async open(
    tenantId: string,
    userId: string,
    sectionId: string,
    audience: ChatGroupAudience,
  ): Promise<ChatClassGroupResult> {
    const reach = await this.scope.branchReach(tenantId, userId);

    let outcome: { channelId: string; created: boolean };
    try {
      outcome = await this.db.mutate(async (client, audit) => {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `chat_class_group:${tenantId}:${sectionId}:${audience}`,
        ]);

        const { rows: found } = await client.query<{
          branch_id: string;
          label: string;
          class_teacher_id: string | null;
          teaches: boolean;
          class_teacher_teaches: boolean;
        }>(
          `SELECT sec.branch_id, c.name || '-' || sec.name AS label, sec.class_teacher_id,
                  chat_section_teacher($1, $2, sec.id) AS teaches,
                  coalesce(chat_section_teacher($1, sec.class_teacher_id, sec.id), false)
                    AS class_teacher_teaches
             FROM section sec
             JOIN class c ON c.tenant_id = sec.tenant_id AND c.id = sec.class_id
            WHERE sec.tenant_id = $1 AND sec.id = $3`,
          [tenantId, userId, sectionId],
        );
        const section = found[0];
        // Another school's section is not there at all: row level security.
        if (!section) throw new NotFoundException('No such section.');
        if (!section.teaches) throw new NotTheirClass('not_teacher');
        if (!reach.everyone && !reach.branchIds.includes(section.branch_id)) {
          throw new NotTheirClass('out_of_reach');
        }

        const { rows: existing } = await client.query<{ id: string; status: string }>(
          `SELECT id, status FROM chat_channel
            WHERE tenant_id = $1 AND kind = 'section' AND section_id = $2 AND audience = $3`,
          [tenantId, sectionId, audience],
        );

        if (existing[0]) {
          const channel = existing[0];
          let seated = 0;
          if (channel.status === 'open') {
            // The register's view of its staff, then the caller's own seat:
            // they teach the section, so it is theirs whoever ended it.
            await client.query('SELECT chat_section_reseat_staff($1, $2)', [tenantId, channel.id]);
            const mine = await client.query(
              `INSERT INTO chat_channel_member
                 (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role,
                  on_behalf_of_student_id, kept_by_register)
               VALUES ($1, $2, 'section', $3, 'staff', 'member', NULL, true)
               ON CONFLICT (channel_id, user_id) DO UPDATE
                  SET party_kind = 'staff', on_behalf_of_student_id = NULL,
                      member_role = CASE WHEN chat_channel_member.member_role = 'moderator'
                                         THEN 'moderator' ELSE 'member' END,
                      left_at = NULL, kept_by_register = true
                WHERE chat_channel_member.left_at IS NOT NULL
                   OR chat_channel_member.party_kind <> 'staff'`,
              [tenantId, channel.id, userId],
            );
            await client.query('SET CONSTRAINTS ALL IMMEDIATE');
            const { rows: tally } = await client.query<{ seated: number }>(
              'SELECT seated FROM chat_course_seat_changes()',
            );
            seated = (tally[0]?.seated ?? 0) + (mine.rowCount ?? 0);
          }
          audit({
            action: 'chat_channel.class_group_returned',
            entityType: 'chat_channel',
            entityId: channel.id,
            branchId: section.branch_id,
            summary:
              `Asked to open "${section.label} ${AUDIENCE_LABEL[audience]}", which already exists; ` +
              (seated
                ? `it was returned with ${seated} seat${seated === 1 ? '' : 's'} put right`
                : 'it was returned and nothing changed'),
            after: { sectionId, audience, status: channel.status, seated },
          });
          return { channelId: channel.id, created: false };
        }

        // The class teacher moderates; a section with none is moderated by
        // the teacher who opened its group.
        const moderatorUserId =
          section.class_teacher_id && section.class_teacher_teaches ? section.class_teacher_id : userId;
        const name = `${section.label} ${AUDIENCE_LABEL[audience]}`;

        const { rows: created } = await client.query<{ id: string }>(
          `INSERT INTO chat_channel
             (tenant_id, branch_id, kind, section_id, audience, name, moderator_user_id,
              status, created_by_user_id)
           VALUES ($1, $2, 'section', $3, $4, $5, $6, 'open', $7)
           RETURNING id`,
          [tenantId, section.branch_id, sectionId, audience, name, moderatorUserId, userId],
        );
        const channelId = created[0]!.id;

        // Everybody, by the function the triggers use for every later change:
        // one definition of who belongs here, and it is in the database.
        await client.query('SELECT chat_section_reseat_all($1, $2)', [tenantId, channelId]);
        await client.query('SET CONSTRAINTS ALL IMMEDIATE');

        const { rows: tally } = await client.query<{ seated: number }>(
          'SELECT seated FROM chat_course_seat_changes()',
        );
        const seated = tally[0]?.seated ?? 0;

        audit({
          action: 'chat_channel.class_group_opened',
          entityType: 'chat_channel',
          entityId: channelId,
          branchId: section.branch_id,
          summary:
            `"${name}" was opened, moderated by ` +
            `${moderatorUserId === userId ? 'the teacher who opened it' : 'the class teacher'}, ` +
            `with ${seated} seat${seated === 1 ? '' : 's'} taken`,
          after: { kind: 'section', sectionId, audience, name, moderatorUserId, status: 'open', seated },
        });
        return { channelId, created: true };
      });
    } catch (error) {
      if (error instanceof NotTheirClass) {
        await this.recordRefusal(sectionId, audience, error.reason);
        throw new ForbiddenException(
          error.reason === 'not_teacher'
            ? 'You do not teach that section, so its class groups are not yours to open. A ' +
              'section’s groups are opened by its class teacher or a teacher timetabled in it. ' +
              'Nothing was changed.'
            : 'That section is on a campus you do not work in. Nothing was changed.',
        );
      }
      rethrowChatError(error);
    }

    const channel = await this.chat.channel(tenantId, userId, outcome.channelId);
    return { created: outcome.created, channel };
  }

  /**
   * A refused open, on the record although nothing was written - in a
   * transaction of its own, because the one that would have carried it rolled
   * back. Somebody reaching for a room of other people's children is what a
   * safeguarding lead wants to be able to find.
   */
  private async recordRefusal(
    sectionId: string,
    audience: ChatGroupAudience,
    reason: NotTheirClass['reason'],
  ): Promise<void> {
    await this.db.mutate((_client, audit) => {
      audit({
        action: 'chat_channel.class_group_refused',
        entityType: 'section',
        entityId: sectionId,
        summary:
          reason === 'not_teacher'
            ? 'A class group was refused: the caller does not teach that section. Nothing was changed.'
            : 'A class group was refused: that section is on a campus the caller does not work in. ' +
              'Nothing was changed.',
        reason: `chat_class_group_${reason}`,
        after: { sectionId, audience },
      });
      return Promise.resolve();
    });
  }
}
