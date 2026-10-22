-- A course's moderated discussion. S3-API-17.
--
-- The course store (S3-MOB-12) draws a "Discussion" row on every course and
-- has nothing to point it at: a channel is a section, a group or a direct line,
-- and nothing in 0035 finds "the discussion for this course" or knows who
-- should be in it. This file gives a course one channel, and makes its roster
-- a consequence of who is on the course rather than a list somebody keeps.
--
-- Four decisions.
--
-- **A course discussion is a 'group' channel that names its course.** Not a
-- fifth kind. Everything 0035 and 0044 say about a group - teacher-moderated,
-- an adult from the school always in it, every seat proving what it claims, no
-- one-to-one with a child - is exactly what a course discussion needs, and a
-- new kind would be a new place for those rules to have been forgotten. The
-- course is a column, one channel per course by a unique index, on the course's
-- own campus by a composite foreign key, and never moved to another course.
--
-- **Who sits in it is decided by the course, in the database.** A child holding
-- a seat on the course (a live course_entitlement, bought for them or by their
-- own login) or an enrolment that is active or completed, and who is still a
-- pupil of the school, is seated as a student when they have a login of their
-- own. Their guardians are seated as observers, on that child's behalf. When
-- the reason goes - a refund revokes the entitlement, an enrolment is
-- withdrawn, the child leaves the school, a guardianship is removed - the seat
-- ends. Triggers on the four tables those facts live in do the seating, so a
-- refund arriving by webhook, a refund a person makes and a code path written
-- next year all move the roster the same way. A handler that remembered to
-- re-seat would be one that could forget.
--
-- **A guardian in a course discussion observes.** In a one-to-one the observer
-- seat is a parent watching their own child's thread. Here it is more than
-- that: a course discussion holds other people's children, and a parent who
-- could post in it would be an adult the school does not employ talking to
-- children who are not theirs. So a guardian seat in a course channel is an
-- observer seat, by trigger, whoever writes it.
--
-- **Nobody is seated in a course channel without earning it, and nobody posts
-- in one after losing it.** A pupil or guardian seat must be about a child who
-- is on the course, checked when the seat is written and again on every
-- message - the same two-step 0044 uses, for the same reason: the facts behind
-- a seat move. That is what holds the line against an unrelated adult (0044
-- refuses them as staff, as a pupil or as somebody else's guardian; this
-- refuses them as the guardian of a child who is not on the course), and what
-- stops a refunded child's queued message landing after the refund.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds chat_channel.course_id (nullable). No existing channel names a
--     course, so no existing row changes or is checked.
--   * Adds a unique key (tenant_id, branch_id, id) on course - redundant with
--     its primary key, and the target of the campus-matching foreign key.
--   * Adds triggers on course_entitlement, course_enrolment, student and
--     student_guardian. Each one does nothing unless the course concerned has
--     a discussion channel, and none exists until this item's endpoint opens
--     one.
--   * Adds triggers on chat_channel_member and chat_message that apply only to
--     a channel naming a course.

-- ---------------------------------------------------------- the channel's course

/*
 * The target of chat_channel_course_on_its_campus. A course is on one campus,
 * and so is a channel; the two must be the same one, for the reason 0037 gives
 * about a section's group - a conversation readable on a campus its subject is
 * not on crosses the scope every grant here is written in.
 */
ALTER TABLE course ADD CONSTRAINT course_campus_key UNIQUE (tenant_id, branch_id, id);

ALTER TABLE chat_channel ADD COLUMN course_id uuid;

ALTER TABLE chat_channel
  -- RESTRICT: a course cannot be removed from under the record of what was
  -- said about it. 0034 grants no DELETE on course anyway.
  ADD CONSTRAINT chat_channel_course_on_its_campus
    FOREIGN KEY (tenant_id, branch_id, course_id)
    REFERENCES course (tenant_id, branch_id, id)
    ON DELETE RESTRICT,

  -- A course discussion is a group. A section channel is about a section, a
  -- direct channel is a one-to-one, and an announcement is one-way; none of
  -- them is a place a course's learners talk, and a 'direct' one naming a
  -- course would seat a class in a channel built to hold one child.
  ADD CONSTRAINT chat_channel_course_is_a_group
    CHECK (course_id IS NULL OR kind = 'group'),

  -- "A named moderator from the school." A course discussion never waits for
  -- a teacher: it is opened by one, and the learners it seats arrive the
  -- moment it exists. Archived keeps its moderator too - the column says who
  -- was answerable for what the learners said.
  ADD CONSTRAINT chat_channel_course_is_moderated
    CHECK (course_id IS NULL
           OR (moderator_user_id IS NOT NULL AND status <> 'pending_moderator'));

