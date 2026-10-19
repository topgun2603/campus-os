-- A timetable entry and a section's chat channel sit on their section's campus.
-- S3-DAT-05.
--
-- 0032 gave timetable_entry, and 0035 gave chat_channel, a campus (`branch_id`)
-- and a section (`section_id`), each checked against the school and neither
-- against the other. So a Velachery section could be given a lesson in an Anna
-- Nagar period, or a class group filed under the wrong campus - and from then
-- on a campus head's grid, a campus's channel list and a section's own
-- timetable each told a different story about the same children.
--
-- 0036 closed the same gap for student, and gave section the key this needs:
--
--   section          UNIQUE (tenant_id, branch_id, id)                - 0036
--   timetable_entry  FK (tenant_id, branch_id, section_id) -> section - this
--   chat_channel     FK (tenant_id, branch_id, section_id) -> section - this
--
-- Foreign keys rather than triggers, for the reason 0036 gives: a key takes the
-- locks that stop two transactions breaking the rule from either end, and it is
-- checked against every existing row the moment it is added.
--
-- The actions follow the foreign keys these sit beside:
--
--   timetable_entry  ON DELETE CASCADE, as timetable_entry_section_fk: a
--                    dissolved section takes its grid with it.
--   chat_channel     ON DELETE RESTRICT, as chat_channel_section_same_tenant:
--                    a channel is a record that is archived, never removed.
--                    MATCH SIMPLE, so the channels that are not about a section
--                    - direct, group, announcement - are not checked.
--
-- Neither has an ON UPDATE action. A section changing campus - which only
-- happens by its class moving, through section_class_on_its_campus - is refused
-- while it has a lesson or a class group, rather than carried through: the
-- lesson is in a period of the old campus's bell schedule, and the channel's
-- members were enrolled there. Moving them is somebody's decision.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Refuses to run, changing nothing, if any timetable entry or chat channel
--     already disagrees with its section about the campus. It names them.
--     Which of the two is right is the school's call, so this does not guess.
--   * Adds two constraints. No row changes. Row level security is unchanged.

-- ------------------------------------------------- seeing every row to check

/*
 * The check below must see every school, and FORCE ROW LEVEL SECURITY makes
 * the owner subject to policies that name only ai_school_app - so the owner
 * sees nothing, and on a managed database whose master user is not a superuser
 * the check would count zero and pass. FORCE comes off for this transaction
 * and goes back on at the end; ALTER TABLE holds its ACCESS EXCLUSIVE lock until
 * commit, so no other session sees these tables unforced, and a failure rolls
 * FORCE back with everything else. ENABLE is never touched.
 */
ALTER TABLE section         NO FORCE ROW LEVEL SECURITY;
ALTER TABLE timetable_entry NO FORCE ROW LEVEL SECURITY;
ALTER TABLE chat_channel    NO FORCE ROW LEVEL SECURITY;

-- -------------------------------------------------------- the existing rows

/*
 * Fail loudly, rewrite nothing.
 *
 * The foreign keys below would refuse these rows too, but their error names a
 * constraint and no row. This names the rows - up to fifty of each, with the
 * count of all of them - in the message itself, because the migration runner
 * reports the message and drops DETAIL.
 */
DO $$
DECLARE
  lessons   bigint;
  channels  bigint;
  listed    text;
BEGIN
  WITH wrong AS (
    SELECT te.tenant_id, te.id, te.branch_id, te.day_of_week, te.period_id,
           sec.id AS section_id, sec.branch_id AS section_branch_id,
           row_number() OVER (ORDER BY te.tenant_id, te.id) AS n
      FROM timetable_entry te
      JOIN section sec ON sec.id = te.section_id
     WHERE sec.branch_id <> te.branch_id
  )
  SELECT count(*),
         string_agg(
           format('timetable entry %s (tenant %s, day %s, period %s) is at branch %s; '
                  'its section %s is at branch %s',
                  id, tenant_id, day_of_week, period_id, branch_id, section_id, section_branch_id),
           chr(10) ORDER BY n
         ) FILTER (WHERE n <= 50)
    INTO lessons, listed
    FROM wrong;

  WITH wrong AS (
    SELECT ch.tenant_id, ch.id, ch.name, ch.branch_id,
           sec.id AS section_id, sec.branch_id AS section_branch_id,
           row_number() OVER (ORDER BY ch.tenant_id, ch.id) AS n
      FROM chat_channel ch
      JOIN section sec ON sec.id = ch.section_id
     WHERE sec.branch_id <> ch.branch_id
  )
  SELECT count(*),
         concat_ws(chr(10), listed, string_agg(
           format('chat channel %s (%s, tenant %s) is at branch %s; '
                  'its section %s is at branch %s',
                  id, name, tenant_id, branch_id, section_id, section_branch_id),
           chr(10) ORDER BY n
         ) FILTER (WHERE n <= 50))
    INTO channels, listed
    FROM wrong;

  IF lessons + channels > 0 THEN
    RAISE EXCEPTION '% timetable entr(ies) and % chat channel(s) are on another campus '
      'than their section. Nothing was changed. Correct each row''s campus, or its '
      'section, then run this migration again.%', lessons, channels, chr(10) || listed;
  END IF;
END;
$$;

-- ------------------------------------------------------------------ the rules

/*
 * A lesson is on its section's campus.
 *
 * With timetable_entry_period_teaches - period (tenant_id, branch_id, ...) -
 * this is what makes the period and the section the same campus's: both are
 * now keyed on the row's one branch_id.
 *
 * timetable_entry_section_fk stays, as student_section_same_tenant did in
 * 0036: implied by this one, and the name that already says "another school's
 * section" to every caller and test that asks.
 */
ALTER TABLE timetable_entry
  ADD CONSTRAINT timetable_entry_section_on_its_campus
    FOREIGN KEY (tenant_id, branch_id, section_id)
    REFERENCES section (tenant_id, branch_id, id)
    ON DELETE CASCADE;

/*
 * A class group is on its section's campus.
 *
 * chat_channel_section_same_tenant stays, for the same reason.
 */
ALTER TABLE chat_channel
  ADD CONSTRAINT chat_channel_section_on_its_campus
    FOREIGN KEY (tenant_id, branch_id, section_id)
    REFERENCES section (tenant_id, branch_id, id)
    ON DELETE RESTRICT;

-- --------------------------------------------------------------- and back on

ALTER TABLE section         FORCE ROW LEVEL SECURITY;
ALTER TABLE timetable_entry FORCE ROW LEVEL SECURITY;
ALTER TABLE chat_channel    FORCE ROW LEVEL SECURITY;
