-- Chat in real time: delivered and read per member, a change order a phone can
-- resume from without a gap, and a signal when a seat begins or ends. S3-API-25.
--
-- Until now chat was request and response. A phone asked for the feed, and
-- the only per-member state was how far somebody had read. A WhatsApp-like
-- client needs three things the schema did not have, and each is here because
-- it cannot be computed from what was already stored.
--
-- **Delivered, beside read.** "Sent" is a row, "read" is
-- last_read_message_id, and "delivered" - the second grey tick, the message
-- reached the handset - was nowhere. It is a watermark like read, for 0035's
-- reason: "unread is a range scan", and a receipt row per person per message is
-- a table the size of every thread times every roster. A watermark records how
-- far, not when; the tick a sender sees is "everybody I wrote to has got this
-- far", which a watermark answers exactly. Read implies delivered, by trigger,
-- so the two cannot disagree in the order a sender would find absurd.
--
-- Held to 0056's rule like the read watermark: it points at a message in this
-- seat's own channel that this seat reads. A delivered mark on a message from
-- the gap between two seats would be confirming it exists.
--
-- **An order nothing can slip behind.** A phone that was offline asks "what
-- changed since I last looked", and received_at cannot answer it. now() is
-- when the writing transaction began, not when it committed: a send that began
-- at 10:00:00.100 and committed at .900 is stamped .100, and a phone that
-- caught up at .500 - after a faster send stamped .300 had committed - already
-- holds a position past .100. That message is never sent to it. The same
-- reasoning, and the same fix, as the change feed S3-MOB-03 designed (its
-- 0041, not yet merged): every message carries the transaction that last wrote
-- it and a sequence value, and a reader holds back everything at or past the
-- oldest transaction still running. A position below that can never have
-- anything land behind it. Stamped on insert and on update, so a withdrawal -
-- an update - moves the message to the head of the order, and a phone that
-- catches up learns that a message it already holds was taken back.
--
-- Chat's own sequence and its own column names, deliberately. 0041 creates
-- sync_change_seq and sync_stamp(); naming these the same would make whichever
-- of the two files lands second fail on CREATE. S3-MOB-13, which brings chat
-- into the generic feed, should read these columns rather than add a second
-- pair.
--
-- **A seat beginning or ending, said out loud.** Seats end in places no chat
-- handler sees: a refund revokes an entitlement and 0052's trigger ends the
-- child's seat in the course discussion; a guardianship removed ends the
-- observer's. The socket must stop treating that person as in the room the
-- moment it commits. The delivery rule does not depend on this - the gateway
-- decides who receives each event from the roster as it stands when the event
-- is sent, so an ended seat receives nothing whether or not anybody was told -
-- but the handset deserves to know, so it can put the composer away. pg_notify
-- is transactional: delivered at commit, and never for a transaction that
-- rolled back. The payload is four values, never a body.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds chat_channel_member.last_delivered_message_id, filled from the read
--     watermark where there is one: whatever somebody has read reached them.
--   * Adds chat_message.change_xid and change_seq, filled for every existing
--     message with this migration's transaction and a sequence value each - so
--     all of today's history sits at one position, before anything sent after.
--   * Adds triggers that stamp, check and notify. None of them refuses a write
--     that was allowed before, except a delivered mark that 0056 would refuse
--     as a read mark.

-- ------------------------------------------------------ seeing every row to fill

/*
 * 0056's pattern, for 0056's reason: the fill below must see every school's
 * seats, and FORCE subjects the owner to policies that name only
 * campus_os_app. Off for this transaction; ALTER TABLE holds its lock to
 * commit, so no other session sees the table unforced.
 */
ALTER TABLE chat_channel_member NO FORCE ROW LEVEL SECURITY;

-- -------------------------------------------------------- delivered, per member

ALTER TABLE chat_channel_member ADD COLUMN last_delivered_message_id uuid;

