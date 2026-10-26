import { Injectable, Logger } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { Server } from 'socket.io';
import { DatabaseService } from '../database/database.service';
import type { ChatMessageRecord, ChatReactionCount, Reaction } from './chat.dto';
import { CONVENIENCE_COLUMNS, SHOWN_JOIN, withConveniences } from './chat-conveniences';
import type { ConvenienceRow } from './chat-conveniences';
import { receiptSummary } from './chat.records';

/**
 * `message.updated`: a message's conveniences as one reader is shown them
 * after a reaction, an edit or a pin (S3-API-27). Replace these fields on the
 * message with this id when `version` is newer than the one applied last.
 */
export interface ChatMessageUpdate {
  channelId: string;
  messageId: string;
  /** What happened - for an animation or a toast; the fields are the state. */
  change: 'reaction' | 'edited' | 'pinned' | 'unpinned';
  /** Larger is newer. A decimal string; compare as a big integer. */
  version: string;
  /** The text this reader is shown - the latest edit their seat reads. */
  body: string;
  edited: boolean;
  editedAt: string | null;
  pinnedAt: string | null;
  reactions: ChatReactionCount[];
  myReaction: Reaction | null;
}

/**
 * Who hears about a change in a conversation, decided when it happens.
 *
 * ## There are no channel rooms
 *
 * The obvious socket design joins each connection to a room per conversation
 * at connect time and broadcasts into the room. In this product that design is
 * wrong in the way that matters: a room is a list of who was allowed in when
 * they joined, and seats end in places no chat handler sees - a refund ending
 * a child's seat in a course discussion (0052), a guardianship removed. A room
 * would go on delivering to that child until somebody remembered to evict
 * them, and "somebody remembered" is the failure 0044 was written to remove.
 *
 * So every connection joins exactly one room - its own person, in its own
 * school - and every event is addressed, when it is sent, to the people whose
 * seat is live **now** and reads this message **now** (0056's
 * chat_seat_reads). A seat that ended a millisecond ago is not in the answer.
 * There is no subscription to drop, because there was never one to keep: the
 * roster is the subscription.
 *
 * Under the Redis adapter, `to([...rooms]).emit()` is one publish however many
 * rooms it names, and each API task delivers it to whichever of those people
 * are connected to it.
 *
 * ## What is never sent
 *
 * A withdrawn body: a withdrawal is pushed as a tombstone, and a reader whose
 * role holds the grant for the text fetches it from the feed. A message held
 * for quiet hours to anybody but its author and the channel's moderator - the
 * same two the feed shows it to. Who has read what, to anybody but the author
 * of the message read.
 *
 * Every method here runs after the transaction that made the change has
 * committed, and none of them can fail it: a push that does not arrive is a
 * handset that catches up on reconnect (`GET /v1/chat/changes`), and a send
 * that failed because a socket did is a message lost.
 */
@Injectable()
export class ChatPush {
  private readonly logger = new Logger(ChatPush.name);
  private io: Server | null = null;

  constructor(private readonly db: DatabaseService) {}

  /** Set by the gateway once the socket server exists. */
  attach(io: Server | null): void {
    this.io = io;
  }

  static room(tenantId: string, userId: string): string {
    return `u:${tenantId}:${userId}`;
  }

  /** A message landed. Its author's own copy, with the body, is the payload. */
  messageSent(tenantId: string, record: ChatMessageRecord): void {
    this.fire('message', async () => {
      const rooms = await this.db.withTenant(tenantId, (client) =>
        this.readersNow(client, tenantId, record.id),
      );
      // The same record for everybody: it is not withdrawn - it was sent a
      // moment ago - so nobody's mask applies to it.
      this.emit(rooms, 'message', record);
    });
  }

