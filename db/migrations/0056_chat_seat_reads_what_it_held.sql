-- A chat seat that has ended reads only what came before it ended. S3-API-21.
--
-- The owner's decision, 2026-10-22: somebody whose seat on a channel has ended
-- - a refunded child on a course discussion, a pupil who left a section, a
-- teacher taken off a group - keeps the history up to the moment it ended, so
-- that they can still report something they saw, and cannot read anything sent
-- after it.
--
-- What was true before this file. 0035 said "a membership row is never
-- deleted" and the API read that as "a seat that has ended still counts": the
-- feed of a channel was the whole channel for anybody who had ever held a seat
-- in it. A refunded child could keep reading the live discussion of a course
-- they were no longer on, by id, for ever (found by S3-API-17). And 0035 said
-- plainly where its own record stopped: "repeated joins and leaves collapse
-- into one row, which is a gap worth knowing about and not worth a history
-- table yet". A seat that ended and was given back looked like a seat that had
-- never ended, so even a rule written against left_at could not have hidden
-- what was said while somebody was out of the room.
--
-- So this file does two things.
--
-- **Every seat keeps the periods it was held** (seated_during, below): a
-- multirange of the moments the seat was open, written by a trigger from
-- left_at and nothing else. Leaving closes the open period; coming back opens
-- a new one. The application cannot write it.
--
-- **What a seat reads is one function, in the database** (chat_seat_reads),
-- and every write that depends on having read a message asks it: a report, a
-- read watermark and a reply. The API's feed, unread counts and "last message"
-- times are filtered through the same function, so there is one definition of
-- the rule and it is here.
--
-- WHY A FUNCTION AND NOT A ROW LEVEL SECURITY POLICY. A policy on chat_message
-- would need to know who is reading, and the database does not: a request
-- sets app.tenant_id and nothing about its user, and whether a reader may see
-- the whole of a thread (a principal reviewing a complaint, under a grant on
-- role_permission) is decided by the permission service in the API, from rows
-- no policy here can evaluate. A policy keyed on a setting the API may or may
-- not have set fails OPEN when it is forgotten - the opposite of every policy
-- in this schema - and one that fails closed would blind the triggers 0035,
-- 0044 and 0052 run as the caller. So the rule is a function, the writes that
-- depend on it are refused by triggers, and the reads call it. Moving the
-- reader into the database is proposed as its own item.
--
-- THE RULE, case by case. Each was decided towards seeing less, and why:
--
--   A seat that has ended.  Reads what was delivered up to the moment it
--                           ended, inclusive, and nothing after. The owner's
--                           decision, verbatim.
--
--   Ordered by received_at, The server's clock decides "before" and "after",
--   not client_ts.          not the device's. A classmate's message written
--                           offline before the child left and synced after it
--                           is after, and hidden. A device clock is a claim
--                           (0035), and a claim cannot widen what somebody
--                           reads.
--
--   A message held for      Must have been delivered within the seat, not only
--   quiet hours.            received: one accepted at 21:40 and held until
--                           07:00 was never on anybody's screen before 07:00,
--                           and a seat that ended at 06:00 never saw it.
--
--   Re-seated after a gap.  The gap stays hidden. Somebody taken out of a room
--                           is taken out of what was said in it while they
--                           were gone - the bullied child's tormentor removed
--                           from the group and later restored does not read
--                           what the group said about them meanwhile, and a
--                           refunded child who buys the course again does not
--                           buy back the weeks they were off it.
--
--   Before the first seat.  Readable. Nobody was excluded from that history;
--                           they had not arrived yet. This is how the product
--                           already behaves and the owner's decision does not
--                           touch it: a guardian seated in their child's
--                           one-to-one reads what the teacher had already said
--                           ("your parent can read them" is the protection),
--                           and a teacher taking over a group reads what they
--                           are taking over. The distinction from a gap is
--                           that a gap was a decision about this person.
--
--   Their own messages.     Always readable to their author, whenever they
--                           landed. A message queued offline and synced after
--                           the seat ended (0035 still lets it land) is the
--                           author's own words and tells them nothing new.
--
--   The channel's current   Reads the whole thread. They are answerable for
--   moderator.              all of it - the withdrawn list, the reports - and
--                           a moderator who was once off the channel and is
--                           now accountable for it again cannot be accountable
--                           for a part they cannot see.
--
--   A principal or HOD at A Reads the whole thread, and that is the API's
--   reviewing a complaint.  decision, not a seat's: it is a grant, which this
--                           database does not evaluate (see above).
--
--   Reports.                Only on a message the reporter's seat read. A
--                           report on something said after the seat ended is a
--                           report on something the reporter cannot have seen,
--                           and the refusal does not distinguish "after you
--                           left" from "never existed".
--
--   Read watermarks.        Only at a message the seat read, in its own
--                           channel - so an unread count can never be computed
--                           against, or leak the position of, a message the
--                           seat cannot see.
--
--   Replies.                Only to a message the author could read. Pinning a
--                           gap message's id onto the record as a reply would
--                           be reading it by other means.
--
--   Unread counts and the   Count and date only what the seat reads. A badge
--   last-message time.      that ticked up after somebody left would tell them
--                           the room was still talking - which is reading it.
--
--   Attachments.            Ride inside the message (chat_message.attachments
--                           holds references, never files), so the rule that
--                           hides a message hides its attachments. No endpoint
--                           serves a chat file on its own; one that is ever
--                           written must ask chat_seat_reads first.
--
--   Search.                 There is no chat search. One that is ever written
--                           must filter through chat_seat_reads, as the feed
--                           does.
--
--   The offline queue.      What a handset already downloaded while seated it
--                           had every right to; nothing here can or should
--                           reach into it. What it fetches after the seat ends
--                           is filtered like any other read. What it SENDS
--                           after the seat ended is 0035's softening ("a past
--                           membership counts") as narrowed by 0044 and 0052,
--                           and is unchanged by this item: it is about
--                           posting, and is proposed as its own item.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds chat_channel_member.seated_during (NOT NULL) and fills it for every
--     existing seat as one period, joined_at to left_at. A seat that already
--     left and came back before today has lost its gap - 0035 kept no record
--     of it - and is treated as having been seated throughout. Nothing better
--     is knowable.
--   * From now on, a member whose seat ended stops seeing messages delivered
--     after it ended. That is the change the item exists to make.
--   * Adds triggers on chat_channel_member, chat_message and
--     chat_message_report that refuse writes the new rule forbids. None of them
--     touches an existing row.

