import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { ChatService } from './chat.service';
import { rethrowChatError, SAFEGUARDING_REFUSALS } from './chat.constraints';
import type { PartyKind } from './chat.dto';
import type { ContactRelation } from './contacts.dto';
import type { ChatDirectResult, OpenChatDirect } from './direct.dto';

/**
 * A guardian, a pupil or a member of staff opens a one-to-one with somebody the
 * rules allow. S3-API-29.
 *
 * ## Who may open a line with whom is not decided here
 *
 * It is `chat_contacts()` (0062), which is built from 0044's own predicates.
 * The caller names a contact and a child; this file looks for that row in what
 * the database offers the caller and refuses when there is none. It never
 * widens the row, never picks a seat of its own, and never decides a
 * relationship from a role name - so the line it opens is exactly the one the
 * picker showed, and nobody the picker would not show.
 *
 * The seats are then written into chat_channel_member like any other seats,
 * and every trigger 0035, 0044 and 0056 hold a seat to fires on them: a staff
 * seat on the register, a pupil seat that child's own login, a guardian seat
 * linked to that child, a child's one-to-one only with people linked to them,
 * an adult in every room. Two gates, the narrower in front - the database
 * permits a guardian a direct line with any member of staff (a line with no
 * child in it is chat_channel_needs_an_adult's business only), and chat_contacts
 * is what keeps it to their children's teachers.
 *
 * ## Why a route of its own
 *
 * POST /v1/chat/channels takes a roster and needs smart_lms W, because building
 * a room with anybody in it is moderation. A parent at R who picks a teacher
 * has no roster to send and no business sending one: here they send a person
 * and a child, and the seats come from the database's row. R, like posting,
 * because the authority is the relationship rather than the module level.
 *
 * ## One line per pair and child
 *
 * Asking twice - a double tap, an offline queue replayed, the teacher and the
 * parent reaching for each other at the same moment - returns the one line.
 * A transaction-scoped advisory lock keyed on the unordered pair and the child
 * serialises the look-then-open, so the second request waits and then finds
 * the first one's channel. What counts as "the line" is deliberately narrow:
 * a direct channel, open, with both people seated live in exactly the seats
 * this row names (neither as an observer), moderated by one of them, and
 * nobody else in it except observers. A three-way room a moderator built is
 * not a private line, and handing a parent one as if it were would be the
 * worst kind of wrong answer.
 */

interface OfferedLine {
  contact_party_kind: PartyKind;
  contact_for_student: string | null;
  my_party_kind: PartyKind;
  my_for_student: string | null;
  relation: ContactRelation;
  student_id: string | null;
}

/** Not offered, so not opened. Thrown inside the transaction, translated outside. */
class NotOffered extends Error {
  constructor() {
    super('not a contact chat_contacts() offers this caller');
    this.name = 'NotOffered';
  }
}

/** The same person offered twice for the same child; the caller must say which. */
class Ambiguous extends Error {
  constructor(readonly relations: readonly ContactRelation[]) {
    super('more than one reason matches');
    this.name = 'Ambiguous';
  }
}

@Injectable()
export class ChatDirectService {
  constructor(
    private readonly db: DatabaseService,
    private readonly chat: ChatService,
  ) {}

