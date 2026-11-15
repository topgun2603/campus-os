-- A section's two class groups, kept by the register. S4-API-111.
--
-- The owner, 2026-11-15: "Teachers can send messages to the group of classes
-- they teach, individually and by class groups." One-to-one is /chat/direct
-- (0062) and stays as it is. This is the "by class groups" half, and the owner
-- chose two groups per section:
--
--   "9-B Parents"  every member of staff who teaches 9-B, and the guardians of
--                  every pupil enrolled in it
--   "9-B Pupils"   every member of staff who teaches 9-B, and every enrolled
--                  pupil who has a login of their own
--
-- Until now a section had one channel (0035's chat_channel_one_per_section)
-- and its roster was whatever the person creating it sent. Here a section
-- channel names its audience, a section has at most one of each, and who sits
-- in one is decided by the register, in the database - 0052's design for a
-- course's discussion, for the same reasons: a handler that remembered to
-- re-seat would be one that could forget, and the facts move through many
-- paths (admission, a change of section, a guardian linked from the family
-- app, a timetable re-solved, a class teacher reassigned).
--
-- Five decisions.
--
-- **Who teaches a section is one definition.** chat_teaches (0044) already
-- said who teaches a child: on the staff register, and the class teacher of
-- the child's section or timetabled to teach it. Its section half is pulled
-- out here as chat_section_teacher, and chat_teaches is rewritten to call it,
-- so the one-to-one picker, a child's direct line and the class groups agree
-- by construction. teacher_class (0284) is not it: that limits which classes a
-- teacher may be timetabled into, and an empty list means "any class", which
-- is not "teaches every class".
--
-- **Staff are seated by the register too, and only the register ends what it
-- seated.** A teacher timetabled into 9-B is seated in both of 9-B's groups;
-- taken off the timetable, their seat ends. But a moderator may also seat a
-- counsellor or the head of department by hand, and the next timetable change
-- must not throw them out - so a seat records whether the register wrote it
-- (chat_channel_member.kept_by_register), and the register only ends seats it
-- wrote. The same flag is how a moderator's removal sticks: a parent or pupil
-- seat a person ended is not put back by the next change about that child.
--
-- **The class teacher moderates.** When the group opens, its moderator is the
-- section's class teacher, or - when the section has none - the teacher who
-- opened it. When a class teacher is assigned or changed later, moderation
-- moves to them with it. A moderator's seat is never ended by the register:
-- an open channel answerable to somebody not in it is the state 0035 exists
-- to prevent.
--
-- **Guardians in Parents, and pupils in Pupils, are members and may post.**
-- Unlike a course discussion (0052), where a guardian observes because the
-- room holds other people's children, a class's parents group is a room of
-- parents - and talking to the class teacher and each other is what the owner
-- asked for. The moderator keeps every moderation power chat already has
-- (take a message down, make somebody an observer, remove them), and making a
-- seat an observer survives every later re-seat.
--
-- **A seat in a class group has to be earned, like a course discussion's.**
-- A pupil seat in Pupils is a pupil of that section, enrolled or suspended; a
-- guardian seat in Parents is the guardian of one. Neither group seats the
-- other's people. Checked whenever a seat is written, by trigger, whoever
-- writes it - including POST /v1/chat/channels with a roster.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds chat_channel.audience. Every existing section channel is given
--     one: 'parents' when it has seated guardians and has never seated a
--     pupil, otherwise 'pupils'. Until now a section channel was "the class
--     group" - S3-WEB-05's doubts are asked in it, from pupil seats - so a
--     pupils group is what nearly every one of them already is; a channel a
--     school filled with parents only is a parents group. Existing rosters
--     are not touched: nobody is seated or unseated by this migration. The
--     first POST /v1/chat/sections/:id/groups for that audience, and every
--     later change of register, brings the roster into line - and a parent
--     sitting in what is now a pupils group leaves it then.
--   * The unique index becomes (tenant_id, section_id, audience). No existing
--     pair can collide: there was at most one channel per section.
--   * Adds chat_channel_member.kept_by_register, false for every existing
--     seat - each was written by a person.
--   * Replaces chat_teaches with a body that means the same thing.
--   * Adds triggers on student, student_guardian, timetable_entry, section and
--     staff that do nothing unless the section concerned has a class group,
--     and on chat_channel_member and chat_channel that apply only to section
--     channels.

-- ------------------------------------------------------------- the audience

-- The fill below must see every school's channels and seats, and FORCE ROW
-- LEVEL SECURITY applies to the owner as well. 0056's pattern: FORCE off for
-- this transaction, back on at the end of the file.
ALTER TABLE chat_channel        NO FORCE ROW LEVEL SECURITY;
ALTER TABLE chat_channel_member NO FORCE ROW LEVEL SECURITY;

ALTER TABLE chat_channel ADD COLUMN audience text;

UPDATE chat_channel c
   SET audience = CASE
         WHEN EXISTS (SELECT 1 FROM chat_channel_member m
                       WHERE m.tenant_id = c.tenant_id AND m.channel_id = c.id
                         AND m.party_kind = 'guardian')
          AND NOT EXISTS (SELECT 1 FROM chat_channel_member m
                           WHERE m.tenant_id = c.tenant_id AND m.channel_id = c.id
                             AND m.party_kind = 'student')
         THEN 'parents'
         ELSE 'pupils'
       END
 WHERE c.kind = 'section';

ALTER TABLE chat_channel
  ADD CONSTRAINT chat_channel_audience_known
    CHECK (audience IS NULL OR audience IN ('parents', 'pupils')),
  -- A section channel says whose it is; nothing else does. Both directions,
  -- for 0035's reason: a group naming an audience would look like a class
  -- group and be governed by none of its rules.
  ADD CONSTRAINT chat_channel_section_has_audience
    CHECK ((kind = 'section') = (audience IS NOT NULL));

COMMENT ON COLUMN chat_channel.audience IS
  'For a section channel: parents or pupils. One of each per section; the roster follows the register.';

DROP INDEX chat_channel_one_per_section;

-- One parents group and one pupils group per section. Two "9-B Parents" is how
-- half the parents end up in a thread the class teacher is not reading.
CREATE UNIQUE INDEX chat_channel_one_per_section_audience
  ON chat_channel (tenant_id, section_id, audience)
  WHERE section_id IS NOT NULL;

/*
 * A class group stays the group it is.
 *
 * Turning 9-B Pupils into 9-B Parents would hand every parent the record of
 * what the children said to each other, and the children seated in it would
 * be refused one by one. Open the other group instead.
 */
CREATE FUNCTION chat_channel_audience_is_fixed() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.audience IS DISTINCT FROM OLD.audience THEN
    RAISE EXCEPTION 'chat channel % is the % group of its section and stays so', OLD.id, OLD.audience
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_channel_audience_is_fixed',
            HINT = 'Open the section''s other group instead.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER chat_channel_audience_is_fixed
  BEFORE UPDATE OF audience ON chat_channel
  FOR EACH ROW EXECUTE FUNCTION chat_channel_audience_is_fixed();

-- ------------------------------------------------------- who wrote the seat

ALTER TABLE chat_channel_member
  ADD COLUMN kept_by_register boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN chat_channel_member.kept_by_register IS
  'Written by the register (a class group''s re-seat, 0306) rather than by a person. The register ends only seats it wrote, and does not put back a seat a person ended.';

-- --------------------------------------------------------- who teaches a section

/*
 * This login teaches this section, today.
 *
 * On the staff register (chat_is_staff: active or on leave, never a pupil's
 * own login), and either the section's class teacher or timetabled to teach
 * it. 0044's chat_teaches said exactly this about a child's section; this is
 * that sentence about the section itself, and chat_teaches now asks it.
 * Invoker rights, so another school's section answers no.
 */
CREATE FUNCTION chat_section_teacher(p_tenant uuid, p_user uuid, p_section uuid) RETURNS boolean
  LANGUAGE sql STABLE
AS $$
  SELECT chat_is_staff(p_tenant, p_user)
     AND EXISTS (
       SELECT 1
         FROM section sec
        WHERE sec.tenant_id = p_tenant AND sec.id = p_section
          AND (sec.class_teacher_id = p_user
               OR EXISTS (
                 SELECT 1
                   FROM timetable_entry te
                   JOIN staff sf ON sf.tenant_id = te.tenant_id AND sf.id = te.teacher_staff_id
                  WHERE te.tenant_id = p_tenant AND te.section_id = sec.id
                    AND sf.user_id = p_user)))
$$;

/* 0044's definition, unchanged in meaning: a teacher of the child's section. */
CREATE OR REPLACE FUNCTION chat_teaches(p_tenant uuid, p_user uuid, p_student uuid) RETURNS boolean
  LANGUAGE sql STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM student st
     WHERE st.tenant_id = p_tenant AND st.id = p_student
       AND chat_section_teacher(p_tenant, p_user, st.section_id))
