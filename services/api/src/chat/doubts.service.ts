import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import type { ChatDoubt, ChatDoubtPage, ChatDoubtQuery } from './doubts.dto';

interface DoubtRow {
  id: string;
  channel_id: string;
  channel_name: string;
  section_id: string;
  branch_id: string;
  author_user_id: string;
  author_label: string;
  body: string;
  attachments: Record<string, unknown>[];
  client_ts: Date;
  received_at: Date;
  deliver_after: Date | null;
  other_replies: number;
}

/**
 * A teacher's unanswered doubts, asked once on the server. S3-API-37.
 *
 * Until this, every client worked the list out for itself: the console reads
 * each channel's feed (apps/console/src/lms/doubts.ts), and the phone read the
 * latest hundred messages of every class channel to count a badge. Both agree
 * on what a doubt is, and so does this, because there is no doubt table - a
 * doubt is a chat message and nothing else:
 *
 *   a top-level message (not a reply), not taken back,
 *   in a class channel (kind 'section') that is open or archived,
 *   by somebody whose seat in that channel is a pupil's;
 *
 * and it is unanswered while no reply to it from somebody seated as staff in
 * that channel stands - one not taken back. A classmate's reply is welcome and
 * does not close it: the product's promise is that a teacher looks. A staff
 * reply held for quiet hours does close it; the teacher has answered, and the
 * pupil reads it in the morning.
 *
 * WHOSE DOUBTS.
 *
 * The doubts a teacher should answer are the ones they can answer, in their
 * own sections:
 *
 *   **A seat they can answer from.** A current seat in the channel as staff,
 *   and not an observer's, or being its moderator. Posting is the seat's
 *   authority (0035's trigger), so a doubt in a channel the caller cannot
 *   post in is not theirs to answer, whatever their grant says - a principal
 *   reviewing a channel at A reads it, and is not asked to answer it here.
 *
 *   **Their section.** The channel's section is one their grants reach as a
 *   place (the school, its campus, own_sections or class_ids - the same
 *   reach the roster uses), or one they are the class teacher of, or one the
 *   timetable has them teaching - the same facts chat_teaches (0044) reads.
 *
 *   **The chat read rules.** Every doubt is put to chat_seat_reads (0056): a
 *   seat reads what was said while it was held, and a gap between two
 *   periods it was held stays hidden after it is given back. A message held
 *   for quiet hours is shown only to the channel's moderator, as the feed
 *   shows it.
 *
 * Read with withTenant, so another school's channels are not there at all.
 */
@Injectable()
export class DoubtsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  async unanswered(tenantId: string, userId: string, query: ChatDoubtQuery): Promise<ChatDoubtPage> {
    const scope = await this.scope.studentScope(tenantId, userId);
    const limit = query.limit ?? 50;

