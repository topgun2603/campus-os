import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import { ScopeService } from '../authz/scope.service';
import type { Level } from '../authz/permission.service';
import { rethrowChatError, SAFEGUARDING_REFUSALS } from './chat.constraints';
import { holdExpression, quietHours } from './quiet-hours';
import { recordDiscussionSeats } from './course-discussion';
import { recordEndedSeatPost } from './ended-seat';
import type {
  ChatChannelDetail,
  ChatChannelList,
  ChatChannelSummary,
  ChatFeed,
  ChatFeedQuery,
  ChatMemberInput,
  ChatMemberSummary,
  ChatMessageRecord,
  ChatReadResult,
  ChatReportList,
  ChatReportRecord,
  ChatReportResult,
  ChatRosterResult,
  ChatSendResult,
  ChatWithdrawnList,
  ChannelKind,
  CreateChatChannel,
  MemberRole,
  NameChatModerator,
  PartyKind,
  PostChatMessage,
  RequestChatChannel,
  UpdateChatRoster,
} from './chat.dto';

/**
 * Chat and doubts, over the channel and message tables 0035 built.
 *
 * ## Where the rules are
 *
 * Almost nowhere in this file. Every safeguarding invariant is a constraint:
 *
 *   no second child in a one-to-one channel        a partial unique index
 *   no channel of children without an adult        a deferred constraint trigger
 *   an open channel has a moderator                a CHECK
 *   only staff moderate                            a CHECK
 *   a stranger or an observer cannot post           a BEFORE INSERT trigger
 *   a channel awaiting a teacher carries nothing    the same trigger
 *   a message is never edited or un-withdrawn       a BEFORE UPDATE trigger
 *   a replayed send is one row                      a unique constraint
 *   another school is invisible                     row level security
 *   a seat is who it says (staff, pupil, guardian)  an AFTER trigger (0044)
 *   a child's one-to-one is with linked people only the same trigger, and again
 *                                                   on every message
 *   only somebody who was there reports             a trigger on chat_message_report
 *   a course discussion holds its learners and      triggers on the course tables, the
 *   their guardians (observing), and follows them   roster and the messages (0052)
 *   a seat that ended reads only what came before   chat_seat_reads(), which every read
 *   it ended, and a gap stays hidden after a        below filters through, and triggers
 *   seat is given back                              on reports, watermarks and replies (0056)
 *   a seat that ended posts nothing written after   an AFTER INSERT trigger on the message,
 *   it, and an offline send from before it only     judged by the server's receipt (0058)
 *   within a short grace window
 *
 * This service attempts the write and translates the refusal
 * (`chat.constraints.ts`). That is a deliberate inversion of the usual shape -
 * check, then write - and the reason is that the usual shape races. "Is there
 * already a pupil in this channel?" followed by an insert is two statements with
 * a gap in the middle, and in this product that gap is two children alone in a
 * room. A constraint has no gap.
 *
 * ## What is left for a handler, and why
 *
 * Authorisation, which no constraint can express: which module the caller holds
 * and at what level, which campus they work in, and whether this particular
 * conversation is theirs to see. Three decisions that are genuinely here:
 *
 *   **Posting requires the chat module at R, not W.** This is the one place the
 *   ten-module matrix does not fit the product, and pretending otherwise would
 *   break a shipped screen. Chat lives inside `smart_lms` ("Upload, moderate,
 *   classroom chat"), where the preset cell for a parent is R and there is no
 *   student role at all. Requiring W to post would mean no parent and no pupil
 *   could ever reply to a teacher - and widening the parent's cell to W would
 *   hand them the content library as well, because one cell governs both. So
 *   the module level answers "do these people have chat", and the authority to
 *   put a message in a particular channel is the seat on that channel, which a
 *   trigger enforces and a handler cannot forget. Everything that moderates -
 *   creating a channel, accepting one, changing a roster, archiving, taking
 *   somebody else's message down - requires W, which in the presets is staff
 *   and only staff.
 *
 *   **Reading somebody else's thread requires A.** A seat is the ordinary way
 *   in. Above it, a principal or an HOD - the roles that hold `smart_lms` at A -
 *   may read a thread they are not in, within their own campuses, because that
 *   is what answering a safeguarding complaint is. A class teacher at W cannot:
 *   W is for the channels they are accountable for.
 *
 *   **A withdrawn body is a masked field.** Taking a message back does not
 *   delete it, and who may still read the text is `role_permission.field_mask` -
 *   the same mechanism that gates a student's medical notes, rather than a
 *   second one invented here.
 */

/** A implies W implies R, as the matrix says of itself. */
const RANK: Record<Level, number> = { R: 1, W: 2, A: 3 };

/**
 * The masked field, and the name it answers to.
 *
 * The column is `chat_message.body`, but what is gated is not "may you read
 * messages" - every member reads the thread they are in. What is gated is the
 * body of a message somebody has taken back, which is a different question with
 * a different answer, so the mask has a name of its own. `authz/default-matrix.json`
 * denies it to every preset role but the principal.
 */
const WITHDRAWN_BODY = 'withdrawn_body';
const WITHDRAWN_BODY_FIELD = 'withdrawnBody';

interface ChannelRow {
  id: string;
  kind: ChannelKind;
  branch_id: string;
  section_id: string | null;
  name: string;
  topic: string | null;
  status: ChatChannelSummary['status'];
  moderator_user_id: string | null;
  member_role: MemberRole | null;
  left_at: Date | null;
  last_read_message_id: string | null;
  last_message_at: Date | null;
  unread_count: string | null;
}

interface MessageRow {
  id: string;
  channel_id: string;
  author_user_id: string;
  author_label: string;
  body: string | null;
  attachments: Record<string, unknown>[];
  reply_to_message_id: string | null;
  client_ts: Date;
  received_at: Date;
  deliver_after: Date | null;
  deleted_at: Date | null;
  deleted_reason: string | null;
  deleted_by_user_id: string | null;
}

interface MemberRow {
  user_id: string;
  label: string | null;
  party_kind: PartyKind;
  member_role: MemberRole;
  on_behalf_of_student_id: string | null;
  joined_at: Date;
  left_at: Date | null;
}

interface ReportRow {
  id: string;
  message_id: string;
  channel_id: string;
  author_user_id: string;
  reporter_user_id: string;
  reporter_label: string | null;
  reason: string;
  created_at: Date;
}

/** What this person may do in chat, asked once per request. */
interface Standing {
  readonly level: Level | null;
  /** W or better: may moderate the channels they are accountable for. */
  readonly mayModerate: boolean;
  /** A: may read a thread they are not in, for a safeguarding review. */
  readonly mayReadAnyThread: boolean;
  /** Whether a withdrawn message's body is theirs to read. */
  readonly mayReadWithdrawnBody: boolean;
}

/** A channel this person may see, and the seat (if any) they see it from. */
interface Visible {
  readonly channel: ChannelRow;
  readonly seat: MemberRole | null;
  readonly isModerator: boolean;
  /**
   * Whether they read the whole thread rather than what their seat held: the
   * channel's moderator, or a safeguarding review at A within its campuses.
   * Everybody else reads through `chat_seat_reads` (0056).
   */
  readonly wholeThread: boolean;
}

@Injectable()
export class ChatService {
  constructor(
    private readonly db: DatabaseService,
    private readonly permissions: PermissionService,
    private readonly scope: ScopeService,
  ) {}

  // ----------------------------------------------------------------- standing

  private async standing(tenantId: string, userId: string): Promise<Standing> {
    const access = await this.permissions.accessTo({ tenantId, userId, module: 'smart_lms' });
    const level = access?.level ?? null;
    return {
      level,
      mayModerate: level !== null && RANK[level] >= RANK.W,
      mayReadAnyThread: level === 'A',
      // Defensive when there is no access row at all: the guard has already
      // refused such a caller, and if it ever did not, the withdrawn body is
      // the last thing they should be shown.
      mayReadWithdrawnBody: access !== null && !access.deniedFields.includes(WITHDRAWN_BODY),
    };
  }

  private withheld(standing: Standing): string[] {
    return standing.mayReadWithdrawnBody ? [] : [WITHDRAWN_BODY_FIELD];
  }

