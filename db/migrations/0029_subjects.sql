-- Subjects, and which classes take them.
--
-- The word does not appear once in migrations 0001 to 0027. Class and section
-- have been here since 0006, but the thing they are taught has not, and
-- nothing has needed it: the roster filters by section, attendance is marked
-- per section per day, and admissions asks which class a child is seeking.
-- The timetable is the first thing that cannot be built without subjects, and
-- inventing them there - inside the pressure of a solver - is how a table ends
-- up without a tenant_id. This does it cold.
--
-- A subject is scoped like a class rather than like a lookup list. That is the
-- one real decision here, so it is worth saying why. `lookup_list` would have
-- been less work: a subject is a code and a name, which is exactly an option.
-- But an option has no year and no branch, and a subject has both. The senior
-- school teaches Physics and the primary campus does not; the syllabus is
-- revised and 2027-28's Mathematics is not 2026-27's row edited in place,
-- because a report card printed last March must still say what was true then.
-- A lookup option edited in place rewrites history silently. A class does not,
-- and a subject should not either.

CREATE TABLE subject (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  -- "2026-27", the same string `class` carries. A subject is a subject *in a
  -- year*, for the reason in the header.
  academic_year text NOT NULL,

  /*
   * The school's own short form: "MATH", "SCI-8", "IIIL" for a third language.
   *
   * Separate from the name because this is what gets printed. A timetable cell
   * is twelve characters wide and a report card column is narrower, and the
   * alternative to storing the school's abbreviation is inventing one from the
   * name - which is how "Physical Education" becomes "Phy" on one screen and
   * "PE" on another.
   */
  code          text NOT NULL,

  -- What it is called in full, on the prospectus and in the subject list.
  name          text NOT NULL,

  -- Sort order, because a school lists subjects in its own order - core before
  -- electives, languages together - and neither alphabetical nor creation
  -- order is that order.
  ordinal       int NOT NULL DEFAULT 0,

  /*
   * Retired rather than deleted.
   *
   * Same distinction the lookup lists draw. A subject that has ever appeared on
   * a timetable or a mark sheet cannot be deleted without taking the history
   * with it, but a school that stops offering German needs it gone from the
   * pickers. `active = false` is "do not offer this any more"; DELETE is for a
   * row created by mistake this morning that nothing references yet.
   */
  active        boolean NOT NULL DEFAULT true,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT subject_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- The code is the identifier a human uses, so it must not repeat inside the
  -- year that shares it. Across years it repeats by design.
  CONSTRAINT subject_unique_per_year UNIQUE (branch_id, academic_year, code),
  CONSTRAINT subject_code_present CHECK (btrim(code) <> ''),
  CONSTRAINT subject_name_present CHECK (btrim(name) <> ''),
  CONSTRAINT subject_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX subject_tenant_idx ON subject (tenant_id, branch_id, academic_year);

CREATE TRIGGER subject_set_updated_at BEFORE UPDATE ON subject
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------- which classes take what

/*
 * A join table rather than a column on either side.
 *
 * A subject is taught to many classes and a class takes many subjects, so
 * either column would have to hold a list - and a list in a column becomes a
 * comma-separated text field within a term, which nothing can join against and
 * every report has to re-parse.
 *
 * This is also what the timetable solver will read: "which subjects does 8-B
 * need periods for" is a query against this table and not a guess.
 */
CREATE TABLE class_subject (
  tenant_id  uuid NOT NULL,
  class_id   uuid NOT NULL,
  subject_id uuid NOT NULL,

  /*
   * Periods a week, as the school plans it.
   *
   * Nullable because a school can name what 8-B studies long before it decides
   * how often, and a settings screen that demanded a number to record
   * "8-B takes Physics" would collect a fiction.
   */
  periods_per_week int,

  created_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (class_id, subject_id),
  CONSTRAINT class_subject_class_same_tenant
    FOREIGN KEY (tenant_id, class_id) REFERENCES class (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT class_subject_subject_same_tenant
    FOREIGN KEY (tenant_id, subject_id) REFERENCES subject (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT class_subject_periods_positive
    CHECK (periods_per_week IS NULL OR periods_per_week > 0)
);

-- "What does this class take", which is the settings screen's query and the
-- solver's. The reverse - "who takes this subject" - rides the primary key.
CREATE INDEX class_subject_subject_idx ON class_subject (tenant_id, subject_id);

-- ------------------------------------------------ retiring a class, a section

/*
 * `active` on class and section, for the same reason as on subject.
 *
 * Neither had it, because until now nothing could create one and so nothing
 * needed to stop offering one. A settings screen changes that: the first thing
 * somebody does after making "Grade 11 - Commerce" by mistake is look for the
 * way to remove it, and the honest answer depends on whether anybody is in it.
 * A section holding students must not vanish - the student rows point at it -
 * so it retires. An empty one created a minute ago deletes for real.
 *
 * Defaulting to true keeps every existing row exactly as it was.
 */
ALTER TABLE class   ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE section ADD COLUMN active boolean NOT NULL DEFAULT true;

-- ---------------------------------------------------- isolation and grants

ALTER TABLE subject       ENABLE ROW LEVEL SECURITY;
ALTER TABLE subject       FORCE  ROW LEVEL SECURITY;
ALTER TABLE class_subject ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_subject FORCE  ROW LEVEL SECURITY;

CREATE POLICY subject_isolation ON subject
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY class_subject_isolation ON class_subject
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON subject, class_subject TO ai_school_app;