$$;

/*
 * Everybody who teaches this section. The class teacher and the timetable are
 * where to look; chat_section_teacher is the rule - this only narrows the
 * search, as 0062's contacts do.
 */
CREATE FUNCTION chat_section_teachers(p_tenant uuid, p_section uuid) RETURNS SETOF uuid
  LANGUAGE sql STABLE
AS $$
  SELECT cand.user_id
    FROM (
      SELECT sec.class_teacher_id AS user_id
        FROM section sec
       WHERE sec.tenant_id = p_tenant AND sec.id = p_section AND sec.class_teacher_id IS NOT NULL
      UNION
      SELECT sf.user_id
        FROM timetable_entry te
        JOIN staff sf ON sf.tenant_id = te.tenant_id AND sf.id = te.teacher_staff_id
       WHERE te.tenant_id = p_tenant AND te.section_id = p_section AND sf.user_id IS NOT NULL
    ) cand
   WHERE chat_section_teacher(p_tenant, cand.user_id, p_section)
$$;

/* Every section this login teaches - the teacher's "my classes". Same rule. */
CREATE FUNCTION chat_sections_taught(p_tenant uuid, p_user uuid) RETURNS SETOF uuid
  LANGUAGE sql STABLE
AS $$
  SELECT cand.section_id
    FROM (
      SELECT sec.id AS section_id
        FROM section sec
       WHERE sec.tenant_id = p_tenant AND sec.class_teacher_id = p_user
      UNION
      SELECT te.section_id
        FROM timetable_entry te
        JOIN staff sf ON sf.tenant_id = te.tenant_id AND sf.id = te.teacher_staff_id
       WHERE te.tenant_id = p_tenant AND sf.user_id = p_user
    ) cand
   WHERE chat_section_teacher(p_tenant, p_user, cand.section_id)
