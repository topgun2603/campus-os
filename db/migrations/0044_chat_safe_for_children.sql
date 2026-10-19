-- Chat that is safe for children. S3-API-12.
--
-- 0035 made "a child is never in a room without an adult from the school" a
-- set of constraints, and said plainly where they stopped: party_kind is a
-- declaration the API makes and the database cannot check. A seat that says
-- 'staff' satisfied chat_channel_needs_an_adult whoever was sitting in it, and
-- a seat that says 'student' could be anybody with an account. So an unrelated
-- adult, written in as 'staff' or as 'student', was in a children's group as
-- far as the schema could tell, and a one-to-one channel between a child and
-- any adult in the school was a row like any other.
--
-- What exists today: direct channels do (kind = 'direct', S3-API-04), and
-- doubts and study groups (S3-WEB-05) are 'group' and 'section' channels read
-- through the same tables. So this is not a rule for a future feature; it
-- closes a path that is open now.
--
-- This migration makes every seat prove what it claims, from rows the school
-- already keeps, and refuses the rest - on the membership table and again on
-- every message, because the facts a seat was checked against can change after
-- it was written:
--
--   a 'staff' seat     the login is on the staff register (0014), not left
--                      and not suspended, and is not a pupil's own login
--   a 'student' seat   the login is that child's own (student.user_id, below)
--   a 'guardian' seat  student_guardian links the login to that child - the
--                      check S3-API-04 made in a WHERE clause, now made here
--   a direct channel   with a child in it, every other seat is that child's
--   with a child       linked guardian or a teacher of that child in this
--                      school: their section's class teacher, or timetabled
--                      to teach their section
--   a moderator        is on the staff register, like a staff seat
--
-- And on chat_message, at insert: the author's seat still holds, a channel
-- with parents or pupils in it still has a verified member of staff in it,
-- and a direct channel with a child in it is still between linked people. A
-- teacher who has left the school, a guardian whose link was removed, a
-- teacher moved off the child's section: their next message is refused.
--
-- Plus reports. A child who is sent something wrong needs a way to say so that
-- the school will find, so a report is a row (chat_message_report), insert
-- only, made by somebody who was in the channel, and audited by the API.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Adds student.user_id (nullable) - a pupil's own login. No pupil has one
--     yet, so no existing row changes.
--   * Adds triggers that check new writes. Existing seats are not rewritten
--     or refused, but a message from a seat that no longer proves itself is.
--     A dev database seeded before this migration has teachers with no staff
--     record: re-run the seed (it now writes them) before using chat.
--   * Adds chat_message_report, with row level security forced.

-- -------------------------------------------------------- a pupil's own login

/*
 * The link 0035 said was missing: "there is no link from student to app_user
 * anywhere in this schema - a child's login does not exist as a row that can
 * be joined". Without it, "this account is a child" is unprovable and so is
 * every rule about who may talk to one.
 *
 * Nullable, because most pupils - and every pupil today - have no login: a
 * young child's chat is their parent's. SET NULL on delete for the same reason
 * staff.user_id uses it: the pupil's record outlives the account.
 */
ALTER TABLE student ADD COLUMN user_id uuid;

ALTER TABLE student
  ADD CONSTRAINT student_user_same_tenant
    FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (user_id);

-- One login is one child. Partial, because two NULLs are not a duplicate.
CREATE UNIQUE INDEX student_user_unique ON student (tenant_id, user_id)
  WHERE user_id IS NOT NULL;

COMMENT ON COLUMN student.user_id IS
  'The pupil''s own login, when they have one. What lets chat prove a seat is this child.';

-- ------------------------------------------------------------- who is who

/*
 * Somebody the school employs, today.
 *
 * The staff register rather than a role grant, because a grant is a
 * permission an administrator can hand anybody, and the register is the
 * employment record behind a payslip. 'on_leave' still counts - a teacher on
 * leave is still the school's - and 'suspended' and 'left' do not. A pupil's
 * own login never counts, whatever else it holds.
 */
CREATE FUNCTION chat_is_staff(p_tenant uuid, p_user uuid) RETURNS boolean
  LANGUAGE sql STABLE