  /**
   * A message was taken back. A tombstone, never the body - to everybody whose
   * seat reads it now, which for a message still held is its author and the
   * moderator only: nobody else ever saw it arrive.
   */
  messageWithdrawn(tenantId: string, messageId: string): void {
    this.fire('message.withdrawn', async () => {
      const found = await this.db.withTenant(tenantId, async (client) => {
        const { rows } = await client.query<{
          channel_id: string;
          deleted_at: Date | null;
          deleted_reason: string | null;
          deleted_by_user_id: string | null;
        }>(
          `SELECT channel_id, deleted_at, deleted_reason, deleted_by_user_id
             FROM chat_message WHERE tenant_id = $1 AND id = $2`,
          [tenantId, messageId],
        );
        const row = rows[0];
        if (!row?.deleted_at) return null;
        return {
          row,
          at: row.deleted_at,
          rooms: await this.readersNow(client, tenantId, messageId),
        };
      });
      if (!found) return;

      this.emit(found.rooms, 'message.withdrawn', {
        channelId: found.row.channel_id,
        messageId,
        withdrawnAt: found.at.toISOString(),
        withdrawnReason: found.row.deleted_reason,
        withdrawnByUserId: found.row.deleted_by_user_id,
      });
    });
  }

  /**
   * A reaction, an edit or a pin changed a message (S3-API-27): what each
   * live seat that reads it now is shown of it afterwards.
   *
   * Per reader, because each is shown something of their own - their own
   * reaction, and (for a seat given back after a gap) the version of the text
   * and the reactions their seat reads, as chat_message_shown and the feed's
   * CONVENIENCE_COLUMNS decide them (0061). Readers who would be sent the same
   * thing are sent it in one emit.
   *
   * The whole of the message's conveniences rather than the change, so an
   * event that arrives late or twice cannot leave a screen wrong: `version` is
   * the message's place in the order the catch-up pages through (0059), and a
   * handset applies an update only over an older one. Never a withdrawn body:
   * a withdrawn message takes no reaction, edit or pin, and its withdrawal is
   * pushed as a tombstone (which unpins it, by trigger).
   */
  messageUpdated(
    tenantId: string,
    messageId: string,
    change: 'reaction' | 'edited' | 'pinned' | 'unpinned',
  ): void {
    this.fire('message.updated', async () => {
      const rows = await this.db.withTenant(tenantId, async (client) => {
        const { rows: found } = await client.query<
          ConvenienceRow & {
            user_id: string;
            channel_id: string;
            version: string;
            body: string | null;
            deleted_at: Date | null;
          }
        >(
          `SELECT s.user_id, m.channel_id, m.change_seq::text AS version, m.deleted_at,
                  ${CONVENIENCE_COLUMNS('s.user_id', 'false', 'false')}
             FROM chat_message m
             JOIN chat_channel c ON c.tenant_id = m.tenant_id AND c.id = m.channel_id
             JOIN chat_channel_member s
               ON s.tenant_id = m.tenant_id AND s.channel_id = m.channel_id
             ${SHOWN_JOIN('s.user_id', 'false')}
            WHERE m.tenant_id = $1 AND m.id = $2
              AND s.left_at IS NULL
              AND chat_seat_reads(m.tenant_id, m.channel_id, s.user_id,
                                  m.author_user_id, m.received_at, m.deliver_after)
              AND (m.deliver_after IS NULL OR m.deliver_after <= now()
                   OR s.user_id = m.author_user_id
                   OR s.user_id IS NOT DISTINCT FROM c.moderator_user_id)`,
          [tenantId, messageId],
        );
        return found;
      });

      const byPayload = new Map<string, string[]>();
      for (const row of rows) {
        if (row.deleted_at) continue;
        const shown = withConveniences({} as ChatMessageRecord, row);
        const payload: ChatMessageUpdate = {
          channelId: row.channel_id,
          messageId,
          change,
          version: row.version,
          body: row.body ?? '',
          edited: shown.edited ?? false,
          editedAt: shown.editedAt ?? null,
          pinnedAt: shown.pinnedAt ?? null,
          reactions: shown.reactions ?? [],
          myReaction: shown.myReaction ?? null,
        };
        const key = JSON.stringify(payload);
        const rooms = byPayload.get(key) ?? [];
        rooms.push(ChatPush.room(tenantId, row.user_id));
        byPayload.set(key, rooms);
      }
      for (const [payload, rooms] of byPayload) {
        this.emit(rooms, 'message.updated', JSON.parse(payload) as ChatMessageUpdate);
      }
    });
  }