-- ------------------------------------------------------ seeing every row to fill

/*
 * The fill below must see every school's seats, and FORCE ROW LEVEL SECURITY
 * subjects the owner to policies that name only campus_os_app - so on a managed
 * database whose master user is not a superuser it would update nothing, and
 * the NOT NULL after it would fail. 0037's pattern: FORCE off for this
 * transaction, back on at the end; ALTER TABLE holds its lock until commit, so
 * no other session sees the table unforced. ENABLE is never touched.
 */
ALTER TABLE chat_channel_member NO FORCE ROW LEVEL SECURITY;

-- ------------------------------------------------------- the periods a seat held

ALTER TABLE chat_channel_member ADD COLUMN seated_during tstzmultirange;

/*
 * One period per existing seat. Inclusive at both ends, because the owner's
 * words are "up to the moment it ended": a message landing in the same instant
 * the seat closed is history the seat held.
 *
 * With the table's own triggers off for the one statement. This is a column
 * being filled, not a roster changing: 0044's and 0052's triggers would return
 * at once for a row whose identity has not moved, and 0035's deferred adult
 * check would queue one event per seat - which then refuses every ALTER TABLE
 * after it in this transaction ("pending trigger events"). USER leaves the
 * foreign keys' own triggers alone; the fill touches no key.
 */
ALTER TABLE chat_channel_member DISABLE TRIGGER USER;

UPDATE chat_channel_member
   SET seated_during = tstzmultirange(tstzrange(joined_at, left_at, '[]'));

ALTER TABLE chat_channel_member ENABLE TRIGGER USER;

ALTER TABLE chat_channel_member ALTER COLUMN seated_during SET NOT NULL;

COMMENT ON COLUMN chat_channel_member.seated_during IS
  'Every period this seat was held, written by trigger from left_at. What the seat may read is derived from it (chat_seat_reads).';

