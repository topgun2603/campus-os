import type { ChatMessageRecord, ChatReactionCount, Reaction } from './chat.dto';

/**
 * The conveniences on a message as a thread renders it (S3-API-27, 0061):
 * the version of its text this reader is shown, whether it was pinned, and
 * its reactions - each bounded by what the reader's seat reads, as the
 * message itself is.
 *
 * SQL fragments for the feed, the pins and search, and one mapper, so the
 * three answer the same way. The message is aliased `m`; `reader` is the
 * placeholder for the reader's id, `whole` for whether they read the whole
 * thread (the moderator, or a review at A), `mask` for whether a withdrawn
 * body is theirs to read.
 */

/** The text shown, from chat_message_shown (0061). Join before selecting. */
export const SHOWN_JOIN = (reader: string, whole: string): string =>
  `CROSS JOIN LATERAL chat_message_shown(m.tenant_id, m.id, ${reader}, ${whole}) sh`;

/**
 * The body and the conveniences as columns. The body is the version this
 * reader is shown, behind the withdrawn mask exactly as bodyOrNull is.
 */
export const CONVENIENCE_COLUMNS = (reader: string, whole: string, mask: string): string => `
  CASE WHEN m.deleted_at IS NULL OR ${mask} THEN sh.body END AS body,
  sh.edited_at AS shown_edited_at,
  CASE WHEN m.pinned_at IS NOT NULL
        AND (${whole} OR chat_seat_reads(m.tenant_id, m.channel_id, ${reader},
                                         m.pinned_by_user_id, m.pinned_at, NULL))
       THEN m.pinned_at END AS pinned_at,
  (SELECT coalesce(jsonb_agg(jsonb_build_object('emoji', r.emoji, 'count', r.n)
                             ORDER BY r.n DESC, r.emoji), '[]'::jsonb)
     FROM (SELECT x.emoji, count(*)::int AS n
             FROM chat_message_reaction x
            WHERE x.tenant_id = m.tenant_id AND x.message_id = m.id
              AND x.removed_at IS NULL AND m.deleted_at IS NULL
              AND (${whole} OR chat_seat_reads(m.tenant_id, m.channel_id, ${reader},
                                               x.user_id, x.reacted_at, NULL))
            GROUP BY x.emoji) r) AS reactions,
  (SELECT x.emoji FROM chat_message_reaction x
    WHERE x.tenant_id = m.tenant_id AND x.message_id = m.id AND x.user_id = ${reader}
      AND x.removed_at IS NULL AND m.deleted_at IS NULL) AS my_reaction`;

export interface ConvenienceRow {
  shown_edited_at?: Date | null;
  pinned_at?: Date | null;
  reactions?: ChatReactionCount[] | null;
  my_reaction?: Reaction | null;
}

/** Adds what the row carries; a row selected without the columns is left as it was. */
export function withConveniences(record: ChatMessageRecord, row: ConvenienceRow): ChatMessageRecord {
  if (row.shown_edited_at !== undefined) {
    record.edited = row.shown_edited_at !== null;
    record.editedAt = row.shown_edited_at ? row.shown_edited_at.toISOString() : null;
  }
  if (row.pinned_at !== undefined) {
    record.pinnedAt = row.pinned_at ? row.pinned_at.toISOString() : null;
  }
  if (row.reactions !== undefined) {
    record.reactions = row.reactions ?? [];
    record.myReaction = row.my_reaction ?? null;
  }
  return record;
}