  /**
   * A reader's watermark moved: the ticks on the messages it passed changed,
   * for their authors and nobody else.
   *
   * Only the messages between where it was and where it is - at most the 200
   * newest of them per move - and only for authors still seated, who are the
   * ones with a screen to update. An observer moving is nobody's tick.
   */
  watermarkMoved(
    tenantId: string,
    channelId: string,
    readerId: string,
    from: string | null,
    to: string,
  ): void {
    this.fire('receipt', async () => {
      const rows = await this.db.withTenant(tenantId, async (client) => {
        const { rows: found } = await client.query<{
          author_user_id: string;
          id: string;
          recipients: number;
          delivered: number;
          read: number;
        }>(
          `SELECT x.author_user_id, x.id, r.recipients, r.delivered, r.read
             FROM chat_message x
             JOIN chat_channel_member reader
               ON reader.tenant_id = x.tenant_id AND reader.channel_id = x.channel_id
              AND reader.user_id = $3 AND reader.member_role <> 'observer'
             JOIN chat_channel_member author
               ON author.tenant_id = x.tenant_id AND author.channel_id = x.channel_id
              AND author.user_id = x.author_user_id AND author.left_at IS NULL
             CROSS JOIN LATERAL chat_message_receipt(x.tenant_id, x.id) r
            WHERE x.tenant_id = $1 AND x.channel_id = $2
              AND x.author_user_id <> $3
              AND (x.received_at, x.id) <=
                  (SELECT p.received_at, p.id FROM chat_message_position($1, $5) p)
              AND ($4::uuid IS NULL
                   OR (x.received_at, x.id) >
                      (SELECT p.received_at, p.id FROM chat_message_position($1, $4) p))
            ORDER BY x.received_at DESC, x.id DESC
            LIMIT 200`,
          [tenantId, channelId, readerId, from, to],
        );
        return found;
      });

      const byAuthor = new Map<string, typeof rows>();
      for (const row of rows) {
        const list = byAuthor.get(row.author_user_id) ?? [];
        list.push(row);
        byAuthor.set(row.author_user_id, list);
      }
      for (const [author, messages] of byAuthor) {
        this.emit([ChatPush.room(tenantId, author)], 'receipt', {
          channelId,
          messages: messages.map((m) => ({
            messageId: m.id,
            ...receiptSummary(m.recipients, m.delivered, m.read),
          })),
        });
      }
    });
  }

  /**
   * The people whose live seat reads this message now, as rooms.
   *
   * Live: left_at IS NULL, so an ended seat - however it ended - hears
   * nothing. Reads: chat_seat_reads, so a seat given back after a gap is not
   * told about a message from the gap. Held: while quiet hours hold it, only
   * the author and the moderator, as in the feed.
   */
  async readersNow(client: PoolClient, tenantId: string, messageId: string): Promise<string[]> {
    const { rows } = await client.query<{ user_id: string }>(
      `SELECT s.user_id
         FROM chat_message x
         JOIN chat_channel c ON c.tenant_id = x.tenant_id AND c.id = x.channel_id
         JOIN chat_channel_member s ON s.tenant_id = x.tenant_id AND s.channel_id = x.channel_id
        WHERE x.tenant_id = $1 AND x.id = $2
          AND s.left_at IS NULL
          AND chat_seat_reads(x.tenant_id, x.channel_id, s.user_id,
                              x.author_user_id, x.received_at, x.deliver_after)
          AND (x.deliver_after IS NULL OR x.deliver_after <= now()
               OR s.user_id = x.author_user_id
               OR s.user_id IS NOT DISTINCT FROM c.moderator_user_id)`,
      [tenantId, messageId],
    );
    return rows.map((row) => ChatPush.room(tenantId, row.user_id));
  }

  /** To these rooms, through the adapter - every API task delivers its own share. */
  emit(rooms: readonly string[], event: string, payload: unknown): void {
    if (!this.io || !rooms.length) return;
    this.io.to([...rooms]).emit(event, payload);
  }

  /** After commit, off the request's path, and never able to fail it. */
  private fire(what: string, work: () => Promise<void>): void {
    if (!this.io) return;
    work().catch((error: unknown) => {
      this.logger.warn(`Could not push ${what}: ${(error as Error).message}`);
    });
  }
}