ALTER TABLE chat_channel_member
  -- RESTRICT, as the read watermark: what reached somebody is part of what
  -- they were shown.
  ADD CONSTRAINT chat_channel_member_last_delivered_same_tenant
    FOREIGN KEY (tenant_id, last_delivered_message_id) REFERENCES chat_message (tenant_id, id)
    ON DELETE RESTRICT;

COMMENT ON COLUMN chat_channel_member.last_delivered_message_id IS
  'How far messages have reached this person''s handset. Never behind last_read_message_id (trigger).';

/*
 * The fill. With the table's own triggers off for the one statement, as 0056
 * filled seated_during: a column being filled is not a roster changing, and
 * 0035's deferred adult check would otherwise queue one event per seat and
 * refuse every ALTER TABLE after it. The watermarks copied were each checked
 * when they were written.
 */
ALTER TABLE chat_channel_member DISABLE TRIGGER USER;

UPDATE chat_channel_member
   SET last_delivered_message_id = last_read_message_id
 WHERE last_read_message_id IS NOT NULL;

ALTER TABLE chat_channel_member ENABLE TRIGGER USER;

/*
 * Where a message sits in its channel's order, as a comparable pair. The feed
 * orders by (received_at, id) and so does every watermark comparison; one
 * definition, so "at or past" means the same thing everywhere.
 */
CREATE FUNCTION chat_message_position(p_tenant uuid, p_message uuid)
  RETURNS TABLE (received_at timestamptz, id uuid)
  LANGUAGE sql STABLE
AS $$
  SELECT m.received_at, m.id FROM chat_message m
   WHERE m.tenant_id = p_tenant AND m.id = p_message
$$;

/*
 * Read implies delivered.
 *
 * A message somebody has read reached their handset, so a read watermark
 * moving past the delivered one carries it along. In the database rather than
 * in each handler, because a sender's ticks going "read" and then "not yet
 * delivered" would be a contradiction on their screen, and a handler that
 * forgot would be the one that produced it.
 *
 * BEFORE, and named to run before 0056's check on the read watermark and this
 * file's on the delivered one (BEFORE triggers fire in name order). The value
 * it copies is the read watermark, which 0056 checks in the same write - so
 * the copy is never a message the seat does not read.
 */
CREATE FUNCTION chat_seat_read_implies_delivered() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.last_read_message_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.last_read_message_id IS NOT DISTINCT FROM OLD.last_read_message_id THEN
    RETURN NEW;
  END IF;

  IF NEW.last_delivered_message_id IS NULL
     OR (SELECT (r.received_at, r.id) > (d.received_at, d.id)
           FROM chat_message_position(NEW.tenant_id, NEW.last_read_message_id) r,
                chat_message_position(NEW.tenant_id, NEW.last_delivered_message_id) d) THEN
    NEW.last_delivered_message_id := NEW.last_read_message_id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER chat_seat_read_implies_delivered
  BEFORE INSERT OR UPDATE OF last_read_message_id ON chat_channel_member
  FOR EACH ROW EXECUTE FUNCTION chat_seat_read_implies_delivered();

/*
 * A delivered mark points at a message this seat reads, in this seat's channel.
 *
 * 0056's chat_seat_watermark_was_read, for the other watermark, for the same
 * reason: a delivered tick on a message the seat cannot see would be the seat
 * confirming that the message exists. Named to fire after
 * chat_seat_history_follows_left_at, so it judges the seat the write leaves
 * behind.
 *
 * Only a mark being moved is judged, as with read: ending a seat is never
 * refused anywhere in chat.
 */
CREATE FUNCTION chat_seat_watermark_delivered() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_channel uuid;
  v_author  uuid;
  v_at      timestamptz;
  v_held    timestamptz;