  /**
   * The channel, if this person may see it at all.
   *
   * A seat is the ordinary answer, and a seat that has ended still counts: a
   * teacher who left the group in March can still read what was said in
   * February, because the record of who could read a message is the record.
   * What it does not open is March. Which messages a seat reads is the
   * database's answer (`chat_seat_reads`, 0056) - up to the moment it ended,
   * and never a gap between two periods it was held - and every read in this
   * file asks it, unless `wholeThread` says this reader is answerable for all
   * of it: the channel's moderator, or a role holding A within its campus.
   *
   * 404 rather than 403 throughout. Distinguishing "not yours" from "does not
   * exist" turns this endpoint into a way of asking whether two particular
   * people have a conversation, which is exactly the question a channel list is
   * supposed to be unable to answer.
   */
  private async visible(
    client: PoolClient,
    tenantId: string,
    userId: string,
    channelId: string,
    standing: Standing,
  ): Promise<Visible> {
    const { rows } = await client.query<ChannelRow & { seat_exists: boolean }>(
      `SELECT c.id, c.kind, c.branch_id, c.section_id, c.name, c.topic, c.status,
              c.moderator_user_id,
              m.member_role, m.left_at, m.last_read_message_id,
              (m.user_id IS NOT NULL) AS seat_exists,
              NULL::timestamptz AS last_message_at, NULL::text AS unread_count
         FROM chat_channel c
         LEFT JOIN chat_channel_member m
           ON m.tenant_id = c.tenant_id AND m.channel_id = c.id AND m.user_id = $2
        WHERE c.tenant_id = $1 AND c.id = $3`,
      [tenantId, userId, channelId],
    );

    const row = rows[0];
    // Row level security is what makes this a 404 for another school rather
    // than a permission error: the channel is not hidden from the answer, it is
    // absent from the table.
    if (!row) throw new NotFoundException('No such channel.');

    const isModerator = row.moderator_user_id === userId;
    // Asked once, and only of somebody who could be reviewing: a seat-holder
    // at A is a reviewer too, and their review is not bounded by their seat.
    const reviewing =
      !isModerator &&
      standing.mayReadAnyThread &&
      (await this.inReach(tenantId, userId, row.branch_id));

    if (row.seat_exists || isModerator) {
      return { channel: row, seat: row.member_role, isModerator, wholeThread: isModerator || reviewing };
    }

    if (reviewing) {
      return { channel: row, seat: null, isModerator, wholeThread: true };
    }

    throw new NotFoundException('No such channel.');
  }

  private async inReach(tenantId: string, userId: string, branchId: string): Promise<boolean> {
    const reach = await this.scope.branchReach(tenantId, userId);
    return reach.everyone || reach.branchIds.includes(branchId);
  }

  // ------------------------------------------------------------- the lists