  async open(tenantId: string, userId: string, body: OpenChatDirect): Promise<ChatDirectResult> {
    const studentId = body.studentId ?? null;
    const relation = body.relation ?? null;

    let outcome: { channelId: string; created: boolean };
    try {
      outcome = await this.db.mutate(async (client, audit) => {
        // The pair unordered, so a teacher and a parent reaching for each other
        // at once take the same lock.
        const pair = [userId, body.contactUserId].sort().join(':');
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `chat_direct:${tenantId}:${pair}:${studentId ?? ''}`,
        ]);

        const line = await this.offered(client, tenantId, userId, body.contactUserId, studentId, relation);

        const existing = await this.existing(client, tenantId, userId, body.contactUserId, line);
        if (existing) {
          audit({
            action: 'chat_channel.direct_returned',
            entityType: 'chat_channel',
            entityId: existing.id,
            branchId: existing.branch_id,
            summary:
              'Asked to open a one-to-one that already exists; the existing one was returned and ' +
              'nothing changed',
            after: { contactUserId: body.contactUserId, studentId, relation: line.relation },
          });
          return { channelId: existing.id, created: false };
        }

        const opened = await this.openLine(client, tenantId, userId, body.contactUserId, line);
        audit({
          action: 'chat_channel.direct_opened',
          entityType: 'chat_channel',
          entityId: opened.id,
          branchId: opened.branchId,
          summary: `A one-to-one was opened (${line.relation})`,
          after: {
            kind: 'direct',
            status: 'open',
            moderatorUserId: opened.moderatorUserId,
            relation: line.relation,
            studentId: line.student_id,
            members: [
              { userId, partyKind: line.my_party_kind, onBehalfOfStudentId: line.my_for_student },
              {
                userId: body.contactUserId,
                partyKind: line.contact_party_kind,
                onBehalfOfStudentId: line.contact_for_student,
              },
            ],
          },
        });
        return { channelId: opened.id, created: true };
      });
    } catch (error) {
      if (error instanceof Ambiguous) {
        throw new BadRequestException(
          `That person is offered to you more than once for this child (${error.relations.join(', ')}). ` +
            'Say which with `relation`.',
        );
      }
      await this.recordRefusal(body, error);
      if (error instanceof NotOffered) {
        throw new ForbiddenException(
          'You cannot open a one-to-one with that person. A parent talks one-to-one with their ' +
            'child’s teachers, a pupil with their own teachers, and a member of staff with the ' +
            'pupils they teach, those pupils’ guardians and colleagues on their campus - the ' +
            'people GET /v1/chat/contacts offers. Nothing was changed.',
        );
      }
      rethrowChatError(error);
    }

    const channel = await this.chat.channel(tenantId, userId, outcome.channelId);
    return { created: outcome.created, channel };
  }

  /**
   * The row chat_contacts() offers this caller for this contact and child, or a
   * refusal. Nothing else is consulted.
   */
  private async offered(
    client: PoolClient,
    tenantId: string,
    userId: string,
    contactUserId: string,
    studentId: string | null,
    relation: ContactRelation | null,
  ): Promise<OfferedLine> {
    const { rows } = await client.query<OfferedLine>(
      `SELECT c.contact_party_kind, c.contact_for_student, c.my_party_kind, c.my_for_student,
              c.relation, c.student_id
         FROM chat_contacts($1, $2) c
        WHERE c.contact_user_id = $3
          AND c.student_id IS NOT DISTINCT FROM $4::uuid
          AND ($5::text IS NULL OR c.relation = $5)
        ORDER BY c.relation`,
      [tenantId, userId, contactUserId, studentId, relation],
    );

    if (rows.length === 0) throw new NotOffered();
    if (rows.length > 1) {
      // Two reasons with the same seats are the same line; only seats that
      // differ make the caller choose.
      const seats = new Set(
        rows.map((r) =>
          [r.my_party_kind, r.my_for_student, r.contact_party_kind, r.contact_for_student].join('|'),
        ),
      );
      if (seats.size > 1) throw new Ambiguous(rows.map((r) => r.relation));
    }
    return rows[0]!;
  }

  /** The line between these two about this child, if it is already open. */
  private async existing(
    client: PoolClient,
    tenantId: string,
    userId: string,
    contactUserId: string,
    line: OfferedLine,
  ): Promise<{ id: string; branch_id: string } | undefined> {
    const { rows } = await client.query<{ id: string; branch_id: string }>(
      `SELECT c.id, c.branch_id
         FROM chat_channel c
        WHERE c.tenant_id = $1
          AND c.kind = 'direct'
          AND c.status = 'open'
          AND c.moderator_user_id IN ($2, $5)
          AND EXISTS (
                SELECT 1 FROM chat_channel_member m
                 WHERE m.tenant_id = c.tenant_id AND m.channel_id = c.id AND m.user_id = $2
                   AND m.left_at IS NULL AND m.member_role <> 'observer'
                   AND m.party_kind = $3
                   AND m.on_behalf_of_student_id IS NOT DISTINCT FROM $4::uuid)
          AND EXISTS (
                SELECT 1 FROM chat_channel_member m
                 WHERE m.tenant_id = c.tenant_id AND m.channel_id = c.id AND m.user_id = $5
                   AND m.left_at IS NULL AND m.member_role <> 'observer'
                   AND m.party_kind = $6
                   AND m.on_behalf_of_student_id IS NOT DISTINCT FROM $7::uuid)
          AND NOT EXISTS (
                SELECT 1 FROM chat_channel_member m
                 WHERE m.tenant_id = c.tenant_id AND m.channel_id = c.id
                   AND m.user_id NOT IN ($2, $5)
                   AND m.left_at IS NULL AND m.member_role <> 'observer')
        ORDER BY c.created_at, c.id
        LIMIT 1`,
      [
        tenantId,
        userId,
        line.my_party_kind,
        line.my_for_student,
        contactUserId,
        line.contact_party_kind,
        line.contact_for_student,
      ],
    );
    return rows[0];
  }

  /**
   * A new direct channel, open, moderated by the member of staff in it - the
   * caller when both are - with the two seats the row names and nobody else.
   */
  private async openLine(
    client: PoolClient,
    tenantId: string,
    userId: string,
    contactUserId: string,
    line: OfferedLine,
  ): Promise<{ id: string; branchId: string; moderatorUserId: string }> {
    const moderatorUserId =
      line.my_party_kind === 'staff'
        ? userId
        : line.contact_party_kind === 'staff'
          ? contactUserId
          : null;
    // chat_contacts() never offers a line without a member of staff in it; if
    // it ever did, a room of children and parents is not one to open.
    if (!moderatorUserId) throw new NotOffered();

    const { rows: facts } = await client.query<{
      me: string;
      them: string;
      student_label: string | null;
      branch_id: string | null;
    }>(
      `SELECT (SELECT u.full_name FROM app_user u WHERE u.tenant_id = $1 AND u.id = $2) AS me,
              (SELECT u.full_name FROM app_user u WHERE u.tenant_id = $1 AND u.id = $3) AS them,
              (SELECT st.full_name FROM student st WHERE st.tenant_id = $1 AND st.id = $4::uuid)
                AS student_label,
              coalesce(
                -- A line about a child is on the child's campus.
                (SELECT st.branch_id FROM student st WHERE st.tenant_id = $1 AND st.id = $4::uuid),
                -- Colleagues: a campus both are on staff at, the one chat_contacts()
                -- offered them on.
                (SELECT them.branch_id
                   FROM staff them
                   JOIN staff me ON me.tenant_id = them.tenant_id AND me.branch_id = them.branch_id
                  WHERE them.tenant_id = $1 AND them.user_id = $3
                    AND me.user_id = $2 AND me.status IN ('active', 'on_leave')
                  ORDER BY them.status = 'active' DESC, me.joined_on, them.branch_id
                  LIMIT 1)) AS branch_id`,
      [tenantId, userId, contactUserId, line.student_id],
    );
    const fact = facts[0];
    if (!fact?.branch_id || !fact.me || !fact.them) throw new NotOffered();

    // The name a thread list shows when the client does not compute its own
    // from the roster; the topic names the child a guardian's line is about.
    const name = `${fact.me} · ${fact.them}`;
    const topic =
      line.my_party_kind === 'guardian' || line.contact_party_kind === 'guardian'
        ? fact.student_label
        : null;

    const { rows: created } = await client.query<{ id: string }>(
      `INSERT INTO chat_channel
         (tenant_id, branch_id, kind, name, topic, moderator_user_id, status, created_by_user_id)
       VALUES ($1, $2, 'direct', $3, $4, $5, 'open', $6)
       RETURNING id`,
      [tenantId, fact.branch_id, name, topic, moderatorUserId, userId],
    );
    const id = created[0]!.id;

    // Exactly the seats the row names. The triggers check every one of them.
    await client.query(
      `INSERT INTO chat_channel_member
         (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role,
          on_behalf_of_student_id)
       VALUES ($1, $2, 'direct', $3, $4, $5, $6), ($1, $2, 'direct', $7, $8, $9, $10)`,
      [
        tenantId,
        id,
        userId,
        line.my_party_kind,
        moderatorUserId === userId ? 'moderator' : 'member',
        line.my_for_student,
        contactUserId,
        line.contact_party_kind,
        moderatorUserId === contactUserId ? 'moderator' : 'member',
        line.contact_for_student,
      ],
    );
    // The deferred adult rule now rather than at COMMIT, so a refusal arrives
    // as a constraint this module translates rather than from the commit.
    await client.query('SET CONSTRAINTS ALL IMMEDIATE');

    return { id, branchId: fact.branch_id, moderatorUserId };
  }

  /**
   * A refused attempt, on the record although nothing was written - in a
   * transaction of its own, because the one that would have carried it rolled
   * back. Somebody reaching for a one-to-one the rules do not give them is
   * exactly what a safeguarding lead wants to be able to find.
   */
  private async recordRefusal(body: OpenChatDirect, error: unknown): Promise<void> {
    const constraint =
      error instanceof NotOffered
        ? 'chat_direct_not_offered'
        : (error as { constraint?: string } | null)?.constraint;
    if (!constraint) return;
    if (!(error instanceof NotOffered) && !SAFEGUARDING_REFUSALS.has(constraint)) return;

    await this.db.mutate((_client, audit) => {
      audit({
        action: 'chat_channel.direct_refused',
        entityType: 'chat_channel',
        summary:
          error instanceof NotOffered
            ? 'A one-to-one was refused: that person is not somebody the rules let this caller ' +
              'message. Nothing was changed.'
            : 'A one-to-one was refused by the database. Nothing was changed.',
        reason: constraint,
        after: {
          contactUserId: body.contactUserId,
          studentId: body.studentId ?? null,
          relation: body.relation ?? null,
        },
      });
      return Promise.resolve();
    });
  }
}
