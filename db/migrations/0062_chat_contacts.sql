-- Who I may message. S3-API-28.
--
-- A new-chat picker must offer only the people the child-safe rules would let
-- the caller open a line with - and the rules are 0044's, in this database. A
-- list worked out in the API from its own joins would be a second copy of them,
-- looser the first day somebody forgot a condition, and the picker would offer
-- a parent a teacher the database then refuses (or, worse, the reverse: offer
-- an adult a child, and the only thing between them a trigger nobody tested
-- against that list). So the list is a function here, and every row it returns
-- has passed the very predicates 0044's seat and message triggers use:
--
--   chat_is_staff        on the staff register, not left or suspended, not a
--                        pupil's own login
--   chat_is_the_child    this login is this child's own
--   chat_is_guardian_of  student_guardian links this login to this child
--   chat_teaches         class teacher of the child's section, or timetabled
--                        to teach it
--
-- Candidates are gathered broadly and then FILTERED by those functions, never
-- by a re-statement of them, so a candidate the joins over-collect is dropped
-- by the rule rather than offered.
--
-- WHO IS OFFERED TO WHOM. Narrower than the database allows in places, never
-- wider - an option the server would refuse is never shown, and an option it
-- would accept may still not be the product's to offer:
--
--   a member of staff    the pupils they teach (with a login of their own),
--                        those pupils' guardians, and colleagues on the staff
--                        register at the campuses they are on staff at
--   a guardian           their children's teachers
--   a pupil              their own teachers
--
-- and never: a pupil to a pupil (0035's unique index, and no rule here
-- produces one), a parent to a parent (a channel with no adult from the
-- school, refused at commit by 0035), any adult to a child they neither guard
-- nor teach (0044), anybody at another school (row level security, and every
-- function here is invoker-rights), a pupil who has left the school, a
-- disabled login.
--
-- Each row says the seat the contact would take and the seat the caller would
-- take, so a client builds the channel's roster from the row rather than
-- guessing a party kind - the seat is the claim 0044 checks.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: adds one function. Nothing is
-- written, and nothing is checked that was not checked before.

/*
 * One row per (contact, reason). A teacher who teaches two of a parent's
 * children is two rows, one for each child, because a one-to-one is about one
 * child: the guardian's seat names them.
 *
 *   contact_user_id        who is offered
 *   contact_party_kind     the seat they would take: staff, student, guardian
 *   contact_for_student    the child their seat would name (pupil or guardian)
 *   my_party_kind          the seat the caller would take
 *   my_for_student         the child the caller's seat would name
 *   relation               why: pupil, guardian, colleague, class_teacher, teacher
 *   student_id             the child this line would be about, or NULL
 */
CREATE FUNCTION chat_contacts(p_tenant uuid, p_user uuid)
  RETURNS TABLE (
    contact_user_id     uuid,
    contact_party_kind  text,
    contact_for_student uuid,
    my_party_kind       text,
    my_for_student      uuid,
    relation            text,
    student_id          uuid
  )
  LANGUAGE sql STABLE