/*
 * seated_during follows left_at, and nothing else writes it.
 *
 *   a seat taken           one period, from joined_at, open
 *   a seat ended           every period cut at the end - which closes the open
 *                          one, and, if the end is back-dated, takes back what
 *                          the back-dating says the seat never had
 *   a seat given back      a new period, from now: not from joined_at, which
 *                          0035 never moves, and not from when it ended, which
 *                          would hand back the gap
 *   an end moved           cut again at the new end. A cut can only shrink
 *                          what a seat held; moving an end later never gives
 *                          anything back, because "they were still here then"
 *                          is a claim about the past that nobody saw happen.
 *
 * An end in the future is cut at now(): the seat has ended as far as every
 * other rule in chat is concerned (left_at IS NOT NULL), and it would be odd for
 * this to be the one rule that let it go on reading.
 *
 * A caller writing seated_during itself is refused, by name. The history of
 * what somebody could read is the thing a complaint turns on, and a column
 * the application could set would be a column whose answer is whatever the
 * last handler wrote.
 *
 * BEFORE, so the row is stored with its history in the same write. It runs
 * before the CHECKs, so a malformed left_at is still refused under 0035's name
 * (chat_channel_member_left_after_joined) - which is why nothing here raises on
 * an end before the start, and why every range is built so that it cannot.
 */
CREATE FUNCTION chat_seat_history_follows_left_at() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_end timestamptz;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.seated_during IS NOT NULL THEN
      RAISE EXCEPTION 'seated_during on chat channel % is written by the database', NEW.channel_id
        USING ERRCODE = 'check_violation',
              CONSTRAINT = 'chat_seat_history_is_derived',
              HINT = 'Write joined_at and left_at. The periods a seat was held follow from them.';
    END IF;

    IF NEW.left_at IS NULL THEN
      NEW.seated_during := tstzmultirange(tstzrange(NEW.joined_at, NULL, '[)'));
    ELSE
      NEW.seated_during := tstzmultirange(tstzrange(
        NEW.joined_at, greatest(NEW.joined_at, least(NEW.left_at, now())), '[]'));
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.seated_during IS DISTINCT FROM OLD.seated_during THEN
    RAISE EXCEPTION 'seated_during on chat channel % is written by the database', NEW.channel_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_seat_history_is_derived',
            HINT = 'Write left_at. The periods a seat was held follow from it.';
  END IF;

  IF NEW.left_at IS NOT DISTINCT FROM OLD.left_at THEN
    RETURN NEW;
  END IF;

  IF NEW.left_at IS NULL THEN
    -- Given back. A new period, from now.
    NEW.seated_during := OLD.seated_during
                         + tstzmultirange(tstzrange(now(), NULL, '[)'));
  ELSE
    -- Ended, or its end moved. Everything after the end is cut away.
    v_end := least(NEW.left_at, now());
    NEW.seated_during := OLD.seated_during
                         * tstzmultirange(tstzrange(NULL, v_end, '(]'));
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER chat_seat_history_follows_left_at
  BEFORE INSERT OR UPDATE ON chat_channel_member
  FOR EACH ROW EXECUTE FUNCTION chat_seat_history_follows_left_at();

-- ------------------------------------------------------------ what a seat reads

/*
 * The stretch of a channel's history a seat may read: everything before it was
 * first taken, and every period it was held. Not the gaps between.
 *
 * Empty when the seat holds nothing at all - an end back-dated past its own
 * start - and empty means nothing, never "everything before nothing".
 */
CREATE FUNCTION chat_seat_window(p_seated tstzmultirange) RETURNS tstzmultirange
  LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_seated IS NULL OR isempty(p_seated) THEN '{}'::tstzmultirange
    -- Already open at the start; never built that way here, and a NULL lower
    -- bound below would otherwise read as "the whole of time".
    WHEN lower_inf(p_seated) THEN p_seated
    ELSE p_seated + tstzmultirange(tstzrange(NULL, lower(p_seated), '()'))
  END
$$;

/*
 * Whether a message received at p_received, and delivered at p_deliver_after
 * when it was held, falls inside one stretch of that window - received and
 * delivered both, in the same stretch. A message received in a gap and
 * released after the seat came back is still a gap message.
 */
