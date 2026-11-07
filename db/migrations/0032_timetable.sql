-- The bell schedule, the weekly grid, and the cover a school arranges when a
-- teacher is away.
--
-- The handoff describes the screen rather than the tables:
--
--   Timetable  /timetable  "Grid, gaps, substitute ranking, re-solve"
--   "Mr. Iyer on leave - Science, periods 3 & 6"
--   "Ranked by subject fit and current load. AI proposes; you confirm."
--   Teacher app: "9-C - substitution (Science), 10:20, Lab 2, assigned to you
--   today"
--   Dashboard: "4 substitutions today", "4 substitutions unassigned"
--
-- Five decisions it leaves open, and each one is a row somebody can otherwise
-- write that means a teacher standing in the wrong corridor.
--
-- **A period is a time of day, not a cell in the grid.** `period` carries the
-- bell times and nothing about which day it is; the weekday lives on
-- timetable_entry. This is forced by a table that already exists:
-- attendance_mark pairs `attendance_date` with `period_id`, so a period that
-- also encoded a weekday would hold the same fact twice with nothing able to
-- reconcile the two when they disagreed - a mark dated Tuesday against a
-- period that calls itself Monday is a row no query can interpret. The cost is
-- named below: a school with a shortened Saturday cannot express it as one
-- schedule.
--
-- **Nothing is taught during lunch.** A break is a row in the bell schedule,
-- because the grid draws it and the clock runs through it, and it is not a slot
-- a solver may fill. Enforced by the foreign key rather than by the solver,
-- which is the difference between a rule and a hope.
--
-- **The clashes are the schema's job.** One section in two lessons at once, one
-- teacher in two rooms at once, one room holding two sections: all three are
-- unique keys here. A CP-SAT solver that emits a clashing solution is a bug
-- worth a failed INSERT, and a timetable typed in by hand gets the same floor
-- for free.
--
-- **A substitution outlives the lesson it covered.** `re-solve` replaces the
-- grid, and a cover arranged last Tuesday is a record of who stood in front of
-- which children - it cannot be collateral damage from next term's solve. So
-- the substitution carries the slot it covered on its own row and merely
-- *links* to the entry, with ON DELETE SET NULL. The link is a six-column
-- foreign key, so while the entry exists every copied column is provably the
-- entry's own.
--
-- **"AI proposes; you confirm" is a constraint, not a note on a mockup.** A
-- substitution reaches `assigned` only with a named human on it. The ranked
-- shortlist the screen shows belongs to the AI service and lands in
-- ai_proposal; nothing in this file can be written by a model.
--
-- Two things deliberately absent. Subjects: `subject_id` is here without a
-- foreign key, exactly as attendance_mark carries `period_id` without one,
-- because the subject table is S1-DAT-10 and has not been built - see the
-- column comment. Versioned grids: a timetable_entry is the plan in force,
-- not one of a history of plans. A school that re-solves mid-term edits the
-- rows; what happened on a given day survives in substitution and in
-- audit_event. Validity ranges on every entry would turn all three unique
-- keys below into range exclusions, and that is a different item.

-- ------------------------------------------------------------- the bell schedule