COMMENT ON COLUMN chat_channel.course_id IS
  'The course this is the discussion of. One per course; its roster follows who is on the course.';

-- One discussion per course. Two would split a course's learners between
-- threads that each look like the real one.
CREATE UNIQUE INDEX chat_channel_one_per_course
  ON chat_channel (tenant_id, course_id)
  WHERE course_id IS NOT NULL;

/*
 * A course discussion stays the discussion of its course.
 *
 * Moving it would carry one course's learners, and everything they said, into
 * another course's channel - children seated for a course they never took.
 * Nor can an ordinary group be turned into a course discussion afterwards: its
 * roster was never the course's.
 */
CREATE FUNCTION chat_channel_course_is_fixed() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.course_id IS DISTINCT FROM OLD.course_id THEN
    RAISE EXCEPTION 'chat channel % is the discussion of course % and stays so', OLD.id, OLD.course_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_channel_course_is_fixed',
            HINT = 'Open a discussion on the other course instead.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER chat_channel_course_is_fixed
  BEFORE UPDATE OF course_id ON chat_channel
  FOR EACH ROW EXECUTE FUNCTION chat_channel_course_is_fixed();

-- ------------------------------------------------------------ who is on a course

/*
 * This child is on this course, today.
 *
 * Still a pupil of the school - enrolled or suspended, as course enrolment
 * itself treats them: a suspended child still has work set - and either:
 *
 *   holds a live seat on it   an active course_entitlement bought for them,
 *                             or bought by their own login for itself
 *   is enrolled on it         active or completed. A child who finished the
 *                             course is still one of its learners; one who was
 *                             withdrawn is not.
 *
 * Invoker rights, so row level security applies inside and a course at another
 * school answers no.
 */
CREATE FUNCTION chat_course_learner(p_tenant uuid, p_course uuid, p_student uuid)
  RETURNS boolean
  LANGUAGE sql STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM student st
     WHERE st.tenant_id = p_tenant AND st.id = p_student
       AND st.status IN ('enrolled', 'suspended')
       AND (
         EXISTS (
           SELECT 1 FROM course_enrolment e
            WHERE e.tenant_id = p_tenant AND e.course_id = p_course
              AND e.student_id = st.id AND e.status IN ('active', 'completed'))
         OR EXISTS (
           SELECT 1 FROM course_entitlement en
            WHERE en.tenant_id = p_tenant AND en.course_id = p_course
              AND en.status = 'active'
              AND (en.student_id = st.id
                   OR (st.user_id IS NOT NULL AND en.holder_user_id = st.user_id)))))
$$;

-- ------------------------------------------------------------- the tally

/*
 * How many seats the triggers below moved in this transaction.
 *
 * The seating happens in triggers, inside whatever mutation changed the facts
 * - a refund, a capture, an enrolment - and that mutation's handler is the one
 * holding the audit recorder. These two transaction-local settings are how the
 * handler finds out what the database did on its behalf, so the audit trail
 * can say "two seats ended" beside "refunded". They are discarded at commit or
 * rollback with everything else the transaction set.
 */
CREATE FUNCTION chat_course_tally(p_seated int, p_unseated int) RETURNS void
  LANGUAGE sql
AS $$
  SELECT set_config('app.chat_course_seated',
           (coalesce(nullif(current_setting('app.chat_course_seated', true), ''), '0')::int
              + p_seated)::text, true),
         set_config('app.chat_course_unseated',
           (coalesce(nullif(current_setting('app.chat_course_unseated', true), ''), '0')::int
              + p_unseated)::text, true);
$$;

/* What the tally says, reset to nothing - so a second read reports only what happened since. */
CREATE FUNCTION chat_course_seat_changes(OUT seated int, OUT unseated int)
  LANGUAGE plpgsql