CREATE FUNCTION chat_seat_window_covers(
  p_seated tstzmultirange, p_received timestamptz, p_deliver_after timestamptz
) RETURNS boolean
  LANGUAGE sql IMMUTABLE
AS $$
  SELECT coalesce(
    chat_seat_window(p_seated)
      @> tstzrange(p_received, greatest(p_received, p_deliver_after), '[]'),
    false)
$$;

/*
 * Whether this person, from their seat, reads this message.
 *
 * The one definition of the owner's rule. Yes when the person wrote it, when
 * they are the channel's moderator now, or when their seat's window covers it
 * (above). No otherwise - including for somebody with no seat at all, which is
 * the question 0044's chat_report_reporter_was_there and the API's own
 * visibility check answer before this one is asked.
 *
 * Takes the message's columns rather than its id, so a feed can call it per
 * row without a second lookup; chat_message_readable_by is the by-id form.
 * Invoker rights, so row level security applies inside: another school's seat
 * and another school's channel read as no seat and no channel.
 */
CREATE FUNCTION chat_seat_reads(
  p_tenant uuid, p_channel uuid, p_reader uuid,
  p_author uuid, p_received timestamptz, p_deliver_after timestamptz
) RETURNS boolean
  LANGUAGE sql STABLE
AS $$
  SELECT coalesce(p_author = p_reader, false)
      OR EXISTS (
           SELECT 1 FROM chat_channel c
            WHERE c.tenant_id = p_tenant AND c.id = p_channel
              AND c.moderator_user_id = p_reader)
      OR EXISTS (
           SELECT 1 FROM chat_channel_member m
            WHERE m.tenant_id = p_tenant AND m.channel_id = p_channel
              AND m.user_id = p_reader
              AND chat_seat_window_covers(m.seated_during, p_received, p_deliver_after))
$$;

/* The same question, asked of a message by its id. No when there is no such message here. */
CREATE FUNCTION chat_message_readable_by(p_tenant uuid, p_message uuid, p_reader uuid)
  RETURNS boolean
  LANGUAGE sql STABLE
AS $$
  SELECT coalesce((
    SELECT chat_seat_reads(m.tenant_id, m.channel_id, p_reader,
                           m.author_user_id, m.received_at, m.deliver_after)
      FROM chat_message m
     WHERE m.tenant_id = p_tenant AND m.id = p_message), false)
$$;

-- ------------------------------------------------- the writes that depend on it

/*
 * A report is about a message the reporter read.
 *
 * 0044 keeps "only somebody who was in the conversation reports from it", and
 * says why an ended seat must still count: "a child who left a group because
 * of what was said in it is exactly who should be able to report it". This
 * keeps that and draws the owner's line through it: the child reports what was
 * said before they left, not what was said after.
 *
 * Somebody who was never seated is left to 0044's trigger, so they are refused
 * under the name they always were. AFTER INSERT, as 0044's is, so the
 * composite foreign key has already refused another school's message.
 */
CREATE FUNCTION chat_report_reporter_saw_it() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_channel uuid;
BEGIN
  SELECT msg.channel_id INTO v_channel
    FROM chat_message msg
   WHERE msg.tenant_id = NEW.tenant_id AND msg.id = NEW.message_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
       SELECT 1 FROM chat_channel_member m
        WHERE m.tenant_id = NEW.tenant_id AND m.channel_id = v_channel
          AND m.user_id = NEW.reporter_user_id) THEN
    RETURN NULL;
  END IF;

  IF NOT chat_message_readable_by(NEW.tenant_id, NEW.message_id, NEW.reporter_user_id) THEN
    RAISE EXCEPTION 'user % did not hold a seat when message % was delivered',
      NEW.reporter_user_id, NEW.message_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_report_reporter_saw_it',
            HINT = 'A seat that ended reads, and reports, what came before it ended.';
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_report_reporter_saw_it
  AFTER INSERT ON chat_message_report
  FOR EACH ROW EXECUTE FUNCTION chat_report_reporter_saw_it();