$$;

/*
 * This child is a pupil of this section, today: placed in it, and enrolled or
 * suspended - a suspended child is still in the class, as course enrolment
 * and 0052 treat them. Withdrawn and alumni are not.
 */
CREATE FUNCTION chat_section_pupil(p_tenant uuid, p_section uuid, p_student uuid) RETURNS boolean
  LANGUAGE sql STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM student st
     WHERE st.tenant_id = p_tenant AND st.id = p_student
       AND st.section_id = p_section
       AND st.status IN ('enrolled', 'suspended'))
$$;

-- ------------------------------------------------------------- the seating

/*
 * The staff seats of one class group, made right.
 *
 *   the class teacher      moderates, when the section has one on the
 *                          register; moderation moves to them from whoever
 *                          held it, whose seat becomes a member's
 *   every other teacher    a staff member seat
 *   the moderator          always seated, and never unseated here
 *   a staff seat the       ended, once its holder no longer teaches the
 *   register wrote         section
 *   a staff seat a person  left alone - a counsellor seated by hand is the
 *   wrote                  moderator's to remove
 *   a seat a person ended  not put back
 *
 * Only for an open group. Seats the triggers move are counted in 0052's
 * transaction-local tally, so the handler that caused them can put "two seats
 * taken" on the audit trail beside its own row.
 */