  /**
   * The thread list, on all three apps.
   *
   * Only current seats. A channel somebody has left is readable by id - the
   * record does not close - but it is not in the list they open every morning.
   */
  async myChannels(tenantId: string, userId: string): Promise<ChatChannelList> {
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<ChannelRow>(
        `SELECT c.id, c.kind, c.branch_id, c.section_id, c.name, c.topic, c.status,
                c.moderator_user_id, m.member_role, m.left_at, m.last_read_message_id,
                ${LAST_MESSAGE_AT},
                ${UNREAD_COUNT}
           FROM chat_channel_member m
           JOIN chat_channel c ON c.tenant_id = m.tenant_id AND c.id = m.channel_id
          WHERE m.tenant_id = $1 AND m.user_id = $2 AND m.left_at IS NULL
          ORDER BY last_message_at DESC NULLS LAST, c.name`,
        [tenantId, userId],
      );
      return result.rows;
    });

    return { items: rows.map((row) => this.summary(row)) };
  }

  /**
   * The "needs a teacher" queue.
   *
   * The prototype's escalated doubt - "Requesting a moderator for the Class 10
   * board group · Needs a teacher owner" - is this list. A channel in
   * `pending_moderator` is a request that nobody has accepted; it carries no
   * messages, by trigger, until somebody does.
   */
  async awaitingModerator(tenantId: string, userId: string): Promise<ChatChannelList> {
    const reach = await this.scope.branchReach(tenantId, userId);

    const rows = await this.db.withTenant(tenantId, async (client) => {
      const result = await client.query<ChannelRow>(
        `SELECT c.id, c.kind, c.branch_id, c.section_id, c.name, c.topic, c.status,
                c.moderator_user_id,
                NULL::text AS member_role, NULL::timestamptz AS left_at,
                NULL::uuid AS last_read_message_id,
                NULL::timestamptz AS last_message_at, '0' AS unread_count
           FROM chat_channel c
          WHERE c.tenant_id = $1
            AND c.status = 'pending_moderator'
            AND ($2 OR c.branch_id = ANY($3::uuid[]))
          ORDER BY c.created_at`,
        [tenantId, reach.everyone, reach.branchIds],
      );
      return result.rows;
    });

    return { items: rows.map((row) => this.summary(row)) };
  }

  async channel(tenantId: string, userId: string, channelId: string): Promise<ChatChannelDetail> {
    const standing = await this.standing(tenantId, userId);

    return this.db.withTenant(tenantId, async (client) => {
      const { channel, wholeThread } = await this.visible(
        client,
        tenantId,
        userId,
        channelId,
        standing,
      );
      const members = await this.roster(
        client,
        tenantId,
        channelId,
        wholeThread ? null : userId,
      );

      const counted = await client.query<ChannelRow>(
        `SELECT c.id, c.kind, c.branch_id, c.section_id, c.name, c.topic, c.status,
                c.moderator_user_id, m.member_role, m.left_at, m.last_read_message_id,
                ${LAST_MESSAGE_AT},
                ${UNREAD_COUNT}
           FROM chat_channel c
           LEFT JOIN chat_channel_member m
             ON m.tenant_id = c.tenant_id AND m.channel_id = c.id AND m.user_id = $2
          WHERE c.tenant_id = $1 AND c.id = $3`,
        [tenantId, userId, channel.id],
      );

      return { ...this.summary(counted.rows[0] ?? channel), members };
    });
  }

  // ----------------------------------------------------------- the channels

  /**
   * A channel, with its roster, in one transaction.
   *
   * One transaction is not tidiness. A channel with a child in it and nobody
   * from the school is refused at commit by a deferred trigger, so the adult
   * and the child have to be written together; creating the channel, then the
   * pupil, then the teacher over three requests would be refused at the second
   * one and leave the school unable to build the thing at all.
   *
   * Naming a moderator opens the channel and gives them a seat in it. Naming
   * none leaves it waiting for a teacher, which is a state the product shows.
   */
  async create(
    tenantId: string,
    userId: string,
    body: CreateChatChannel,
  ): Promise<ChatChannelDetail> {
    const members = this.withModerator(body.members ?? [], body.moderatorUserId);

    try {
      return await this.db.mutate(async (client, audit) => {
        const created = await client.query<{ id: string; kind: ChannelKind; status: string }>(
          `INSERT INTO chat_channel
             (tenant_id, branch_id, kind, section_id, name, topic, moderator_user_id,
              status, created_by_user_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7,
                   CASE WHEN $7::uuid IS NULL THEN 'pending_moderator' ELSE 'open' END, $8)
           RETURNING id, kind, status`,
          [
            tenantId,
            body.branchId,
            body.kind,
            body.sectionId ?? null,
            body.name,
            body.topic ?? null,
            body.moderatorUserId ?? null,
            userId,
          ],
        );

        const channel = created.rows[0]!;
        await this.addSeats(client, tenantId, channel.id, channel.kind, members);
        await this.settleRoster(client);

        const roster = await this.roster(client, tenantId, channel.id);

        audit({
          action: 'chat_channel.created',
          entityType: 'chat_channel',
          entityId: channel.id,
          branchId: body.branchId,
          summary:
            `${body.kind} channel "${body.name}" created ${channel.status === 'open' ? 'open' : 'awaiting a moderator'}` +
            ` with ${roster.length} member${roster.length === 1 ? '' : 's'}`,
          after: {
            kind: body.kind,
            status: channel.status,
            moderatorUserId: body.moderatorUserId ?? null,
            members: members.map((m) => ({ userId: m.userId, partyKind: m.partyKind })),
          },
        });

        const detail = await this.detailOf(client, tenantId, userId, channel.id);
        return { ...detail, members: roster };
      });
    } catch (error) {
      await this.recordRefusal(undefined, error, {
        add: members,
        ...(body.moderatorUserId ? { moderator: body.moderatorUserId } : {}),
      });
      rethrowChatError(error);
    }
  }

  /**
   * A course's discussion: opened by a member of staff, who moderates it, with
   * every learner already on the course seated in the same transaction (0052).
   *
   * Who sits in it is not a roster the caller sends. The database seats the
   * children holding a seat or an enrolment on the course as students - those
   * with a login of their own - and their guardians as observers, and from
   * then on moves those seats itself as the facts move: a refund, a
   * withdrawal, a child leaving the school. Everything 0035 and 0044 hold a
   * group to holds here, because a course discussion is one: an adult from the
   * school is always in it, every seat proves what it claims, and there is no
   * one-to-one with a child inside it.
   *
   * Opening requires W, like every other channel, and the course's campus in
   * this person's reach - a teacher on one campus does not open a room for
   * children on another.
   */
  async openCourseDiscussion(
    tenantId: string,
    userId: string,
    courseId: string,
    body: { moderatorUserId: string; name?: string | undefined; topic?: string | undefined },
  ): Promise<ChatChannelDetail> {
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows: found } = await client.query<{ title: string; branch_id: string }>(
          'SELECT title, branch_id FROM course WHERE tenant_id = $1 AND id = $2',
          [tenantId, courseId],
        );
        const course = found[0];
        if (!course) throw new NotFoundException('No such course.');
        if (!(await this.inReach(tenantId, userId, course.branch_id))) {
          throw new ForbiddenException(
            'That course is on a campus you do not work in, so its discussion is not yours to open.',
          );
        }

        const name = body.name?.trim() || `${course.title} · Discussion`;
        const created = await client.query<{ id: string }>(
          `INSERT INTO chat_channel
             (tenant_id, branch_id, kind, course_id, name, topic, moderator_user_id,
              status, created_by_user_id)
           VALUES ($1, $2, 'group', $3, $4, $5, $6, 'open', $7)
           RETURNING id`,
          [tenantId, course.branch_id, courseId, name, body.topic ?? null, body.moderatorUserId, userId],
        );
        const channelId = created.rows[0]!.id;

        await this.addSeats(client, tenantId, channelId, 'group', [
          { userId: body.moderatorUserId, partyKind: 'staff', memberRole: 'moderator' },
        ]);

        // The learners already on the course, seated by the same function the
        // triggers use for every later change - so there is one definition of
        // who belongs here, and it is in the database.
        await client.query('SELECT chat_course_reseat_all($1, $2)', [tenantId, courseId]);
        await this.settleRoster(client);

        const { rows: tally } = await client.query<{ seated: number }>(
          'SELECT seated FROM chat_course_seat_changes()',
        );
        const seated = tally[0]?.seated ?? 0;

        audit({
          action: 'course_discussion.opened',
          entityType: 'chat_channel',
          entityId: channelId,
          branchId: course.branch_id,
          summary:
            `The discussion of "${course.title}" was opened, moderated by a member of staff, ` +
            `with ${seated} learner and guardian seat${seated === 1 ? '' : 's'} taken`,
          after: {
            courseId,
            name,
            moderatorUserId: body.moderatorUserId,
            seated,
          },
        });

        const detail = await this.detailOf(client, tenantId, userId, channelId);
        return { ...detail, members: await this.roster(client, tenantId, channelId) };
      });
    } catch (error) {
      await this.recordRefusal(undefined, error, { moderator: body.moderatorUserId });
      rethrowChatError(error);
    }
  }

  /**
   * A channel somebody has asked for, with nobody in it yet.
   *
   * The pupils who want a board-practice group are deliberately **not** written
   * as members, and that is the schema talking rather than an oversight: a
   * channel holding children and no staff is refused at commit, and an empty
   * channel is explicitly fine. So a request is a named, visible, empty channel
   * in `pending_moderator` with the requester recorded as its creator, and the
   * roster is written by the member of staff who accepts it.
   *
   * It is also the reason this item ships no flag table. "Requesting a
   * moderator" has a state already - the channel's own - and a second table
   * duplicating it would be two answers to "is anybody accountable for this
   * group yet". Flagging a *message* is a different thing with a table of its
   * own - see `report()`.
   */
  async request(
    tenantId: string,
    userId: string,
    body: RequestChatChannel,
  ): Promise<ChatChannelDetail> {
    try {
      return await this.db.mutate(async (client, audit) => {
        const created = await client.query<{ id: string }>(
          `INSERT INTO chat_channel
             (tenant_id, branch_id, kind, name, topic, created_by_user_id)
           VALUES ($1, $2, 'group', $3, $4, $5)
           RETURNING id`,
          [tenantId, body.branchId, body.name, body.topic ?? null, userId],
        );

        const id = created.rows[0]!.id;

        audit({
          action: 'chat_channel.requested',
          entityType: 'chat_channel',
          entityId: id,
          branchId: body.branchId,
          summary: `A group "${body.name}" was requested and is waiting for a teacher to take it on`,
          after: { name: body.name, topic: body.topic ?? null, status: 'pending_moderator' },
        });

        const detail = await this.detailOf(client, tenantId, userId, id);
        return { ...detail, members: [] };
      });
    } catch (error) {
      rethrowChatError(error);
    }
  }

  /**
   * A member of staff takes the channel on, or replaces whoever had it.
   *
   * Accepting a channel and being in it are one act: the moderator gets a staff
   * moderator seat in the same transaction, because a channel answerable to
   * somebody who is not in it is the failure the "needs a teacher" state exists
   * to prevent.
   *
   * A pupil named here is refused by a CHECK - only staff moderate - rather
   * than by this method.
   */
  async nameModerator(
    tenantId: string,
    userId: string,
    channelId: string,
    body: NameChatModerator,
  ): Promise<ChatChannelDetail> {
    const standing = await this.standing(tenantId, userId);

    try {
      return await this.db.mutate(async (client, audit) => {
        const { channel } = await this.visibleToModerator(
          client,
          tenantId,
          userId,
          channelId,
          standing,
        );

        await client.query(
          `INSERT INTO chat_channel_member
             (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role)
           VALUES ($1, $2, $3, $4, 'staff', 'moderator')
           ON CONFLICT (channel_id, user_id) DO UPDATE
              SET member_role = 'moderator',
                  -- Rejoining clears the leaving date, which is the schema's
                  -- stated trade-off: one row per person per channel, and a
                  -- teacher who comes back is the same seat.
                  left_at = NULL`,
          [tenantId, channel.id, channel.kind, body.userId],
        );

        const updated = await client.query<{ status: string }>(
          `UPDATE chat_channel
              SET moderator_user_id = $3,
                  -- Archived stays archived: naming somebody accountable for a
                  -- finished conversation must not reopen it.
                  status = CASE WHEN status = 'pending_moderator' THEN 'open' ELSE status END
            WHERE tenant_id = $1 AND id = $2
            RETURNING status`,
          [tenantId, channel.id, body.userId],
        );

        /*
         * A course discussion seats nobody while it has no adult on the
         * register in it (0052) - the moderator who left the school, say. A new
         * moderator is that adult, so the learners still on the course are
         * seated now rather than at their next refund or enrolment.
         */
        const course = await client.query<{ course_id: string }>(
          `SELECT course_id FROM chat_channel
            WHERE tenant_id = $1 AND id = $2 AND course_id IS NOT NULL`,
          [tenantId, channel.id],
        );
        if (course.rows[0]) {
          await client.query('SELECT chat_course_reseat_all($1, $2)', [
            tenantId,
            course.rows[0].course_id,
          ]);
          await recordDiscussionSeats(
            client,
            audit,
            { entityType: 'course', entityId: course.rows[0].course_id, branchId: channel.branch_id },
            'a new moderator',
          );
        }

        await this.settleRoster(client);

        audit({
          action: 'chat_channel.moderated',
          entityType: 'chat_channel',
          entityId: channel.id,
          branchId: channel.branch_id,
          summary:
            channel.moderator_user_id === null
              ? `"${channel.name}" was taken on by a member of staff and is now open`
              : `The member of staff accountable for "${channel.name}" was changed`,
          before: { moderatorUserId: channel.moderator_user_id, status: channel.status },
          after: { moderatorUserId: body.userId, status: updated.rows[0]?.status ?? channel.status },
        });

        const detail = await this.detailOf(client, tenantId, userId, channel.id);
        return { ...detail, members: await this.roster(client, tenantId, channel.id) };
      });
    } catch (error) {
      await this.recordRefusal(channelId, error, { moderator: body.userId });
      rethrowChatError(error);
    }
  }

  /**
   * Seats added and seats ended, in one transaction.
   *
   * One request rather than two endpoints, because of the case the schema was
   * built around: the group whose only teacher resigns. Removing them is
   * refused while children are still in the channel, so the replacement has to
   * be named in the same breath - and `add` and `remove` on one request is what
   * "the same breath" means to a client.
   *
   * A removal does not delete the row. Leaving sets a date, because who could
   * read a message when it was sent is part of the record a school has to keep.
   */
  async updateRoster(
    tenantId: string,
    userId: string,
    channelId: string,
    body: UpdateChatRoster,
  ): Promise<ChatRosterResult> {
    const add = body.add ?? [];
    const remove = body.remove ?? [];
    if (!add.length && !remove.length) {
      throw new BadRequestException('Name somebody to add or somebody to remove.');
    }

    const standing = await this.standing(tenantId, userId);

    try {
      return await this.db.mutate(async (client, audit) => {
        const { channel } = await this.visibleToModerator(
          client,
          tenantId,
          userId,
          channelId,
          standing,
        );

        /*
         * The one rule in this module that is a handler rule, and it is here
         * because it spans two tables in a way a CHECK cannot see: the person
         * named on the channel as accountable for it must have a seat in it.
         * Removing their seat would leave an open channel moderated by somebody
         * who is not in the room - which the adult trigger does not catch,
         * because another teacher may well be present.
         *
         * It owes a constraint. Written as a trigger on chat_channel_member it
         * would be enforced for every future code path rather than this one,
         * and that belongs in a migration, which is not this item's to write.
         */
        if (channel.moderator_user_id && remove.includes(channel.moderator_user_id)) {
          throw new ConflictException(
            'That person is the member of staff accountable for this channel. Name a new ' +
              'moderator first; a channel answerable to somebody who is not in it is the ' +
              'state "needs a teacher" exists to prevent.',
          );
        }

        const added = await this.addSeats(client, tenantId, channel.id, channel.kind, add);

        let removed: string[] = [];
        if (remove.length) {
          const left = await client.query<{ user_id: string }>(
            `UPDATE chat_channel_member
                SET left_at = now()
              WHERE tenant_id = $1 AND channel_id = $2
                AND user_id = ANY($3::uuid[])
                AND left_at IS NULL
              RETURNING user_id`,
            [tenantId, channel.id, remove],
          );
          removed = left.rows.map((row) => row.user_id);
        }

        // Fires the deferred trigger now, inside the transaction, so a channel
        // left without an adult is refused here - with the roster rolled back -
        // rather than at COMMIT after the audit row has been written.
        await this.settleRoster(client);

        const members = await this.roster(client, tenantId, channel.id);

        audit({
          action: 'chat_channel.roster_changed',
          entityType: 'chat_channel',
          entityId: channel.id,
          branchId: channel.branch_id,
          summary:
            `${added.length} seat${added.length === 1 ? '' : 's'} added and ` +
            `${removed.length} ended on "${channel.name}"`,
          after: {
            added: add.map((m) => ({ userId: m.userId, partyKind: m.partyKind })),
            removed,
          },
        });

        return { channelId: channel.id, added: added.length, removed: removed.length, members };
      });
    } catch (error) {
      // A roster change refused because it would leave children without an
      // adult is recorded, in a transaction of its own because the one that
      // would have carried it has just rolled back. Somebody trying to walk out
      // of a channel full of children is exactly the attempt a school should be
      // able to find afterwards.
      await this.recordRefusal(channelId, error, { add, remove });
      rethrowChatError(error);
    }
  }

  async archive(tenantId: string, userId: string, channelId: string): Promise<ChatChannelDetail> {
    const standing = await this.standing(tenantId, userId);

    try {
      return await this.db.mutate(async (client, audit) => {
        const { channel } = await this.visibleToModerator(
          client,
          tenantId,
          userId,
          channelId,
          standing,
        );

        if (channel.status === 'archived') {
          throw new ConflictException('That conversation is already archived.');
        }

        // There is no 'deleted'. A channel is the container for a record that
        // has to survive, so the only way out is archived - and a late sync
        // from a phone that was offline still lands in it, deliberately.
        await client.query(
          `UPDATE chat_channel SET status = 'archived', archived_at = now()
            WHERE tenant_id = $1 AND id = $2`,
          [tenantId, channel.id],
        );

        audit({
          action: 'chat_channel.archived',
          entityType: 'chat_channel',
          entityId: channel.id,
          branchId: channel.branch_id,
          summary: `"${channel.name}" was archived. Its messages stay readable.`,
          before: { status: channel.status },
          after: { status: 'archived' },
        });

        const detail = await this.detailOf(client, tenantId, userId, channel.id);
        return { ...detail, members: await this.roster(client, tenantId, channel.id) };
      });
    } catch (error) {
      rethrowChatError(error);
    }
  }

  // ----------------------------------------------------------- the messages

  /**
   * The feed: one channel, newest first.
   *
   * Three things decided here rather than by the client.
   *
   * **Withdrawn messages are present as tombstones.** A thread with holes in it
   * reads as a thread somebody edited, which is the opposite of what full
   * retention is for. The body is omitted - the key is absent, not null - unless
   * this reader's role holds the grant for it.
   *
   * **A held message is visible to its author and to the people accountable for
   * the channel, and to nobody else.** The sender needs to see that their 21:40
   * message is queued rather than lost; the recipient's evening is the point of
   * the hold.
   *
   * **Keyset pagination on (received_at, id)**, which is the index the schema
   * built for exactly this. An offset page would skip or repeat a message
   * whenever one arrived mid-scroll.
   */
  async feed(
    tenantId: string,
    userId: string,
    channelId: string,
    query: ChatFeedQuery,
  ): Promise<ChatFeed> {
    const standing = await this.standing(tenantId, userId);
    const limit = query.limit ?? 50;

    return this.db.withTenant(tenantId, async (client) => {
      const { channel, isModerator, wholeThread } = await this.visible(
        client,
        tenantId,
        userId,
        channelId,
        standing,
      );
      const maySeeHeld = isModerator || standing.mayReadAnyThread;

      /*
       * $8: whether this reader is answerable for the whole thread. Otherwise
       * each message is put to chat_seat_reads - the owner's rule, in the
       * database: a seat that ended reads up to the moment it ended, a gap
       * between two seats stays hidden, and an attachment goes where its
       * message goes. A message filtered out here is absent rather than a
       * tombstone: a tombstone would say the room went on talking.
       */
      const { rows } = await client.query<MessageRow>(
        `SELECT m.id, m.channel_id, m.author_user_id, m.author_label,
                ${bodyOrNull('$7')},
                m.attachments, m.reply_to_message_id, m.client_ts, m.received_at,
                m.deliver_after, m.deleted_at, m.deleted_reason, m.deleted_by_user_id
           FROM chat_message m
          WHERE m.tenant_id = $1 AND m.channel_id = $2
            AND ($8 OR chat_seat_reads(m.tenant_id, m.channel_id, $3,
                                       m.author_user_id, m.received_at, m.deliver_after))
            AND (m.deliver_after IS NULL OR m.deliver_after <= now()
                 OR m.author_user_id = $3 OR $4)
            AND ($5::uuid IS NULL
                 OR (m.received_at, m.id) <
                    (SELECT b.received_at, b.id FROM chat_message b
                      WHERE b.tenant_id = $1 AND b.id = $5))
          ORDER BY m.received_at DESC, m.id DESC
          LIMIT $6`,
        [
          tenantId,
          channel.id,
          userId,
          maySeeHeld,
          query.before ?? null,
          // One more than asked for, and the extra row is never returned. It
          // is how the answer knows whether there is another page: a full page
          // alone cannot tell, so a client would always make one more request
          // to be shown nothing.
          limit + 1,
          standing.mayReadWithdrawnBody,
          wholeThread,
        ],
      );

      const page = rows.slice(0, limit);

      return {
        channelId: channel.id,
        messages: page.map((row) => this.message(row)),
        withheldFields: this.withheld(standing),
        nextBefore: rows.length > limit ? (page[page.length - 1]?.id ?? null) : null,
      };
    });
  }

  /**
   * A send, from a device that may have been offline for three days.
   *
   * The idempotency key is the natural key of a message: `(tenant, author,
   * key)` is unique and the insert is `ON CONFLICT DO NOTHING`, so the same
   * send arriving four times because the phone never saw our reply is one row
   * and one message. The caller is told which it was, so it can clear its queue
   * honestly rather than on a 200.
   *
   * Whether this person may post at all is the database's answer, not this
   * method's: a stranger, an observer and a channel nobody has accepted are all
   * refused by the trigger on the table. Attempting the write is the only
   * version of that check with no gap in it.
   */
  async send(
    tenantId: string,
    userId: string,
    channelId: string,
    body: PostChatMessage,
  ): Promise<ChatSendResult> {
    const window = quietHours();

    try {
      return await this.db.mutate(async (client, audit) => {
        const columns =
          'id, channel_id, author_user_id, author_label, body, attachments, ' +
          'reply_to_message_id, client_ts, received_at, deliver_after, ' +
          'deleted_at, deleted_reason, deleted_by_user_id';

        const { rows } = await client.query<MessageRow & { replayed: boolean }>(
          `WITH sent AS (
             INSERT INTO chat_message
               (id, tenant_id, channel_id, author_user_id, author_label, body, attachments,
                reply_to_message_id, client_ts, deliver_after, idempotency_key)
             SELECT coalesce($3::uuid, uuid_generate_v7()), c.tenant_id, c.id, $4,
                    -- The name on the record is the one in the register now, read
                    -- here rather than taken from a token that may be fifteen
                    -- minutes old.
                    (SELECT u.full_name FROM app_user u
                      WHERE u.tenant_id = c.tenant_id AND u.id = $4),
                    $5, coalesce($6::jsonb, '[]'::jsonb), $7, $8,
                    ${holdExpression('$10', '$11::int', '$12::int')},
                    $9
               FROM chat_channel c
              WHERE c.tenant_id = $1 AND c.id = $2
             ON CONFLICT (tenant_id, author_user_id, idempotency_key) DO NOTHING
             RETURNING ${columns}
           )
           SELECT false AS replayed, ${columns} FROM sent
           UNION ALL
           SELECT true AS replayed, ${columns}
             FROM chat_message m
            WHERE m.tenant_id = $1 AND m.author_user_id = $4 AND m.idempotency_key = $9
              AND NOT EXISTS (SELECT 1 FROM sent)`,
          [
            tenantId,
            channelId,
            body.id ?? null,
            userId,
            body.body ?? '',
            body.attachments ? JSON.stringify(body.attachments) : null,
            body.replyToMessageId ?? null,
            body.clientTs,
            body.idempotencyKey,
            window.timezone,
            window.startHour,
            window.endHour,
          ],
        );

        const row = rows[0];
        // No insert and no prior row means the channel is not in this school's
        // table at all - which is what another tenant's channel looks like from
        // here, because row level security removed it rather than refusing it.
        if (!row) throw new NotFoundException('No such channel.');

        if (row.channel_id !== channelId) {
          // The key is scoped to the author, deliberately not to the channel:
          // fewer columns is a stronger guarantee, and a client that retried a
          // send against the wrong channel must not succeed twice.
          throw new ConflictException(
            'That idempotency key already belongs to a message in another conversation. A ' +
              'key is the natural key of one send.',
          );
        }

        const held = row.deliver_after !== null && row.deliver_after.getTime() > Date.now();

        audit({
          action: row.replayed ? 'chat_message.replayed' : 'chat_message.sent',
          entityType: 'chat_message',
          entityId: row.id,
          branchId: await this.branchOf(client, tenantId, row.channel_id),
          /*
           * Never the body, in the summary or anywhere else on this event. The
           * audit trail is read through its own module, by people the chat
           * field mask does not apply to; a message copied into a summary is a
           * message that has left the column whose permissions were written for
           * it. The same reasoning as the attendance remark.
           */
          summary: row.replayed
            ? 'A device re-sent a message it had already delivered; one row, as before'
            : `A message was sent${held ? `, held until ${row.deliver_after?.toISOString()}` : ''}`,
          after: {
            channelId: row.channel_id,
            held,
            deliverAfter: row.deliver_after?.toISOString() ?? null,
            attachments: row.attachments.length,
          },
        });

        return { message: this.message(row, true), replayed: row.replayed, held };
      });
    } catch (error) {
      await recordEndedSeatPost(this.db, channelId, error, body);
      rethrowChatError(error);
    }
  }

  /**
   * Taking a message back, which is as far as deletion goes here.
   *
   * The body is not touched. `deleted_at`, who and why are a tombstone beside an
   * intact message, and the text stays readable to a role that holds the field
   * grant - because a school answering a safeguarding complaint six months
   * later cannot be told the message is gone, and "the sender deleted it" is
   * not an answer. A trigger refuses any update that reaches the body, so this
   * is not a promise the handler makes.
   *
   * Who may: the author, or somebody moderating this channel. A refusal is
   * recorded, because an attempt to take down somebody else's message in a
   * safeguarding thread is a thing a school should be able to find.
   */
  async withdraw(
    tenantId: string,
    userId: string,
    messageId: string,
    reason: string,
  ): Promise<ChatMessageRecord> {
    const standing = await this.standing(tenantId, userId);

    try {
      return await this.db.mutate(async (client, audit) => {
        const found = await client.query<{
          channel_id: string;
          branch_id: string;
          channel_name: string;
          author_user_id: string;
          already: Date | null;
          moderator_user_id: string | null;
          moderates: boolean;
        }>(
          `SELECT m.channel_id, c.branch_id, c.name AS channel_name, m.author_user_id,
                  m.deleted_at AS already, c.moderator_user_id,
                  EXISTS (
                    SELECT 1 FROM chat_channel_member x
                     WHERE x.tenant_id = m.tenant_id AND x.channel_id = m.channel_id
                       AND x.user_id = $3 AND x.member_role = 'moderator' AND x.left_at IS NULL
                  ) AS moderates
             FROM chat_message m
             JOIN chat_channel c ON c.tenant_id = m.tenant_id AND c.id = m.channel_id
            WHERE m.tenant_id = $1 AND m.id = $2`,
          [tenantId, messageId, userId],
        );

        const target = found.rows[0];
        if (!target) throw new NotFoundException('No such message.');
        if (target.already) {
          throw new ConflictException(
            'That message has already been withdrawn. A withdrawal is one-way: its body is ' +
              'intact and readable to a role holding the grant for it.',
          );
        }

        const mine = target.author_user_id === userId;
        const moderating =
          standing.mayModerate &&
          (target.moderates ||
            target.moderator_user_id === userId ||
            standing.mayReadAnyThread);

        if (!mine && !moderating) {
          throw new NotMine(target.channel_id, target.branch_id);
        }

        const { rows } = await client.query<MessageRow>(
          `UPDATE chat_message
              SET deleted_at = now(), deleted_by_user_id = $3, deleted_reason = $4
            WHERE tenant_id = $1 AND id = $2 AND deleted_at IS NULL
            RETURNING id, channel_id, author_user_id, author_label,
                      ${bodyOrNull('$5', '')}, attachments, reply_to_message_id,
                      client_ts, received_at, deliver_after,
                      deleted_at, deleted_reason, deleted_by_user_id`,
          [tenantId, messageId, userId, reason, standing.mayReadWithdrawnBody],
        );

        const row = rows[0];
        if (!row) throw new ConflictException('That message has already been withdrawn.');

        audit({
          action: 'chat_message.withdrawn',
          entityType: 'chat_message',
          entityId: row.id,
          branchId: target.branch_id,
          summary: mine
            ? `The author withdrew their own message in "${target.channel_name}". The body is retained.`
            : `A message in "${target.channel_name}" was withdrawn by a moderator. The body is retained.`,
          // The reason somebody typed, in the field the audit trail keeps for a
          // judgement. Not the message.
          reason,
          after: { channelId: row.channel_id, authorUserId: row.author_user_id, withdrawn: true },
        });

        return this.message(row);
      });
    } catch (error) {
      if (error instanceof NotMine) {
        await this.db.mutate((_client, audit) => {
          audit({
            action: 'chat_message.withdrawal_refused',
            entityType: 'chat_message',
            entityId: messageId,
            branchId: error.branchId,
            summary:
              'Somebody tried to withdraw a message that is neither theirs nor in a channel ' +
              'they moderate. Nothing was changed.',
            reason,
            after: { channelId: error.channelId },
          });
          return Promise.resolve();
        });

        throw new ForbiddenException(
          'You may withdraw your own messages, and any message in a channel you moderate. ' +
            'This is neither.',
        );
      }
      rethrowChatError(error);
    }
  }

  /**
   * What has been taken back in this channel, newest first.
   *
   * The moderation review list, and the reason a withdrawal keeps its body.
   * Bodies here are subject to the same field mask as the feed: a role that may
   * not read a withdrawn body sees the tombstones, the reasons and who did it -
   * which is most of what a review needs - and not the text.
   */
  async withdrawn(
    tenantId: string,
    userId: string,
    channelId: string,
  ): Promise<ChatWithdrawnList> {
    const standing = await this.standing(tenantId, userId);

    return this.db.withTenant(tenantId, async (client) => {
      const { channel } = await this.visibleToModerator(
        client,
        tenantId,
        userId,
        channelId,
        standing,
      );

      const { rows } = await client.query<MessageRow>(
        `SELECT m.id, m.channel_id, m.author_user_id, m.author_label,
                ${bodyOrNull('$3')},
                m.attachments, m.reply_to_message_id, m.client_ts, m.received_at,
                m.deliver_after, m.deleted_at, m.deleted_reason, m.deleted_by_user_id
           FROM chat_message m
          WHERE m.tenant_id = $1 AND m.channel_id = $2 AND m.deleted_at IS NOT NULL
          ORDER BY m.deleted_at DESC
          LIMIT 200`,
        [tenantId, channel.id, standing.mayReadWithdrawnBody],
      );

      return {
        channelId: channel.id,
        messages: rows.map((row) => this.message(row)),
        withheldFields: this.withheld(standing),
      };
    });
  }

  /**
   * Somebody in a conversation saying a message in it was wrong.
   *
   * The reporter has to be able to see the conversation - a stranger is told
   * it does not exist, as everywhere else in this module - and the database
   * refuses anybody who was never in it (`chat_message_report_reporter_was_there`),
   * which is what stops a reviewer at A filing reports as though they were a
   * participant. One per person per message; a second is answered with the
   * first, the way a replayed send is.
   *
   * Audited, with the reporter's words in the field kept for a judgement and
   * never the message itself.
   */
  async report(
    tenantId: string,
    userId: string,
    messageId: string,
    reason: string,
  ): Promise<ChatReportResult> {
    const standing = await this.standing(tenantId, userId);

    try {
      return await this.db.mutate(async (client, audit) => {
        const found = await client.query<{ channel_id: string; author_user_id: string }>(
          `SELECT m.channel_id, m.author_user_id FROM chat_message m
            WHERE m.tenant_id = $1 AND m.id = $2`,
          [tenantId, messageId],
        );
        const target = found.rows[0];
        if (!target) throw new NotFoundException('No such message.');

        const { channel } = await this.visible(client, tenantId, userId, target.channel_id, standing);

        const columns = `r.id, r.message_id, r.reporter_user_id, r.reason, r.created_at`;
        const { rows } = await client.query<
          Pick<ReportRow, 'id' | 'message_id' | 'reporter_user_id' | 'reason' | 'created_at'> & {
            replayed: boolean;
          }
        >(
          `WITH made AS (
             INSERT INTO chat_message_report (tenant_id, message_id, reporter_user_id, reason)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (tenant_id, message_id, reporter_user_id) DO NOTHING
             RETURNING id, message_id, reporter_user_id, reason, created_at
           )
           SELECT false AS replayed, r.* FROM made r
           UNION ALL
           SELECT true AS replayed, ${columns}
             FROM chat_message_report r
            WHERE r.tenant_id = $1 AND r.message_id = $2 AND r.reporter_user_id = $3
              AND NOT EXISTS (SELECT 1 FROM made)`,
          [tenantId, messageId, userId, reason],
        );
        const row = rows[0]!;

        // A second report is recorded too, as what it is: the same concern
        // raised again, which a reviewer may want to see, and not a new one.
        audit({
          action: row.replayed ? 'chat_message.report_repeated' : 'chat_message.reported',
          entityType: 'chat_message',
          entityId: messageId,
          branchId: channel.branch_id,
          summary: row.replayed
            ? `The same person reported a message in "${channel.name}" again; one report, as before`
            : `A message in "${channel.name}" was reported by somebody in the conversation`,
          reason,
          after: {
            reportId: row.id,
            channelId: channel.id,
            authorUserId: target.author_user_id,
          },
        });

        const label = await client.query<{ full_name: string }>(
          'SELECT full_name FROM app_user WHERE tenant_id = $1 AND id = $2',
          [tenantId, userId],
        );

        return {
          report: this.reportRecord({
            ...row,
            channel_id: channel.id,
            author_user_id: target.author_user_id,
            reporter_label: label.rows[0]?.full_name ?? null,
          }),
          replayed: row.replayed,
        };
      });
    } catch (error) {
      rethrowChatError(error);
    }
  }

  /**
   * The reports on a conversation, for a safeguarding review.
   *
   * A, not W. A moderator at W is very often the adult a report is about, and a
   * list that showed the teacher which child had reported them would be the
   * most dangerous screen in the product. The principal and the HOD read it,
   * within their campuses.
   */
  async reports(tenantId: string, userId: string, channelId: string): Promise<ChatReportList> {
    const standing = await this.standing(tenantId, userId);

    return this.db.withTenant(tenantId, async (client) => {
      const { rows: found } = await client.query<{ branch_id: string }>(
        'SELECT branch_id FROM chat_channel WHERE tenant_id = $1 AND id = $2',
        [tenantId, channelId],
      );
      const channel = found[0];
      if (!channel || !standing.mayReadAnyThread || !(await this.inReach(tenantId, userId, channel.branch_id))) {
        throw new NotFoundException('No such channel.');
      }

      const { rows } = await client.query<ReportRow>(
        `SELECT r.id, r.message_id, r.reporter_user_id, r.reason, r.created_at,
                m.channel_id, m.author_user_id, u.full_name AS reporter_label
           FROM chat_message_report r
           JOIN chat_message m ON m.tenant_id = r.tenant_id AND m.id = r.message_id
           LEFT JOIN app_user u ON u.tenant_id = r.tenant_id AND u.id = r.reporter_user_id
          WHERE r.tenant_id = $1 AND m.channel_id = $2
          ORDER BY r.created_at DESC, r.id DESC
          LIMIT 200`,
        [tenantId, channelId],
      );

      return { channelId, items: rows.map((row) => this.reportRecord(row)) };
    });
  }

  private reportRecord(row: ReportRow): ChatReportRecord {
    return {
      id: row.id,
      messageId: row.message_id,
      channelId: row.channel_id,
      messageAuthorUserId: row.author_user_id,
      reporterUserId: row.reporter_user_id,
      reporterLabel: row.reporter_label,
      reason: row.reason,
      createdAt: row.created_at.toISOString(),
    };
  }

  /**
   * How far this person has read.
   *
   * A mutation, so it is recorded like every other one - and the record is
   * worth more here than it looks. "Was the parent ever shown this message"
   * is a question a school is asked, and a watermark with no history answers
   * only where they are now.
   */
  async markRead(
    tenantId: string,
    userId: string,
    channelId: string,
    messageId: string,
  ): Promise<ChatReadResult> {
    try {
      return await this.db.mutate(async (client, audit) => {
        const { rows } = await client.query<{ last_read_message_id: string }>(
          `UPDATE chat_channel_member m
              SET last_read_message_id = $4
            WHERE m.tenant_id = $1 AND m.channel_id = $2 AND m.user_id = $3
              AND m.left_at IS NULL
              -- The foreign key proves the message is this school's; this
              -- proves it is this conversation's. A watermark pointing into
              -- another thread would count the wrong unread. And it is one
              -- this seat reads (0056): a re-seated member cannot mark a
              -- message from their gap as read, which would be confirming it
              -- exists. 0056's trigger refuses the same write by name.
              AND EXISTS (
                SELECT 1 FROM chat_message x
                 WHERE x.tenant_id = $1 AND x.id = $4 AND x.channel_id = $2
                   AND chat_seat_reads(x.tenant_id, x.channel_id, $3,
                                       x.author_user_id, x.received_at, x.deliver_after)
              )
            RETURNING last_read_message_id`,
          [tenantId, channelId, userId, messageId],
        );

        if (!rows.length) {
          throw new NotFoundException(
            'No such conversation, or that message is not in it. A watermark points at a ' +
              'message in the thread it belongs to.',
          );
        }

        const counted = await client.query<{ unread_count: string; branch_id: string }>(
          `SELECT ${UNREAD_COUNT}, c.branch_id
             FROM chat_channel c
             JOIN chat_channel_member m
               ON m.tenant_id = c.tenant_id AND m.channel_id = c.id AND m.user_id = $2
            WHERE c.tenant_id = $1 AND c.id = $3`,
          [tenantId, userId, channelId],
        );

        audit({
          action: 'chat_channel.read',
          entityType: 'chat_channel',
          entityId: channelId,
          branchId: counted.rows[0]?.branch_id,
          summary: 'A reader marked this conversation read up to a message',
          after: { lastReadMessageId: messageId },
        });

        return {
          channelId,
          lastReadMessageId: rows[0]!.last_read_message_id,
          unreadCount: Number(counted.rows[0]?.unread_count ?? 0),
        };
      });
    } catch (error) {
      rethrowChatError(error);
    }
  }

  // ------------------------------------------------------------- the pieces

  /**
   * Visible, and this person is accountable for it rather than only in it.
   *
   * The module level has already been checked by the guard - every caller here
   * holds W. What this adds is *which* channels: the ones they moderate, the
   * ones waiting for a teacher in their campuses, and, at A, any of them. A
   * class teacher holding W does not get to administer a counselling thread
   * they have nothing to do with.
   */
  private async visibleToModerator(
    client: PoolClient,
    tenantId: string,
    userId: string,
    channelId: string,
    standing: Standing,
  ): Promise<Visible> {
    const { rows } = await client.query<ChannelRow>(
      `SELECT c.id, c.kind, c.branch_id, c.section_id, c.name, c.topic, c.status,
              c.moderator_user_id,
              m.member_role, m.left_at, m.last_read_message_id,
              NULL::timestamptz AS last_message_at, NULL::text AS unread_count
         FROM chat_channel c
         LEFT JOIN chat_channel_member m
           ON m.tenant_id = c.tenant_id AND m.channel_id = c.id
          AND m.user_id = $2 AND m.left_at IS NULL
        WHERE c.tenant_id = $1 AND c.id = $3`,
      [tenantId, userId, channelId],
    );

    const row = rows[0];
    if (!row) throw new NotFoundException('No such channel.');

    const isModerator = row.moderator_user_id === userId || row.member_role === 'moderator';
    const unclaimed = row.status === 'pending_moderator';

    if (
      (isModerator || unclaimed || standing.mayReadAnyThread) &&
      (await this.inReach(tenantId, userId, row.branch_id))
    ) {
      return { channel: row, seat: row.member_role, isModerator, wholeThread: true };
    }

    throw new ForbiddenException(
      'You are not accountable for this conversation. A channel is administered by the ' +
        'member of staff moderating it.',
    );
  }

  /**
   * Seats written in one statement.
   *
   * Every claim on them is the database's to check (0044): a staff seat is on
   * the staff register, a pupil seat is that pupil's own login, a guardian seat
   * is linked to that child, and a one-to-one with a child in it holds only
   * people linked to that child. A seat that is not what it says is refused by
   * a trigger, by name, and translated in `chat.constraints.ts` - so a later
   * code path that writes seats some other way is held to the same rules.
   */
  private async addSeats(
    client: PoolClient,
    tenantId: string,
    channelId: string,
    kind: ChannelKind,
    members: readonly ChatMemberInput[],
  ): Promise<string[]> {
    if (!members.length) return [];

    const seen = new Set<string>();
    for (const member of members) {
      if (seen.has(member.userId)) {
        throw new BadRequestException(
          `${member.userId} appears twice on this request. One seat per person per channel.`,
        );
      }
      seen.add(member.userId);
    }

    const { rows } = await client.query<{ user_id: string }>(
      `INSERT INTO chat_channel_member
         (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role,
          on_behalf_of_student_id)
       SELECT $1, $2, $3, i.user_id, i.party_kind, i.member_role, i.on_behalf_of_student_id
         FROM unnest($4::uuid[], $5::text[], $6::text[], $7::uuid[])
              AS i(user_id, party_kind, member_role, on_behalf_of_student_id)
       ON CONFLICT (channel_id, user_id) DO UPDATE
          SET member_role = excluded.member_role,
              party_kind = excluded.party_kind,
              on_behalf_of_student_id = excluded.on_behalf_of_student_id,
              left_at = NULL
       RETURNING user_id`,
      [
        tenantId,
        channelId,
        kind,
        members.map((m) => m.userId),
        members.map((m) => m.partyKind),
        members.map((m) => m.memberRole ?? 'member'),
        members.map((m) => m.onBehalfOfStudentId ?? null),
      ],
    );

    return rows.map((row) => row.user_id);
  }

  /**
   * Makes the deferred safeguarding trigger fire now.
   *
   * "A channel with a child in it has an adult in it" is checked at commit,
   * because a roster is written one row at a time and is incomplete after the
   * first insert. Forcing it here means the refusal arrives before the audit
   * row is written and before COMMIT, so the error can be translated into
   * something a client can act on instead of surfacing from the commit itself.
   * The transaction still rolls back either way; what changes is the sentence
   * the caller gets.
   */
  private async settleRoster(client: PoolClient): Promise<void> {
    await client.query('SET CONSTRAINTS ALL IMMEDIATE');
  }

  /**
   * Who is in the channel.
   *
   * `asSeenBy` names a reader whose view is bounded by their seat (0056). While
   * that seat is held the roster is the roster. Once it has ended, it is the
   * room as it stood when they left: the people seated by then, and a leaving
   * date only where it came before theirs. Who was seated afterwards - which
   * children bought the course after a refunded one was refunded - is
   * something the room did after they left, which is what they no longer read.
   * Null for a reader answerable for the whole thread.
   */
  private async roster(
    client: PoolClient,
    tenantId: string,
    channelId: string,
    asSeenBy: string | null = null,
  ): Promise<ChatMemberSummary[]> {
    const { rows } = await client.query<MemberRow>(
      `WITH reader AS (
         SELECT CASE WHEN r.left_at IS NULL THEN NULL
                     ELSE coalesce(upper(r.seated_during), '-infinity'::timestamptz)
                END AS ended
           FROM chat_channel_member r
          WHERE r.tenant_id = $1 AND r.channel_id = $2 AND r.user_id = $3
       )
       SELECT m.user_id, u.full_name AS label, m.party_kind, m.member_role,
              m.on_behalf_of_student_id, m.joined_at,
              CASE WHEN x.ended IS NULL OR m.user_id = $3 OR m.left_at <= x.ended
                   THEN m.left_at END AS left_at
         FROM chat_channel_member m
         LEFT JOIN app_user u ON u.tenant_id = m.tenant_id AND u.id = m.user_id
         LEFT JOIN reader x ON true
        WHERE m.tenant_id = $1 AND m.channel_id = $2
          AND (x.ended IS NULL OR m.user_id = $3 OR lower(m.seated_during) <= x.ended)
        ORDER BY m.party_kind, m.joined_at`,
      [tenantId, channelId, asSeenBy],
    );

    return rows.map((row) => ({
      userId: row.user_id,
      label: row.label,
      partyKind: row.party_kind,
      memberRole: row.member_role,
      onBehalfOfStudentId: row.on_behalf_of_student_id,
      joinedAt: row.joined_at.toISOString(),
      leftAt: row.left_at ? row.left_at.toISOString() : null,
    }));
  }

  private async detailOf(
    client: PoolClient,
    tenantId: string,
    userId: string,
    channelId: string,
  ): Promise<ChatChannelDetail> {
    const { rows } = await client.query<ChannelRow>(
      `SELECT c.id, c.kind, c.branch_id, c.section_id, c.name, c.topic, c.status,
              c.moderator_user_id, m.member_role, m.left_at, m.last_read_message_id,
              ${LAST_MESSAGE_AT},
              ${UNREAD_COUNT}
         FROM chat_channel c
         LEFT JOIN chat_channel_member m
           ON m.tenant_id = c.tenant_id AND m.channel_id = c.id AND m.user_id = $2
        WHERE c.tenant_id = $1 AND c.id = $3`,
      [tenantId, userId, channelId],
    );

    const row = rows[0];
    if (!row) throw new NotFoundException('No such channel.');
    return { ...this.summary(row), members: [] };
  }

  private async branchOf(
    client: PoolClient,
    tenantId: string,
    channelId: string,
  ): Promise<string | undefined> {
    const { rows } = await client.query<{ branch_id: string }>(
      'SELECT branch_id FROM chat_channel WHERE tenant_id = $1 AND id = $2',
      [tenantId, channelId],
    );
    return rows[0]?.branch_id;
  }

  /** The moderator always has a seat, whether or not the caller listed one. */
  private withModerator(
    members: readonly ChatMemberInput[],
    moderatorUserId: string | undefined,
  ): ChatMemberInput[] {
    if (!moderatorUserId) return [...members];
    const listed = members.find((m) => m.userId === moderatorUserId);
    if (listed) {
      return members.map((m) =>
        m.userId === moderatorUserId
          ? { ...m, partyKind: 'staff', memberRole: 'moderator' }
          : m,
      );
    }
    return [...members, { userId: moderatorUserId, partyKind: 'staff', memberRole: 'moderator' }];
  }

  /**
   * A safeguarding refusal, on the record although nothing was written.
   *
   * In a transaction of its own, because the one that would have carried it
   * has just rolled back. Somebody trying to walk out of a channel full of
   * children, or to put an adult who is not linked to a child into that
   * child's one-to-one, is exactly the attempt a school should be able to find
   * afterwards. `channelId` is absent when the channel itself was refused.
   */
  private async recordRefusal(
    channelId: string | undefined,
    error: unknown,
    attempted: { add?: readonly ChatMemberInput[]; remove?: readonly string[]; moderator?: string },
  ): Promise<void> {
    const constraint = (error as { constraint?: string } | null)?.constraint;
    if (!constraint || !SAFEGUARDING_REFUSALS.has(constraint)) return;

    // mutate(), not mutateAsTenant(): the request's own context is still in
    // scope, so the refusal is recorded against the person who attempted it
    // rather than as a system event.
    await this.db.mutate((_client, audit) => {
      audit({
        action: 'chat_channel.roster_refused',
        entityType: 'chat_channel',
        entityId: channelId,
        summary:
          constraint === 'chat_channel_needs_an_adult'
            ? 'A roster change was refused: it would have left parents or pupils in this ' +
              'channel with nobody from the school. Nothing was changed.'
            : 'A seat was refused: the person was not who it claimed, or not linked to the ' +
              'child in this conversation. Nothing was changed.',
        reason: constraint,
        after: {
          attemptedToAdd: (attempted.add ?? []).map((m) => ({
            userId: m.userId,
            partyKind: m.partyKind,
            onBehalfOfStudentId: m.onBehalfOfStudentId ?? null,
          })),
          attemptedToRemove: [...(attempted.remove ?? [])],
          attemptedModerator: attempted.moderator ?? null,
        },
      });
      return Promise.resolve();
    });
  }

  private summary(row: ChannelRow): ChatChannelSummary {
    return {
      id: row.id,
      kind: row.kind,
      branchId: row.branch_id,
      sectionId: row.section_id,
      name: row.name,
      topic: row.topic,
      status: row.status,
      moderatorUserId: row.moderator_user_id,
      myRole: row.left_at ? null : row.member_role,
      unreadCount: Number(row.unread_count ?? 0),
      lastMessageAt: row.last_message_at ? row.last_message_at.toISOString() : null,
    };
  }

  /**
   * One message, as a thread renders it.
   *
   * The withheld body is an absent key rather than a null, which is the
   * convention the student record set: a null says "there is no text", an
   * absent key says "the text is not yours to read", and a screen should be
   * able to say which. `withheldFields` on the page says which one it was.
   */
  private message(row: MessageRow, mine = false): ChatMessageRecord {
    const record: ChatMessageRecord = {
      id: row.id,
      channelId: row.channel_id,
      authorUserId: row.author_user_id,
      authorLabel: row.author_label,
      attachments: row.attachments,
      replyToMessageId: row.reply_to_message_id,
      clientTs: row.client_ts.toISOString(),
      receivedAt: row.received_at.toISOString(),
      deliverAfter: row.deliver_after ? row.deliver_after.toISOString() : null,
      held: row.deliver_after !== null && row.deliver_after.getTime() > Date.now(),
      withdrawn: row.deleted_at !== null,
      withdrawnAt: row.deleted_at ? row.deleted_at.toISOString() : null,
      withdrawnReason: row.deleted_reason,
      withdrawnByUserId: row.deleted_by_user_id,
    };

    // The author's own copy always carries its text back - they wrote it, and a
    // send that answered without the message would be unusable to a client
    // reconciling its queue.
    if (row.body !== null || mine) record.body = row.body ?? '';
    return record;
  }
}