AS $$
  SELECT EXISTS (
           SELECT 1 FROM staff s
            WHERE s.tenant_id = p_tenant AND s.user_id = p_user
              AND s.status IN ('active', 'on_leave'))
     AND NOT EXISTS (
           SELECT 1 FROM student st
            WHERE st.tenant_id = p_tenant AND st.user_id = p_user)
$$;

/* This login is this child's own. */
CREATE FUNCTION chat_is_the_child(p_tenant uuid, p_user uuid, p_student uuid) RETURNS boolean
  LANGUAGE sql STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM student st
     WHERE st.tenant_id = p_tenant AND st.id = p_student AND st.user_id = p_user)
$$;

/* This login is one of this child's guardians, and is not itself a pupil. */
CREATE FUNCTION chat_is_guardian_of(p_tenant uuid, p_user uuid, p_student uuid) RETURNS boolean
  LANGUAGE sql STABLE
AS $$
  SELECT EXISTS (
           SELECT 1 FROM student_guardian g
            WHERE g.tenant_id = p_tenant AND g.student_id = p_student AND g.user_id = p_user)
     AND NOT EXISTS (
           SELECT 1 FROM student st
            WHERE st.tenant_id = p_tenant AND st.user_id = p_user)
$$;

/*
 * A teacher of this child, in this school.
 *
 * On the staff register, and either the class teacher of the child's section
 * or timetabled to teach it. Both are rows the school writes for other
 * reasons, so "their teacher" is a fact rather than a claim. A substitute for
 * one afternoon is not included: covering a lesson is not a licence for a
 * private line to a child.
 */
CREATE FUNCTION chat_teaches(p_tenant uuid, p_user uuid, p_student uuid) RETURNS boolean
  LANGUAGE sql STABLE
AS $$
  SELECT chat_is_staff(p_tenant, p_user)
     AND EXISTS (
       SELECT 1
         FROM student st
         JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
        WHERE st.tenant_id = p_tenant AND st.id = p_student
          AND (sec.class_teacher_id = p_user
               OR EXISTS (
                 SELECT 1
                   FROM timetable_entry te
                   JOIN staff sf ON sf.tenant_id = te.tenant_id AND sf.id = te.teacher_staff_id
                  WHERE te.tenant_id = p_tenant AND te.section_id = sec.id
                    AND sf.user_id = p_user)))
$$;

/*
 * Why this seat is not what it says, or NULL when it is.
 *
 * Returns a constraint name, so the seat trigger and the message trigger raise
 * the same name for the same fact and the API translates it once.
 */
CREATE FUNCTION chat_seat_problem(
  p_tenant uuid, p_user uuid, p_party text, p_student uuid
) RETURNS text
  LANGUAGE sql STABLE
AS $$
  SELECT CASE
    WHEN p_party = 'staff' AND NOT chat_is_staff(p_tenant, p_user)
      THEN 'chat_seat_staff_is_on_the_register'
    WHEN p_party = 'student' AND NOT chat_is_the_child(p_tenant, p_user, p_student)
      THEN 'chat_seat_student_is_that_child'
    WHEN p_party = 'guardian' AND NOT chat_is_guardian_of(p_tenant, p_user, p_student)
      THEN 'chat_seat_guardian_is_linked'
  END
$$;

/*
 * The first person in a direct channel who has no business being alone with
 * the child in it, or NULL.
 *
 * "No private line between an adult and a child who are not linked": with a
 * current pupil seat in a one-to-one channel, every other current seat is that
 * child's linked guardian (on their behalf) or a teacher of that child. The
 * channel's moderator is held to the same rule whether or not they have a
 * seat, because the moderator reads the thread either way.
 *
 * A direct channel with no child in it - a parent and a class teacher - is not
 * this function's business; chat_channel_needs_an_adult covers it.
 */
CREATE FUNCTION chat_direct_unlinked(p_tenant uuid, p_channel uuid) RETURNS uuid
  LANGUAGE sql STABLE