CREATE FUNCTION chat_section_reseat_staff(p_tenant uuid, p_channel uuid) RETURNS void
  LANGUAGE plpgsql
AS $$
DECLARE
  v_section       uuid;
  v_status        text;
  v_moderator     uuid;
  v_class_teacher uuid;
  v_role          text;
  r               record;
  v_seated        int := 0;
  v_unseated      int := 0;
BEGIN
  SELECT c.section_id, c.status, c.moderator_user_id
    INTO v_section, v_status, v_moderator
    FROM chat_channel c
   WHERE c.tenant_id = p_tenant AND c.id = p_channel AND c.kind = 'section';
  IF NOT FOUND OR v_status <> 'open' THEN
    RETURN;
  END IF;

  SELECT sec.class_teacher_id INTO v_class_teacher
    FROM section sec
   WHERE sec.tenant_id = p_tenant AND sec.id = v_section;

  IF v_class_teacher IS NOT NULL
     AND v_class_teacher IS DISTINCT FROM v_moderator
     AND chat_section_teacher(p_tenant, v_class_teacher, v_section) THEN
    UPDATE chat_channel
       SET moderator_user_id = v_class_teacher
     WHERE tenant_id = p_tenant AND id = p_channel;
    UPDATE chat_channel_member
       SET member_role = 'member'
     WHERE tenant_id = p_tenant AND channel_id = p_channel
       AND user_id = v_moderator AND member_role = 'moderator';
    v_moderator := v_class_teacher;
  END IF;

  FOR r IN
    SELECT t.user_id, m.party_kind, m.member_role, m.left_at, m.kept_by_register,
           (m.user_id IS NOT NULL) AS has_seat
      FROM (SELECT chat_section_teachers(p_tenant, v_section) AS user_id
            UNION
            SELECT v_moderator WHERE v_moderator IS NOT NULL) t
      LEFT JOIN chat_channel_member m
        ON m.tenant_id = p_tenant AND m.channel_id = p_channel AND m.user_id = t.user_id
  LOOP
    v_role := CASE WHEN r.user_id = v_moderator THEN 'moderator' ELSE 'member' END;

    IF r.has_seat AND r.left_at IS NULL AND r.party_kind = 'staff' THEN
      IF v_role = 'moderator' AND r.member_role <> 'moderator' THEN
        UPDATE chat_channel_member
           SET member_role = 'moderator'
         WHERE tenant_id = p_tenant AND channel_id = p_channel AND user_id = r.user_id;
      END IF;
      CONTINUE;
    END IF;

    -- A person ended this seat; the register does not overrule them. The
    -- moderator is the exception: they are always in the room they answer for.
    CONTINUE WHEN r.has_seat AND r.left_at IS NOT NULL AND NOT r.kept_by_register
                  AND v_role <> 'moderator';

    INSERT INTO chat_channel_member
      (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role,
       on_behalf_of_student_id, kept_by_register)
    VALUES (p_tenant, p_channel, 'section', r.user_id, 'staff', v_role, NULL, true)
    ON CONFLICT (channel_id, user_id) DO UPDATE
       SET party_kind = 'staff',
           member_role = excluded.member_role,
           on_behalf_of_student_id = NULL,
           left_at = NULL,
           kept_by_register = true;
    v_seated := v_seated + 1;
  END LOOP;

  FOR r IN
    SELECT m.user_id
      FROM chat_channel_member m
     WHERE m.tenant_id = p_tenant AND m.channel_id = p_channel
       AND m.party_kind = 'staff' AND m.left_at IS NULL AND m.kept_by_register
       AND m.user_id IS DISTINCT FROM v_moderator
       AND NOT chat_section_teacher(p_tenant, m.user_id, v_section)
  LOOP
    UPDATE chat_channel_member
       SET left_at = now()
     WHERE tenant_id = p_tenant AND channel_id = p_channel AND user_id = r.user_id;
    v_unseated := v_unseated + 1;
  END LOOP;

  IF v_seated + v_unseated > 0 THEN
    PERFORM chat_course_tally(v_seated, v_unseated);
  END IF;
