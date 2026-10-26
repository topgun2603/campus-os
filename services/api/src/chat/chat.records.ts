import type { ChatMessageRecord, ChatReceiptSummary } from './chat.dto';
import { withConveniences } from './chat-conveniences';
import type { ConvenienceRow } from './chat-conveniences';

/**
 * One message as the database returns it, and as a thread renders it.
 *
 * Shared by the REST service and the socket, so a message pushed to a handset
 * and the same message fetched by the feed are one shape built one way. Two
 * mappers would be two places for a withdrawn body to leak from.
 *
 * The conveniences (S3-API-27, 0061) - the version of the text shown, the pin
 * and the reactions - ride along where the query selected them.
 */
export interface MessageRow extends ConvenienceRow {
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
  /** chat_message_receipt (0059), on the author's own messages only. */
  receipt_recipients?: number | null;
  receipt_delivered?: number | null;
  receipt_read?: number | null;
}

/**
 * The body, or nothing, decided in the query.
 *
 * The placeholder carries whether this reader's role holds the grant for a
 * withdrawn body. A withdrawn message's text never leaves the database for a
 * reader without it - a stronger statement than filtering it out afterwards,
 * where a later refactor can drop the filter and nobody notices until a parent
 * reads a retracted message.
 */
export const bodyOrNull = (mayRead: string, prefix = 'm.'): string =>
  `CASE WHEN ${prefix}deleted_at IS NULL OR ${mayRead} THEN ${prefix}body ELSE NULL END AS body`;

/**
 * The ticks on a message, for its author: chat_message_receipt (0059), joined
 * only where the reader wrote the message, so anybody else's comes back as
 * three nulls - who has read what a classmate wrote is not a classmate's
 * business. Pair with RECEIPT_SELECT; the message is aliased `m`.
 */
export const RECEIPT_JOIN = (reader: string): string => `
  LEFT JOIN LATERAL (
    SELECT r.recipients, r.delivered, r.read
      FROM chat_message_receipt(m.tenant_id, m.id) r
     WHERE m.author_user_id = ${reader}
  ) rc ON true`;

export const RECEIPT_SELECT =
  'rc.recipients AS receipt_recipients, rc.delivered AS receipt_delivered, rc.read AS receipt_read';

export const receiptSummary = (
  recipients: number,
  delivered: number,
  read: number,
): ChatReceiptSummary => ({
  recipients,
  delivered,
  read,
  state: recipients > 0 && read >= recipients
    ? 'read'
    : recipients > 0 && delivered >= recipients
      ? 'delivered'
      : 'sent',
});

/**
 * One message, as a thread renders it.
 *
 * The withheld body is an absent key rather than a null, which is the
 * convention the student record set: a null says "there is no text", an
 * absent key says "the text is not yours to read", and a screen should be
 * able to say which. `withheldFields` on the page says which one it was.
 *
 * `mine`: the author's own copy always carries its text back - they wrote it,
 * and a send that answered without the message would be unusable to a client
 * reconciling its queue.
 */
export function messageRecord(row: MessageRow, mine = false): ChatMessageRecord {
  // A withdrawn message's files go where its body goes (0060): a file name
  // is the sender's words as much as the text is, so a reader the body is
  // masked from sees no files either - and the file itself is refused to
  // them by ChatMediaService. Here, so the feed, the catch-up and the socket
  // cannot disagree about it.
  const masked = row.deleted_at !== null && row.body === null && !mine;
  const record: ChatMessageRecord = {
    id: row.id,
    channelId: row.channel_id,
    authorUserId: row.author_user_id,
    authorLabel: row.author_label,
    attachments: masked ? [] : row.attachments,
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

  if (row.body !== null || mine) record.body = row.body ?? '';
  if (row.receipt_recipients !== undefined && row.receipt_recipients !== null) {
    record.receipt = receiptSummary(
      row.receipt_recipients,
      row.receipt_delivered ?? 0,
      row.receipt_read ?? 0,
    );
  }
  // Edited, pinned and reacted to (S3-API-27), where the query selected them.
  return withConveniences(record, row);
}