/*
 * A read watermark points at a message this seat read, in this seat's channel.
 *
 * Unread is counted from the watermark; a watermark at a message the seat
 * cannot see would make the count a measurement of the hidden part of the
 * thread. The API has always checked the channel in its WHERE clause; this is
 * that check, and the seat's window, made where no code path can skip it.
 *
 * Another school's message is left to the composite foreign key, which names
 * it. Reads NEW.seated_during, not the stored row, so a write that moves the
 * watermark and the seat together is judged on the seat it leaves behind -
 * which is why it is named to run after chat_seat_history_follows_left_at
 * (BEFORE triggers fire in name order).
 *
 * Only a watermark being moved is judged. Ending a seat is never refused
 * anywhere in chat (0044: "ending a seat cannot make a room less safe"), so a
 * seat whose end is back-dated past the message it had read up to keeps that
 * watermark; the unread count beside it counts only what the seat reads, so
 * the stale position reveals nothing.
 */
CREATE FUNCTION chat_seat_watermark_was_read() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_channel uuid;
  v_author  uuid;
  v_at      timestamptz;
  v_held    timestamptz;
BEGIN
  IF NEW.last_read_message_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.last_read_message_id IS NOT DISTINCT FROM OLD.last_read_message_id THEN
    RETURN NEW;
  END IF;

  SELECT msg.channel_id, msg.author_user_id, msg.received_at, msg.deliver_after
    INTO v_channel, v_author, v_at, v_held
    FROM chat_message msg
   WHERE msg.tenant_id = NEW.tenant_id AND msg.id = NEW.last_read_message_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_channel <> NEW.channel_id
     OR NOT (v_author = NEW.user_id
             OR EXISTS (SELECT 1 FROM chat_channel c
                         WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.channel_id
                           AND c.moderator_user_id = NEW.user_id)
             OR chat_seat_window_covers(NEW.seated_during, v_at, v_held)) THEN
    RAISE EXCEPTION 'user % cannot have read message % from their seat in chat channel %',
      NEW.user_id, NEW.last_read_message_id, NEW.channel_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_seat_watermark_was_read',
            HINT = 'A watermark points at a message in this conversation that this seat reads.';
  END IF;

  RETURN NEW;
END;
$$;

-- Only when the watermark is written: a roster change does not pay for the lookup.
CREATE TRIGGER chat_seat_watermark_was_read
  BEFORE INSERT OR UPDATE OF last_read_message_id ON chat_channel_member
  FOR EACH ROW EXECUTE FUNCTION chat_seat_watermark_was_read();

/*
 * A reply is to a message its author could read.
 *
 * Judged against the replied-to message's own channel, so a reply into one
 * conversation cannot point at a message in another that the author has no
 * seat in. AFTER INSERT, as 0044's message checks are, so a replayed send (ON
 * CONFLICT DO NOTHING) stays a quiet no-op and another school's message is
 * still refused by its foreign key, under its own name, first.
 */
CREATE FUNCTION chat_message_reply_was_readable() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.reply_to_message_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM chat_message r
                  WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.reply_to_message_id) THEN
    RETURN NULL;
  END IF;

  IF NOT chat_message_readable_by(NEW.tenant_id, NEW.reply_to_message_id, NEW.author_user_id) THEN
    RAISE EXCEPTION 'user % replied to message %, which their seat does not read',
      NEW.author_user_id, NEW.reply_to_message_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_reply_was_readable',
            HINT = 'A reply is to a message its author could see.';
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_message_reply_was_readable
  AFTER INSERT ON chat_message
  FOR EACH ROW EXECUTE FUNCTION chat_message_reply_was_readable();

-- --------------------------------------------------------------- and back on

ALTER TABLE chat_channel_member FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- grants

/*
 * What the API calls by name. The rest run from triggers. Invoker rights
 * throughout, so row level security applies inside every one of them.
 */
GRANT EXECUTE ON FUNCTION chat_seat_window(tstzmultirange) TO campus_os_app;
GRANT EXECUTE ON FUNCTION chat_seat_window_covers(tstzmultirange, timestamptz, timestamptz)
  TO campus_os_app;
GRANT EXECUTE ON FUNCTION chat_seat_reads(uuid, uuid, uuid, uuid, timestamptz, timestamptz)
  TO campus_os_app;
GRANT EXECUTE ON FUNCTION chat_message_readable_by(uuid, uuid, uuid) TO campus_os_app;