END;
$$;

/*
 * The seats concerning one child in one class group, made right.
 *
 * The people concerned are the child's own login, the child's guardians, and
 * anybody already seated on the child's behalf (a guardian since unlinked, a
 * login taken away). For each, the seat they should have:
 *
 *   the child's own login   in Pupils, a student member seat while the child
 *                           is a pupil of the section; in Parents, none
 *   a guardian              in Parents, a guardian member seat on behalf of
 *                           one of their children in the section - the one
 *                           they already sit for if that child still is, so a
 *                           parent of twins does not flicker between them; in
 *                           Pupils, none
 *   anybody else            none
 *
 * A seat that is already right keeps its role, so a parent the moderator made
 * an observer stays one. A current staff seat is never touched - a teacher of
 * the class whose own child is in it sits as staff. A seat a person ended is
 * not put back. Nobody is seated while the group has no current member of
 * staff on the register in it, nor in an archived one; ending is never held
 * back. It never deletes.
 */
CREATE FUNCTION chat_section_reseat_child(p_tenant uuid, p_channel uuid, p_student uuid)
  RETURNS void
  LANGUAGE plpgsql
AS $$
DECLARE
  v_section   uuid;
  v_audience  text;
  v_status    text;
  v_adult     boolean;
  v_user      uuid;
  v_has       boolean;
  v_party     text;
  v_for       uuid;
  v_left      timestamptz;
  v_kept      boolean;
  v_pupil     uuid;
  v_want      text;
  v_want_for  uuid;
  v_seated    int := 0;
  v_unseated  int := 0;