CREATE TABLE period (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  -- A bell schedule belongs to a year, the way a class does. Schools move the
  -- lunch bell between sessions, and last year's timetable has to keep reading
  -- correctly against last year's clock rather than being silently restated.
  academic_year text NOT NULL,

  -- The school's own numbering, which is how a person refers to it: "periods 3
  -- and 6". Unique within the year so that phrase resolves to one row.
  ordinal       int  NOT NULL,

  -- What the grid prints: "Period 3", "Lunch", "Assembly", "Zero period".
  name          text NOT NULL,

  starts_at     time NOT NULL,
  ends_at       time NOT NULL,

  /*
   * Whether a lesson may be scheduled in it.
   *
   * 'teaching' is the only kind timetable_entry accepts, and the foreign key
   * below is what enforces that. The other three exist because the grid has to
   * draw the whole day - a column of lessons with lunch missing is a column
   * nobody recognises - and because attendance taken at assembly is still
   * attendance.
   */
  kind          text NOT NULL DEFAULT 'teaching',

  /*
   * The time the period occupies, in minutes from midnight, for the exclusion
   * constraint below.
   *
   * Generated rather than passed in, so it cannot disagree with the two
   * columns a human reads. There is no built-in range type over `time`, which
   * is the only reason this is arithmetic instead of a timerange; int4range is
   * canonicalised half-open, so a period ending at 09:30 and one starting at
   * 09:30 do not overlap - which is exactly how a bell works.
   *
   * NULL never persists: periods_ordered rejects precisely the rows that would
   * make int4range raise, and it is spelled as a CHECK so the error a caller
   * sees is about the times rather than about range bounds.
   */
  during        int4range GENERATED ALWAYS AS (
                  CASE WHEN ends_at > starts_at THEN int4range(
                    (EXTRACT(HOUR FROM starts_at) * 60 + EXTRACT(MINUTE FROM starts_at))::int,
                    (EXTRACT(HOUR FROM ends_at)   * 60 + EXTRACT(MINUTE FROM ends_at))::int
                  ) END
                ) STORED,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT period_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT period_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT period_tenant_scoped_key UNIQUE (tenant_id, id),
  /*
   * The target of timetable_entry's foreign key, and the reason it is four
   * columns wide rather than two.
   *
   * Referencing (tenant_id, branch_id, id, kind) means one key proves three
   * things at once: the period belongs to this school, it belongs to this
   * branch, and it is a teaching period. A lesson in another campus's bell
   * schedule and a lesson during lunch are both unwritable, and neither
   * depends on a handler remembering to look.
   */
  CONSTRAINT period_slot_scoped_key UNIQUE (tenant_id, branch_id, id, kind),
  CONSTRAINT period_ordinal_unique UNIQUE (tenant_id, branch_id, academic_year, ordinal),

  CONSTRAINT period_kind_known
    CHECK (kind IN ('teaching', 'break', 'assembly', 'activity')),
  CONSTRAINT period_ordinal_positive CHECK (ordinal > 0),
  CONSTRAINT period_name_present CHECK (btrim(name) <> ''),
  CONSTRAINT period_times_ordered CHECK (ends_at > starts_at),

  /*
   * No two periods in one day may overlap.
   *
   * The same shape as leave_request_no_overlap, and for the same reason: a
   * SELECT before the INSERT is a race, and two people editing the bell
   * schedule at once both see no conflict. An overlapping schedule is the
   * worst row in this file to have, because everything else hangs off it -
   * two periods sharing 10:20 means every teacher in the school is in two
   * rooms and no query can say which.
   *
   * btree_gist, created in 0014, is what lets uuid and text equality sit in
   * the same constraint as a range overlap.
   */
  CONSTRAINT period_no_overlap EXCLUDE USING gist (
    tenant_id WITH =,
    branch_id WITH =,
    academic_year WITH =,
    during WITH &&
  )
);

COMMENT ON TABLE period IS
  'One row per slot in a branch''s daily bell schedule. Day-independent: the weekday lives on timetable_entry, the date on attendance_mark.';
COMMENT ON COLUMN period.kind IS
  'Only ''teaching'' may hold a lesson; period_slot_scoped_key is what enforces it.';
COMMENT ON COLUMN period.academic_year IS
  'A bell schedule is a schedule for a year. Last term''s timetable still has to read against last term''s clock.';

/*
 * A shortened Saturday is the known limitation of a day-independent schedule.
 *
 * Written down rather than discovered: a school whose Saturday bells differ
 * from its weekday bells has to express that as its own periods, numbered
 * after the weekday ones and used only by Saturday entries, because this table
 * has no way to say "these bells, but only on day 6". The alternative - a
 * weekday on the period row - was rejected because attendance_mark already
 * pairs a period with a date, and two columns holding one fact is how they
 * come to disagree. S3-API-01 will meet this; the honest fix is a
 * `bell_schedule` a period belongs to and an entry selects, which is a
 * migration and not a comment.
 */