BEGIN
  IF NEW.last_delivered_message_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.last_delivered_message_id IS NOT DISTINCT FROM OLD.last_delivered_message_id THEN
    RETURN NEW;
  END IF;
  -- Carried along by a read watermark moving in this same write: that is
  -- 0056's to judge, under its own name, and this one stands aside so the
  -- refusal a caller gets for a bad read mark is the one it always got.
  IF NEW.last_delivered_message_id = NEW.last_read_message_id
     AND (TG_OP = 'INSERT'
          OR NEW.last_read_message_id IS DISTINCT FROM OLD.last_read_message_id) THEN
    RETURN NEW;
  END IF;

  SELECT msg.channel_id, msg.author_user_id, msg.received_at, msg.deliver_after
    INTO v_channel, v_author, v_at, v_held
    FROM chat_message msg
   WHERE msg.tenant_id = NEW.tenant_id AND msg.id = NEW.last_delivered_message_id;
  -- Another school's message: the composite foreign key names it.
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_channel <> NEW.channel_id
     OR NOT (v_author = NEW.user_id
             OR EXISTS (SELECT 1 FROM chat_channel c
                         WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.channel_id
                           AND c.moderator_user_id = NEW.user_id)
             OR chat_seat_window_covers(NEW.seated_during, v_at, v_held)) THEN
    RAISE EXCEPTION 'user % cannot have been delivered message % from their seat in chat channel %',
      NEW.user_id, NEW.last_delivered_message_id, NEW.channel_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_seat_watermark_delivered',
            HINT = 'A delivered mark points at a message in this conversation that this seat reads.';
  END IF;

  RETURN NEW;
END;
$$;

/*
 * On UPDATE as well as UPDATE OF the column: the read trigger above may carry
 * the delivered mark along in a statement that never named it. That copy is
 * the read watermark, which 0056's trigger judges in the same write - so this
 * one stands aside for it rather than refusing the same thing under a second
 * name.
 */
CREATE TRIGGER chat_seat_watermark_delivered
  BEFORE INSERT OR UPDATE ON chat_channel_member
  FOR EACH ROW EXECUTE FUNCTION chat_seat_watermark_delivered();

-- ----------------------------------------------------------- the ticks a sender sees

/*
 * For one message: how many people it was for, how many it has reached, and
 * how many have read it.
 *
 * Who it was for is the live roster, less its author, less observers - a
 * guardian watching their child's thread with a teacher is not who the teacher
 * wrote to, and a course discussion's observers are its parents - and less
 * anybody whose seat does not read this message (0056: re-seated after a gap
 * it was sent in). A seat that has ended is no longer waiting for anything, so
 * it is not counted either way.
 *
 * Counts, never names: the per-person list is the API's to give, and only to
 * the author or the channel's moderator.
 */
CREATE FUNCTION chat_message_receipt(p_tenant uuid, p_message uuid,
                                     OUT recipients int, OUT delivered int, OUT read int)
  LANGUAGE sql STABLE
AS $$
  SELECT count(*)::int,
         count(*) FILTER (WHERE d.received_at IS NOT NULL
                            AND (d.received_at, d.id) >= (msg.received_at, msg.id))::int,
         count(*) FILTER (WHERE r.received_at IS NOT NULL
                            AND (r.received_at, r.id) >= (msg.received_at, msg.id))::int
    FROM chat_message msg
    JOIN chat_channel_member s
      ON s.tenant_id = msg.tenant_id AND s.channel_id = msg.channel_id
    LEFT JOIN chat_message d
      ON d.tenant_id = s.tenant_id AND d.id = s.last_delivered_message_id
    LEFT JOIN chat_message r
      ON r.tenant_id = s.tenant_id AND r.id = s.last_read_message_id
   WHERE msg.tenant_id = p_tenant AND msg.id = p_message
     AND s.left_at IS NULL
     AND s.user_id <> msg.author_user_id
     AND s.member_role <> 'observer'
     AND chat_seat_window_covers(s.seated_during, msg.received_at, msg.deliver_after)
$$;

-- ------------------------------------------------------------ the change order

/*
 * The writing transaction and a sequence value, on every message, by trigger.
 *
 * pg_current_xact_id() is the top-level transaction even inside a savepoint:
 * it is the commit of the whole transaction that makes the row visible. xid8
 * is 64 bits and never wraps, unlike the row's own xmin, which VACUUM FREEZE
 * would also rewrite.
 */