BEGIN
  IF p_student IS NULL THEN
    RETURN;
  END IF;

  SELECT c.section_id, c.audience, c.status INTO v_section, v_audience, v_status
    FROM chat_channel c
   WHERE c.tenant_id = p_tenant AND c.id = p_channel AND c.kind = 'section';
  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_adult := v_status <> 'archived' AND EXISTS (
    SELECT 1 FROM chat_channel_member m
     WHERE m.tenant_id = p_tenant AND m.channel_id = p_channel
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
     WHERE m.tenant_id = p_tenant AND m.channel_id = p_channel
       AND m.on_behalf_of_student_id = p_student
  LOOP
    SELECT m.party_kind, m.on_behalf_of_student_id, m.left_at, m.kept_by_register
      INTO v_party, v_for, v_left, v_kept
      FROM chat_channel_member m
     WHERE m.tenant_id = p_tenant AND m.channel_id = p_channel AND m.user_id = v_user;
    v_has := FOUND;

    CONTINUE WHEN v_has AND v_party = 'staff' AND v_left IS NULL;

    v_want := NULL;
    v_want_for := NULL;

    SELECT st.id INTO v_pupil
      FROM student st
     WHERE st.tenant_id = p_tenant AND st.user_id = v_user;

    IF FOUND THEN
      IF v_audience = 'pupils' AND chat_section_pupil(p_tenant, v_section, v_pupil) THEN
        v_want := 'student';
        v_want_for := v_pupil;
      END IF;
    ELSIF v_audience = 'parents' THEN
      SELECT g.student_id INTO v_want_for
        FROM student_guardian g
       WHERE g.tenant_id = p_tenant AND g.user_id = v_user
         AND chat_section_pupil(p_tenant, v_section, g.student_id)
       ORDER BY coalesce(v_has AND v_left IS NULL AND g.student_id = v_for, false) DESC,
                g.student_id
       LIMIT 1;
      IF FOUND THEN
        v_want := 'guardian';
      END IF;
    END IF;

    IF v_want IS NULL THEN
      IF v_has AND v_left IS NULL THEN
        UPDATE chat_channel_member
           SET left_at = now()
         WHERE tenant_id = p_tenant AND channel_id = p_channel AND user_id = v_user;
        v_unseated := v_unseated + 1;
      END IF;
    ELSIF v_has AND v_left IS NULL AND v_party = v_want
          AND v_for IS NOT DISTINCT FROM v_want_for THEN
      NULL;
    ELSIF v_has AND v_left IS NULL THEN
      -- Still entitled, about another child: the seat is re-pointed, its role kept.
      UPDATE chat_channel_member
         SET party_kind = v_want, on_behalf_of_student_id = v_want_for
       WHERE tenant_id = p_tenant AND channel_id = p_channel AND user_id = v_user;
    ELSIF v_has AND NOT v_kept THEN
      -- A person ended this seat. It stays ended until a person gives it back.
      NULL;
    ELSIF v_adult THEN
      INSERT INTO chat_channel_member
        (tenant_id, channel_id, channel_kind, user_id, party_kind, member_role,
         on_behalf_of_student_id, kept_by_register)
      VALUES (p_tenant, p_channel, 'section', v_user, v_want, 'member', v_want_for, true)
      ON CONFLICT (channel_id, user_id) DO UPDATE
         SET party_kind = excluded.party_kind,
             member_role = 'member',
             on_behalf_of_student_id = excluded.on_behalf_of_student_id,
             left_at = NULL,
             kept_by_register = true;
      v_seated := v_seated + 1;
    END IF;
  END LOOP;

  IF v_seated + v_unseated > 0 THEN
    PERFORM chat_course_tally(v_seated, v_unseated);
  END IF;
END;
$$;

/*
 * A whole class group, re-seated: its teachers first, so there is an adult in
 * the room before any child is seated, then every pupil placed in the section
 * and everybody already seated on some child's behalf. What opening a group
 * runs, so the class is in it from the first moment.
 */
CREATE FUNCTION chat_section_reseat_all(p_tenant uuid, p_channel uuid) RETURNS void
  LANGUAGE plpgsql
AS $$
DECLARE
  v_student uuid;
BEGIN
  PERFORM chat_section_reseat_staff(p_tenant, p_channel);

  FOR v_student IN
    SELECT st.id
      FROM chat_channel c
      JOIN student st ON st.tenant_id = c.tenant_id AND st.section_id = c.section_id
     WHERE c.tenant_id = p_tenant AND c.id = p_channel AND c.kind = 'section'
    UNION
    SELECT m.on_behalf_of_student_id
      FROM chat_channel_member m
     WHERE m.tenant_id = p_tenant AND m.channel_id = p_channel
       AND m.on_behalf_of_student_id IS NOT NULL
  LOOP
    PERFORM chat_section_reseat_child(p_tenant, p_channel, v_student);
  END LOOP;
END;
$$;

/*
 * One child, in every class group that concerns them: their section's (and
 * the one they have just left, when that is known), and any they are seated
 * in on behalf of.
 */
CREATE FUNCTION chat_section_reseat_student(p_tenant uuid, p_student uuid, p_old_section uuid)
  RETURNS void
  LANGUAGE plpgsql
AS $$
DECLARE
  v_channel uuid;
BEGIN
  FOR v_channel IN
    SELECT c.id
      FROM chat_channel c
     WHERE c.tenant_id = p_tenant AND c.kind = 'section'
       AND (c.section_id = (SELECT st.section_id FROM student st
                             WHERE st.tenant_id = p_tenant AND st.id = p_student)
            OR c.section_id = p_old_section
            OR EXISTS (SELECT 1 FROM chat_channel_member m
                        WHERE m.tenant_id = c.tenant_id AND m.channel_id = c.id
                          AND m.on_behalf_of_student_id = p_student))
  LOOP
    PERFORM chat_section_reseat_child(p_tenant, v_channel, p_student);
  END LOOP;
END;
$$;

/* Both groups of one section, their staff seats re-seated. */
CREATE FUNCTION chat_section_reseat_section_staff(p_tenant uuid, p_section uuid)
  RETURNS void
  LANGUAGE plpgsql
AS $$
DECLARE
  v_channel uuid;
BEGIN
  IF p_section IS NULL THEN
    RETURN;
  END IF;
  FOR v_channel IN
    SELECT c.id FROM chat_channel c
     WHERE c.tenant_id = p_tenant AND c.kind = 'section' AND c.section_id = p_section
  LOOP
    PERFORM chat_section_reseat_staff(p_tenant, v_channel);
  END LOOP;
END;
$$;

-- ------------------------------------------------- the facts the seats follow

/* A pupil admitted into a section, moved, withdrawn, suspended, or given a login. */
CREATE FUNCTION chat_section_follow_child() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_old_section uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.section_id IS NOT DISTINCT FROM OLD.section_id
       AND NEW.status IS NOT DISTINCT FROM OLD.status
       AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id THEN
      RETURN NULL;
    END IF;
    v_old_section := OLD.section_id;
  END IF;
  PERFORM chat_section_reseat_student(NEW.tenant_id, NEW.id, v_old_section);
  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_section_follow_child
  AFTER INSERT OR UPDATE OF section_id, status, user_id ON student
  FOR EACH ROW EXECUTE FUNCTION chat_section_follow_child();

/* A guardian linked or unlinked. */
CREATE FUNCTION chat_section_follow_guardian() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM chat_section_reseat_student(NEW.tenant_id, NEW.student_id, NULL);
  END IF;
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.student_id IS DISTINCT FROM NEW.student_id) THEN
    PERFORM chat_section_reseat_student(OLD.tenant_id, OLD.student_id, NULL);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_section_follow_guardian
  AFTER INSERT OR UPDATE OF student_id, user_id OR DELETE ON student_guardian
  FOR EACH ROW EXECUTE FUNCTION chat_section_follow_guardian();