/**
 * How far somebody has read, counted the way the feed is ordered.
 *
 * The schema suggests `id > last_read_message_id`, since a v7 id sorts by time.
 * This counts by `(received_at, id)` instead, and the reason is the schema's own:
 * an id minted on a handset with a wrong clock sorts into last Tuesday, so the
 * feed deliberately orders by `received_at`. Counting unread by id would make
 * the badge disagree with the list underneath it - a message at the top of the
 * thread, already counted as read. Same tuple as the index, so the comparison
 * is a range scan either way.
 *
 * A held message is not unread; it has not been delivered. Nor is your own.
 * Nor is one your seat does not read (0056): a badge that went on ticking
 * after somebody left would tell them the room was still talking. Where the
 * reader has no seat - a review at A - there is no seat to bound it by.
 */
const UNREAD_COUNT = `(
  SELECT count(*) FROM chat_message x
   WHERE x.tenant_id = c.tenant_id
     AND x.channel_id = c.id
     AND x.author_user_id <> $2
     AND (x.deliver_after IS NULL OR x.deliver_after <= now())
     AND (m.user_id IS NULL
          OR chat_seat_reads(x.tenant_id, x.channel_id, $2,
                             x.author_user_id, x.received_at, x.deliver_after))
     AND (
       m.last_read_message_id IS NULL
       OR (x.received_at, x.id) >
          (SELECT w.received_at, w.id FROM chat_message w
            WHERE w.tenant_id = c.tenant_id AND w.id = m.last_read_message_id)
     )
) AS unread_count`;

