-- A student's section is on the student's campus. S1-API-26.
--
-- 0006 gave a student a campus (`branch_id`) and a seat (`section_id`), and a
-- section a class, and a class a campus - and nothing said the two campuses
-- were the same one. So a child could be saved at Anna Nagar in a Velachery
-- section, and from then on every branch-scoped question (a campus roster, a
-- campus head's reach, a fee run per branch) answered differently from every
-- section-scoped one (a class teacher's register, a section timetable), with
-- nothing anywhere to say which was right.
--
-- This makes the database refuse it, with foreign keys rather than a trigger:
--
--   class    UNIQUE (tenant_id, branch_id, id)                 - a target
--   section  branch_id, the class's campus, copied onto the row
--            FK (tenant_id, branch_id, class_id) -> class      - and kept true
--            UNIQUE (tenant_id, branch_id, id)                 - a target
--   student  FK (tenant_id, branch_id, section_id) -> section  - the rule
--
-- A trigger on student could check the same thing, and was not chosen. It
-- would need two more - on section changing class, on class changing campus -
-- to stop the rule being broken from the other end, and all three race: two
-- transactions under READ COMMITTED, one placing a child and one moving the
-- class, each see the other's row as it was and both commit. A foreign key
-- takes the locks that make that impossible, and is enforced against every
-- row the moment it is added, which is what the check below relies on.
--
-- The cost is a column on section that repeats its class's campus. That is
-- also the handoff's rule - every table carries tenant_id and branch_id - which
-- section has broken since 0006.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Refuses to run, changing nothing, if any student already sits in a
--     section on another campus. It names them. Which of the two campuses is
--     right is the school's call - a wrong campus and a wrong section look
--     identical from here - so this does not guess.
--   * Adds section.branch_id and fills it from each section's class. No
--     existing value changes, updated_at included.
--   * Adds three constraints and a trigger. Row level security is unchanged.

-- ------------------------------------------------- seeing every row to check

/*
 * The checks below must see every school, and FORCE ROW LEVEL SECURITY makes
 * the owner subject to the policies - which name only campus_os_app, so the
 * owner sees no rows at all. A superuser bypasses that; a managed database's
 * master user (RDS) is not one, and there the check would count zero
 * inconsistent students and pass, and the backfill would fill nothing.
 *
 * So FORCE comes off for the length of this transaction and goes back on at
 * the end. ALTER TABLE holds an ACCESS EXCLUSIVE lock until commit, so no
 * other session ever sees these tables unforced; and if anything below fails
 * the whole file rolls back, FORCE included. ENABLE is never touched: the
 * application role is filtered throughout.
 */
ALTER TABLE class   NO FORCE ROW LEVEL SECURITY;
ALTER TABLE section NO FORCE ROW LEVEL SECURITY;
ALTER TABLE student NO FORCE ROW LEVEL SECURITY;

-- -------------------------------------------------------- the existing rows

/*
 * Fail loudly, rewrite nothing.
 *
 * The foreign key added at the end would refuse these rows too, but its error
 * names one constraint and no student. This names the students - up to fifty,
 * with the count of all of them - in the message itself, because the
 * migration runner reports the message and drops DETAIL.
 */
DO $$
DECLARE
  misplaced bigint;
  listed    text;
BEGIN
  WITH wrong AS (
    SELECT st.tenant_id, st.id, st.admission_no, st.branch_id,
           sec.id AS section_id, c.branch_id AS section_branch_id,
           row_number() OVER (ORDER BY st.tenant_id, st.admission_no) AS n
      FROM student st
      JOIN section sec ON sec.id = st.section_id
      JOIN class c     ON c.id = sec.class_id
     WHERE c.branch_id <> st.branch_id
  )
  SELECT count(*),
         string_agg(
           format('student %s (admission no %s, tenant %s) is at branch %s; '
                  'its section %s is at branch %s',
                  id, admission_no, tenant_id, branch_id, section_id, section_branch_id),
           chr(10) ORDER BY n
         ) FILTER (WHERE n <= 50)
    INTO misplaced, listed
    FROM wrong;

  IF misplaced > 0 THEN
    RAISE EXCEPTION '% student(s) sit in a section on another campus than their own. '
      'Nothing was changed. Move each to a section on their own campus, or correct '
      'their campus, then run this migration again.%', misplaced, chr(10) || listed;
  END IF;
END;
$$;

-- --------------------------------------------------------------- the target

-- What section's campus key points at. id alone is already unique; this is
-- unique because it contains id, and exists so a foreign key can name campus
-- and class together.
ALTER TABLE class
  ADD CONSTRAINT class_branch_scoped_key UNIQUE (tenant_id, branch_id, id);

-- ------------------------------------------------- the section's own campus

ALTER TABLE section ADD COLUMN branch_id uuid;

COMMENT ON COLUMN section.branch_id IS
  'The campus of this section''s class, repeated so that student can reference '
  'section by campus. Filled from the class when an INSERT leaves it out; '
  'section_class_on_its_campus refuses one that disagrees.';

/*
 * The backfill, with updated_at left alone.
 *
 * section_set_updated_at would stamp every section in every school as edited
 * today by nobody, and an "edited" date a school reads is not ours to move for
 * a column it has never seen.
 */
ALTER TABLE section DISABLE TRIGGER section_set_updated_at;

UPDATE section AS sec
   SET branch_id = c.branch_id
  FROM class AS c
 WHERE c.id = sec.class_id;

ALTER TABLE section ENABLE TRIGGER section_set_updated_at;

ALTER TABLE section ALTER COLUMN branch_id SET NOT NULL;

/*
 * The copy cannot drift from the class.
 *
 * ON UPDATE CASCADE: a class moved to another campus takes its sections with
 * it - and if any of them holds a student, student_section_on_its_campus
 * refuses the move, because those children are still enrolled at the old
 * campus. Moving a section to a class on another campus by changing class_id
 * alone is refused here.
 */
ALTER TABLE section
  ADD CONSTRAINT section_class_on_its_campus
    FOREIGN KEY (tenant_id, branch_id, class_id)
    REFERENCES class (tenant_id, branch_id, id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT section_branch_scoped_key UNIQUE (tenant_id, branch_id, id);

/*
 * Nobody has to supply a fact the database already holds.
 *
 * Every INSERT INTO section written before this - the academic settings
 * screen, the seed, the tests - names a class and not a campus, and they stay
 * correct as written. One that does name a campus is checked rather than
 * overwritten: a disagreement is somebody's mistake, and the foreign key
 * above says so.
 *
 * Looked up by id alone. Under row level security another school's class is
 * invisible and the NOT NULL refuses the row; as the owner it is found, and
 * section_class_same_tenant refuses it as it always has.
 */
CREATE FUNCTION section_branch_from_class() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.branch_id IS NULL THEN
    SELECT c.branch_id INTO NEW.branch_id FROM class c WHERE c.id = NEW.class_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER section_branch_from_class
  BEFORE INSERT ON section
  FOR EACH ROW EXECUTE FUNCTION section_branch_from_class();

-- ------------------------------------------------------------------ the rule

/*
 * A student's section is on the student's campus.
 *
 * MATCH SIMPLE, the default, so an unplaced student - section_id NULL - is
 * not checked: a child admitted before anyone decides where they sit belongs
 * to a campus and no section, which is what the nullable column is for.
 *
 * ON DELETE SET NULL (section_id), as student_section_same_tenant has: a
 * dissolved section leaves its children on the roll, unplaced, at their own
 * campus. No ON UPDATE action: a section's campus changing under a child is
 * refused rather than carried through, because moving a child to another
 * campus is an admission decision, not a side effect.
 *
 * student_section_same_tenant stays. It is implied by this one and costs one
 * index probe, and it is the constraint that already says "another school's
 * section" by name to every caller and test that asks.
 */
ALTER TABLE student
  ADD CONSTRAINT student_section_on_its_campus
    FOREIGN KEY (tenant_id, branch_id, section_id)
    REFERENCES section (tenant_id, branch_id, id)
    ON DELETE SET NULL (section_id);

-- --------------------------------------------------------------- and back on

ALTER TABLE class   FORCE ROW LEVEL SECURITY;
ALTER TABLE section FORCE ROW LEVEL SECURITY;
ALTER TABLE student FORCE ROW LEVEL SECURITY;