AS $$
BEGIN
  seated := coalesce(nullif(current_setting('app.chat_course_seated', true), ''), '0')::int;
  unseated := coalesce(nullif(current_setting('app.chat_course_unseated', true), ''), '0')::int;
  PERFORM set_config('app.chat_course_seated', '0', true),
          set_config('app.chat_course_unseated', '0', true);
END;
$$;

-- ------------------------------------------------------------- the seating

/*
 * The seats concerning one child in one course's discussion, made right.
 *
 * The people concerned are the child's own login, the child's guardians, and
 * anybody already seated on the child's behalf (a guardian since unlinked, an
 * old login). For each, the seat they should have:
 *
 *   the child's own login   a student member seat, while the child is on the
 *                           course
 *   a guardian              an observer seat on behalf of one of their
 *                           children who is on the course - the one they are
 *                           already seated for if that child still is, so a
 *                           parent of two does not flicker between them
 *   anybody else            none
 *
 * and the seat they have is moved to match: written, re-pointed, or ended.
 *
 * Three things this never does.
 *
 *   It never touches a current staff seat. Staff are seated by the person
 *   moderating; a teacher whose own child takes the course keeps the seat
 *   they were given.
 *
 *   It never seats anybody in a channel without a current member of staff on
 *   the register in it, nor in an archived one. 0035's deferred trigger would
 *   refuse the first at commit - and the commit it would refuse is a payment
 *   capture, which must not fail over a chat roster. Ending a seat is never
 *   held back by either.
 *
 *   It never deletes. Ending a seat sets left_at, as everywhere in chat.
 *
 * Every seat it writes still passes through 0044's triggers and the course
 * rule below; it is built from the same predicates, so they agree.
 */
CREATE FUNCTION chat_course_reseat(p_tenant uuid, p_course uuid, p_student uuid)
  RETURNS void
  LANGUAGE plpgsql
AS $$
DECLARE
  v_channel   uuid;
  v_status    text;
  v_adult     boolean;
  v_user      uuid;
  v_has       boolean;
  v_party     text;
  v_role      text;
  v_for       uuid;
  v_left      timestamptz;
  v_pupil     uuid;
  v_want      text;
  v_want_role text;
  v_want_for  uuid;
  v_seated    int := 0;
  v_unseated  int := 0;
BEGIN
  IF p_student IS NULL THEN
    RETURN;
  END IF;

  SELECT c.id, c.status INTO v_channel, v_status
    FROM chat_channel c
   WHERE c.tenant_id = p_tenant AND c.course_id = p_course;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_adult := v_status <> 'archived' AND EXISTS (
    SELECT 1 FROM chat_channel_member m
     WHERE m.tenant_id = p_tenant AND m.channel_id = v_channel
       AND m.party_kind = 'staff' AND m.left_at IS NULL
       AND chat_is_staff(p_tenant, m.user_id));

  FOR v_user IN
    SELECT st.user_id FROM student st
     WHERE st.tenant_id = p_tenant AND st.id = p_student AND st.user_id IS NOT NULL
    UNION
    SELECT g.user_id FROM student_guardian g
     WHERE g.tenant_id = p_tenant AND g.student_id = p_student
    UNION
    SELECT m.user_id FROM chat_channel_member m
     WHERE m.tenant_id = p_tenant AND m.channel_id = v_channel
       AND m.on_behalf_of_student_id = p_student
  LOOP
    SELECT m.party_kind, m.member_role, m.on_behalf_of_student_id, m.left_at
      INTO v_party, v_role, v_for, v_left
      FROM chat_channel_member m
     WHERE m.tenant_id = p_tenant AND m.channel_id = v_channel AND m.user_id = v_user;
    v_has := FOUND;

    CONTINUE WHEN v_has AND v_party = 'staff' AND v_left IS NULL;

    v_want := NULL;
    v_want_role := NULL;
    v_want_for := NULL;

    -- A pupil's own login sits as that pupil or not at all. 0044's
    -- chat_is_guardian_of never lets it be anybody's guardian.
    SELECT st.id INTO v_pupil
      FROM student st
     WHERE st.tenant_id = p_tenant AND st.user_id = v_user;

    IF FOUND THEN
      IF chat_course_learner(p_tenant, p_course, v_pupil) THEN
        v_want := 'student';
        v_want_role := 'member';
        v_want_for := v_pupil;
      END IF;
    ELSE
      SELECT g.student_id INTO v_want_for
        FROM student_guardian g
       WHERE g.tenant_id = p_tenant AND g.user_id = v_user
         AND chat_course_learner(p_tenant, p_course, g.student_id)
       ORDER BY coalesce(v_has AND v_left IS NULL AND g.student_id = v_for, false) DESC,
                g.student_id
       LIMIT 1;
      IF FOUND THEN
        v_want := 'guardian';
        v_want_role := 'observer';
      END IF;
    END IF;

    IF v_want IS NULL THEN
      IF v_has AND v_left IS NULL THEN
        UPDATE chat_channel_member
           SET left_at = now()
         WHERE tenant_id = p_tenant AND channel_id = v_channel AND user_id = v_user;
        v_unseated := v_unseated + 1;
      END IF;
    ELSIF v_has AND v_left IS NULL
          AND v_party = v_want AND v_role = v_want_role
          AND v_for IS NOT DISTINCT FROM v_want_for THEN
      NULL;
    ELSIF v_adult THEN
      INSERT INTO chat_channel_member
        (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role,
         on_behalf_of_student_id)
      VALUES (p_tenant, v_channel, 'group', v_user, v_want, v_want_role, v_want_for)
      ON CONFLICT (channel_id, user_id) DO UPDATE
         SET party_kind = excluded.party_kind,
             member_role = excluded.member_role,
             on_behalf_of_student_id = excluded.on_behalf_of_student_id,
             left_at = NULL;
      v_seated := v_seated + 1;
    END IF;
  END LOOP;

  IF v_seated + v_unseated > 0 THEN
    PERFORM chat_course_tally(v_seated, v_unseated);
  END IF;