/* A lesson given to a teacher, taken from one, or moved to another section. */
CREATE FUNCTION chat_section_follow_timetable() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM chat_section_reseat_section_staff(NEW.tenant_id, NEW.section_id);
  END IF;
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.section_id IS DISTINCT FROM NEW.section_id) THEN
    PERFORM chat_section_reseat_section_staff(OLD.tenant_id, OLD.section_id);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_section_follow_timetable
  AFTER INSERT OR UPDATE OF section_id, teacher_staff_id OR DELETE ON timetable_entry
  FOR EACH ROW EXECUTE FUNCTION chat_section_follow_timetable();

/* A class teacher assigned, changed or removed. */
CREATE FUNCTION chat_section_follow_class_teacher() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.class_teacher_id IS DISTINCT FROM OLD.class_teacher_id THEN
    PERFORM chat_section_reseat_section_staff(NEW.tenant_id, NEW.id);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_section_follow_class_teacher
  AFTER UPDATE OF class_teacher_id ON section
  FOR EACH ROW EXECUTE FUNCTION chat_section_follow_class_teacher();

/*
 * A member of staff joining the register, leaving it, suspended, or given a
 * different login: every class group they sit in or teach.
 */
CREATE FUNCTION chat_section_follow_staff() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_old_user uuid;
  v_channel  uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status IS NOT DISTINCT FROM OLD.status
       AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id THEN
      RETURN NULL;
    END IF;
    v_old_user := OLD.user_id;
  END IF;

  FOR v_channel IN
    SELECT c.id
      FROM chat_channel c
     WHERE c.tenant_id = NEW.tenant_id AND c.kind = 'section'
       AND (EXISTS (SELECT 1 FROM chat_channel_member m
                     WHERE m.tenant_id = c.tenant_id AND m.channel_id = c.id
                       AND m.party_kind = 'staff'
                       AND (m.user_id = NEW.user_id OR m.user_id = v_old_user))
            OR EXISTS (SELECT 1 FROM section sec
                        WHERE sec.tenant_id = c.tenant_id AND sec.id = c.section_id
                          AND sec.class_teacher_id = NEW.user_id)
            OR EXISTS (SELECT 1 FROM timetable_entry te
                        WHERE te.tenant_id = c.tenant_id AND te.section_id = c.section_id
                          AND te.teacher_staff_id = NEW.id))
  LOOP
    PERFORM chat_section_reseat_staff(NEW.tenant_id, v_channel);
  END LOOP;
  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_section_follow_staff
  AFTER INSERT OR UPDATE OF status, user_id ON staff
  FOR EACH ROW EXECUTE FUNCTION chat_section_follow_staff();