AS $$
  WITH child AS (
    SELECT m.user_id, m.on_behalf_of_student_id AS student_id
      FROM chat_channel_member m
     WHERE m.tenant_id = p_tenant AND m.channel_id = p_channel
       AND m.channel_kind = 'direct' AND m.party_kind = 'student' AND m.left_at IS NULL
  ),
  others AS (
    SELECT o.user_id, o.party_kind, o.on_behalf_of_student_id, o.joined_at
      FROM chat_channel_member o
     WHERE o.tenant_id = p_tenant AND o.channel_id = p_channel AND o.left_at IS NULL
    UNION ALL
    SELECT ch.moderator_user_id, 'staff', NULL, ch.created_at
      FROM chat_channel ch
     WHERE ch.tenant_id = p_tenant AND ch.id = p_channel AND ch.kind = 'direct'
       AND ch.moderator_user_id IS NOT NULL
  )
  SELECT o.user_id
    FROM child c
    JOIN others o ON o.user_id <> c.user_id
   WHERE NOT (
           (o.party_kind = 'guardian'
              AND o.on_behalf_of_student_id = c.student_id
              AND chat_is_guardian_of(p_tenant, o.user_id, c.student_id))
        OR (o.party_kind = 'staff' AND chat_teaches(p_tenant, o.user_id, c.student_id)))
   ORDER BY o.joined_at
   LIMIT 1
$$;

-- ------------------------------------------------------------- the seats

/*
 * A seat is what it says, and a direct channel with a child is between people
 * linked to that child.
 *
 * AFTER rather than BEFORE, so the existing CHECKs and composite foreign keys
 * refuse a malformed or cross-school seat first, under the names callers and
 * tests already know - a guardian seat with no child named is still
 * chat_channel_member_child_named_when_relevant, not this.
 *
 * Immediate rather than deferred. The rule is pairwise - this seat against the
 * child in the room - so it holds after every row whichever order the roster
 * is written in, and the refusal names the statement that broke it.
 *
 * Leaving is never refused here: ending a seat cannot make a room less safe.
 * chat_channel_needs_an_adult is what stops the last adult walking out.
 *
 * The channel row is locked first. Two transactions adding a child and an
 * unrelated adult to the same channel at once would otherwise each pass,
 * neither seeing the other; with the lock the second one waits, then reads the
 * first one's committed seat. NO KEY UPDATE, so a message insert - which takes
 * KEY SHARE through its foreign key - is not held up behind a roster change.
 */
CREATE FUNCTION chat_seat_is_what_it_says() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_problem text;
  v_unlinked uuid;
BEGIN
  IF NEW.left_at IS NOT NULL THEN
    RETURN NULL;
  END IF;

  -- A watermark moving, or a role changing between member and observer on a
  -- seat already proven, changes nobody's identity.
  IF TG_OP = 'UPDATE'
     AND OLD.left_at IS NULL
     AND NEW.user_id = OLD.user_id
     AND NEW.party_kind = OLD.party_kind
     AND NEW.on_behalf_of_student_id IS NOT DISTINCT FROM OLD.on_behalf_of_student_id THEN
    RETURN NULL;
  END IF;

  PERFORM 1 FROM chat_channel c
    WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.channel_id
    FOR NO KEY UPDATE;

  v_problem := chat_seat_problem(NEW.tenant_id, NEW.user_id, NEW.party_kind,
                                 NEW.on_behalf_of_student_id);
  IF v_problem IS NOT NULL THEN
    RAISE EXCEPTION 'user % cannot take a % seat in chat channel %: %',
      NEW.user_id, NEW.party_kind, NEW.channel_id, v_problem
      USING ERRCODE = 'check_violation',
            CONSTRAINT = v_problem,
            HINT = 'A staff seat is on the staff register, a pupil seat is that pupil''s own login, '
                   'and a guardian seat is linked to that child in student_guardian.';
  END IF;

  IF NEW.channel_kind = 'direct' THEN
    v_unlinked := chat_direct_unlinked(NEW.tenant_id, NEW.channel_id);
    IF v_unlinked IS NOT NULL THEN
      RAISE EXCEPTION
        'user % is in one-to-one chat channel % with a child they are neither guardian nor teacher of',
        v_unlinked, NEW.channel_id
        USING ERRCODE = 'check_violation',
              CONSTRAINT = 'chat_direct_is_between_linked_people',
              HINT = 'A child''s one-to-one is with their own teacher, watched by their own guardian. '
                     'Anybody else talks to them in a moderated group.';
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_seat_is_what_it_says
  AFTER INSERT OR UPDATE ON chat_channel_member
  FOR EACH ROW EXECUTE FUNCTION chat_seat_is_what_it_says();