END;
$$;

/*
 * Every child concerned with one course's discussion, re-seated.
 *
 * What opening a discussion runs, so the learners already on the course are
 * in it from the first moment. Everybody with an enrolment or a seat on the
 * course, and everybody already seated on some child's behalf.
 */
CREATE FUNCTION chat_course_reseat_all(p_tenant uuid, p_course uuid) RETURNS void
  LANGUAGE plpgsql
AS $$
DECLARE
  v_student uuid;
BEGIN
  FOR v_student IN
    SELECT e.student_id FROM course_enrolment e
     WHERE e.tenant_id = p_tenant AND e.course_id = p_course
    UNION
    SELECT en.student_id FROM course_entitlement en
     WHERE en.tenant_id = p_tenant AND en.course_id = p_course AND en.student_id IS NOT NULL
    UNION
    SELECT st.id FROM course_entitlement en
      JOIN student st ON st.tenant_id = en.tenant_id AND st.user_id = en.holder_user_id
     WHERE en.tenant_id = p_tenant AND en.course_id = p_course
    UNION
    SELECT m.on_behalf_of_student_id
      FROM chat_channel c
      JOIN chat_channel_member m ON m.tenant_id = c.tenant_id AND m.channel_id = c.id
     WHERE c.tenant_id = p_tenant AND c.course_id = p_course
       AND m.on_behalf_of_student_id IS NOT NULL
  LOOP
    PERFORM chat_course_reseat(p_tenant, p_course, v_student);
  END LOOP;
END;
$$;

/*
 * One child, in every course discussion that concerns them.
 *
 * For the facts that are about the child rather than one course - their
 * status at the school, their login, their guardians.
 */
CREATE FUNCTION chat_course_reseat_child(p_tenant uuid, p_student uuid, p_old_login uuid)
  RETURNS void
  LANGUAGE plpgsql
AS $$
DECLARE
  v_course uuid;