CREATE SEQUENCE chat_change_seq AS bigint;
GRANT USAGE ON SEQUENCE chat_change_seq TO campus_os_app;

/*
 * Added with volatile defaults, which Postgres evaluates once per existing row
 * as it rewrites the table: every message already sent gets this migration's
 * transaction and its own sequence value, and no UPDATE runs - so 0035's
 * "a message is final" trigger never sees one. The defaults are dropped
 * afterwards, so the trigger is the one writer.
 */
ALTER TABLE chat_message
  ADD COLUMN change_xid xid8   NOT NULL DEFAULT pg_current_xact_id(),
  ADD COLUMN change_seq bigint NOT NULL DEFAULT nextval('chat_change_seq');

ALTER TABLE chat_message
  ALTER COLUMN change_xid DROP DEFAULT,
  ALTER COLUMN change_seq DROP DEFAULT;

COMMENT ON COLUMN chat_message.change_xid IS
  'The transaction that last wrote this message. With change_seq, the order a catch-up pages through (0059).';

/*
 * Stamped by the database, whatever the caller sent. A position the
 * application could choose is a position a bug could put behind every
 * handset's cursor, where it would never be seen.
 *
 * Named to run after chat_message_is_final (BEFORE triggers fire in name
 * order): that trigger lists the columns a message may never change, and these
 * two are not among them - they change on every write by design.
 */
CREATE FUNCTION chat_message_stamp_change() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  NEW.change_xid := pg_current_xact_id();
  NEW.change_seq := nextval('chat_change_seq');
  RETURN NEW;
END;
$$;

CREATE TRIGGER chat_message_stamp_change
  BEFORE INSERT OR UPDATE ON chat_message
  FOR EACH ROW EXECUTE FUNCTION chat_message_stamp_change();

-- A catch-up within one school, in the order it pages.
CREATE INDEX chat_message_change_idx ON chat_message (tenant_id, change_xid, change_seq);

/*
 * The position below which nothing can ever land: the oldest transaction still
 * running, as this snapshot sees it. A message stamped below it belongs to a
 * transaction that has finished - visible now, or never - and any transaction
 * that commits later has an id at or above it.
 */
CREATE FUNCTION chat_change_horizon() RETURNS xid8
  LANGUAGE sql STABLE
AS $$
  SELECT pg_snapshot_xmin(pg_current_snapshot())
$$;

-- -------------------------------------------------------------- seats, said out loud

/*
 * pg_notify on the channel 'chat_seat' when a seat begins or ends.
 *
 * AFTER, so only a row that was written says anything, and the notification
 * itself waits for commit. Four ids and a word; the listener routes it to that
 * one person's own connections and reads nothing else.
 */
CREATE FUNCTION chat_seat_notify() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_state text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_state := CASE WHEN NEW.left_at IS NULL THEN 'seated' END;
  ELSIF OLD.left_at IS NULL AND NEW.left_at IS NOT NULL THEN
    v_state := 'ended';
  ELSIF OLD.left_at IS NOT NULL AND NEW.left_at IS NULL THEN
    v_state := 'seated';
  END IF;

  IF v_state IS NOT NULL THEN
    PERFORM pg_notify('chat_seat', json_build_object(
      't', NEW.tenant_id, 'c', NEW.channel_id, 'u', NEW.user_id, 's', v_state)::text);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_seat_notify
  AFTER INSERT OR UPDATE OF left_at ON chat_channel_member
  FOR EACH ROW EXECUTE FUNCTION chat_seat_notify();

-- --------------------------------------------------------------- and back on

ALTER TABLE chat_channel_member FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- grants

/* What the API calls by name. Invoker rights throughout, so RLS applies inside. */
GRANT EXECUTE ON FUNCTION chat_message_position(uuid, uuid) TO campus_os_app;
GRANT EXECUTE ON FUNCTION chat_message_receipt(uuid, uuid) TO campus_os_app;
GRANT EXECUTE ON FUNCTION chat_change_horizon() TO campus_os_app;