-- ------------------------------------------------------ a seat has to be earned

/*
 * In a class group, a pupil's seat is a pupil of that section in its Pupils
 * group, and a guardian's is the guardian of one in its Parents group.
 *
 * On top of 0044, not instead of it: 0044 establishes that the seat is who it
 * says - this login is that child, this guardian is linked to that child.
 * This adds what only the section can say. A pupil of 9-C is a real pupil and
 * has no business in 9-B's room; a parent is a real parent and has none in a
 * room of children.
 *
 * A seat being ended is never refused, and a watermark moving or a role
 * changing on a seat that already passed changes nothing this checks.
 */
CREATE FUNCTION chat_section_seat_is_earned() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_section  uuid;
  v_audience text;
BEGIN
  IF NEW.left_at IS NOT NULL OR NEW.party_kind = 'staff' OR NEW.channel_kind <> 'section' THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.left_at IS NULL
     AND NEW.user_id = OLD.user_id
     AND NEW.party_kind = OLD.party_kind
     AND NEW.on_behalf_of_student_id IS NOT DISTINCT FROM OLD.on_behalf_of_student_id THEN
    RETURN NULL;
  END IF;

  SELECT c.section_id, c.audience INTO v_section, v_audience
    FROM chat_channel c
   WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.channel_id;

  IF (v_audience = 'pupils' AND NEW.party_kind <> 'student')
     OR (v_audience = 'parents' AND NEW.party_kind <> 'guardian') THEN
    RAISE EXCEPTION
      'user % cannot take a % seat in chat channel %: it is the % group of its section',
      NEW.user_id, NEW.party_kind, NEW.channel_id, v_audience
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_section_seat_fits_audience',
            HINT = 'A section''s Pupils group seats its pupils and its Parents group their '
                   'guardians, beside the staff who teach it.';
  END IF;

  IF NOT chat_section_pupil(NEW.tenant_id, v_section, NEW.on_behalf_of_student_id) THEN
    RAISE EXCEPTION
      'user % cannot take a % seat in chat channel %: student % is not a pupil of its section',
      NEW.user_id, NEW.party_kind, NEW.channel_id, NEW.on_behalf_of_student_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_section_seat_is_earned',
            HINT = 'A class group seats the pupils enrolled in the section, or their guardians.';
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_section_seat_is_earned
  AFTER INSERT OR UPDATE ON chat_channel_member
  FOR EACH ROW EXECUTE FUNCTION chat_section_seat_is_earned();

-- ---------------------------------------------------------------- grants

/*
 * What the API calls by name. Everything else runs from a trigger; all of it
 * is invoker-rights, so row level security applies inside every function.
 */
GRANT EXECUTE ON FUNCTION chat_section_teacher(uuid, uuid, uuid) TO campus_os_app;
GRANT EXECUTE ON FUNCTION chat_sections_taught(uuid, uuid) TO campus_os_app;
GRANT EXECUTE ON FUNCTION chat_section_teachers(uuid, uuid) TO campus_os_app;
GRANT EXECUTE ON FUNCTION chat_section_pupil(uuid, uuid, uuid) TO campus_os_app;
GRANT EXECUTE ON FUNCTION chat_section_reseat_all(uuid, uuid) TO campus_os_app;

-- --------------------------------------------------------------- and back on

ALTER TABLE chat_channel_member FORCE ROW LEVEL SECURITY;
ALTER TABLE chat_channel        FORCE ROW LEVEL SECURITY;