    return this.db.withTenant(tenantId, async (client) => {
      const params: unknown[] = [];
      const p = (value: unknown) => {
        params.push(value);
        return `$${params.length}`;
      };
      const tenant = p(tenantId);
      const me = p(userId);
      const everyone = p(scope.everyone);
      const branches = p(scope.branchIds);
      const sections = p(scope.sectionIds);
      const only = p(query.sectionId ?? null);

      const doubts = `
        WITH mine AS (
          SELECT c.id, c.name, c.section_id, c.branch_id, c.moderator_user_id
            FROM chat_channel c
           WHERE c.tenant_id = ${tenant}
             AND c.kind = 'section'
             AND c.status IN ('open', 'archived')
             AND (${only}::uuid IS NULL OR c.section_id = ${only}::uuid)
             -- A seat they can answer from.
             AND (c.moderator_user_id = ${me}
                  OR EXISTS (
                    SELECT 1 FROM chat_channel_member seat
                     WHERE seat.tenant_id = c.tenant_id AND seat.channel_id = c.id
                       AND seat.user_id = ${me} AND seat.left_at IS NULL
                       AND seat.party_kind = 'staff' AND seat.member_role <> 'observer'))
             -- Their section.
             AND (${everyone}::boolean
                  OR c.branch_id = ANY(${branches}::uuid[])
                  OR c.section_id = ANY(${sections}::uuid[])
                  OR EXISTS (
                    SELECT 1 FROM section sec
                     WHERE sec.tenant_id = c.tenant_id AND sec.id = c.section_id
                       AND sec.class_teacher_id = ${me})
                  OR EXISTS (
                    SELECT 1 FROM timetable_entry te
                      JOIN staff sf ON sf.tenant_id = te.tenant_id AND sf.id = te.teacher_staff_id
                     WHERE te.tenant_id = c.tenant_id AND te.section_id = c.section_id
                       AND sf.user_id = ${me}))
        ),
        doubts AS (
          SELECT m.id, m.channel_id, mine.name AS channel_name, mine.section_id, mine.branch_id,
                 m.author_user_id, m.author_label, m.body, m.attachments, m.client_ts,
                 m.received_at, m.deliver_after,
                 (SELECT count(*)::int FROM chat_message r
                   WHERE r.tenant_id = m.tenant_id AND r.reply_to_message_id = m.id) AS other_replies
            FROM mine
            JOIN chat_message m ON m.tenant_id = ${tenant} AND m.channel_id = mine.id
           WHERE m.reply_to_message_id IS NULL
             AND m.deleted_at IS NULL
             -- Asked from a pupil's seat (one that has ended still says who they were).
             AND EXISTS (
               SELECT 1 FROM chat_channel_member a
                WHERE a.tenant_id = m.tenant_id AND a.channel_id = m.channel_id
                  AND a.user_id = m.author_user_id AND a.party_kind = 'student')
             -- The read rules: what this seat held, and a hold only for the moderator.
             AND chat_seat_reads(m.tenant_id, m.channel_id, ${me},
                                 m.author_user_id, m.received_at, m.deliver_after)
             AND (m.deliver_after IS NULL OR m.deliver_after <= now()
                  OR mine.moderator_user_id = ${me})
             -- Unanswered: no standing reply from somebody seated as staff.
             AND NOT EXISTS (
               SELECT 1 FROM chat_message r
                WHERE r.tenant_id = m.tenant_id AND r.reply_to_message_id = m.id
                  AND r.deleted_at IS NULL
                  AND EXISTS (
                    SELECT 1 FROM chat_channel_member s
                     WHERE s.tenant_id = r.tenant_id AND s.channel_id = r.channel_id
                       AND s.user_id = r.author_user_id AND s.party_kind = 'staff'))
        )`;

      const { rows: counted } = await client.query<{ total: number }>(
        `${doubts} SELECT count(*)::int AS total FROM doubts`,
        params,
      );

      const before = p(query.before ?? null);
      const take = p(limit + 1);
      const { rows } = await client.query<DoubtRow>(
        `${doubts}
         SELECT * FROM doubts d
          WHERE ${before}::uuid IS NULL
             OR (d.received_at, d.id) <
                (SELECT b.received_at, b.id FROM chat_message b
                  WHERE b.tenant_id = ${tenant} AND b.id = ${before}::uuid)
          ORDER BY d.received_at DESC, d.id DESC
          LIMIT ${take}`,
        params,
      );

      const page = rows.slice(0, limit);
      return {
        items: page.map((row) => this.doubt(row)),
        total: counted[0]?.total ?? 0,
        nextBefore: rows.length > limit ? (page[page.length - 1]?.id ?? null) : null,
      };
    });
  }

  private doubt(row: DoubtRow): ChatDoubt {
    return {
      messageId: row.id,
      channelId: row.channel_id,
      channelName: row.channel_name,
      sectionId: row.section_id,
      branchId: row.branch_id,
      authorUserId: row.author_user_id,
      authorLabel: row.author_label,
      body: row.body,
      attachments: row.attachments,
      clientTs: row.client_ts.toISOString(),
      receivedAt: row.received_at.toISOString(),
      held: row.deliver_after !== null && row.deliver_after.getTime() > Date.now(),
      otherReplies: row.other_replies,
    };
  }
}