BEGIN
  FOR v_course IN
    SELECT c.course_id
      FROM chat_channel c
     WHERE c.tenant_id = p_tenant AND c.course_id IS NOT NULL
       AND (
         EXISTS (SELECT 1 FROM course_enrolment e
                  WHERE e.tenant_id = c.tenant_id AND e.course_id = c.course_id
                    AND e.student_id = p_student)
         OR EXISTS (SELECT 1 FROM course_entitlement en
                     LEFT JOIN student st ON st.tenant_id = en.tenant_id AND st.id = p_student
                     WHERE en.tenant_id = c.tenant_id AND en.course_id = c.course_id
                       AND (en.student_id = p_student
                            OR en.holder_user_id = st.user_id
                            OR en.holder_user_id = p_old_login))
         OR EXISTS (SELECT 1 FROM chat_channel_member m
                     WHERE m.tenant_id = c.tenant_id AND m.channel_id = c.id
                       AND m.on_behalf_of_student_id = p_student))
  LOOP
    PERFORM chat_course_reseat(p_tenant, v_course, p_student);
  END LOOP;
END;
$$;

-- ------------------------------------------------- the facts the seats follow

/*
 * A seat on the course bought, revoked by a refund, or re-pointed.
 *
 * The refund path (S3-API-11) revokes every entitlement on the order in one
 * UPDATE, whether a person made it or the aggregator's webhook reported it;
 * this is what turns each revocation into the child's chat seat ending, in the
 * same transaction as the refund.
 */
CREATE FUNCTION chat_course_follow_entitlement() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_student uuid;
BEGIN
  v_student := coalesce(
    NEW.student_id,
    (SELECT st.id FROM student st
      WHERE st.tenant_id = NEW.tenant_id AND st.user_id = NEW.holder_user_id));
  PERFORM chat_course_reseat(NEW.tenant_id, NEW.course_id, v_student);

  IF TG_OP = 'UPDATE' AND (OLD.course_id IS DISTINCT FROM NEW.course_id
                           OR OLD.student_id IS DISTINCT FROM NEW.student_id
                           OR OLD.holder_user_id IS DISTINCT FROM NEW.holder_user_id) THEN
    PERFORM chat_course_reseat(
      OLD.tenant_id, OLD.course_id,
      coalesce(OLD.student_id,
               (SELECT st.id FROM student st
                 WHERE st.tenant_id = OLD.tenant_id AND st.user_id = OLD.holder_user_id)));
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_course_follow_entitlement
  AFTER INSERT OR UPDATE OF status, student_id, holder_user_id, course_id ON course_entitlement
  FOR EACH ROW EXECUTE FUNCTION chat_course_follow_entitlement();

/* Enrolled, withdrawn, reinstated or completed. */
CREATE FUNCTION chat_course_follow_enrolment() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM chat_course_reseat(NEW.tenant_id, NEW.course_id, NEW.student_id);
  IF TG_OP = 'UPDATE' AND (OLD.course_id IS DISTINCT FROM NEW.course_id
                           OR OLD.student_id IS DISTINCT FROM NEW.student_id) THEN
    PERFORM chat_course_reseat(OLD.tenant_id, OLD.course_id, OLD.student_id);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_course_follow_enrolment
  AFTER INSERT OR UPDATE OF status, student_id, course_id ON course_enrolment
  FOR EACH ROW EXECUTE FUNCTION chat_course_follow_enrolment();

/*
 * The child left the school, came back, or was given a login of their own -
 * or had it taken away, which is why the old login is passed along: its seat
 * is on the child's behalf and has to end.
 */
CREATE FUNCTION chat_course_follow_child() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    PERFORM chat_course_reseat_child(NEW.tenant_id, NEW.id, OLD.user_id);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_course_follow_child
  AFTER UPDATE OF status, user_id ON student
  FOR EACH ROW EXECUTE FUNCTION chat_course_follow_child();

/*
 * A guardian linked or unlinked. An unlinked guardian's observer seat ends -
 * or moves to another of their children on the course - in the same
 * transaction that removed the link.
 */
CREATE FUNCTION chat_course_follow_guardian() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM chat_course_reseat_child(NEW.tenant_id, NEW.student_id, NULL);
  END IF;
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.student_id IS DISTINCT FROM NEW.student_id) THEN
    PERFORM chat_course_reseat_child(OLD.tenant_id, OLD.student_id, NULL);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_course_follow_guardian
  AFTER INSERT OR UPDATE OF student_id, user_id OR DELETE ON student_guardian
  FOR EACH ROW EXECUTE FUNCTION chat_course_follow_guardian();

-- ------------------------------------------------------ a seat has to be earned

