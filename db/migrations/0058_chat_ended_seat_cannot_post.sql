-- A chat seat that has ended cannot post. S3-API-24.
--
-- Found by S3-API-21 (2026-10-22), and a child-safety bug rather than a
-- refinement: 0035 let a member whose seat had ended keep posting into the
-- live channel. Its trigger, chat_message_author_may_post, asks only whether
-- the author has EVER held a seat - "a past membership counts" - and 0044 and
-- 0052 narrowed that to "if you are still who your seat says" and "if the child
-- is still on the course". Neither asks whether the seat itself is still held.
-- So a pupil removed from a section group, or from a group because of what they
-- said in it, could go on sending messages there for ever, by channel id, into
-- the screens of the children they were removed from.
--
-- 0035's softening had a real reason, and this file keeps the reason while
-- closing the hole: a phone is offline-first (CLAUDE.md, "chat queue locally
-- with an idempotency key"), and a message written on the bus while the seat
-- was live and synced a few minutes after a teacher ended it was really sent
-- while it was live. Refusing it loses a message that was legitimately written.
-- What 0035 got wrong was the size of the window: unbounded.
--
-- THE RULE, enforced here and nowhere looser:
--
--   A seat that is held        posts, as before. A seat given back after a gap
--                              is held again (0056's seated_during).
--
--   A seat that has ended      posts nothing written after it ended. It posts a
--                              message written before it ended only when the
--                              server receives it within a short grace window
--                              after the end - chat_seat_post_grace(), fifteen
--                              minutes.
--
-- "Written before it ended" is the device's claim (client_ts), and 0035 says
-- what that is worth: a phone's clock, untrusted. So the claim alone never
-- admits a message. The server's own time decides the bound: whatever a phone
-- says about when it wrote something, nothing from an ended seat lands later
-- than chat_seat_post_grace() after the end by our clock. A lying or broken
-- clock buys at most the grace window, and only once the seat has ended -
-- which is the price of not losing honest offline sends, and is bounded.
--
-- Why the bound is on the server's receipt and not on the time a message spent
-- in the queue (received_at - client_ts). The second would refuse the message a
-- child wrote an hour before a teacher ended their seat, while offline, that
-- reached us a minute after: honest, and written while seated. And it would not
-- bound anything a dishonest clock could not move. The receipt time is the one
-- figure the device cannot touch.
--
-- WHERE "THE END" COMES FROM. upper(seated_during), the end of the last period
-- the seat was held (0056) - written by the database from left_at, cut at the
-- moment the end was recorded, never moved later. A seat whose end was
-- back-dated past its own start held nothing and has no grace at all.
--
-- WHAT "RECEIVED" MEANS. The later of the row's received_at and now(). received_at
-- defaults to now(), and the API never writes it; but a column with a default
-- is a column a later code path can set, and a message stamped as received
-- yesterday must not be how somebody walks back inside the window.
--
-- AFTER INSERT, as 0044's and 0052's message checks are, for the reason 0044
-- gives: a replayed send (ON CONFLICT DO NOTHING) writes no row, so an AFTER
-- trigger never fires for it. The phone that sent a message while seated, never
-- saw our answer, and retries an hour after its seat ended is told "replayed",
-- with the row that landed - not refused for a message that is already there.
-- Replays stay safe.
--
-- Every channel kind: direct, section, group (a course discussion included -
-- 0052's chat_course_author_still_learns still refuses a refunded child first,
-- under its own name), and announcement.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds two functions and one trigger on chat_message. No row is changed and
--     no existing message is checked; only new inserts are.
--   * From now on, a member whose seat ended more than chat_seat_post_grace()
--     ago cannot post in that channel. That is the change the item exists to
--     make.

-- -------------------------------------------------------------- the window

/*
 * How long after a seat ends a message written before the end may still land.
 *
 * Fifteen minutes. Long enough for a phone in a tunnel, a lift or a school bus
 * with no signal to come back and flush its queue; short enough that a child
 * removed from a group is out of it before the next lesson. One place, so the
 * rule, its tests and the API's sentence all quote the same figure. A school
 * setting one day (quiet-hours.ts says the same of its own window); a constant
 * until then.
 */
CREATE FUNCTION chat_seat_post_grace() RETURNS interval
  LANGUAGE sql IMMUTABLE
AS $$
  SELECT interval '15 minutes'
$$;

/*
 * Whether a seat holding these periods may post a message the device says it
 * wrote at p_written, which the server received at p_received.
 *
 *   held now (the last period is open)          yes
 *   ended, written after the end                no
 *   ended, written before it, received within   yes
 *     the grace window after the end
 *   ended, received after the grace window      no, whatever the device says
 *   held nothing at all                         no
 *
 * Inclusive at the end, as 0056 is: a message written in the instant the seat
 * closed was written while it was held.
 *
 * Takes the columns rather than ids so a test, and a client deciding whether to
 * keep or drop a queued send, can ask it of a case without a row.
 */
CREATE FUNCTION chat_seat_may_post(
  p_seated tstzmultirange, p_written timestamptz, p_received timestamptz
) RETURNS boolean
  LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_seated IS NULL OR isempty(p_seated) THEN false
    WHEN upper_inf(p_seated) THEN true
    ELSE p_written IS NOT NULL
         AND p_received IS NOT NULL
         AND p_written <= upper(p_seated)
         AND p_received <= upper(p_seated) + chat_seat_post_grace()
  END
$$;

-- ------------------------------------------------------------- the refusal

/*
 * A message lands only from a seat that is held - or that ended moments ago,
 * for a message written while it was.
 *
 * The seat is found by author and channel, as 0035's trigger finds it; that
 * trigger has already refused somebody who never had one, by name, so a seat
 * that cannot be found here was hidden and is refused.
 *
 * The seat row is read as stored. An end recorded in the same transaction as
 * the message - a teacher ending a seat and the pupil's message arriving in one
 * batch - is already in seated_during, because 0056's trigger writes it with
 * left_at.
 */
CREATE FUNCTION chat_message_seat_still_held() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_seated   tstzmultirange;
  v_received timestamptz := greatest(NEW.received_at, now());
BEGIN
  SELECT m.seated_during INTO v_seated
    FROM chat_channel_member m
   WHERE m.tenant_id = NEW.tenant_id AND m.channel_id = NEW.channel_id
     AND m.user_id = NEW.author_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'user % has no seat in chat channel %', NEW.author_user_id, NEW.channel_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_author_is_a_member';
  END IF;

  IF NOT chat_seat_may_post(v_seated, NEW.client_ts, v_received) THEN
    RAISE EXCEPTION
      'user %''s seat in chat channel % ended at %, and this message (written %, received %) is outside it',
      NEW.author_user_id, NEW.channel_id,
      CASE WHEN isempty(v_seated) THEN NULL ELSE upper(v_seated) END,
      NEW.client_ts, v_received
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_seat_has_ended',
            HINT = 'A seat that has ended posts nothing. A message written before the end lands '
                   'only if it arrives within ' || chat_seat_post_grace()::text || ' of it.';
  END IF;

  RETURN NULL;
END;
$$;

/*
 * Named to fire after 0044's chat_message_room_is_safe and 0052's
 * chat_course_author_still_learns (AFTER row triggers fire in name order), so
 * the refusals they already give keep their names: a teacher who left the
 * school is still chat_message_author_seat_holds, a refunded child still
 * chat_course_author_still_learns. This one answers for what neither of them
 * asks - the seat itself.
 */
CREATE TRIGGER chat_message_seat_still_held
  AFTER INSERT ON chat_message
  FOR EACH ROW EXECUTE FUNCTION chat_message_seat_still_held();

-- ---------------------------------------------------------------- grants

/*
 * What the API may call by name: the rule, so a client can be told in advance
 * whether a queued send will land, and the figure, so a sentence quotes it.
 * Both are pure; nothing here reads a table.
 */
GRANT EXECUTE ON FUNCTION chat_seat_post_grace() TO campus_os_app;
GRANT EXECUTE ON FUNCTION chat_seat_may_post(tstzmultirange, timestamptz, timestamptz)
  TO campus_os_app;