CREATE TRIGGER period_touch BEFORE UPDATE ON period
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The day, in order, which is the first query every timetable screen makes.
CREATE INDEX period_day_idx ON period (tenant_id, branch_id, academic_year, starts_at);

-- ------------------------------------------------------------------- the grid

CREATE TABLE timetable_entry (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id       uuid NOT NULL,
  branch_id       uuid NOT NULL,

  -- Who is taught. A section rather than a class: "8 A" sits in one room with
  -- one teacher, and "Grade 8" does not sit anywhere.
  section_id      uuid NOT NULL,

  period_id       uuid NOT NULL,

  /*
   * Carried so the foreign key can check it, never set by a caller.
   *
   * It is the period's own `kind` copied onto the row, pinned to 'teaching' by
   * the CHECK below and tied to the period by period_slot_scoped_key. The
   * effect is that a lesson cannot be written into a break, and a break cannot
   * later be made out of a period that has lessons in it - the first is a
   * foreign key violation, the second is refused because the cascade would
   * break the CHECK. Neither is a rule the solver has to remember.
   */
  period_kind     text NOT NULL DEFAULT 'teaching',

  -- ISO-8601: Monday is 1, Sunday is 7. Matching extract(isodow) rather than
  -- Postgres's own dow, where Sunday is 0, because every comparison with a
  -- real date in this schema goes through isodow - including the one on
  -- substitution below. Six is an ordinary teaching day in India.
  day_of_week     int  NOT NULL,

  /*
   * What is taught. No foreign key, and nullable, for one reason: there is no
   * subject table yet.
   *
   * S1-DAT-10 owns it - "Subject, and which classes take it" - and its own
   * notes name this item as the first thing that cannot be built without it.
   * The column is here now for the same reason attendance_mark carries
   * period_id without a reference: adding it later is a migration plus a
   * backfill of every row in the school's timetable. It becomes NOT NULL with
   * its foreign key when S1-DAT-10 lands, and until then the grid draws a
   * lesson with a teacher and no subject rather than nothing at all.
   */
  subject_id      uuid,

  /*
   * Who normally teaches it. Nullable, because an unassigned slot is the gap
   * the screen is built to show - "Grid, gaps, substitute ranking" - and a
   * teacher resigning must not delete the lesson.
   */
  teacher_staff_id uuid,

  -- "Room 204", "Lab 2". Free text, as on section.room: a room list is
  -- facilities' to own, and a timetable should not wait for it.
  room            text,

  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT timetable_entry_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT timetable_entry_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- A section being dissolved takes its timetable with it. The lessons of a
  -- section that no longer exists are not a grid anybody can open.
  CONSTRAINT timetable_entry_section_fk
    FOREIGN KEY (tenant_id, section_id) REFERENCES section (tenant_id, id) ON DELETE CASCADE,
  -- Named for what it enforces rather than for what it points at: the period
  -- is this school's, this branch's, and a teaching one.
  CONSTRAINT timetable_entry_period_teaches
    FOREIGN KEY (tenant_id, branch_id, period_id, period_kind)
    REFERENCES period (tenant_id, branch_id, id, kind) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT timetable_entry_teacher_fk
    FOREIGN KEY (tenant_id, teacher_staff_id) REFERENCES staff (tenant_id, id)
    ON DELETE SET NULL (teacher_staff_id),

  -- A subject belongs to a school, and so does the thing that teaches,
  -- examines or stores it. The composite key is what makes a reference to
  -- another school's subject unwritable rather than merely unlikely.
  CONSTRAINT timetable_entry_subject_same_tenant
    FOREIGN KEY (tenant_id, subject_id) REFERENCES subject (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT timetable_entry_tenant_scoped_key UNIQUE (tenant_id, id),

  /*
   * The target of substitution's link, and wide on purpose.
   *
   * A substitution copies the slot it covers - branch, section, period,
   * weekday - so that it survives the entry being deleted by a re-solve.
   * Referencing all of it through one key is what stops those copies drifting:
   * while the entry exists, every column on the substitution is the entry's
   * own, including the weekday, which the substitution derives from its date.
   * See substitution_covers_that_lesson.
   */
  CONSTRAINT timetable_entry_slot_scoped_key
    UNIQUE (tenant_id, branch_id, id, section_id, period_id, day_of_week),

  CONSTRAINT timetable_entry_period_kind_teaching CHECK (period_kind = 'teaching'),
  CONSTRAINT timetable_entry_day_of_week_iso CHECK (day_of_week BETWEEN 1 AND 7),
  CONSTRAINT timetable_entry_room_present CHECK (room IS NULL OR btrim(room) <> ''),

  /*
   * One section is in one lesson at a time.
   *
   * The clash a timetable exists to prevent, and the one a hand-edited grid
   * produces first: a cell filled twice because two people were looking at the
   * same screen.
   */
  CONSTRAINT timetable_entry_one_per_section_slot
    UNIQUE (tenant_id, section_id, day_of_week, period_id)
);

COMMENT ON TABLE timetable_entry IS
  'The weekly plan in force: one row per section per weekday per period. Not versioned - a re-solve edits these rows, and what happened on a day lives in substitution and audit_event.';
COMMENT ON COLUMN timetable_entry.subject_id IS
  'No foreign key until the subject table exists (S1-DAT-10). Becomes NOT NULL then.';
COMMENT ON COLUMN timetable_entry.day_of_week IS
  'ISO-8601 weekday: Monday 1, Saturday 6, Sunday 7. Matches extract(isodow).';

CREATE TRIGGER timetable_entry_touch BEFORE UPDATE ON timetable_entry
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * One teacher is in one room at a time.
 *
 * A partial unique index rather than a table constraint, because the column is
 * nullable and an unassigned slot is the normal state of a grid being built -
 * a plain UNIQUE would also work, since Postgres counts NULLs as distinct, but
 * it would index every gap in the school for nothing.
 *
 * It doubles as the teacher's own day: "Periods, sign-off queue" on the mobile
 * home screen is a range scan on this index's leading columns.
 */
CREATE UNIQUE INDEX timetable_entry_teacher_not_twice
  ON timetable_entry (tenant_id, teacher_staff_id, day_of_week, period_id)
  WHERE teacher_staff_id IS NOT NULL;

/*
 * One room holds one section at a time.
 *
 * Case- and space-insensitive, because "Lab 2" and "lab 2" are one room to the
 * school and would otherwise be two rooms to the database - which is a
 * double-booking that looks fine in the grid.
 *
 * A school that genuinely runs two groups in one space names it twice ("Lab 2
 * / A"), which is a worse name and a better outcome than a silent clash.
 */
CREATE UNIQUE INDEX timetable_entry_room_not_twice
  ON timetable_entry (tenant_id, branch_id, lower(btrim(room)), day_of_week, period_id)
  WHERE room IS NOT NULL;

-- The whole-school grid, and the gap finder behind "4 substitutions today":
-- one branch, one weekday, in period order.
CREATE INDEX timetable_entry_grid_idx
  ON timetable_entry (tenant_id, branch_id, day_of_week, period_id);

-- "Which lessons does this subject need covering for" - the load half of
-- "ranked by subject fit and current load", once subjects exist.
CREATE INDEX timetable_entry_subject_idx
  ON timetable_entry (tenant_id, subject_id) WHERE subject_id IS NOT NULL;

-- ------------------------------------------------------------- the cover

CREATE TABLE substitution (
  id              uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id       uuid NOT NULL,
  branch_id       uuid NOT NULL,

  /*
   * The lesson this covers, while it still exists.
   *
   * Nullable and ON DELETE SET NULL, which is the whole design of this table.
   * A re-solve replaces the grid; a cover arranged last Tuesday is the record
   * of who stood in front of which children and must not be deleted with it.
   * So the slot is copied onto the columns below and this is only the link.
   *
   * It is also how the link is kept honest - see
   * substitution_covers_that_lesson.
   */
  timetable_entry_id uuid,

  -- The slot, copied, so the row still means something after the entry is
  -- gone. Checked against the entry while there is one.
  section_id      uuid NOT NULL,
  period_id       uuid NOT NULL,

  -- The day it is actually needed. Not the weekday: a cover is for Tuesday the
  -- fourteenth, not for Tuesdays.
  on_date         date NOT NULL,

  /*
   * The weekday of on_date, derived rather than given.
   *
   * It exists only to be part of substitution_covers_that_lesson, and being
   * derived is what makes that key worth having: a cover for Monday's third
   * period recorded against a Wednesday cannot be written, because the weekday
   * the foreign key checks is computed from the date in the same row. A column
   * a caller filled in could agree with the entry and disagree with the date,
   * which is the bug that puts a teacher in an empty corridor.
   *
   * A trigger and a CHECK rather than GENERATED ALWAYS, which is what this was
   * first: Postgres refuses both ON UPDATE and ON DELETE actions on a foreign
   * key whose columns include a generated one, and
   * substitution_covers_that_lesson needs ON DELETE SET NULL to survive a
   * re-solve. So substitution_derive_day fills it and
   * substitution_day_matches_date proves it - the trigger for the ergonomics a
   * generated column would have given, the CHECK because a trigger can be
   * disabled and a CHECK cannot.
   */
  day_of_week     int NOT NULL,

  /*
   * Who is away. Copied from the entry's teacher at the time rather than read
   * through it, for the reason admission_stage_event keeps actor_label: the
   * entry's teacher can be reassigned next term, and the record of who was
   * covered must not quietly become somebody else.
   */
  absent_staff_id uuid NOT NULL,

  /*
   * Who is covering. NULL is a real and visible state - "4 substitutions
   * unassigned" on the dashboard is a count of these - so the gap exists
   * before the cover does.
   */
  substitute_staff_id uuid,

  -- The leave that caused it, when there was one. Nullable: a teacher called
  -- away for a morning never files a request, and the cover is still needed.
  leave_request_id uuid,

  status          text NOT NULL DEFAULT 'unassigned',

  /*
   * The human who committed it.
   *
   * "Ranked by subject fit and current load. AI proposes; you confirm" is the
   * mockup's sentence and these three columns are it, enforced: a substitution
   * reaches 'assigned' only with a name on it and a time. The model's ranked
   * shortlist is an ai_proposal and touches nothing here.
   *
   * The label is what the CHECK keys on, not the user id, because the id is
   * released when an account is deleted - the same reason audit_event carries
   * one. A record that loses its author the day an admin leaves the school is
   * not a record of a decision.
   */
  confirmed_by_user_id uuid,
  confirmed_by_label   text,
  confirmed_at         timestamptz,

  -- Why this person, or why nobody: the sentence the next admin reads.
  note            text,

  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT substitution_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT substitution_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT substitution_section_fk
    FOREIGN KEY (tenant_id, section_id) REFERENCES section (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT substitution_period_fk
    FOREIGN KEY (tenant_id, period_id) REFERENCES period (tenant_id, id) ON DELETE RESTRICT,

  /*
   * The link, and the audit of its own copies.
   *
   * Six columns, because every one of them is a fact this row holds twice -
   * once here and once on the entry - and one key proving they agree is worth
   * more than six comments asking callers to keep them in step. A substitution
   * therefore cannot name a lesson from another school, another campus,
   * another section, another period, or another weekday than its own date.
   *
   * MATCH SIMPLE, which is the default and is wanted here: once
   * timetable_entry_id is NULL the key stops applying and the copied columns
   * stand alone, which is exactly what has to happen when a re-solve removes
   * the entry.
   *
   * No ON UPDATE action, and not only because Postgres refuses one on a key
   * containing a generated column ("invalid ON UPDATE action for foreign key
   * constraint containing generated column" - day_of_week is computed and
   * cannot be assigned). NO ACTION is what is wanted anyway: moving a lesson
   * to another day or period while a cover is arranged for it is refused, so
   * nobody can reschedule out from under a teacher who has been told to be
   * somewhere.
   */
  CONSTRAINT substitution_covers_that_lesson
    FOREIGN KEY (tenant_id, branch_id, timetable_entry_id, section_id, period_id, day_of_week)
    REFERENCES timetable_entry (tenant_id, branch_id, id, section_id, period_id, day_of_week)
    ON DELETE SET NULL (timetable_entry_id),

  -- RESTRICT on both: a staff member who covered a class, or was covered for,
  -- cannot be erased from the record by deleting their row. The register says
  -- who taught.
  CONSTRAINT substitution_absent_fk
    FOREIGN KEY (tenant_id, absent_staff_id) REFERENCES staff (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT substitution_substitute_fk
    FOREIGN KEY (tenant_id, substitute_staff_id) REFERENCES staff (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT substitution_leave_fk
    FOREIGN KEY (tenant_id, leave_request_id) REFERENCES leave_request (tenant_id, id)
    ON DELETE SET NULL (leave_request_id),
  CONSTRAINT substitution_confirmer_fk
    FOREIGN KEY (tenant_id, confirmed_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (confirmed_by_user_id),

  CONSTRAINT substitution_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT substitution_status_known
    CHECK (status IN ('unassigned', 'assigned', 'cancelled')),

  -- The weekday is the date's, and nothing else's. With this and the foreign
  -- key together, "covers that lesson" and "is on the right day" are the same
  -- statement and cannot come apart.
  CONSTRAINT substitution_day_matches_date
    CHECK (day_of_week = EXTRACT(ISODOW FROM on_date)),

  -- Assigned means somebody is covering, and somebody covering means assigned.
  -- Both directions, because the half that is easy to leave out - a substitute
  -- named on a row still counted as an open gap - is the half the dashboard
  -- reads.
  CONSTRAINT substitution_assigned_has_substitute
    CHECK ((status = 'assigned') = (substitute_staff_id IS NOT NULL)),

  -- The non-negotiable, as a constraint: nothing is assigned without a human
  -- who assigned it.
  CONSTRAINT substitution_assigned_has_a_human
    CHECK ((status = 'assigned') = (confirmed_by_label IS NOT NULL)),
  CONSTRAINT substitution_confirmed_together
    CHECK ((confirmed_by_label IS NULL) = (confirmed_at IS NULL)),

  -- Nobody covers for themselves. It reads as a cover and means the lesson is
  -- still uncovered.
  CONSTRAINT substitution_not_self_cover
    CHECK (substitute_staff_id IS NULL OR substitute_staff_id <> absent_staff_id),

  CONSTRAINT substitution_note_present CHECK (note IS NULL OR btrim(note) <> '')
);

COMMENT ON TABLE substitution IS
  'One row per lesson per day that needs covering. Carries the slot it covers so it survives a re-solve; status reaches ''assigned'' only with a named human on it.';
COMMENT ON COLUMN substitution.day_of_week IS
  'Derived from on_date. Exists so the foreign key can prove the cover is on a day that lesson is taught.';
COMMENT ON COLUMN substitution.confirmed_by_label IS
  'The human who committed the assignment, in words, so the record survives the account.';

CREATE TRIGGER substitution_touch BEFORE UPDATE ON substitution
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/*
 * day_of_week is the date's weekday, whatever the caller said it was.
 *
 * Overwritten rather than rejected, because it is not an opinion: the column
 * exists to let a foreign key reach the weekday of a date in the same row, and
 * a caller has nothing to add. An API that computes it in TypeScript and gets
 * the timezone wrong - which is the ordinary way to get a weekday wrong - ends
 * up with the right answer anyway, computed where the date is.
 */
CREATE FUNCTION substitution_derive_day() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  NEW.day_of_week := EXTRACT(ISODOW FROM NEW.on_date)::int;
  RETURN NEW;
END;
$$;

CREATE TRIGGER substitution_derive_day
  BEFORE INSERT OR UPDATE OF on_date, day_of_week ON substitution
  FOR EACH ROW EXECUTE FUNCTION substitution_derive_day();

/*
 * One open cover per lesson per day.
 *
 * Partial, so a cancelled one stays on the record and the slot can be covered
 * again. Keyed on the copied slot rather than on timetable_entry_id, which
 * goes NULL: the thing being covered is "8 A, third period, Tuesday the
 * fourteenth", and that is true whether or not the grid row still exists.
 */
CREATE UNIQUE INDEX substitution_one_per_lesson
  ON substitution (tenant_id, section_id, on_date, period_id)
  WHERE status <> 'cancelled';

/*
 * A substitute covers one room at a time.
 *
 * "Free period 3 only" is what the ranking screen says about a candidate, and
 * this is the half of it the database can hold: two covers assigned to one
 * person in one period on one day are refused. The other half - that they are
 * not already teaching their own lesson then - is a join against
 * timetable_entry and belongs to S3-API-01, because nothing declarative can
 * reach across the two tables.
 */
CREATE UNIQUE INDEX substitution_substitute_not_twice
  ON substitution (tenant_id, substitute_staff_id, on_date, period_id)
  WHERE substitute_staff_id IS NOT NULL AND status <> 'cancelled';

-- "4 substitutions today", and the unassigned count beside it.
CREATE INDEX substitution_day_idx
  ON substitution (tenant_id, branch_id, on_date, status);

-- "Substitutions land here the moment leave is approved" - the teacher app
-- asking what it has been given, and the appraisal screen counting what a
-- teacher has taken.
CREATE INDEX substitution_substitute_idx
  ON substitution (tenant_id, substitute_staff_id, on_date DESC)
  WHERE substitute_staff_id IS NOT NULL;

-- Who is away, which is the list the leave screen pairs with its approvals.
CREATE INDEX substitution_absent_idx
  ON substitution (tenant_id, absent_staff_id, on_date DESC);

-- ------------------------------------------------------ isolation and grants

/*
 * FORCE as well as ENABLE. rls.test.mjs checks both, plus the existence of a
 * policy, for every table in the schema - ENABLE exempts the owner and FORCE
 * does not, which changes nothing while the owner is a superuser and is what
 * makes the schema correct the day it is not.
 */
ALTER TABLE period          ENABLE ROW LEVEL SECURITY;
ALTER TABLE period          FORCE  ROW LEVEL SECURITY;
ALTER TABLE timetable_entry ENABLE ROW LEVEL SECURITY;
ALTER TABLE timetable_entry FORCE  ROW LEVEL SECURITY;
ALTER TABLE substitution    ENABLE ROW LEVEL SECURITY;
ALTER TABLE substitution    FORCE  ROW LEVEL SECURITY;

CREATE POLICY period_isolation ON period
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY timetable_entry_isolation ON timetable_entry
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY substitution_isolation ON substitution
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- The bell schedule and the grid are editable: a school moves its lunch bell
-- and re-solves its timetable, and both are ordinary administration.
GRANT SELECT, INSERT, UPDATE, DELETE ON period, timetable_entry TO campus_os_app;

/*
 * No DELETE on substitution.
 *
 * The same rule attendance_mark follows. A cover arranged in error is
 * cancelled, which leaves a row saying so; deleting it leaves a lesson that
 * appears to have been taught by the teacher who was absent, with nothing to
 * tell that from a day nobody arranged anything.
 */
GRANT SELECT, INSERT, UPDATE ON substitution TO campus_os_app;