/**
 * When the last deliverable message landed - what a thread list sorts on.
 * Bounded by the seat as the count is: the date of a message you may not read
 * is a fact about it.
 */
const LAST_MESSAGE_AT = `(
  SELECT max(x.received_at) FROM chat_message x
   WHERE x.tenant_id = c.tenant_id
     AND x.channel_id = c.id
     AND (x.deliver_after IS NULL OR x.deliver_after <= now())
     AND (m.user_id IS NULL
          OR chat_seat_reads(x.tenant_id, x.channel_id, $2,
                             x.author_user_id, x.received_at, x.deliver_after))
) AS last_message_at`;

/**
 * The body, or nothing, decided in the query.
 *
 * The placeholder carries whether this reader's role holds the grant for a
 * withdrawn body. A withdrawn message's text never leaves the database for a
 * reader without it - a stronger statement than filtering it out afterwards,
 * where a later refactor can drop the filter and nobody notices until a parent
 * reads a retracted message.
 */
const bodyOrNull = (mayRead: string, prefix = 'm.'): string =>
  `CASE WHEN ${prefix}deleted_at IS NULL OR ${mayRead} THEN ${prefix}body ELSE NULL END AS body`;

/**
 * A withdrawal somebody is not entitled to make.
 *
 * Thrown inside the transaction so the read is rolled back with it, and caught
 * outside so the attempt can still be recorded. Deliberately not an
 * HttpException: throwing one from inside a transaction answers the request
 * before the transaction has finished failing.
 */
class NotMine extends Error {
  constructor(
    readonly channelId: string,
    readonly branchId: string,
  ) {
    super('not the author and not moderating');
    this.name = 'NotMine';
  }
}