-- --------------------------------------------------------- the moderator

/*
 * "Always teacher-moderated" with a teacher in it.
 *
 * chat_channel_open_has_moderator requires a name in the column; this requires
 * the name to be somebody the school employs. And a direct channel's moderator
 * reads the child's thread, so they are held to the direct rule too.
 */
CREATE FUNCTION chat_moderator_is_staff() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_unlinked uuid;
BEGIN
  IF NEW.moderator_user_id IS NULL THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.moderator_user_id IS NOT DISTINCT FROM OLD.moderator_user_id THEN
    RETURN NULL;
  END IF;

  IF NOT chat_is_staff(NEW.tenant_id, NEW.moderator_user_id) THEN
    RAISE EXCEPTION 'user % cannot moderate chat channel %: not on the staff register',
      NEW.moderator_user_id, NEW.id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_channel_moderator_is_staff',
            HINT = 'Only a member of staff on the register moderates a channel.';
  END IF;

  IF NEW.kind = 'direct' THEN
    v_unlinked := chat_direct_unlinked(NEW.tenant_id, NEW.id);
    IF v_unlinked IS NOT NULL THEN
      RAISE EXCEPTION
        'user % is in one-to-one chat channel % with a child they are neither guardian nor teacher of',
        v_unlinked, NEW.id
        USING ERRCODE = 'check_violation',
              CONSTRAINT = 'chat_direct_is_between_linked_people';
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_moderator_is_staff
  AFTER INSERT OR UPDATE OF moderator_user_id ON chat_channel
  FOR EACH ROW EXECUTE FUNCTION chat_moderator_is_staff();

-- --------------------------------------------------------- the messages

/*
 * A message lands only while the room is still safe.
 *
 * The seat was checked when it was written; this checks it again when it is
 * used, because the facts behind it move. A teacher leaves the school, a
 * guardianship is removed by a court order, a teacher is moved off the child's
 * section - none of those touches chat_channel_member, and each of them ends
 * the right to talk to that child.
 *
 * AFTER INSERT, so a replayed send (ON CONFLICT DO NOTHING) is still a no-op
 * rather than a refusal: an AFTER row trigger fires only for a row that was
 * written. It runs after chat_message_author_may_post has already established
 * that the author has a seat and may post from it.
 *
 * 0035 lets a past seat post, so a message queued before somebody left still
 * lands. That softening is about leaving the channel, not about who a person
 * is: a late sync from somebody who is no longer staff is refused.
 */
CREATE FUNCTION chat_message_room_is_safe() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_party    text;
  v_student  uuid;
  v_kind     text;
  v_problem  text;
  v_children int;
  v_adults   int;
  v_unlinked uuid;
BEGIN
  SELECT m.party_kind, m.on_behalf_of_student_id, m.channel_kind
    INTO v_party, v_student, v_kind
    FROM chat_channel_member m
   WHERE m.tenant_id = NEW.tenant_id AND m.channel_id = NEW.channel_id
     AND m.user_id = NEW.author_user_id;

  -- chat_message_author_may_post refused a non-member before this; being
  -- unable to find the seat here means it was hidden, and that is a refusal.
  IF NOT FOUND THEN
    RAISE EXCEPTION 'user % has no seat in chat channel %', NEW.author_user_id, NEW.channel_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_author_is_a_member';
  END IF;

  v_problem := chat_seat_problem(NEW.tenant_id, NEW.author_user_id, v_party, v_student);
  IF v_problem IS NOT NULL THEN
    RAISE EXCEPTION 'user %''s % seat in chat channel % no longer holds: %',
      NEW.author_user_id, v_party, NEW.channel_id, v_problem
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_author_seat_holds',
            HINT = v_problem;
  END IF;

  SELECT count(*) FILTER (WHERE m.party_kind <> 'staff'),
         count(*) FILTER (WHERE m.party_kind = 'staff'
                            AND chat_is_staff(m.tenant_id, m.user_id))
    INTO v_children, v_adults
    FROM chat_channel_member m
   WHERE m.tenant_id = NEW.tenant_id AND m.channel_id = NEW.channel_id
     AND m.left_at IS NULL;

  IF v_children > 0 AND v_adults = 0 THEN
    RAISE EXCEPTION
      'chat channel % has parents or pupils in it and no member of staff still on the register',
      NEW.channel_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_room_has_an_adult',
            HINT = 'Seat a current member of staff before anybody posts here again.';
  END IF;

  IF v_kind = 'direct' THEN
    v_unlinked := chat_direct_unlinked(NEW.tenant_id, NEW.channel_id);
    IF v_unlinked IS NOT NULL THEN
      RAISE EXCEPTION
        'chat channel % is a one-to-one with a child and user % is no longer linked to them',
        NEW.channel_id, v_unlinked
        USING ERRCODE = 'check_violation',
              CONSTRAINT = 'chat_direct_is_between_linked_people';
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_message_room_is_safe
  AFTER INSERT ON chat_message
  FOR EACH ROW EXECUTE FUNCTION chat_message_room_is_safe();

