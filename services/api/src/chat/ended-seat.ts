import type { DatabaseService } from '../database/database.service';

/**
 * A post refused because the author's seat had ended (0058, S3-API-24), put on
 * the record although nothing was written.
 *
 * Who tried to post into a room they had been taken out of, and when, is what a
 * safeguarding lead asks first - the pupil removed from a group for what they
 * said in it, still trying to reach it. In a transaction of its own, because
 * the one that would have carried it has rolled back; and only for this
 * refusal, because an ordinary refusal (an observer, a stranger) is a client
 * bug rather than an event in a child's safety.
 *
 * Never the body. The audit trail is read by people the chat field mask does
 * not govern, and the words of a message that never landed are no more theirs
 * to read than the words of one that did.
 */
export const ENDED_SEAT_REFUSAL = 'chat_message_seat_has_ended';

export async function recordEndedSeatPost(
  db: DatabaseService,
  channelId: string,
  error: unknown,
  sent: { idempotencyKey: string; clientTs: string },
): Promise<void> {
  if ((error as { constraint?: string } | null)?.constraint !== ENDED_SEAT_REFUSAL) return;

  await db.mutate(async (client, audit) => {
    const { rows } = await client.query<{ branch_id: string }>(
      'SELECT branch_id FROM chat_channel WHERE id = $1',
      [channelId],
    );
    audit({
      action: 'chat_message.refused_seat_ended',
      entityType: 'chat_channel',
      entityId: channelId,
      branchId: rows[0]?.branch_id,
      summary:
        'Somebody whose place in this conversation had ended tried to post in it. ' +
        'Nothing was sent.',
      reason: ENDED_SEAT_REFUSAL,
      after: { idempotencyKey: sent.idempotencyKey, clientTs: sent.clientTs },
    });
  });
}