AS $$
  WITH
  -- The children whose section a login teaches or class-teaches: the
  -- candidates. chat_teaches below is the rule; this only narrows the search.
  taught AS (
    SELECT st.id AS student_id, st.user_id AS pupil_login
      FROM student st
      JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
     WHERE st.tenant_id = p_tenant
       AND st.status IN ('enrolled', 'suspended')
       AND (sec.class_teacher_id = p_user
            OR EXISTS (
              SELECT 1 FROM timetable_entry te
                JOIN staff sf ON sf.tenant_id = te.tenant_id AND sf.id = te.teacher_staff_id
               WHERE te.tenant_id = p_tenant AND te.section_id = sec.id AND sf.user_id = p_user))
       AND chat_teaches(p_tenant, p_user, st.id)
  ),

  -- The caller as staff: the pupils they teach ...
  my_pupils AS (
    SELECT t.pupil_login AS contact_user_id, 'student'::text AS contact_party_kind,
           t.student_id AS contact_for_student, 'staff'::text AS my_party_kind,
           NULL::uuid AS my_for_student, 'pupil'::text AS relation, t.student_id
      FROM taught t
     WHERE t.pupil_login IS NOT NULL
       AND t.pupil_login <> p_user
       AND chat_is_the_child(p_tenant, t.pupil_login, t.student_id)
  ),
  -- ... and their guardians ...
  my_pupils_guardians AS (
    SELECT g.user_id, 'guardian'::text, t.student_id, 'staff'::text, NULL::uuid,
           'guardian'::text, t.student_id
      FROM taught t
      JOIN student_guardian g ON g.tenant_id = p_tenant AND g.student_id = t.student_id
     WHERE g.user_id <> p_user
       AND chat_is_guardian_of(p_tenant, g.user_id, t.student_id)
  ),
  -- ... and colleagues on the register, at the campuses the caller is on
  -- staff at. A staff-only channel is the adult rule's easiest case; the
  -- campus keeps the list to the people a teacher actually works beside.
  my_colleagues AS (
    SELECT DISTINCT s.user_id, 'staff'::text, NULL::uuid, 'staff'::text, NULL::uuid,
           'colleague'::text, NULL::uuid
      FROM staff s
     WHERE s.tenant_id = p_tenant
       AND s.user_id IS NOT NULL
       AND s.user_id <> p_user
       AND s.branch_id IN (
             SELECT me.branch_id FROM staff me
              WHERE me.tenant_id = p_tenant AND me.user_id = p_user
                AND me.status IN ('active', 'on_leave'))
       AND chat_is_staff(p_tenant, s.user_id)
  ),

  -- The children the caller is answerable for: their own (a guardian), or
  -- themselves (a pupil). Current pupils only.
  my_children AS (
    SELECT g.student_id, 'guardian'::text AS as_party
      FROM student_guardian g
      JOIN student st ON st.tenant_id = g.tenant_id AND st.id = g.student_id
     WHERE g.tenant_id = p_tenant AND g.user_id = p_user
       AND st.status IN ('enrolled', 'suspended')
       AND chat_is_guardian_of(p_tenant, p_user, g.student_id)
    UNION ALL
    SELECT st.id, 'student'::text
      FROM student st
     WHERE st.tenant_id = p_tenant AND st.user_id = p_user
       AND st.status IN ('enrolled', 'suspended')
       AND chat_is_the_child(p_tenant, p_user, st.id)
  ),
  -- Their teachers: the class teacher and everybody timetabled to teach the
  -- section, as candidates, kept only where chat_teaches says so.
  their_teachers AS (
    SELECT DISTINCT c.student_id, c.as_party, cand.user_id, cand.is_class_teacher
      FROM my_children c
      JOIN student st ON st.tenant_id = p_tenant AND st.id = c.student_id
      JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
      CROSS JOIN LATERAL (
        SELECT sec.class_teacher_id AS user_id, true AS is_class_teacher
         WHERE sec.class_teacher_id IS NOT NULL
        UNION ALL
        SELECT sf.user_id, sf.user_id IS NOT DISTINCT FROM sec.class_teacher_id
          FROM timetable_entry te
          JOIN staff sf ON sf.tenant_id = te.tenant_id AND sf.id = te.teacher_staff_id
         WHERE te.tenant_id = p_tenant AND te.section_id = sec.id AND sf.user_id IS NOT NULL
      ) cand
     WHERE cand.user_id <> p_user
       AND chat_teaches(p_tenant, cand.user_id, c.student_id)
  ),
  my_teachers AS (
    SELECT DISTINCT ON (t.user_id, t.student_id)
           t.user_id, 'staff'::text, NULL::uuid, t.as_party, t.student_id,
           CASE WHEN t.is_class_teacher THEN 'class_teacher' ELSE 'teacher' END,
           t.student_id
      FROM their_teachers t
     ORDER BY t.user_id, t.student_id, t.is_class_teacher DESC
  ),

  everyone AS (
    SELECT * FROM my_pupils
    UNION ALL SELECT * FROM my_pupils_guardians
    UNION ALL SELECT * FROM my_colleagues
    UNION ALL SELECT * FROM my_teachers
  )
  SELECT e.*
    FROM everyone e
    JOIN app_user u ON u.tenant_id = p_tenant AND u.id = e.contact_user_id
   -- A login that cannot sign in is nobody to start a conversation with.
   WHERE u.status <> 'disabled'
     -- Staff contacts only while the caller could sit beside them as the seat
     -- the row names: the caller's own claim, checked by the same rule.
     AND (e.my_party_kind <> 'staff' OR chat_is_staff(p_tenant, p_user))
$$;

COMMENT ON FUNCTION chat_contacts(uuid, uuid) IS
  'Who this login may open a conversation with under 0044''s rules, and the seats both would take. S3-API-28.';

GRANT EXECUTE ON FUNCTION chat_contacts(uuid, uuid) TO ai_school_app;