-- ---------------------------------------------------------------- reports

/*
 * Somebody in a conversation saying a message in it was wrong.
 *
 * The thing a child needs most and 0035 left for later. A row rather than
 * only an audit event, because a moderator works from a list of reports and
 * the audit trail is read by different people for a different reason; the API
 * writes both, in one transaction.
 *
 * Insert only. A report is never edited and never removed - "the report was
 * withdrawn" is not a thing that can happen to a safeguarding concern - so the
 * application role holds SELECT and INSERT and nothing else. What the school
 * did about it is a later item's column, not an UPDATE on this one.
 *
 * Never the message body: the report points at the message, which keeps its
 * own field mask.
 */
CREATE TABLE chat_message_report (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id        uuid NOT NULL,
  message_id       uuid NOT NULL,
  reporter_user_id uuid NOT NULL,
  reason           text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT chat_message_report_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT chat_message_report_message_same_tenant
    FOREIGN KEY (tenant_id, message_id) REFERENCES chat_message (tenant_id, id)
    ON DELETE RESTRICT,
  -- RESTRICT: deleting the account must not erase that they raised a concern.
  CONSTRAINT chat_message_report_reporter_same_tenant
    FOREIGN KEY (tenant_id, reporter_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT chat_message_report_tenant_scoped_key UNIQUE (tenant_id, id),
  -- Once per person per message. A second tap on "report" is the same concern.
  CONSTRAINT chat_message_report_once UNIQUE (tenant_id, message_id, reporter_user_id),

  CONSTRAINT chat_message_report_reason_present
    CHECK (btrim(reason) <> '' AND char_length(reason) <= 500)
);

COMMENT ON TABLE chat_message_report IS
  'A member of a conversation saying a message in it was wrong. Insert only; never edited or removed.';

CREATE INDEX chat_message_report_message_idx ON chat_message_report (tenant_id, message_id);

/*
 * Only somebody who was in the conversation reports from it. A seat that has
 * ended still counts - a child who left a group because of what was said in
 * it is exactly who should be able to report it.
 */
CREATE FUNCTION chat_report_reporter_was_there() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM chat_message msg
      JOIN chat_channel_member m
        ON m.tenant_id = msg.tenant_id AND m.channel_id = msg.channel_id
     WHERE msg.tenant_id = NEW.tenant_id AND msg.id = NEW.message_id
       AND m.user_id = NEW.reporter_user_id
  ) THEN
    RAISE EXCEPTION 'user % was never in the conversation message % is in',
      NEW.reporter_user_id, NEW.message_id
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'chat_message_report_reporter_was_there';
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER chat_report_reporter_was_there
  AFTER INSERT ON chat_message_report
  FOR EACH ROW EXECUTE FUNCTION chat_report_reporter_was_there();

ALTER TABLE chat_message_report ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_message_report FORCE  ROW LEVEL SECURITY;

CREATE POLICY chat_message_report_isolation ON chat_message_report
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT ON chat_message_report TO ai_school_app;
