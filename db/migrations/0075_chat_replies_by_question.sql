-- The replies to a message, found without reading its channel. S3-API-37.
--
-- A teacher's unanswered doubts (GET /v1/chat/doubts/unanswered) asks, of
-- every pupil's question in every class channel the teacher sits in, "is there
-- a standing reply to this from staff?" - and it asks on the teacher's Today
-- screen, every time it opens. 0035 indexed the feed (a channel, newest
-- first), the author and the held and withdrawn sets, and nothing by
-- reply_to_message_id, so each of those questions was a walk down the channel
-- looking for replies. This is the index that answers it directly.
--
-- Partial, on replies only: most messages reply to nothing, and an index of
-- NULLs would be most of the table for no question anybody asks.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Builds one index on chat_message. Not CONCURRENTLY: it takes a lock
--     that holds writes to chat_message for as long as the build takes, which
--     on today's volumes is moments, and a failed concurrent build leaves an
--     invalid index behind that the next run would not notice. No row changes.

CREATE INDEX chat_message_replies_idx
  ON chat_message (tenant_id, reply_to_message_id)
  WHERE reply_to_message_id IS NOT NULL;