/*
 * In a course discussion, a pupil's or a guardian's seat is about a child on
 * the course, and a guardian observes.
 *
 * On top of 0044, not instead of it: 0044 has already established - or will,
 * in the next trigger - that the seat is who it says. This adds what only the
 * course can say. A guardian of a child who never took the course is a real
 * guardian and still an adult with no business in a room of other people's
 * children; a guardian of a child who did is there to watch, not to talk.
 *
 * A seat being ended is never refused, and a watermark moving on a seat that
 * already passed changes nothing this checks.
 */
CREATE FUNCTION chat_course_seat_is_earned() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_course uuid;
BEGIN
  IF NEW.left_at IS NOT NULL OR NEW.party_kind = 'staff' OR NEW.channel_kind <> 'group' THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.left_at IS NULL
     AND NEW.user_id = OLD.user_id
     AND NEW.party_kind = OLD.party_kind
     AND NEW.member_role = OLD.member_role
     AND NEW.on_behalf_of_student_id IS NOT DISTINCT FROM OLD.on_behalf_of_student_id THEN
    RETURN NULL;
  END IF;

  SELECT c.course_id INTO v_course
    FROM chat_channel c
   WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.channel_id;
  IF v_course IS NULL THEN
    RETURN NULL;
  END IF;

  IF NEW.party_kind = 'guardian' AND NEW.member_role <> 'observer' THEN
    RAISE EXCEPTION
      'user % may only observe the discussion of course %: a guardian does not post among other people''s children',
      NEW.user_id, v_course
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_course_guardian_observes',
            HINT = 'Seat the guardian as an observer.';
  END IF;

  IF NOT chat_course_learner(NEW.tenant_id, v_course, NEW.on_behalf_of_student_id) THEN
    RAISE EXCEPTION
      'user % cannot take a % seat in the discussion of course %: student % is not on the course',
      NEW.user_id, NEW.party_kind, v_course, NEW.on_behalf_of_student_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_course_seat_is_earned',
            HINT = 'A course discussion seats the children on the course - with a seat or an '
                   'enrolment - and their guardians. Nobody else who is not staff.';
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_course_seat_is_earned
  AFTER INSERT OR UPDATE ON chat_channel_member
  FOR EACH ROW EXECUTE FUNCTION chat_course_seat_is_earned();

/*
 * And it still holds when they post.
 *
 * 0035 lets a seat that has ended post, so a message queued offline before
 * somebody left still lands. 0044 narrowed that to "if you are still who your
 * seat says". This narrows it once more for a course: if the child the seat is
 * about is still on the course. A refunded child's phone syncing on Monday the
 * message it queued on Friday is refused, because the refund is the school
 * saying the course - discussion included - is no longer theirs.
 */
CREATE FUNCTION chat_course_author_still_learns() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_course  uuid;
  v_party   text;
  v_student uuid;
BEGIN
  SELECT c.course_id INTO v_course
    FROM chat_channel c
   WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.channel_id;
  IF v_course IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT m.party_kind, m.on_behalf_of_student_id INTO v_party, v_student
    FROM chat_channel_member m
   WHERE m.tenant_id = NEW.tenant_id AND m.channel_id = NEW.channel_id
     AND m.user_id = NEW.author_user_id;

  IF v_party IS DISTINCT FROM 'staff'
     AND NOT chat_course_learner(NEW.tenant_id, v_course, v_student) THEN
    RAISE EXCEPTION
      'user % is no longer on course % and cannot post in its discussion',
      NEW.author_user_id, v_course
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_course_author_still_learns',
            HINT = 'The seat ended with the refund, the withdrawal or the child leaving the school.';
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_course_author_still_learns
  AFTER INSERT ON chat_message
  FOR EACH ROW EXECUTE FUNCTION chat_course_author_still_learns();

-- ---------------------------------------------------------------- grants

/*
 * What the API calls by name. Everything else here runs from a trigger; the
 * functions are invoker-rights throughout, so row level security applies
 * inside every one of them.
 */
GRANT EXECUTE ON FUNCTION chat_course_learner(uuid, uuid, uuid) TO ai_school_app;
GRANT EXECUTE ON FUNCTION chat_course_reseat_all(uuid, uuid) TO ai_school_app;
GRANT EXECUTE ON FUNCTION chat_course_seat_changes() TO ai_school_app;
